import type { GameAction } from '../../shared/engine';
import type { ClientPvpMessage, ServerPvpMessage } from '../../shared/protocol/pvp';
import type { HeroId } from '../types/game';

export type PvpListener = (msg: ServerPvpMessage) => void;

const SESSION_STORAGE_KEY = 'elemental_arena_pvp_session';

export interface SavedPvpSession {
  roomCode: string;
  sessionToken: string;
}

export function getSavedPvpSession(): SavedPvpSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedPvpSession>;
    if (typeof parsed.roomCode === 'string' && typeof parsed.sessionToken === 'string') {
      return { roomCode: parsed.roomCode, sessionToken: parsed.sessionToken };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function clearSavedPvpSession(): void {
  try {
    sessionStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function getDefaultPvpUrl(): string {
  const envUrl = import.meta.env.VITE_PVP_WS_URL as string | undefined;
  if (envUrl && envUrl.trim().length > 0) return envUrl.trim();
  const proto =
    typeof window !== 'undefined' && window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const host = typeof window !== 'undefined' ? window.location.hostname : 'localhost';
  return `${proto}//${host}:8787`;
}

export class PvpClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<PvpListener>();
  private url: string;
  private roomCode: string | null = null;
  private sessionToken: string | null = null;
  private closedManually = false;

  constructor(url: string = getDefaultPvpUrl()) {
    this.url = url;
  }

  subscribe(listener: PvpListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(msg: ServerPvpMessage): void {
    for (const l of this.listeners) {
      l(msg);
    }
  }

  private connect(): Promise<WebSocket> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return Promise.resolve(this.ws);
    }
    return new Promise((resolve, reject) => {
      this.closedManually = false;
      const ws = new WebSocket(this.url);
      this.ws = ws;

      ws.onopen = () => resolve(ws);
      ws.onerror = () => reject(new Error('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ PvP ได้'));
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as ServerPvpMessage;
          if (msg.type === 'ROOM_CREATED' || msg.type === 'ROOM_JOINED') {
            this.roomCode = msg.roomCode;
            this.sessionToken = msg.sessionToken;
            try {
              sessionStorage.setItem(
                SESSION_STORAGE_KEY,
                JSON.stringify({ roomCode: msg.roomCode, sessionToken: msg.sessionToken })
              );
            } catch {
              // ignore storage errors
            }
          }
          this.emit(msg);
        } catch {
          // ignore malformed frames
        }
      };
      ws.onclose = () => {
        if (!this.closedManually && this.roomCode && this.sessionToken) {
          // Auto-attempt reconnect inside 30s grace window
          const code = this.roomCode;
          const token = this.sessionToken;
          window.setTimeout(() => {
            if (!this.closedManually) {
              void this.reconnect(code, token).catch(() => undefined);
            }
          }, 1500);
        }
      };
    });
  }

  private async send(msg: ClientPvpMessage): Promise<void> {
    const ws = await this.connect();
    ws.send(JSON.stringify(msg));
  }

  async createRoom(heroId: HeroId): Promise<void> {
    await this.send({ type: 'CREATE_ROOM', heroId });
  }

  async joinRoom(roomCode: string, heroId: HeroId): Promise<void> {
    await this.send({ type: 'JOIN_ROOM', roomCode, heroId });
  }

  async reconnect(roomCode: string, sessionToken: string): Promise<void> {
    this.roomCode = roomCode;
    this.sessionToken = sessionToken;
    await this.send({ type: 'RECONNECT', roomCode, sessionToken });
  }

  sendAction(action: GameAction): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'ACTION', action }));
    }
  }

  close(): void {
    this.closedManually = true;
    this.roomCode = null;
    this.sessionToken = null;
    try {
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
    } catch {
      // ignore
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
