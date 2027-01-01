import { ADS_ENABLED } from '../config.js';

// Mock ad bus. Real ad network (AdSense / AdMob / Google Ad Manager) isi interface ko implement karega.
// Policy: interstitial sirf transfer COMPLETE hone ke baad dikhaya jaata hai, kabhi transfer ke beech nahi.
const listeners = new Set();
const emit = (event) => listeners.forEach((fn) => fn(event));

export const ads = {
  enabled: ADS_ENABLED,

  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  // Sirf successful transfer ke baad call karein.
  showInterstitial() {
    if (!ADS_ENABLED) return;
    emit({ type: 'interstitial' });
  },

  // Rewarded: true tab resolve hota hai jab user poora placeholder dekh le.
  requestRewarded() {
    if (!ADS_ENABLED) return Promise.resolve(true); // ads band hon to dev ke liye unlock
    return new Promise((resolve) => emit({ type: 'rewarded', complete: resolve }));
  },
};
