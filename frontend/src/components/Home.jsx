import { useMemo } from "react";
import { useApp } from "../context.jsx";
import { readHistory } from "../lib/history.js";
import { formatBytes } from "../lib/format.js";

function Stat({ label, value, icon }) {
  return (
    <div className="stat">
      <span className="stat-icon" aria-hidden="true">
        {icon}
      </span>
      <div>
        <strong>{value}</strong>
        <small>{label}</small>
      </div>
    </div>
  );
}

export default function Home({ onSend, onReceive }) {
  const { t, mode, setMode } = useApp();
  const history = useMemo(() => readHistory(), []);
  const sent = history.filter((h) => h.role === "sender").length;
  const received = history.filter((h) => h.role === "receiver").length;
  const totalBytes = history.reduce((sum, h) => sum + h.totalBytes, 0);

  return (
    <section className="dash">
      <div className="hero">
        <div>
          <h1>{t("heroTitle")}</h1>
          <p>{t("heroSub")}</p>
        </div>
        <div
          className="segmented"
          role="radiogroup"
          aria-label={t("modeLabel")}
        >
          <button
            type="button"
            role="radio"
            aria-checked={mode === "far"}
            className={mode === "far" ? "on" : ""}
            onClick={() => setMode("far")}
          >
            {t("modeFar")}
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={mode === "near"}
            className={mode === "near" ? "on" : ""}
            onClick={() => setMode("near")}
          >
            {t("modeNear")}
          </button>
        </div>
      </div>

      {mode === "near" && <p className="note">{t("nearGuide")}</p>}

      <div className="stats">
        <Stat icon="↑" label={t("statSent")} value={sent} />
        <Stat icon="↓" label={t("statReceived")} value={received} />
        <Stat icon="∑" label={t("statTotal")} value={formatBytes(totalBytes)} />
      </div>

      <div className="cards">
        <button type="button" className="big-card send" onClick={onSend}>
          <span className="icon" aria-hidden="true">
            ↑
          </span>
          <strong>{t("sendTitle")}</strong>
          <small>{t("homeSendDesc")}</small>
        </button>
        <button type="button" className="big-card receive" onClick={onReceive}>
          <span className="icon" aria-hidden="true">
            ↓
          </span>
          <strong>{t("receiveTitle")}</strong>
          <small>{t("homeReceiveDesc")}</small>
        </button>
      </div>

      <div className="card">
        <strong>{t("recent")}</strong>
        {history.length === 0 ? (
          <p className="muted small">{t("noRecent")}</p>
        ) : (
          <ul className="recent">
            {history.slice(0, 6).map((h) => (
              <li key={h.id}>
                <span className={`pill ${h.role}`}>
                  {h.role === "sender" ? t("sentLabel") : t("receivedLabel")}
                </span>
                <span className="fname">
                  {h.names.join(", ")}
                  {h.count > 3 ? ` +${h.count - 3}` : ""}
                </span>
                <small>{formatBytes(h.totalBytes)}</small>
              </li>
            ))}
          </ul>
        )}
      </div>

      <ul className="features">
        <li>{t("featResume")}</li>
        <li>{t("featVerify")}</li>
        <li>{t("featProgress")}</li>
        <li>{t("featWeb")}</li>
      </ul>
    </section>
  );
}
