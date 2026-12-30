import { describe, expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import { PVP_TURN_TIMEOUT_MS, type ServerPvpMessage } from '../../shared/protocol/pvp';
import { PvpRoomManager } from '../roomManager';

class MockSocket {
  public readyState = 1;
  public OPEN = 1;
  public sent: ServerPvpMessage[] = [];
  send(data: string): void {
    this.sent.push(JSON.parse(data) as ServerPvpMessage);
  }
}

describe('PvpRoomManager', () => {
  it('creates 4-digit room, starts match with Fog of War + perspective projection, and supports reconnect', () => {
    const manager = new PvpRoomManager();
    const s1 = new MockSocket();
    const s2 = new MockSocket();

    manager.handleMessage(
      s1 as unknown as WebSocket,
      JSON.stringify({ type: 'CREATE_ROOM', heroId: 'ignis' })
    );
    const created = s1.sent[0];
    expect(created.type).toBe('ROOM_CREATED');
    if (created.type !== 'ROOM_CREATED') return;
    expect(created.roomCode).toMatch(/^\d{4}$/);

    manager.handleMessage(
      s2 as unknown as WebSocket,
      JSON.stringify({ type: 'JOIN_ROOM', roomCode: created.roomCode, heroId: 'marina' })
    );
    const joined = s2.sent[0];
    expect(joined.type).toBe('ROOM_JOINED');

    const sync1 = s1.sent.find((m) => m.type === 'STATE_SYNC');
    const sync2 = s2.sent.find((m) => m.type === 'STATE_SYNC');
    expect(sync1?.type).toBe('STATE_SYNC');
    expect(sync2?.type).toBe('STATE_SYNC');
    if (sync1?.type !== 'STATE_SYNC' || sync2?.type !== 'STATE_SYNC') return;

    // Both seats view themselves as 'player' (Ignis for s1, Marina for s2)
    expect(sync1.state.players.player.hero.id).toBe('ignis');
    expect(sync2.state.players.player.hero.id).toBe('marina');

    // Fog of War: opponent hands are strictly masked
    expect(sync1.state.players.ai.hand.every((c) => c.card.id === 'hidden_card')).toBe(true);
    expect(sync2.state.players.ai.hand.every((c) => c.card.id === 'hidden_card')).toBe(true);

    // Active player ends turn via authoritative action
    const activeSocket = sync1.state.activePlayer === 'player' ? s1 : s2;
    manager.handleMessage(
      activeSocket as unknown as WebSocket,
      JSON.stringify({ type: 'ACTION', action: { type: 'END_TURN' } })
    );
    const lastSync1 = [...s1.sent].reverse().find((m) => m.type === 'STATE_SYNC');
    expect(lastSync1?.type).toBe('STATE_SYNC');
    if (lastSync1?.type === 'STATE_SYNC') {
      expect(lastSync1.state.activePlayer).not.toBe(sync1.state.activePlayer);
    }

    // Disconnect + Reconnect within 30s grace window
    manager.handleDisconnect(s1 as unknown as WebSocket);
    const oppStatus = [...s2.sent].reverse().find((m) => m.type === 'OPPONENT_STATUS');
    expect(oppStatus?.type).toBe('OPPONENT_STATUS');
    if (oppStatus?.type === 'OPPONENT_STATUS') {
      expect(oppStatus.connected).toBe(false);
    }

    const s1Reconnected = new MockSocket();
    manager.handleMessage(
      s1Reconnected as unknown as WebSocket,
      JSON.stringify({
        type: 'RECONNECT',
        roomCode: created.roomCode,
        sessionToken: created.sessionToken,
      })
    );
    expect(s1Reconnected.sent.some((m) => m.type === 'STATE_SYNC')).toBe(true);
  });

  it('uses 90s turn timer, reports opponentHandCount, and resets room on Rematch so Turn 1 PLAY_CARD succeeds', () => {
    expect(PVP_TURN_TIMEOUT_MS).toBe(90_000);

    const manager = new PvpRoomManager();
    const s1 = new MockSocket();
    const s2 = new MockSocket();

    manager.handleMessage(
      s1 as unknown as WebSocket,
      JSON.stringify({ type: 'CREATE_ROOM', heroId: 'ignis' })
    );
    const created = s1.sent[0];
    if (created.type !== 'ROOM_CREATED') throw new Error('expected ROOM_CREATED');

    manager.handleMessage(
      s2 as unknown as WebSocket,
      JSON.stringify({ type: 'JOIN_ROOM', roomCode: created.roomCode, heroId: 'marina' })
    );

    const sync1 = s1.sent.find((m) => m.type === 'STATE_SYNC');
    const sync2 = s2.sent.find((m) => m.type === 'STATE_SYNC');
    if (sync1?.type !== 'STATE_SYNC' || sync2?.type !== 'STATE_SYNC') {
      throw new Error('expected STATE_SYNC');
    }

    // 90s timer & accurate opponentHandCount without leaking card faces
    expect(sync1.turnDeadlineMs - Date.now()).toBeGreaterThan(80_000);
    expect(sync1.opponentHandCount).toBe(sync2.state.players.player.hand.length);
    expect(sync2.opponentHandCount).toBe(sync1.state.players.player.hand.length);

    // Force match to game_over cleanly via internal room state to simulate end-of-match Rematch flow
    const roomsMap = (manager as unknown as { rooms: Map<string, { state: { phase: string; winner: string | null } }> }).rooms;
    const room = roomsMap.get(created.roomCode)!;
    room.state.phase = 'game_over';
    room.state.winner = 'player';

    // Both players request Rematch
    s1.sent = [];
    s2.sent = [];
    manager.handleMessage(s1 as unknown as WebSocket, JSON.stringify({ type: 'REQUEST_REMATCH' }));
    expect(s1.sent.some((m) => m.type === 'REMATCH_STATUS' && m.selfReady && !m.opponentReady)).toBe(true);

    manager.handleMessage(s2 as unknown as WebSocket, JSON.stringify({ type: 'REQUEST_REMATCH' }));
    const rematchSync1 = s1.sent.find((m) => m.type === 'STATE_SYNC');
    const rematchSync2 = s2.sent.find((m) => m.type === 'STATE_SYNC');
    expect(rematchSync1?.type).toBe('STATE_SYNC');
    expect(rematchSync2?.type).toBe('STATE_SYNC');
    if (rematchSync1?.type !== 'STATE_SYNC' || rematchSync2?.type !== 'STATE_SYNC') return;

    expect(rematchSync1.state.phase).toBe('playing');
    expect(rematchSync1.state.turnNumber).toBe(1);

    // Active player plays a Turn-1 card immediately after Rematch -> must NOT return "เกมยังไม่เริ่มหรือจบลงแล้ว"!
    const isS1Active = rematchSync1.state.activePlayer === 'player';
    const activeSocket = isS1Active ? s1 : s2;
    const activeSync = isS1Active ? rematchSync1 : rematchSync2;
    const playable = activeSync.state.players.player.hand.find(
      (c) => !c.card.isInstant && c.card.manaCost <= activeSync.state.players.player.mana
    );
    expect(playable).toBeDefined();

    activeSocket.sent = [];
    manager.handleMessage(
      activeSocket as unknown as WebSocket,
      JSON.stringify({
        type: 'ACTION',
        action: { type: 'PLAY_CARD', handInstanceId: playable!.instanceId, slotIndex: 2 },
      })
    );
    expect(activeSocket.sent.some((m) => m.type === 'ERROR')).toBe(false);
    const postPlaySync = activeSocket.sent.find((m) => m.type === 'STATE_SYNC');
    expect(postPlaySync?.type).toBe('STATE_SYNC');
    if (postPlaySync?.type === 'STATE_SYNC') {
      expect(postPlaySync.state.players.player.board[2].card?.card.id).toBe(playable!.card.id);
    }

    // Simulate turn timer reaching 0:00 -> TIMEOUT_CHECK forces turn swap and broadcasts STATE_SYNC to both seats
    const roomsWithDeadline = (
      manager as unknown as { rooms: Map<string, { turnDeadlineMs: number }> }
    ).rooms;
    const activeRoom = roomsWithDeadline.get(created.roomCode)!;
    const prevActive = rematchSync1.state.activePlayer;
    activeRoom.turnDeadlineMs = Date.now() - 1000;

    s1.sent = [];
    s2.sent = [];
    manager.handleMessage(s1 as unknown as WebSocket, JSON.stringify({ type: 'TIMEOUT_CHECK' }));
    const timeoutSync1 = s1.sent.find((m) => m.type === 'STATE_SYNC');
    const timeoutSync2 = s2.sent.find((m) => m.type === 'STATE_SYNC');
    expect(timeoutSync1?.type).toBe('STATE_SYNC');
    expect(timeoutSync2?.type).toBe('STATE_SYNC');
    if (timeoutSync1?.type === 'STATE_SYNC') {
      expect(timeoutSync1.state.activePlayer).not.toBe(prevActive);
      expect(timeoutSync1.turnDeadlineMs).toBeGreaterThan(Date.now() + 80_000);
    }
  });
});
