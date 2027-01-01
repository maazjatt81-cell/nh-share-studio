import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { translate } from './lib/i18n.js';

const AppContext = createContext(null);

const THEME_KEY = 'nhss-theme';
const LANG_KEY = 'nhss-lang';
const MODE_KEY = 'nhss-mode';

function readStored(key, fallback) {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function writeStored(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode ya storage band ho */
  }
}

export function AppProvider({ children }) {
  const [lang, setLang] = useState(() => readStored(LANG_KEY, 'en'));
  const [theme, setTheme] = useState(() => {
    const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
    return readStored(THEME_KEY, prefersDark ? 'dark' : 'light');
  });
  const [mode, setMode] = useState(() => readStored(MODE_KEY, 'far'));

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    writeStored(THEME_KEY, theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = lang === 'ur' ? 'ur-Latn' : 'en';
    writeStored(LANG_KEY, lang);
  }, [lang]);

  useEffect(() => {
    writeStored(MODE_KEY, mode);
  }, [mode]);

  const t = useCallback((key, vars) => translate(lang, key, vars), [lang]);
  const toggleTheme = useCallback(() => setTheme((value) => (value === 'dark' ? 'light' : 'dark')), []);

  const value = useMemo(
    () => ({ lang, setLang, theme, toggleTheme, mode, setMode, t }),
    [lang, theme, toggleTheme, mode, t],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  return useContext(AppContext);
}
