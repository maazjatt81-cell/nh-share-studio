import { APP_NAME } from '../config.js';
import { formatBytes, formatDuration } from './format.js';

// Transfer ke baad receipt ka data. Koi network call nahi, sirf local summary.
export function buildReceipt({ role, files, totalBytes, startedAt, finishedAt, rootHash, mode }) {
  return {
    id: `NHS-${Date.now().toString(36).toUpperCase()}`,
    role,
    mode,
    createdAt: new Date(finishedAt).toISOString(),
    files: files.map((f) => ({
      name: f.name,
      size: f.size,
      originalSize: f.originalSize,
      compressed: Boolean(f.compressed),
    })),
    totalBytes,
    durationMs: Math.max(1, finishedAt - startedAt),
    rootHash,
  };
}

// Plain text receipt (copy / share ke liye). Spam nahi: user khud copy ya share kare.
export function buildReceiptText(receipt, t) {
  const lines = [
    `${APP_NAME} · ${t('receiptTitle')}`,
    `ID: ${receipt.id}`,
    new Date(receipt.createdAt).toLocaleString(),
    ...receipt.files.map(
      (f) => `- ${f.name} (${formatBytes(f.size)}${f.compressed ? ', smart' : ''})`,
    ),
    `${t('totalSize')}: ${formatBytes(receipt.totalBytes)}`,
    `${t('duration')}: ${formatDuration(receipt.durationMs)}`,
    `SHA-256: ${receipt.rootHash.slice(0, 16)}...`,
    t('sentVia'),
  ];
  return lines.join('\n');
}
