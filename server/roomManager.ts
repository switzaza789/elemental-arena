import {
  createInitialGameState,
  dispatchAction,
  getOpponentId,
  sanitizeStateForPlayer,
  validateDeck,
  type EngineEvent,
  type GameAction,
} from '../shared/engine';
import {
  PVP_RECONNECT_GRACE_MS,
  PVP_TURN_TIMEOUT_MS,
  type ClientPvpMessage,
  type ServerPvpMessage,
} from '../shared/protocol/pvp';
import type { FiveSlotBoard, GameState, HeroId, PlayerId } from '../shared/types/game';

export interface PvpSocket {
  readonly readyState: number;
  send(data: string): void;
  close?(code?: number, reason?: string): void;
}

const WS_READY_STATE_OPEN = 1;

interface SeatSlot {
  heroId: HeroId;
  deckCardIds?: string[];
  token: string;
  ws: PvpSocket | null;
  disconnectTimer: ReturnType<typeof setTimeout> | null;
  reconnectDeadlineMs: number | null;
}

interface Room {
  code: string;
  seats: Record<PlayerId, SeatSlot | null>;
  state: GameState | null;
  turnTimer: ReturnType<typeof setTimeout> | null;
  turnDeadlineMs: number;
  rematchVotes: Set<PlayerId>;
}

function flipOwner(id: PlayerId): PlayerId {
  return id === 'player' ? 'ai' : 'player';
}

/**
 * Projects a sanitized GameState so the receiving seat always views itself as `'player'`
 * (bottom of arena) and opponent as `'ai'` (top of arena).
 */
export function projectStateForSeat(sanitized: GameState, seat: PlayerId): GameState {
  if (seat === 'player') return sanitized;

  const swapBoardOwners = (board: FiveSlotBoard, newOwner: PlayerId): FiveSlotBoard =>
    board.map((s) => ({
      slotIndex: s.slotIndex,
      card: s.card ? { ...s.card, owner: newOwner } : null,
    })) as FiveSlotBoard;

  return {
    ...sanitized,
    activePlayer: flipOwner(sanitized.activePlayer),
    winner: sanitized.winner ? flipOwner(sanitized.winner) : null,
    players: {
      player: {
        ...sanitized.players.ai,
        id: 'player',
        board: swapBoardOwners(sanitized.players.ai.board, 'player'),
      },
      ai: {
        ...sanitized.players.player,
        id: 'ai',
        board: swapBoardOwners(sanitized.players.player.board, 'ai'),
      },
    },
    combatLog: sanitized.combatLog.map((e) => ({ ...e, actor: flipOwner(e.actor) })),
  };
}

export function projectEventsForSeat(events: EngineEvent[], seat: PlayerId): EngineEvent[] {
  if (seat === 'player') return events;
  return events.map((ev) => {
    switch (ev.kind) {
      case 'floating_number':
        return { ...ev, target: { ...ev.target, owner: flipOwner(ev.target.owner) } };
      case 'attack_lunge':
        return {
          ...ev,
          attackerOwner: flipOwner(ev.attackerOwner),
          target: { ...ev.target, owner: flipOwner(ev.target.owner) },
        };
      case 'elemental_vfx':
        return {
          ...ev,
          caster: flipOwner(ev.caster),
          target: ev.target ? { ...ev.target, owner: flipOwner(ev.target.owner) } : undefined,
        };
      default:
        return ev;
    }
  });
}

function sendMsg(ws: PvpSocket | null, msg: ServerPvpMessage): void {
  if (ws && ws.readyState === WS_READY_STATE_OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

export class PvpRoomManager {
  private rooms = new Map<string, Room>();
  private socketMeta = new Map<PvpSocket, { roomCode: string; seat: PlayerId }>();

  private generateRoomCode(): string {
    for (let i = 0; i < 100; i += 1) {
      const code = String(Math.floor(1000 + Math.random() * 9000));
      if (!this.rooms.has(code)) return code;
    }
    return String(Date.now()).slice(-4);
  }

  private createToken(): string {
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }

  private clearTurnTimer(room: Room): void {
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
  }

  private scheduleTurnTimer(room: Room): void {
    this.clearTurnTimer(room);
    if (!room.state || room.state.phase !== 'playing') return;

    room.turnDeadlineMs = Date.now() + PVP_TURN_TIMEOUT_MS;
    room.turnTimer = setTimeout(() => {
      if (!room.state || room.state.phase !== 'playing') return;
      const res = dispatchAction(room.state, room.state.activePlayer, { type: 'END_TURN' });
      if (res.ok) {
        room.state = res.state;
        this.scheduleTurnTimer(room);
        this.broadcastState(room, res.events);
      }
    }, PVP_TURN_TIMEOUT_MS);
  }

  private broadcastState(room: Room, events: EngineEvent[]): void {
    if (!room.state) return;
    for (const seat of ['player', 'ai'] as const) {
      const slot = room.seats[seat];
      const oppSeat = getOpponentId(seat);
      const oppSlot = room.seats[oppSeat];
      if (!slot?.ws) continue;
      const sanitized = sanitizeStateForPlayer(room.state, seat);
      const projectedState = projectStateForSeat(sanitized, seat);
      const projectedEvents = projectEventsForSeat(events, seat);
      sendMsg(slot.ws, {
        type: 'STATE_SYNC',
        roomCode: room.code,
        seat,
        state: projectedState,
        events: projectedEvents,
        turnDeadlineMs: room.turnDeadlineMs,
        opponentConnected: Boolean(oppSlot?.ws),
        opponentHandCount: room.state.players[oppSeat].hand.length,
      });
    }
  }

  private resolveValidatedDeck(deckCardIds?: string[]): { deck?: string[]; fallbackWarning?: string } {
    if (!deckCardIds || deckCardIds.length === 0) return {};
    const check = validateDeck(deckCardIds);
    if (check.ok) return { deck: [...deckCardIds] };
    return {
      fallbackWarning: `เด็คที่เลือกไม่ถูกต้อง (${check.error ?? 'ไม่ครบ 30 ใบ'}) — ระบบใช้เด็คมาตรฐานแทน`,
    };
  }

  private broadcastRematchStatus(room: Room): void {
    for (const seat of ['player', 'ai'] as const) {
      const slot = room.seats[seat];
      if (!slot?.ws) continue;
      sendMsg(slot.ws, {
        type: 'REMATCH_STATUS',
        selfReady: room.rematchVotes.has(seat),
        opponentReady: room.rematchVotes.has(getOpponentId(seat)),
      });
    }
  }

  private cleanupRoomIfEmpty(room: Room): void {
    const p1 = room.seats.player;
    const p2 = room.seats.ai;
    if (!p1?.ws && !p2?.ws && !p1?.disconnectTimer && !p2?.disconnectTimer) {
      this.clearTurnTimer(room);
      this.rooms.delete(room.code);
    }
  }

  handleMessage(ws: PvpSocket, raw: string): void {
    let msg: ClientPvpMessage;
    try {
      msg = JSON.parse(raw) as ClientPvpMessage;
    } catch {
      sendMsg(ws, { type: 'ERROR', message: 'Invalid JSON payload' });
      return;
    }

    if (msg.type === 'PING') {
      sendMsg(ws, { type: 'PONG' });
      return;
    }

    if (msg.type === 'CREATE_ROOM') {
      const code = this.generateRoomCode();
      const token = this.createToken();
      const { deck, fallbackWarning } = this.resolveValidatedDeck(msg.deckCardIds);
      const room: Room = {
        code,
        seats: {
          player: {
            heroId: msg.heroId,
            deckCardIds: deck,
            token,
            ws,
            disconnectTimer: null,
            reconnectDeadlineMs: null,
          },
          ai: null,
        },
        state: null,
        turnTimer: null,
        turnDeadlineMs: 0,
        rematchVotes: new Set<PlayerId>(),
      };
      this.rooms.set(code, room);
      this.socketMeta.set(ws, { roomCode: code, seat: 'player' });
      sendMsg(ws, { type: 'ROOM_CREATED', roomCode: code, seat: 'player', sessionToken: token });
      if (fallbackWarning) {
        sendMsg(ws, { type: 'ERROR', message: fallbackWarning });
      }
      return;
    }

    if (msg.type === 'JOIN_ROOM') {
      const code = msg.roomCode.trim().toUpperCase();
      const room = this.rooms.get(code);
      if (!room) {
        sendMsg(ws, { type: 'ERROR', message: `ไม่พบห้องหมายเลข ${code}` });
        return;
      }
      if (room.seats.ai !== null) {
        sendMsg(ws, { type: 'ERROR', message: `ห้อง ${code} เต็มแล้ว` });
        return;
      }
      const token = this.createToken();
      const { deck, fallbackWarning } = this.resolveValidatedDeck(msg.deckCardIds);
      room.seats.ai = {
        heroId: msg.heroId,
        deckCardIds: deck,
        token,
        ws,
        disconnectTimer: null,
        reconnectDeadlineMs: null,
      };
      this.socketMeta.set(ws, { roomCode: code, seat: 'ai' });
      sendMsg(ws, { type: 'ROOM_JOINED', roomCode: code, seat: 'ai', sessionToken: token });
      if (fallbackWarning) {
        sendMsg(ws, { type: 'ERROR', message: fallbackWarning });
      }

      // Start authoritative PvP match immediately!
      room.rematchVotes.clear();
      const starter: PlayerId = Math.random() < 0.5 ? 'player' : 'ai';
      room.state = createInitialGameState(
        room.seats.player!.heroId,
        room.seats.ai.heroId,
        Math.random,
        starter,
        true,
        room.seats.player!.deckCardIds,
        room.seats.ai.deckCardIds
      );
      this.scheduleTurnTimer(room);
      this.broadcastState(room, []);
      return;
    }

    if (msg.type === 'RECONNECT') {
      const room = this.rooms.get(msg.roomCode.trim().toUpperCase());
      if (!room) {
        sendMsg(ws, { type: 'ERROR', message: 'ห้องหมดอายุแล้ว' });
        return;
      }
      const matchedSeat = (['player', 'ai'] as const).find(
        (s) => room.seats[s]?.token === msg.sessionToken
      );
      if (!matchedSeat) {
        sendMsg(ws, { type: 'ERROR', message: 'โทเค็นไม่ถูกต้อง' });
        return;
      }
      const slot = room.seats[matchedSeat]!;
      if (slot.disconnectTimer) {
        clearTimeout(slot.disconnectTimer);
        slot.disconnectTimer = null;
        slot.reconnectDeadlineMs = null;
      }
      slot.ws = ws;
      this.socketMeta.set(ws, { roomCode: room.code, seat: matchedSeat });

      const oppSlot = room.seats[getOpponentId(matchedSeat)];
      sendMsg(oppSlot?.ws ?? null, { type: 'OPPONENT_STATUS', connected: true });
      if (room.state) {
        this.broadcastState(room, []);
      } else {
        sendMsg(ws, {
          type: 'ROOM_CREATED',
          roomCode: room.code,
          seat: matchedSeat,
          sessionToken: slot.token,
        });
      }
      return;
    }

    if (msg.type === 'REQUEST_REMATCH') {
      const meta = this.socketMeta.get(ws);
      if (!meta) {
        sendMsg(ws, { type: 'ERROR', message: 'ยังไม่ได้เข้าร่วมห้อง' });
        return;
      }
      const room = this.rooms.get(meta.roomCode);
      if (!room || !room.seats.player || !room.seats.ai) {
        sendMsg(ws, { type: 'ERROR', message: 'ห้องหมดอายุแล้ว กรุณาสร้างห้องใหม่' });
        return;
      }
      if (!room.state || room.state.phase !== 'game_over') {
        sendMsg(ws, { type: 'ERROR', message: 'เกมยังไม่จบ ไม่สามารถเริ่มตาใหม่ได้' });
        return;
      }
      room.rematchVotes.add(meta.seat);
      if (room.rematchVotes.has('player') && room.rematchVotes.has('ai')) {
        room.rematchVotes.clear();
        const starter: PlayerId = Math.random() < 0.5 ? 'player' : 'ai';
        room.state = createInitialGameState(
          room.seats.player.heroId,
          room.seats.ai.heroId,
          Math.random,
          starter,
          true,
          room.seats.player.deckCardIds,
          room.seats.ai.deckCardIds
        );
        this.scheduleTurnTimer(room);
        this.broadcastRematchStatus(room);
        this.broadcastState(room, []);
      } else {
        this.broadcastRematchStatus(room);
      }
      return;
    }

    if (msg.type === 'TIMEOUT_CHECK') {
      const meta = this.socketMeta.get(ws);
      if (!meta) return;
      const room = this.rooms.get(meta.roomCode);
      if (!room || !room.state || room.state.phase !== 'playing') return;
      if (room.turnDeadlineMs > 0 && Date.now() >= room.turnDeadlineMs) {
        const res = dispatchAction(room.state, room.state.activePlayer, { type: 'END_TURN' });
        if (res.ok) {
          room.state = res.state;
          this.scheduleTurnTimer(room);
          this.broadcastState(room, res.events);
        }
      }
      return;
    }

    if (msg.type === 'ACTION') {
      const meta = this.socketMeta.get(ws);
      if (!meta) {
        sendMsg(ws, { type: 'ERROR', message: 'ยังไม่ได้เข้าร่วมห้อง' });
        return;
      }
      const room = this.rooms.get(meta.roomCode);
      if (!room || !room.state) {
        sendMsg(ws, { type: 'ERROR', message: 'เกมยังไม่เริ่ม' });
        return;
      }
      const res = dispatchAction(room.state, meta.seat, msg.action as GameAction);
      if (!res.ok) {
        sendMsg(ws, { type: 'ERROR', message: res.error ?? 'คำสั่งไม่ถูกต้อง' });
        return;
      }
      room.state = res.state;
      if (msg.action.type === 'END_TURN' || room.state.phase === 'game_over') {
        this.scheduleTurnTimer(room);
      }
      this.broadcastState(room, res.events);
    }
  }

  handleDisconnect(ws: PvpSocket): void {
    const meta = this.socketMeta.get(ws);
    if (!meta) return;
    this.socketMeta.delete(ws);

    const room = this.rooms.get(meta.roomCode);
    if (!room) return;
    const slot = room.seats[meta.seat];
    if (!slot || slot.ws !== ws) return;

    slot.ws = null;
    const oppSeat = getOpponentId(meta.seat);
    const oppSlot = room.seats[oppSeat];

    // Keep waiting room alive briefly (60s) so mobile hosts switching to LINE/Messenger to share can return
    if (!room.state) {
      const WAITING_ROOM_GRACE_MS = 60_000;
      slot.reconnectDeadlineMs = Date.now() + WAITING_ROOM_GRACE_MS;
      slot.disconnectTimer = setTimeout(() => {
        slot.disconnectTimer = null;
        slot.reconnectDeadlineMs = null;
        if (!room.state && !slot.ws) {
          this.rooms.delete(room.code);
        }
      }, WAITING_ROOM_GRACE_MS);
      return;
    }

    if (room.state.phase === 'game_over') {
      this.cleanupRoomIfEmpty(room);
      return;
    }

    const deadline = Date.now() + PVP_RECONNECT_GRACE_MS;
    slot.reconnectDeadlineMs = deadline;
    sendMsg(oppSlot?.ws ?? null, {
      type: 'OPPONENT_STATUS',
      connected: false,
      reconnectDeadlineMs: deadline,
    });

    slot.disconnectTimer = setTimeout(() => {
      slot.disconnectTimer = null;
      slot.reconnectDeadlineMs = null;
      if (room.state && room.state.phase === 'playing' && !slot.ws) {
        room.state = {
          ...room.state,
          phase: 'game_over',
          winner: oppSeat,
        };
        this.clearTurnTimer(room);
        this.broadcastState(room, []);
      }
      this.cleanupRoomIfEmpty(room);
    }, PVP_RECONNECT_GRACE_MS);
  }

  getActiveRoomCount(): number {
    return this.rooms.size;
  }
}
