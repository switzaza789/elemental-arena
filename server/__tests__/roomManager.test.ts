import { describe, expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import type { ServerPvpMessage } from '../../shared/protocol/pvp';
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
});
