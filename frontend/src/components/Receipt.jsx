import { useState } from 'react';
import { useApp } from '../context.jsx';
import { APP_NAME } from '../config.js';
import { formatBytes, formatDuration } from '../lib/format.js';
import { buildReceiptText } from '../lib/receipt.js';
import { copyText, shareText } from '../lib/share.js';

export default function Receipt({ receipt }) {
  const { t } = useApp();
  const [copied, setCopied] = useState(false);
  const text = buildReceiptText(receipt, t);

  async function handleCopy() {
    if (await copyText(text)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  }

  return (
    <article className="card receipt">
      <header className="row between">
        <strong>{APP_NAME}</strong>
        <small className="muted">{new Date(receipt.createdAt).toLocaleString()}</small>
      </header>
      <h3>
        {t('receiptTitle')} · {receipt.id}
      </h3>

      <ul className="queue">
        {receipt.files.map((f, i) => (
          <li key={i}>
            <span className="fname">{f.name}</span>
            <small>
              {formatBytes(f.size)}
              {f.compressed ? ' · smart' : ''}
            </small>
          </li>
        ))}
      </ul>

      <dl className="meta">
        <div>
          <dt>{t('totalSize')}</dt>
          <dd>{formatBytes(receipt.totalBytes)}</dd>
        </div>
        <div>
          <dt>{t('duration')}</dt>
          <dd>{formatDuration(receipt.durationMs)}</dd>
        </div>
        <div>
          <dt>SHA-256</dt>
          <dd>
            <code>{receipt.rootHash.slice(0, 16)}…</code>
          </dd>
        </div>
      </dl>

      <p className="muted small">{t('sentVia')}</p>

      <div className="row gap">
        <button type="button" className="btn" onClick={handleCopy}>
          {copied ? t('copied') : t('copyReceipt')}
        </button>
        <button type="button" className="btn" onClick={() => shareText({ title: t('receiptTitle'), text })}>
          {t('shareReceipt')}
        </button>
      </div>
    </article>
  );
}
