import { useState } from 'react';
import { useApp } from './context.jsx';
import Home from './components/Home.jsx';
import SendView from './components/SendView.jsx';
import ReceiveView from './components/ReceiveView.jsx';
import { AdBanner, AdOverlay } from './components/AdSlots.jsx';
import { SecurityNotice } from './components/Notices.jsx';
import { APP_NAME } from './config.js';

// /room/123456 link se code nikalta hai (web fallback: receiver kisi bhi browser mein khol sakta hai)
function codeFromPath() {
  const match = window.location.pathname.match(/^\/room\/(\d{6})\/?$/);
  return match ? match[1] : null;
}

export default function App() {
  const { t, lang, setLang, theme, toggleTheme } = useApp();
  const [initialCode, setInitialCode] = useState(codeFromPath);
  const [view, setView] = useState(() => (codeFromPath() ? 'receive' : 'home'));

  function goHome() {
    setInitialCode(null);
    setView('home');
    if (window.location.pathname !== '/') window.history.replaceState(null, '', '/');
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <img src="/icon.svg" alt="" width="36" height="36" />
          <div>
            <strong>{APP_NAME}</strong>
            <small>{t('appTagline')}</small>
          </div>
        </div>
        <div className="top-actions">
          <button
            type="button"
            className="chip"
            onClick={() => setLang(lang === 'en' ? 'ur' : 'en')}
            aria-label="Language"
          >
            {lang === 'en' ? 'Roman Urdu' : 'English'}
          </button>
          <button type="button" className="chip" onClick={toggleTheme} aria-label="Theme">
            {theme === 'dark' ? '☀ Light' : '☾ Dark'}
          </button>
        </div>
      </header>

      <main className="content">
        {view === 'home' && (
          <Home
            onSend={() => setView('send')}
            onReceive={() => {
              setInitialCode(null);
              setView('receive');
            }}
          />
        )}
        {view === 'send' && <SendView onBack={goHome} />}
        {view === 'receive' && <ReceiveView initialCode={initialCode} onBack={goHome} />}
      </main>

      <AdBanner />
      <SecurityNotice />
      <AdOverlay />
    </div>
  );
}
