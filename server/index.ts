import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import type { C2SMessage } from '../shared/protocol.js';
import { GameRoom } from './room.js';

const PORT = Number(process.env.PORT || 3000);
const DIST_DIR = resolve(process.env.VALENCE_DIST_DIR || resolve(process.cwd(), 'dist'));

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
};

const rooms = new Map<string, GameRoom>();
const clientRoom = new WeakMap<WebSocket, { room: GameRoom; playerId: string }>();

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function makeRoomCode(): string {
  for (let i = 0; i < 40; i++) {
    let code = '';
    for (let j = 0; j < 5; j++) code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    if (!rooms.has(code)) return code;
  }
  return Math.random().toString(36).slice(2, 7).toUpperCase();
}

function removeEmptyRoom(code: string) {
  const room = rooms.get(code);
  if (room) {
    room.destroy();
    rooms.delete(code);
    console.log(`[rooms] Closed empty room ${code} (active: ${rooms.size})`);
  }
}

const server = createServer((req, res) => {
  const rawUrl = (req.url || '/').split('?')[0];
  if (rawUrl === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', rooms: rooms.size }));
    return;
  }

  if (existsSync(DIST_DIR)) {
    const safePath = rawUrl === '/' ? '/index.html' : rawUrl.replace(/\.\./g, '');
    let filePath = join(DIST_DIR, safePath);
    if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
      filePath = join(DIST_DIR, 'index.html');
    }
    if (existsSync(filePath)) {
      const ext = extname(filePath);
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      res.end(readFileSync(filePath));
      return;
    }
  }

  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('VALENCE Server running. Connect via /ws');
});

const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
  ws.on('message', (raw) => {
    let msg: C2SMessage;
    try { msg = JSON.parse(raw.toString()) as C2SMessage; } catch { return; }

    if (msg.type === 'create_room') {
      const prev = clientRoom.get(ws);
      if (prev) prev.room.removePlayer(prev.playerId);

      const code = makeRoomCode();
      const room = new GameRoom(code, msg.name, ws, msg.mode ?? 'unrated', msg.agent ?? 'zephyr', removeEmptyRoom);
      rooms.set(code, room);
      clientRoom.set(ws, { room, playerId: room.hostId });
      console.log(`[rooms] Created ${room.settings.mode} room ${code} by ${msg.name}`);

      if (msg.instantStart) {
        room.startMatch();
      }
      return;
    }

    if (msg.type === 'join_room') {
      const prev = clientRoom.get(ws);
      if (prev) prev.room.removePlayer(prev.playerId);

      const code = (msg.code || '').trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) {
        ws.send(JSON.stringify({ type: 'room_error', message: `Room "${code}" not found.` }));
        return;
      }
      const pid = room.addPlayer(msg.name, ws, msg.agent ?? 'zephyr');
      if (!pid) {
        ws.send(JSON.stringify({ type: 'room_error', message: `Room "${code}" is full.` }));
        return;
      }
      clientRoom.set(ws, { room, playerId: pid });
      return;
    }

    if (msg.type === 'leave_room') {
      const cur = clientRoom.get(ws);
      if (cur) { cur.room.removePlayer(cur.playerId); clientRoom.delete(ws); }
      return;
    }

    const cur = clientRoom.get(ws);
    if (!cur) return;
    cur.room.handleMessage(cur.playerId, msg);
  });

  ws.on('close', () => {
    const cur = clientRoom.get(ws);
    if (cur) { cur.room.removePlayer(cur.playerId); clientRoom.delete(ws); }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[valence] v2 Server listening on http://localhost:${PORT} (ws: /ws)`);
});
