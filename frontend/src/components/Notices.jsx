import { useApp } from '../context.jsx';

export function SecurityNotice() {
  const { t } = useApp();
  return (
    <footer className="footer">
      <p>🔒 {t('secNotice')}</p>
      <p className="muted small">{t('secDetail')}</p>
    </footer>
  );
}
