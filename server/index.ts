import http from 'node:http';
import { WebSocketServer } from 'ws';
import { PvpRoomManager } from './roomManager';

const PORT = Number(process.env.PORT ?? 8787);
const manager = new PvpRoomManager();

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(JSON.stringify({ ok: true, rooms: manager.getActiveRoomCount() }));
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('Elemental Arena PvP WebSocket Server');
});

const wss = new WebSocketServer({ server });

wss.on('connection', (ws) => {
  ws.on('message', (data) => {
    manager.handleMessage(ws, data.toString());
  });
  ws.on('close', () => {
    manager.handleDisconnect(ws);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  process.stdout.write(`Elemental Arena PvP WS Server listening on 0.0.0.0:${PORT}\n`);
});
