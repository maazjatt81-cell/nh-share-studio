// NH Share Studio - signaling server
// Kaam: room banana, 6-digit code dena, SDP offer/answer aur ICE candidates relay karna.
// Files yahan se kabhi nahi guzarti (woh direct device-to-device WebRTC DataChannel par jati hain).
import 'dotenv/config';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { Server } from 'socket.io';
import { createRoomStore, ROLE_HOST, ROLE_GUEST } from './lib/rooms.js';
import { buildIceServers } from './lib/ice.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const ROOM_IDLE_MS = (Number(process.env.ROOM_IDLE_MINUTES) || 15) * 60 * 1000;
const STATIC_DIR = path.resolve(here, process.env.STATIC_DIR || '../frontend/dist');
const corsOrigin =
  !process.env.CORS_ORIGIN || process.env.CORS_ORIGIN === '*'
    ? '*'
    : process.env.CORS_ORIGIN.split(',').map((value) => value.trim());

const store = createRoomStore({ idleMs: ROOM_IDLE_MS });

const app = express();
app.use(cors({ origin: corsOrigin }));

app.get('/health', (_req, res) => {
  res.json({ ok: true, app: 'nh-share-studio', rooms: store.size() });
});

app.get('/api/ice', (_req, res) => {
  res.json({ iceServers: buildIceServers() });
});

// LAN / hotspot mode: agar frontend/dist maujood hai to yeh server app bhi serve karega.
if (fs.existsSync(path.join(STATIC_DIR, 'index.html'))) {
  app.use(express.static(STATIC_DIR));
  app.get(/^\/(?!socket\.io|api\/|health).*/, (_req, res) => {
    res.sendFile(path.join(STATIC_DIR, 'index.html'));
  });
  console.log(`Frontend serve ho raha hai: ${STATIC_DIR}`);
}

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: corsOrigin },
  maxHttpBufferSize: 1e6, // signaling payloads chhote hote hain
});

const reply = (cb, payload) => {
  if (typeof cb === 'function') cb(payload);
};

function relay(socket, payload, event) {
  const { code, description, candidate, nid } = payload || {};
  const roomCode = String(code || '');
  const role = store.roleOf(roomCode, socket.id);
  if (!role) return;
  const target = store.peerSocketOf(roomCode, role);
  if (!target) return;
  store.touch(roomCode);
  const body = event === 'signal:description' ? { description, nid } : { candidate, nid };
  io.to(target).emit(event, body);
}

io.on('connection', (socket) => {
  socket.on('room:create', (_payload, cb) => {
    const result = store.createRoom(socket.id);
    if (result.error) return reply(cb, { ok: false, error: result.error });
    return reply(cb, {
      ok: true,
      code: result.room.code,
      role: ROLE_HOST,
      token: result.token,
      iceServers: buildIceServers(),
    });
  });

  socket.on('room:join', (payload, cb) => {
    const { code, token } = payload || {};
    const result = store.joinRoom(String(code || ''), socket.id, token);
    if (result.error) return reply(cb, { ok: false, error: result.error });

    const { room, role } = result;
    const peerSocket = store.peerSocketOf(room.code, role);
    // Doosre side ko batao ke peer (wapas) aa gaya hai. Token ke saath join = reconnect/refresh,
    // to sender ko naya offer banana hi hai, chahe purani connection abhi "open" dikhe.
    if (peerSocket) io.to(peerSocket).emit('peer:joined', { role, reconnected: Boolean(token) });

    return reply(cb, {
      ok: true,
      code: room.code,
      role,
      token: result.token,
      peerConnected: Boolean(peerSocket),
      iceServers: buildIceServers(),
    });
  });

  socket.on('signal:description', (payload) => relay(socket, payload, 'signal:description'));
  socket.on('signal:candidate', (payload) => relay(socket, payload, 'signal:candidate'));

  // Transfer chal raha ho to client heartbeat bhejta hai, taake room idle hokar expire na ho.
  socket.on('room:heartbeat', (payload) => {
    const roomCode = String((payload && payload.code) || '');
    if (store.roleOf(roomCode, socket.id)) store.touch(roomCode);
  });

  // Transfer khatam hone par room turant band.
  socket.on('room:close', (payload, cb) => {
    const roomCode = String((payload && payload.code) || '');
    const role = store.roleOf(roomCode, socket.id);
    if (!role) return reply(cb, { ok: false, error: 'not_member' });
    const room = store.closeRoom(roomCode);
    for (const slotRole of [ROLE_HOST, ROLE_GUEST]) {
      const slot = room.slots[slotRole];
      if (slot && slot.connected && slot.socketId && slot.socketId !== socket.id) {
        io.to(slot.socketId).emit('room:closed', { code: roomCode });
      }
    }
    return reply(cb, { ok: true });
  });

  socket.on('disconnect', () => {
    for (const { room, role } of store.detach(socket.id)) {
      const otherRole = role === ROLE_HOST ? ROLE_GUEST : ROLE_HOST;
      const slot = room.slots[otherRole];
      if (slot && slot.connected && slot.socketId) {
        io.to(slot.socketId).emit('peer:left', { role });
      }
    }
  });
});

// Idle rooms ko har 30 second mein check karo.
setInterval(() => {
  for (const room of store.sweep()) {
    for (const slot of Object.values(room.slots)) {
      if (slot && slot.connected && slot.socketId) {
        io.to(slot.socketId).emit('room:expired', { code: room.code });
      }
    }
  }
}, 30_000).unref();

server.listen(PORT, () => {
  console.log(`NH Share Studio signaling server chal raha hai: port ${PORT}`);
});
