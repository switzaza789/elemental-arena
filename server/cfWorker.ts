import { PvpRoomManager, type PvpSocket } from './roomManager';

interface CfWebSocket extends PvpSocket {
  accept(): void;
  addEventListener(type: 'message', listener: (event: { data: string | ArrayBuffer }) => void): void;
  addEventListener(type: 'close' | 'error', listener: () => void): void;
}

interface CfWebSocketPair {
  0: CfWebSocket;
  1: CfWebSocket;
}

declare const WebSocketPair: {
  new (): CfWebSocketPair;
};

interface CfResponseInit extends ResponseInit {
  webSocket?: CfWebSocket;
}

interface CfDurableObjectStub {
  fetch(request: Request): Promise<Response>;
}

interface CfDurableObjectNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): CfDurableObjectStub;
}

export interface Env {
  ARENA_SERVER: CfDurableObjectNamespace;
}

export class ArenaServerDO {
  private readonly manager = new PvpRoomManager();

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/health') {
      return new Response(
        JSON.stringify({ ok: true, rooms: this.manager.getActiveRoomCount() }),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*',
          },
        }
      );
    }

    const upgradeHeader = request.headers.get('Upgrade');
    if (upgradeHeader && upgradeHeader.toLowerCase() === 'websocket') {
      const pair = new WebSocketPair();
      const client = pair[0];
      const server = pair[1];

      // Use server.accept() (non-hibernation) so PvpRoomManager's 45s turn timer
      // and 30s reconnect grace timer remain active in-memory.
      server.accept();

      server.addEventListener('message', (event) => {
        const raw =
          typeof event.data === 'string'
            ? event.data
            : new TextDecoder().decode(event.data);
        this.manager.handleMessage(server, raw);
      });

      server.addEventListener('close', () => {
        this.manager.handleDisconnect(server);
      });

      server.addEventListener('error', () => {
        this.manager.handleDisconnect(server);
      });

      return new Response(null, {
        status: 101,
        webSocket: client,
      } as CfResponseInit);
    }

    return new Response('Elemental Arena PvP WebSocket Server', {
      status: 200,
      headers: {
        'Content-Type': 'text/plain',
        'Access-Control-Allow-Origin': '*',
      },
    });
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const id = env.ARENA_SERVER.idFromName('global-lobby');
    const stub = env.ARENA_SERVER.get(id);
    return stub.fetch(request);
  },
};
