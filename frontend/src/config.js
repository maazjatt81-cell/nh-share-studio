const num = (value, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

const bool = (value, fallback) => {
  if (value === undefined || value === '') return fallback;
  return String(value).toLowerCase() === 'true';
};

const env = import.meta.env;

export const APP_NAME = 'NH Share Studio';

// Signaling server. Khali ho to same origin use hota hai (LAN build ke liye useful).
export const SIGNALING_URL = (env.VITE_SIGNALING_URL || window.location.origin).replace(/\/$/, '');

export const ADS_ENABLED = bool(env.VITE_ADS_ENABLED, true);
export const FREE_FILE_LIMIT = num(env.VITE_FREE_FILE_LIMIT, 5);
export const REWARDED_FILE_LIMIT = num(env.VITE_REWARDED_FILE_LIMIT, 20);

// 64KB - 256KB ke beech. DataChannel ki message limit ke andar.
export const CHUNK_SIZE = Math.min(Math.max(num(env.VITE_CHUNK_SIZE, 64 * 1024), 16 * 1024), 256 * 1024);

// Server se ICE config na mile to yeh STUN use hoga.
export const FALLBACK_ICE_SERVERS = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
];

// Backpressure: buffer bhar jaye to sender ruk jaata hai.
export const BUFFER_HIGH = 8 * 1024 * 1024;
export const BUFFER_LOW = 2 * 1024 * 1024;

// Ek chunk ka hash mismatch hone par maximum retry.
export const MAX_CHUNK_RETRIES = 3;

export const HEARTBEAT_MS = 60 * 1000;
export const DISCONNECT_GRACE_MS = 5000;
export const RECONNECT_WINDOW_MS = 120 * 1000;

export const IMAGE_MAX_DIMENSION = 1920;
export const IMAGE_JPEG_QUALITY = 0.82;
