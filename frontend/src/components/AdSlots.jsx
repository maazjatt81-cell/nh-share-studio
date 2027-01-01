import { useEffect, useState } from 'react';
import { useApp } from '../context.jsx';
import { ADS_ENABLED } from '../config.js';
import { ads } from '../lib/ads.js';

// Bottom banner: send/receive buttons se alag jagah par (layout mein neeche).
export function AdBanner() {
  const { t } = useApp();
  if (!ADS_ENABLED) return null;
  return (
    <aside className="ad-banner" aria-label={t('adBanner')}>
      <span>{t('adBanner')}</span>
    </aside>
  );
}

// Interstitial aur rewarded overlay. Countdown khatam hone tak band nahi hota.
export function AdOverlay() {
  const { t } = useApp();
  const [item, setItem] = useState(null);
  const [seconds, setSeconds] = useState(0);

  useEffect(() => ads.subscribe(setItem), []);

  useEffect(() => {
    if (!item) return undefined;
    setSeconds(item.type === 'rewarded' ? 5 : 3);
    const timer = setInterval(() => setSeconds((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(timer);
  }, [item]);

  if (!item) return null;

  const rewarded = item.type === 'rewarded';
  const ready = seconds === 0;

  function close() {
    if (rewarded) item.complete(true);
    setItem(null);
  }

  return (
    <div className="ad-overlay" role="dialog" aria-modal="true">
      <div className="ad-card">
        <div className="ad-label">{rewarded ? t('adRewardTitle') : t('adInterstitialTitle')}</div>
        <div className="ad-media">{t('adPlaceholder')}</div>
        <button type="button" className="btn primary" disabled={!ready} onClick={close}>
          {ready ? (rewarded ? t('adRewardClaim') : t('adClose')) : t('adSkipIn', { n: seconds })}
        </button>
      </div>
    </div>
  );
}
