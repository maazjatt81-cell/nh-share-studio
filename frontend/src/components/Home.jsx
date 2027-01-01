import { useApp } from '../context.jsx';

const FEATURES = ['featResume', 'featVerify', 'featProgress', 'featWeb'];

export default function Home({ onSend, onReceive }) {
  const { t, mode, setMode } = useApp();

  return (
    <section className="home">
      <div className="card">
        <div className="row between wrap">
          <strong>{t('modeLabel')}</strong>
          <div className="segmented" role="radiogroup" aria-label={t('modeLabel')}>
            <button
              type="button"
              role="radio"
              aria-checked={mode === 'far'}
              className={mode === 'far' ? 'on' : ''}
              onClick={() => setMode('far')}
            >
              {t('modeFar')}
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={mode === 'near'}
              className={mode === 'near' ? 'on' : ''}
              onClick={() => setMode('near')}
            >
              {t('modeNear')}
            </button>
          </div>
        </div>
        {mode === 'near' && <p className="note">{t('nearGuide')}</p>}
      </div>

      <div className="cards">
        <button type="button" className="big-card" onClick={onSend}>
          <span className="icon" aria-hidden="true">↑</span>
          <strong>{t('sendTitle')}</strong>
          <small>{t('homeSendDesc')}</small>
        </button>
        <button type="button" className="big-card" onClick={onReceive}>
          <span className="icon" aria-hidden="true">↓</span>
          <strong>{t('receiveTitle')}</strong>
          <small>{t('homeReceiveDesc')}</small>
        </button>
      </div>

      <ul className="features">
        {FEATURES.map((key) => (
          <li key={key}>{t(key)}</li>
        ))}
      </ul>
    </section>
  );
}
