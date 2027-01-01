// Smoke test: server ko chala kar room create/join, SDP relay, reconnect aur close check karta hai.
// Run: npm test
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = 3999;
const BASE = `http://localhost:${PORT}`;

const child = spawn(process.execPath, ['index.js'], {
  cwd: path.resolve(here, '..'),
  env: { ...process.env, PORT: String(PORT), STATIC_DIR: './__missing__' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
child.stderr.on('data', (chunk) => process.stderr.write(chunk));

async function waitReady() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`${BASE}/health`);
      if (res.ok) return;
    } catch {
      /* server abhi start ho raha hai */
    }
    await delay(100);
  }
  throw new Error('Server start nahi hua');
}

const ask = (socket, event, payload) =>
  new Promise((resolve) => socket.emit(event, payload, resolve));

async function connect() {
  const socket = io(BASE, { transports: ['websocket'], forceNew: true });
  await once(socket, 'connect');
  return socket;
}

let failed = false;
const sockets = [];

try {
  await waitReady();

  const ice = await (await fetch(`${BASE}/api/ice`)).json();
  assert.ok(Array.isArray(ice.iceServers) && ice.iceServers.length >= 1, 'STUN config hona chahiye');

  const host = await connect();
  const guest = await connect();
  sockets.push(host, guest);

  const created = await ask(host, 'room:create', {});
  assert.equal(created.ok, true);
  assert.match(created.code, /^\d{6}$/);
  assert.equal(created.role, 'host');

  const hostJoinedEvent = once(host, 'peer:joined');
  const joined = await ask(guest, 'room:join', { code: created.code });
  assert.equal(joined.ok, true);
  assert.equal(joined.role, 'guest');
  assert.equal(joined.peerConnected, true);
  const [peerEvent] = await hostJoinedEvent;
  assert.equal(peerEvent.role, 'guest');

  // SDP offer host se guest tak relay hona chahiye
  const gotOffer = once(guest, 'signal:description');
  host.emit('signal:description', {
    code: created.code,
    nid: 42,
    description: { type: 'offer', sdp: 'v=0-test' },
  });
  const [offer] = await gotOffer;
  assert.equal(offer.nid, 42);
  assert.equal(offer.description.type, 'offer');

  // ICE candidate guest se host tak
  const gotCandidate = once(host, 'signal:candidate');
  guest.emit('signal:candidate', { code: created.code, nid: 42, candidate: { candidate: 'x' } });
  const [cand] = await gotCandidate;
  assert.equal(cand.nid, 42);

  // Galat code
  const bad = await ask(guest, 'room:join', { code: '000001' });
  assert.equal(bad.ok, false);
  assert.equal(bad.error, 'not_found');

  // Guest disconnect -> host ko peer:left, phir token se reconnect
  const peerLeft = once(host, 'peer:left');
  guest.disconnect();
  await peerLeft;

  const guest2 = await connect();
  sockets.push(guest2);
  const rejoin = await ask(guest2, 'room:join', { code: created.code, token: joined.token });
  assert.equal(rejoin.ok, true);
  assert.equal(rejoin.peerConnected, true);

  // Transfer khatam -> room close, doosre member ko room:closed
  const closed = once(guest2, 'room:closed');
  const closeAck = await ask(host, 'room:close', { code: created.code });
  assert.equal(closeAck.ok, true);
  await closed;

  const afterClose = await ask(guest2, 'room:join', { code: created.code });
  assert.equal(afterClose.error, 'not_found');

  console.log('✔ Smoke test pass: create, join, relay, reconnect, close sab theek hain.');
} catch (err) {
  failed = true;
  console.error('✖ Smoke test fail:', err);
} finally {
  for (const s of sockets) s.close();
  child.kill('SIGTERM');
  process.exit(failed ? 1 : 0);
}
