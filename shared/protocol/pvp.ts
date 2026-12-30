import type { EngineEvent, GameAction } from '../engine';
import type { GameState, HeroId, PlayerId } from '../types/game';

export const PVP_TURN_TIMEOUT_MS = 90_000;
export const PVP_RECONNECT_GRACE_MS = 30_000;

export type ClientPvpMessage =
  | { type: 'CREATE_ROOM'; heroId: HeroId; deckCardIds?: string[] }
  | { type: 'JOIN_ROOM'; roomCode: string; heroId: HeroId; deckCardIds?: string[] }
  | { type: 'RECONNECT'; roomCode: string; sessionToken: string }
  | { type: 'ACTION'; action: GameAction }
  | { type: 'REQUEST_REMATCH' }
  | { type: 'TIMEOUT_CHECK' }
  | { type: 'PING' };

export type ServerPvpMessage =
  | { type: 'ROOM_CREATED'; roomCode: string; seat: PlayerId; sessionToken: string }
  | { type: 'ROOM_JOINED'; roomCode: string; seat: PlayerId; sessionToken: string }
  | {
      type: 'STATE_SYNC';
      roomCode: string;
      seat: PlayerId;
      state: GameState;
      events: EngineEvent[];
      turnDeadlineMs: number;
      opponentConnected: boolean;
      opponentHandCount: number;
    }
  | {
      type: 'REMATCH_STATUS';
      selfReady: boolean;
      opponentReady: boolean;
    }
  | {
      type: 'OPPONENT_STATUS';
      connected: boolean;
      reconnectDeadlineMs?: number;
    }
  | { type: 'ERROR'; message: string }
  | { type: 'PONG' };
