import { useApp } from '../context.jsx';
import { formatBytes, formatEta, formatMBps } from '../lib/format.js';
import { TERMINAL } from '../lib/transfer.js';

export default function TransferProgress({ snap, onPause, onResume, onCancel }) {
  const { t } = useApp();
  const pct = snap.totalBytes > 0 ? Math.min(100, (snap.doneBytes / snap.totalBytes) * 100) : 0;
  const finished = TERMINAL.has(snap.status);

  return (
    <div className="card">
      <div className="row between">
        <strong>{t(`status_${snap.status}`)}</strong>
        <span className="muted">{pct.toFixed(1)}%</span>
      </div>

      <div
        className="bar"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct)}
      >
        <div className="bar-fill" style={{ width: `${pct}%` }} />
      </div>

      <div className="stats">
        <span>
          {t('speed')}: {formatMBps(snap.speed)}
        </span>
        <span>
          {t('eta')}: {formatEta(snap.eta)}
        </span>
        <span>
          {formatBytes(snap.doneBytes)} / {formatBytes(snap.totalBytes)}
        </span>
      </div>

      {snap.status === 'done' && (
        <span className="badge ok">
          ✓ {t('verified')} · {snap.rootHash.slice(0, 12)}
        </span>
      )}

      {snap.error && <p className="error">{t(snap.error)}</p>}

      {!finished && (
        <div className="row gap">
          {snap.status === 'paused' ? (
            <button type="button" className="btn" onClick={onResume}>
              {t('resume')}
            </button>
          ) : (
            <button
              type="button"
              className="btn"
              onClick={onPause}
              disabled={snap.status !== 'transferring'}
            >
              {t('pause')}
            </button>
          )}
          <button type="button" className="btn danger" onClick={onCancel}>
            {t('cancel')}
          </button>
        </div>
      )}
    </div>
  );
}
