import type { GameAction } from '../../shared/engine';
import type { ClientPvpMessage, ServerPvpMessage } from '../../shared/protocol/pvp';
import type { HeroId } from '../types/game';

export type PvpListener = (msg: ServerPvpMessage) => void;
export type PvpConnectionStatus = 'connecting' | 'waking' | 'connected' | 'reconnecting';
export type PvpStatusListener = (status: PvpConnectionStatus) => void;

const SESSION_STORAGE_KEY = 'elemental_arena_pvp_session';
const WAKE_HINT_DELAY_MS = 3_000;
const CONNECT_TIMEOUT_MS = 65_000;
const RETRY_DELAY_MS = 2_500;
const ATTEMPT_TIMEOUT_MS = 12_000;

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

function toHealthUrl(wsUrl: string): string {
  return (
    wsUrl.replace(/^wss:/i, 'https:').replace(/^ws:/i, 'http:').replace(/\/+$/, '') + '/health'
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export class PvpClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<PvpListener>();
  private statusListener: PvpStatusListener | null = null;
  private url: string;
  private roomCode: string | null = null;
  private sessionToken: string | null = null;
  private closedManually = false;

  constructor(url: string = getDefaultPvpUrl()) {
    this.url = url;
  }

  setStatusListener(listener: PvpStatusListener | null): void {
    this.statusListener = listener;
  }

  isConnected(): boolean {
    return Boolean(this.ws && this.ws.readyState === WebSocket.OPEN);
  }

  getSession(): SavedPvpSession | null {
    if (this.roomCode && this.sessionToken) {
      return { roomCode: this.roomCode, sessionToken: this.sessionToken };
    }
    return null;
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

  private openSocketOnce(attemptTimeoutMs: number): Promise<WebSocket> {
    return new Promise((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(this.url);
      this.ws = ws;

      const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          ws.close();
        } catch {
          // ignore
        }
        reject(new Error('attempt_timeout'));
      }, attemptTimeoutMs);

      ws.onopen = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(ws);
      };

      ws.onerror = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        reject(new Error('attempt_error'));
      };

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
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          reject(new Error('attempt_closed'));
          return;
        }
        if (!this.closedManually && this.roomCode && this.sessionToken) {
          const code = this.roomCode;
          const token = this.sessionToken;
          this.statusListener?.('reconnecting');
          window.setTimeout(() => {
            if (!this.closedManually) {
              void this.reconnect(code, token).catch(() => undefined);
            }
          }, 1500);
        }
      };
    });
  }

  /**
   * Connects to the PvP WebSocket server with 65s cold-start tolerance (Render free tier).
   * Emits `'waking'` after 3s and pings GET /health + auto-retries until the server wakes up.
   */
  private async connect(): Promise<WebSocket> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return this.ws;
    }

    this.closedManually = false;
    this.statusListener?.('connecting');
    const healthUrl = toHealthUrl(this.url);
    const deadline = Date.now() + CONNECT_TIMEOUT_MS;

    const wakeTimer = window.setTimeout(() => {
      if (!this.closedManually) {
        this.statusListener?.('waking');
      }
    }, WAKE_HINT_DELAY_MS);

    try {
      while (!this.closedManually && Date.now() < deadline) {
        const remaining = deadline - Date.now();
        try {
          const ws = await this.openSocketOnce(Math.min(ATTEMPT_TIMEOUT_MS, remaining));
          this.statusListener?.('connected');
          return ws;
        } catch {
          if (this.closedManually || Date.now() >= deadline) break;
          // Trigger HTTP /health wake ping for sleeping Render instances, then retry
          void fetch(healthUrl, { method: 'GET' }).catch(() => undefined);
          await sleep(Math.min(RETRY_DELAY_MS, Math.max(0, deadline - Date.now())));
        }
      }
    } finally {
      window.clearTimeout(wakeTimer);
    }

    throw new Error('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ PvP ได้ (หมดเวลารอ 60 วิ)');
  }

  private async send(msg: ClientPvpMessage): Promise<void> {
    const ws = await this.connect();
    ws.send(JSON.stringify(msg));
  }

  async createRoom(heroId: HeroId, deckCardIds?: string[]): Promise<void> {
    await this.send({ type: 'CREATE_ROOM', heroId, deckCardIds });
  }

  async joinRoom(roomCode: string, heroId: HeroId, deckCardIds?: string[]): Promise<void> {
    await this.send({ type: 'JOIN_ROOM', roomCode, heroId, deckCardIds });
  }

  requestRematch(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'REQUEST_REMATCH' }));
    }
  }

  sendTimeoutCheck(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'TIMEOUT_CHECK' }));
    }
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
    clearSavedPvpSession();
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
