// Transfer engine: WebRTC DataChannel par file streaming.
//
// Flow:
//  1. Sender room banata hai (server 6-digit code deta hai).
//  2. Receiver code/link se join karta hai. Sender offer banata hai, server relay karta hai.
//  3. DataChannel khulne par sender "manifest" bhejta hai (file list).
//  4. Receiver "accept" karta hai. Sender chunks (64KB-256KB) stream karta hai.
//     Har chunk ke saath SHA-256 hash jata hai; receiver verify karta hai, mismatch par nack.
//  5. Har file ke chunk hashes se root hash banta hai; receiver ka file-ok aane par transfer complete.
//  6. Connection toote to dono side dobara judti hain; receiver ke "accept" mein batata hai
//     ke kaunsa chunk tak mil chuka hai, aur sender wahin se resume karta hai.
import { openSocket, request } from './signaling.js';
import { sha256Hex, rootHash } from './hash.js';
import { buildReceipt } from './receipt.js';
import {
  CHUNK_SIZE,
  BUFFER_HIGH,
  BUFFER_LOW,
  MAX_CHUNK_RETRIES,
  HEARTBEAT_MS,
  DISCONNECT_GRACE_MS,
  RECONNECT_WINDOW_MS,
  FALLBACK_ICE_SERVERS,
} from '../config.js';

export const TERMINAL = new Set(['done', 'cancelled', 'error', 'declined', 'expired']);

const CHANNEL_LABEL = 'nh-share-studio';
const EMIT_MS = 200;

function makeId() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

// Near mode mein STUN nahi (sirf LAN ke host candidates). Far mode mein server ki ICE config.
function pickIce(mode, serverIce) {
  if (mode === 'near') return [];
  return Array.isArray(serverIce) && serverIce.length ? serverIce : FALLBACK_ICE_SERVERS;
}

// Speed calculate karne ke liye sliding window.
function createMeter() {
  let samples = [];
  let total = 0;
  return {
    add(bytes) {
      total += bytes;
      const now = performance.now();
      const last = samples[samples.length - 1];
      if (!last || now - last.t >= 100) samples.push({ t: now, b: total });
      while (samples.length > 2 && now - samples[0].t > 4000) samples.shift();
    },
    speed() {
      if (samples.length < 2) return 0;
      const first = samples[0];
      const last = samples[samples.length - 1];
      if (performance.now() - last.t > 2000) return 0;
      const seconds = (last.t - first.t) / 1000;
      return seconds > 0 ? (last.b - first.b) / seconds : 0;
    },
  };
}

// UI updates ko throttle karta hai (max ~5 per second). close() ke baad koi update nahi jata.
function throttledEmitter(onUpdate, snapshot) {
  let timer = null;
  let last = 0;
  let dead = false;
  const flush = () => {
    timer = null;
    if (dead) return;
    last = Date.now();
    onUpdate(snapshot());
  };
  return {
    now() {
      if (dead) return;
      clearTimeout(timer);
      timer = null;
      flush();
    },
    soon() {
      if (dead || timer) return;
      timer = setTimeout(flush, Math.max(0, EMIT_MS - (Date.now() - last)));
    },
    close() {
      dead = true;
      clearTimeout(timer);
      timer = null;
    },
  };
}

const flushAll = (list) => list.splice(0).forEach((resolve) => resolve());

// ---------------------------------------------------------------------------
// SENDER
// ---------------------------------------------------------------------------
export function createSender({ url, files, mode = 'far', onUpdate, onDone }) {
  const sessionId = makeId();
  const chunkSize = CHUNK_SIZE;
  const totalBytes = files.reduce((sum, f) => sum + f.size, 0);

  const fileStates = files.map((f, id) => ({
    id,
    name: f.name,
    relPath: f.relPath,
    type: f.type,
    blob: f.blob,
    size: f.size,
    originalSize: f.originalSize,
    compressed: f.compressed,
    chunks: Math.ceil(f.size / chunkSize),
    next: 0, // agla chunk index jo bhejna hai
    hashes: [],
    version: 0, // nack ya resume par badhta hai, taake loop stale position par na likhe
    ok: false, // receiver ne file verify kar li
    root: '',
  }));

  const meter = createMeter();
  const state = {
    status: 'idle',
    code: '',
    error: null,
    paused: false,
    destroyed: false,
    finishing: false,
    startedAt: 0,
    finishedAt: 0,
    rootHash: '',
  };

  const emitter = throttledEmitter(onUpdate, snapshot);

  let socket = null;
  let iceServers = [];
  let token = '';
  let pc = null;
  let dc = null;
  let nid = 0;
  let pendingCandidates = [];
  let streaming = false;
  let loopId = 0;
  let heartbeat = null;
  let giveUp = null;
  let graceTimer = null;
  let pauseWaiters = [];
  let bufferWaiters = [];

  function snapshot() {
    const doneBytes = fileStates.reduce((sum, f) => sum + Math.min(f.next * chunkSize, f.size), 0);
    const speed = state.status === 'transferring' ? meter.speed() : 0;
    return {
      role: 'sender',
      status: state.status,
      code: state.code,
      error: state.error,
      paused: state.paused,
      totalBytes,
      doneBytes,
      speed,
      eta: speed > 0 ? (totalBytes - doneBytes) / speed : null,
      files: fileStates.map((f) => ({
        id: f.id,
        name: f.name,
        relPath: f.relPath,
        size: f.size,
        done: f.ok,
      })),
      rootHash: state.rootHash,
      mode,
      startedAt: state.startedAt,
      finishedAt: state.finishedAt,
    };
  }

  const terminal = () => TERMINAL.has(state.status);
  const linkUp = () => Boolean(dc && dc.readyState === 'open');

  function setStatus(status, error = null) {
    state.status = status;
    state.error = error;
    emitter.now();
  }

  function sendJSON(obj) {
    if (!linkUp()) return false;
    try {
      dc.send(JSON.stringify(obj));
      return true;
    } catch {
      return false;
    }
  }

  function waitUnpaused() {
    return state.paused ? new Promise((resolve) => pauseWaiters.push(resolve)) : Promise.resolve();
  }

  function waitBuffer() {
    if (dc && dc.bufferedAmount >= BUFFER_HIGH) {
      return new Promise((resolve) => bufferWaiters.push(resolve));
    }
    return Promise.resolve();
  }

  function closeRoomRemote() {
    if (socket && state.code) request(socket, 'room:close', { code: state.code }).catch(() => {});
  }

  function closePeer() {
    clearTimeout(graceTimer);
    const old = pc;
    pc = null;
    dc = null;
    pendingCandidates = [];
    streaming = false;
    loopId += 1;
    flushAll(bufferWaiters);
    flushAll(pauseWaiters);
    try {
      old?.close();
    } catch {
      /* already closed */
    }
  }

  function endWith(status, error = null) {
    if (terminal()) return;
    clearTimeout(giveUp);
    closePeer();
    setStatus(status, error);
    closeRoomRemote();
  }

  function onLinkLost() {
    if (state.destroyed || terminal()) return;
    closePeer();
    setStatus('reconnecting');
    clearTimeout(giveUp);
    giveUp = setTimeout(() => {
      if (!linkUp() && !terminal()) endWith('error', 'err_peer_gone');
    }, RECONNECT_WINDOW_MS);
    rejoin();
  }

  // Host apna token se room mein wapas join karta hai. Agar peer maujood ho aur link down ho,
  // to naya offer banata hai.
  async function rejoin() {
    if (!socket || !state.code) return;
    const res = await request(socket, 'room:join', { code: state.code, token }).catch(() => null);
    if (!res || state.destroyed || terminal()) return;
    if (!res.ok) {
      endWith('expired', 'err_expired');
      return;
    }
    if (res.peerConnected && !linkUp()) startOffer();
  }

  function startHeartbeat() {
    heartbeat = setInterval(() => {
      if (socket && socket.connected && state.code) {
        socket.emit('room:heartbeat', { code: state.code });
      }
    }, HEARTBEAT_MS);
  }

  function metaOf(f) {
    return {
      id: f.id,
      name: f.name,
      relPath: f.relPath,
      type: f.type,
      size: f.size,
      originalSize: f.originalSize,
      compressed: f.compressed,
      chunks: f.chunks,
    };
  }

  function wireChannel(channel) {
    dc = channel;
    channel.binaryType = 'arraybuffer';
    channel.bufferedAmountLowThreshold = BUFFER_LOW;

    channel.onopen = () => {
      if (dc !== channel) return;
      clearTimeout(giveUp);
      setStatus('awaiting');
      sendJSON({
        type: 'manifest',
        sessionId,
        chunkSize,
        totalBytes,
        files: fileStates.map(metaOf),
      });
    };

    channel.onmessage = (event) => {
      if (dc !== channel || typeof event.data !== 'string') return;
      handleControl(JSON.parse(event.data));
    };

    channel.onbufferedamountlow = () => flushAll(bufferWaiters);

    channel.onclose = () => {
      if (dc !== channel) return;
      dc = null;
      if (!terminal() && !state.destroyed) onLinkLost();
    };
  }

  function onPcState(peer) {
    if (peer !== pc || terminal()) return;
    clearTimeout(graceTimer);
    const s = peer.connectionState;
    if (s === 'failed') {
      onLinkLost();
    } else if (s === 'disconnected') {
      graceTimer = setTimeout(() => {
        if (peer === pc && peer.connectionState !== 'connected') onLinkLost();
      }, DISCONNECT_GRACE_MS);
    }
  }

  function startOffer() {
    if (state.destroyed || !socket) return;
    closePeer();
    const localNid = Date.now();
    nid = localNid;
    const peer = new RTCPeerConnection({ iceServers, bundlePolicy: 'max-bundle' });
    pc = peer;

    peer.onicecandidate = (event) => {
      if (event.candidate && peer === pc) {
        socket.emit('signal:candidate', {
          code: state.code,
          candidate: event.candidate.toJSON(),
          nid: localNid,
        });
      }
    };
    peer.onconnectionstatechange = () => onPcState(peer);

    wireChannel(peer.createDataChannel(CHANNEL_LABEL, { ordered: true }));
    setStatus('connecting');

    peer
      .createOffer()
      .then((offer) => peer.setLocalDescription(offer))
      .then(() => {
        if (peer !== pc) return;
        socket.emit('signal:description', {
          code: state.code,
          nid: localNid,
          description: { type: 'offer', sdp: peer.localDescription.sdp },
        });
      })
      .catch(() => {
        if (peer === pc) endWith('error', 'err_generic');
      });
  }

  async function onDescription({ description, nid: incomingNid }) {
    if (!pc || incomingNid !== nid || !description || description.type !== 'answer') return;
    if (pc.signalingState !== 'have-local-offer') return;
    await pc.setRemoteDescription({ type: 'answer', sdp: description.sdp });
    const queued = pendingCandidates;
    pendingCandidates = [];
    for (const candidate of queued) {
      await pc.addIceCandidate(candidate).catch(() => {});
    }
  }

  async function onCandidate({ candidate, nid: incomingNid }) {
    if (!pc || incomingNid !== nid || !candidate) return;
    if (!pc.remoteDescription) {
      pendingCandidates.push(candidate);
      return;
    }
    await pc.addIceCandidate(candidate).catch(() => {});
  }

  // Naya receiver join kare to offer banayein. Reconnect (token) par hamesha, warna sirf jab link down ho.
  function onPeerJoined(payload = {}) {
    if (state.destroyed || terminal()) return;
    if (!payload.reconnected && linkUp()) return;
    startOffer();
  }

  function onPeerLeft() {
    if (terminal() || linkUp()) return;
    if (state.status !== 'waiting') setStatus('reconnecting');
  }

  function handleControl(msg) {
    switch (msg.type) {
      case 'accept':
        onAccept(msg);
        break;
      case 'nack':
        onNack(msg);
        break;
      case 'file-ok':
        onFileOk(msg);
        break;
      case 'decline':
        endWith('declined');
        break;
      case 'control':
        onRemoteControl(msg.action);
        break;
      default:
        break;
    }
  }

  // Receiver ne accept kiya (ya reconnect ke baad dobara). next = har file ka agla chunk index.
  function onAccept(msg) {
    const next = msg.next || {};
    for (const f of fileStates) {
      f.next = Math.min(Math.max(Number(next[f.id]) || 0, 0), f.chunks);
      f.version += 1;
    }
    for (const f of fileStates) {
      if (f.next >= f.chunks) sendFileEnd(f);
    }
    startLoop();
  }

  function onNack({ fileId, index }) {
    const f = fileStates[fileId];
    if (!f) return;
    f.next = Math.min(Math.max(Number(index) || 0, 0), f.chunks);
    f.version += 1;
    startLoop();
  }

  function onFileOk({ fileId }) {
    const f = fileStates[fileId];
    if (!f) return;
    f.ok = true;
    emitter.now();
    if (fileStates.every((x) => x.ok)) finishSuccess();
  }

  function onRemoteControl(action) {
    if (action === 'pause') {
      state.paused = true;
      setStatus('paused');
    } else if (action === 'continue') {
      state.paused = false;
      flushAll(pauseWaiters);
      if (streaming) setStatus('transferring');
    } else if (action === 'cancel') {
      endWith('cancelled');
    }
  }

  function startLoop() {
    if (!linkUp() || terminal() || state.destroyed || streaming) return;
    const id = ++loopId;
    streaming = true;
    setStatus(state.paused ? 'paused' : 'transferring');
    runLoop(id);
  }

  async function runLoop(id) {
    try {
      while (streaming && id === loopId && !terminal() && !state.destroyed) {
        await waitUnpaused();
        if (!streaming || id !== loopId) return;

        const target = fileStates.find((f) => f.next < f.chunks);
        if (!target) {
          streaming = false;
          if (!fileStates.every((f) => f.ok)) setStatus('verifying');
          return;
        }

        const { version } = target;
        const index = target.next;
        await sendChunk(target, index);

        // Agar beech mein nack aaya to position rewind ho chuki hai; aage na badhayein.
        if (target.version === version && target.next === index) {
          target.next = index + 1;
          if (target.next === target.chunks) await sendFileEnd(target);
        }
      }
    } catch {
      if (id === loopId && streaming) {
        streaming = false;
        onLinkLost();
      }
    }
  }

  async function sendChunk(f, index) {
    const start = index * chunkSize;
    const end = Math.min(start + chunkSize, f.size);
    const buffer = await f.blob.slice(start, end).arrayBuffer();
    const hash = await sha256Hex(buffer);
    f.hashes[index] = hash;

    await waitBuffer();
    if (!linkUp()) throw new Error('err_link_lost');

    dc.send(JSON.stringify({ type: 'chunk', fileId: f.id, index, hash }));
    dc.send(buffer);
    meter.add(buffer.byteLength);
    emitter.soon();
  }

  async function sendFileEnd(f) {
    f.root = await rootHash(f.hashes.slice(0, f.chunks));
    sendJSON({ type: 'file-end', fileId: f.id, chunks: f.chunks, rootHash: f.root });
  }

  async function finishSuccess() {
    if (state.destroyed || state.finishing) return;
    state.finishing = true;
    streaming = false;
    loopId += 1;
    state.finishedAt = Date.now();
    state.rootHash = await rootHash(fileStates.map((f) => f.root));
    if (state.destroyed) return;
    clearTimeout(giveUp);
    setStatus('done');
    onDone?.(
      buildReceipt({
        role: 'sender',
        files: fileStates,
        totalBytes,
        startedAt: state.startedAt,
        finishedAt: state.finishedAt,
        rootHash: state.rootHash,
        mode,
      }),
    );
    closeRoomRemote();
  }

  // ---- Public API ----

  async function start() {
    state.startedAt = Date.now();
    socket = openSocket(url);

    socket.on('connect', () => {
      if (state.code && !linkUp()) rejoin();
    });
    socket.on('peer:joined', onPeerJoined);
    socket.on('peer:left', onPeerLeft);
    socket.on('signal:description', onDescription);
    socket.on('signal:candidate', onCandidate);
    socket.on('room:expired', () => {
      if (!linkUp() && !terminal()) endWith('expired', 'err_expired');
    });

    const res = await request(socket, 'room:create', {});
    if (!res || !res.ok) throw new Error(`err_${res?.error || 'generic'}`);

    state.code = res.code;
    token = res.token;
    iceServers = pickIce(mode, res.iceServers);
    startHeartbeat();
    setStatus('waiting');
    return res.code;
  }

  function pause() {
    if (state.paused || terminal() || !linkUp()) return;
    state.paused = true;
    sendJSON({ type: 'control', action: 'pause' });
    setStatus('paused');
  }

  function resume() {
    if (!state.paused) return;
    state.paused = false;
    sendJSON({ type: 'control', action: 'continue' });
    flushAll(pauseWaiters);
    if (streaming) setStatus('transferring');
    else startLoop();
  }

  function cancel() {
    if (terminal() || state.destroyed) return;
    sendJSON({ type: 'control', action: 'cancel' });
    endWith('cancelled');
  }

  function destroy() {
    if (state.destroyed) return;
    state.destroyed = true;
    clearInterval(heartbeat);
    clearTimeout(giveUp);
    clearTimeout(graceTimer);
    closePeer();
    emitter.close();
    if (state.code) closeRoomRemote();
    socket?.disconnect();
  }

  return { start, pause, resume, cancel, destroy };
}

// ---------------------------------------------------------------------------
// RECEIVER
// ---------------------------------------------------------------------------
export function createReceiver({ url, code, mode = 'far', onUpdate, onDone }) {
  const state = {
    status: 'idle',
    error: null,
    paused: false,
    destroyed: false,
    finishing: false,
    accepted: false,
    startedAt: 0,
    finishedAt: 0,
    rootHash: '',
  };

  const meter = createMeter();
  const emitter = throttledEmitter(onUpdate, snapshot);

  let manifest = null;
  let files = [];
  let socket = null;
  let joined = false;
  let token = '';
  let iceServers = [];
  let pc = null;
  let dc = null;
  let nid = 0;
  let pendingCandidates = [];
  let pendingHeader = null;
  let queue = Promise.resolve();
  let giveUp = null;
  let graceTimer = null;
  let heartbeat = null;

  function snapshot() {
    const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
    const doneBytes = files.reduce((sum, f) => sum + f.bytesIn, 0);
    const speed = state.status === 'transferring' ? meter.speed() : 0;
    return {
      role: 'receiver',
      status: state.status,
      code,
      error: state.error,
      paused: state.paused,
      totalBytes,
      doneBytes,
      speed,
      eta: speed > 0 ? (totalBytes - doneBytes) / speed : null,
      files: files.map((f) => ({
        id: f.id,
        name: f.name,
        relPath: f.relPath,
        size: f.size,
        originalSize: f.originalSize,
        compressed: f.compressed,
        done: f.done,
        received: f.done ? f.chunks : f.parts.length,
        url: f.url,
      })),
      rootHash: state.rootHash,
      mode,
      startedAt: state.startedAt,
      finishedAt: state.finishedAt,
    };
  }

  const terminal = () => TERMINAL.has(state.status);
  const linkUp = () => Boolean(dc && dc.readyState === 'open');

  function setStatus(status, error = null) {
    state.status = status;
    state.error = error;
    emitter.now();
  }

  function sendJSON(obj) {
    if (!linkUp()) return false;
    try {
      dc.send(JSON.stringify(obj));
      return true;
    } catch {
      return false;
    }
  }

  // Receiver ka token sessionStorage mein rehta hai: page refresh ke baad wahi slot wapas milta hai.
  const storageKey = `nhss-rcv-${code}`;
  function savedToken() {
    try {
      return sessionStorage.getItem(storageKey) || '';
    } catch {
      return '';
    }
  }
  function saveToken(value) {
    try {
      sessionStorage.setItem(storageKey, value);
    } catch {
      /* storage band ho to bhi transfer chalega */
    }
  }
  function forgetToken() {
    try {
      sessionStorage.removeItem(storageKey);
    } catch {
      /* ignore */
    }
  }

  function closeRoomRemote() {
    if (socket && code) request(socket, 'room:close', { code }).catch(() => {});
  }

  function closePeer() {
    clearTimeout(graceTimer);
    const old = pc;
    pc = null;
    dc = null;
    pendingCandidates = [];
    pendingHeader = null;
    try {
      old?.close();
    } catch {
      /* already closed */
    }
  }

  function endWith(status, error = null) {
    if (terminal()) return;
    clearTimeout(giveUp);
    closePeer();
    forgetToken();
    setStatus(status, error);
    closeRoomRemote();
  }

  function onLinkLost() {
    if (state.destroyed || terminal()) return;
    closePeer();
    setStatus('reconnecting');
    clearTimeout(giveUp);
    giveUp = setTimeout(() => {
      if (!linkUp() && !terminal()) endWith('error', 'err_peer_gone');
    }, RECONNECT_WINDOW_MS);
    rejoin();
  }

  // Receiver token se room mein wapas judta hai. Server sender ko "peer:joined" bhejta hai,
  // jis par sender naya offer banata hai.
  async function rejoin() {
    const res = await request(socket, 'room:join', { code, token }).catch(() => null);
    if (!res || state.destroyed || terminal()) return;
    if (!res.ok) endWith('expired', 'err_expired');
  }

  function startHeartbeat() {
    heartbeat = setInterval(() => {
      if (socket && socket.connected) socket.emit('room:heartbeat', { code });
    }, HEARTBEAT_MS);
  }

  function wireChannel(channel) {
    dc = channel;
    channel.binaryType = 'arraybuffer';

    channel.onopen = () => {
      if (dc === channel) clearTimeout(giveUp);
    };

    channel.onmessage = (event) => {
      if (dc !== channel) return;
      // Messages ek ke baad ek process hote hain (chunk order safe rehta hai).
      queue = queue
        .then(() => handleMessage(event.data))
        .catch(() => endWith('error', 'err_generic'));
    };

    channel.onclose = () => {
      if (dc !== channel) return;
      dc = null;
      pendingHeader = null;
      if (!terminal() && !state.destroyed) onLinkLost();
    };
  }

  function onPcState(peer) {
    if (peer !== pc || terminal()) return;
    clearTimeout(graceTimer);
    const s = peer.connectionState;
    if (s === 'failed') {
      onLinkLost();
    } else if (s === 'disconnected') {
      graceTimer = setTimeout(() => {
        if (peer === pc && peer.connectionState !== 'connected') onLinkLost();
      }, DISCONNECT_GRACE_MS);
    }
  }

  async function onDescription({ description, nid: incomingNid }) {
    if (state.destroyed || !description || description.type !== 'offer') return;
    closePeer();
    nid = incomingNid;
    const localNid = nid;

    const peer = new RTCPeerConnection({ iceServers, bundlePolicy: 'max-bundle' });
    pc = peer;
    peer.onicecandidate = (event) => {
      if (event.candidate && peer === pc) {
        socket.emit('signal:candidate', {
          code,
          candidate: event.candidate.toJSON(),
          nid: localNid,
        });
      }
    };
    peer.ondatachannel = (event) => {
      if (peer === pc) wireChannel(event.channel);
    };
    peer.onconnectionstatechange = () => onPcState(peer);

    await peer.setRemoteDescription({ type: 'offer', sdp: description.sdp });
    if (peer !== pc) return;
    const queued = pendingCandidates;
    pendingCandidates = [];
    for (const candidate of queued) {
      await peer.addIceCandidate(candidate).catch(() => {});
    }

    const answer = await peer.createAnswer();
    await peer.setLocalDescription(answer);
    if (peer !== pc) return;
    socket.emit('signal:description', {
      code,
      nid: localNid,
      description: { type: 'answer', sdp: peer.localDescription.sdp },
    });
  }

  async function onCandidate({ candidate, nid: incomingNid }) {
    if (!pc || incomingNid !== nid || !candidate) return;
    if (!pc.remoteDescription) {
      pendingCandidates.push(candidate);
      return;
    }
    await pc.addIceCandidate(candidate).catch(() => {});
  }

  async function handleMessage(data) {
    if (state.destroyed || terminal()) return;
    if (typeof data === 'string') {
      await handleControl(JSON.parse(data));
      return;
    }
    const header = pendingHeader;
    pendingHeader = null;
    if (header) await acceptChunk(header, data);
  }

  async function handleControl(msg) {
    switch (msg.type) {
      case 'manifest':
        onManifest(msg);
        break;
      case 'chunk':
        pendingHeader = msg;
        break;
      case 'file-end':
        await onFileEnd(msg);
        break;
      case 'control':
        onRemoteControl(msg.action);
        break;
      default:
        break;
    }
  }

  function onManifest(msg) {
    const sameSession = manifest && manifest.sessionId === msg.sessionId;
    if (!sameSession) {
      manifest = msg;
      files = msg.files.map((meta) => ({
        ...meta,
        parts: [],
        hashes: [],
        bytesIn: 0,
        done: false,
        url: null,
        root: '',
        nacks: 0,
      }));
      state.accepted = false;
    }
    if (state.accepted) sendAccept();
    else setStatus('incoming');
  }

  function sendAccept() {
    if (!state.startedAt) state.startedAt = Date.now();
    const next = {};
    for (const f of files) next[f.id] = f.parts.length;
    if (sendJSON({ type: 'accept', next })) {
      setStatus(state.paused ? 'paused' : 'transferring');
    } else {
      setStatus('reconnecting');
    }
  }

  function onRemoteControl(action) {
    if (action === 'pause') {
      state.paused = true;
      setStatus('paused');
    } else if (action === 'continue') {
      state.paused = false;
      if (state.accepted && linkUp()) setStatus('transferring');
    } else if (action === 'cancel') {
      endWith('cancelled');
    }
  }

  async function acceptChunk(header, buffer) {
    const f = files[header.fileId];
    // Duplicate ya out-of-order chunk ignore: sender nack/resume par sahi position se dobara bhejta hai.
    if (!f || f.done || header.index !== f.parts.length) return;

    const hash = await sha256Hex(buffer);
    if (hash !== header.hash) {
      f.nacks += 1;
      if (f.nacks > MAX_CHUNK_RETRIES) {
        endWith('error', 'err_integrity');
        return;
      }
      sendJSON({ type: 'nack', fileId: f.id, index: f.parts.length });
      return;
    }

    f.nacks = 0;
    f.parts.push(new Blob([buffer]));
    f.hashes.push(hash);
    f.bytesIn += buffer.byteLength;
    meter.add(buffer.byteLength);
    emitter.soon();
  }

  async function onFileEnd(msg) {
    const f = files[msg.fileId];
    if (!f) return;
    if (f.done) {
      sendJSON({ type: 'file-ok', fileId: f.id });
      return;
    }
    if (f.parts.length !== msg.chunks) return; // abhi chunks baaki hain

    const root = await rootHash(f.hashes);
    if (root !== msg.rootHash) {
      endWith('error', 'err_integrity');
      return;
    }

    f.root = root;
    f.url = URL.createObjectURL(new Blob(f.parts, { type: f.type || 'application/octet-stream' }));
    f.done = true;
    f.parts = [];
    sendJSON({ type: 'file-ok', fileId: f.id });
    emitter.now();

    if (files.every((x) => x.done)) await finishSuccess();
  }

  async function finishSuccess() {
    if (state.finishing || state.destroyed) return;
    state.finishing = true;
    state.finishedAt = Date.now();
    state.rootHash = await rootHash(files.map((f) => f.root));
    if (state.destroyed) return;
    clearTimeout(giveUp);
    forgetToken();
    setStatus('done');
    const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
    onDone?.(
      buildReceipt({
        role: 'receiver',
        files,
        totalBytes,
        startedAt: state.startedAt,
        finishedAt: state.finishedAt,
        rootHash: state.rootHash,
        mode,
      }),
    );
    closeRoomRemote();
  }

  // ---- Public API ----

  async function connect() {
    socket = openSocket(url);

    socket.on('connect', () => {
      if (joined && !linkUp() && !terminal()) rejoin();
    });
    socket.on('signal:description', onDescription);
    socket.on('signal:candidate', onCandidate);
    socket.on('peer:left', () => {
      if (!terminal() && !linkUp()) setStatus('reconnecting');
    });
    socket.on('room:closed', () => {
      if (!terminal() && !state.finishing) endWith('cancelled', 'err_sender_closed');
    });
    socket.on('room:expired', () => {
      if (!terminal() && !linkUp()) endWith('expired', 'err_expired');
    });

    let res;
    try {
      const previous = savedToken();
      res = await request(socket, 'room:join', previous ? { code, token: previous } : { code });
      if (res && !res.ok && previous) {
        // Purana token expire ho chuka: naye join ki koshish karein
        forgetToken();
        res = await request(socket, 'room:join', { code });
      }
    } catch (err) {
      socket.disconnect();
      throw err;
    }
    if (!res || !res.ok) {
      socket.disconnect();
      throw new Error(`err_${res?.error || 'generic'}`);
    }

    token = res.token;
    saveToken(token);
    iceServers = pickIce(mode, res.iceServers);
    joined = true;
    startHeartbeat();
    setStatus('connecting');
  }

  function accept() {
    if (state.status !== 'incoming') return;
    state.accepted = true;
    sendAccept();
  }

  function decline() {
    if (state.status !== 'incoming') return;
    sendJSON({ type: 'decline' });
    endWith('declined');
  }

  function pause() {
    if (state.status !== 'transferring') return;
    state.paused = true;
    sendJSON({ type: 'control', action: 'pause' });
    setStatus('paused');
  }

  function resume() {
    if (state.status !== 'paused') return;
    state.paused = false;
    sendJSON({ type: 'control', action: 'continue' });
    setStatus('transferring');
  }

  function cancel() {
    if (terminal()) return;
    sendJSON({ type: 'control', action: 'cancel' });
    endWith('cancelled');
  }

  function destroy() {
    if (state.destroyed) return;
    state.destroyed = true;
    clearInterval(heartbeat);
    clearTimeout(giveUp);
    clearTimeout(graceTimer);
    closePeer();
    emitter.close();
    for (const f of files) {
      if (f.url) URL.revokeObjectURL(f.url);
    }
    if (joined) closeRoomRemote();
    socket?.disconnect();
  }

  return { connect, accept, decline, pause, resume, cancel, destroy };
}
