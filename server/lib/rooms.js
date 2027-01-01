// In-memory room store. Koi file yahan nahi aati, sirf pairing ki maloomat (code, tokens, socket ids).
import { randomInt, randomUUID } from 'node:crypto';

export const ROLE_HOST = 'host';   // sender
export const ROLE_GUEST = 'guest'; // receiver

const ROLES = [ROLE_HOST, ROLE_GUEST];
const OTHER = { [ROLE_HOST]: ROLE_GUEST, [ROLE_GUEST]: ROLE_HOST };

export function createRoomStore({ idleMs = 15 * 60 * 1000, maxCreatePerMinute = 10 } = {}) {
  const rooms = new Map();
  const createHits = new Map();

  const size = () => rooms.size;

  function allocateCode() {
    for (let attempt = 0; attempt < 100; attempt++) {
      const code = String(randomInt(100000, 1000000)); // 6 digits: 100000-999999
      if (!rooms.has(code)) return code;
    }
    return null;
  }

  function isRateLimited(socketId) {
    const now = Date.now();
    const hits = (createHits.get(socketId) || []).filter((t) => now - t < 60_000);
    const limited = hits.length >= maxCreatePerMinute;
    if (!limited) hits.push(now);
    createHits.set(socketId, hits);
    return limited;
  }

  function createRoom(socketId) {
    if (isRateLimited(socketId)) return { error: 'rate_limited' };
    const code = allocateCode();
    if (!code) return { error: 'busy' };
    const token = randomUUID();
    rooms.set(code, {
      code,
      lastActivity: Date.now(),
      slots: {
        [ROLE_HOST]: { token, socketId, connected: true },
        [ROLE_GUEST]: null,
      },
    });
    return { room: rooms.get(code), token };
  }

  // Guest naya join karta hai (token nahi) ya kisi slot par reconnect karta hai (token ke saath).
  function joinRoom(code, socketId, token) {
    const room = rooms.get(code);
    if (!room) return { error: 'not_found' };

    if (token) {
      const role = ROLES.find((r) => room.slots[r] && room.slots[r].token === token);
      if (!role) return { error: 'invalid_token' };
      Object.assign(room.slots[role], { socketId, connected: true });
      room.lastActivity = Date.now();
      return { room, role, token };
    }

    if (room.slots[ROLE_GUEST]) return { error: 'room_full' };
    const guestToken = randomUUID();
    room.slots[ROLE_GUEST] = { token: guestToken, socketId, connected: true };
    room.lastActivity = Date.now();
    return { room, role: ROLE_GUEST, token: guestToken };
  }

  function roleOf(code, socketId) {
    const room = rooms.get(code);
    if (!room) return null;
    return ROLES.find((r) => room.slots[r] && room.slots[r].socketId === socketId) || null;
  }

  function peerSocketOf(code, role) {
    const room = rooms.get(code);
    const peer = room && OTHER[role] && room.slots[OTHER[role]];
    return peer && peer.connected && peer.socketId ? peer.socketId : null;
  }

  function touch(code) {
    const room = rooms.get(code);
    if (room) room.lastActivity = Date.now();
  }

  // Socket disconnect: slot ko disconnected mark karo, taake reconnect token se wapas aa sake.
  function detach(socketId) {
    const affected = [];
    for (const room of rooms.values()) {
      for (const role of ROLES) {
        const slot = room.slots[role];
        if (slot && slot.socketId === socketId) {
          slot.connected = false;
          slot.socketId = null;
          room.lastActivity = Date.now();
          affected.push({ room, role });
        }
      }
    }
    return affected;
  }

  function closeRoom(code) {
    const room = rooms.get(code);
    if (room) rooms.delete(code);
    return room || null;
  }

  // Idle rooms ko expire karo. Map se delete karna iteration ke dauran safe hai.
  function sweep(now = Date.now()) {
    const expired = [];
    for (const [code, room] of rooms) {
      if (now - room.lastActivity > idleMs) {
        rooms.delete(code);
        expired.push(room);
      }
    }
    return expired;
  }

  return { size, createRoom, joinRoom, roleOf, peerSocketOf, touch, detach, closeRoom, sweep };
}
