import { useEffect, useRef, useState } from "react";
import { useApp } from "../context.jsx";
import { SIGNALING_URL } from "../config.js";
import { ads } from "../lib/ads.js";
import { formatBytes } from "../lib/format.js";
import { errorKey } from "../lib/i18n.js";
import { createReceiver, TERMINAL } from "../lib/transfer.js";
import TransferProgress from "./TransferProgress.jsx";
import Receipt from "./Receipt.jsx";
import { addHistory } from "../lib/history.js";

export default function ReceiveView({ initialCode, onBack }) {
  const { t, mode } = useApp();
  const [code, setCode] = useState(initialCode || "");
  const [snap, setSnap] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const [joining, setJoining] = useState(false);
  const [notice, setNotice] = useState("");
  const ctrlRef = useRef(null);
  const autoSavedFor = useRef(null);

  // Auto-save: transfer complete hote hi sab files browser ke Downloads mein save ho jati hain.
  // Har file ke beech chhota wait, taake browser multiple downloads ko block na kare.
  useEffect(() => {
    if (
      !snap ||
      snap.status !== "done" ||
      autoSavedFor.current === snap.rootHash
    )
      return;
    autoSavedFor.current = snap.rootHash;
    snap.files.forEach((f, i) => {
      setTimeout(() => {
        const a = document.createElement("a");
        a.href = f.url;
        a.download = f.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }, 500 * i);
    });
  }, [snap]);

  useEffect(() => {
    if (initialCode) join(initialCode);
    return () => {
      ctrlRef.current?.destroy();
      ctrlRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCode]);

  async function join(value) {
    const target = String(value ?? code).trim();
    if (!/^\d{6}$/.test(target)) {
      setNotice(t("err_badcode"));
      return;
    }
    ctrlRef.current?.destroy();
    setNotice("");
    setReceipt(null);
    setSnap(null);
    setJoining(true);

    const ctrl = createReceiver({
      url: SIGNALING_URL,
      code: target,
      mode,
      onUpdate: setSnap,
      onDone: (result) => {
        addHistory(result, "receiver");
        setReceipt(result);
        ads.showInterstitial(); // sirf transfer complete hone ke baad
      },
    });
    ctrlRef.current = ctrl;

    try {
      await ctrl.connect();
      if (ctrlRef.current !== ctrl) ctrl.destroy();
    } catch (err) {
      if (ctrlRef.current === ctrl) {
        ctrl.destroy();
        ctrlRef.current = null;
        setNotice(t(errorKey(err)));
      }
    } finally {
      setJoining(false);
    }
  }

  function reset() {
    ctrlRef.current?.destroy();
    ctrlRef.current = null;
    setSnap(null);
    setReceipt(null);
    setCode("");
    setNotice("");
  }

  function goBack() {
    ctrlRef.current?.destroy();
    ctrlRef.current = null;
    onBack();
  }

  const finished = snap ? TERMINAL.has(snap.status) : false;

  return (
    <section className="view">
      <div className="view-head">
        <button type="button" className="ghost" onClick={goBack}>
          ← {t("back")}
        </button>
        <h2>{t("receiveTitle")}</h2>
      </div>

      {!snap && (
        <div className="card">
          <label className="field-label" htmlFor="pair-code">
            {t("enterCode")}
          </label>
          <div className="row gap">
            <input
              id="pair-code"
              className="code-input"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              placeholder="123456"
              onChange={(e) =>
                setCode(e.target.value.replace(/\D/g, "").slice(0, 6))
              }
              onKeyDown={(e) => {
                if (e.key === "Enter" && code.length === 6) join();
              }}
            />
            <button
              type="button"
              className="btn primary"
              disabled={joining || code.length !== 6}
              onClick={() => join()}
            >
              {joining ? t("connecting") : t("join")}
            </button>
          </div>
          <p className="muted">{t("joinHint")}</p>
          <p className="muted small">{t("featWeb")}</p>
        </div>
      )}

      {joining && !snap && <p className="muted center">{t("connecting")}</p>}
      {notice && <p className="error">{notice}</p>}

      {snap && snap.status === "incoming" && (
        <div className="card">
          <strong>{t("incomingTitle")}</strong>
          <ul className="queue">
            {snap.files.map((f) => (
              <li key={f.id}>
                <span className="fname">{f.relPath}</span>
                <small>
                  {formatBytes(f.size)}
                  {f.compressed ? " · smart" : ""}
                </small>
              </li>
            ))}
          </ul>
          <small className="muted">
            {t("totalSize")}: {formatBytes(snap.totalBytes)}
          </small>
          <div className="row gap">
            <button
              type="button"
              className="btn primary"
              onClick={() => ctrlRef.current?.accept()}
            >
              {t("accept")}
            </button>
            <button
              type="button"
              className="btn danger"
              onClick={() => ctrlRef.current?.decline()}
            >
              {t("decline")}
            </button>
          </div>
        </div>
      )}

      {snap && snap.status !== "incoming" && (
        <TransferProgress
          snap={snap}
          onPause={() => ctrlRef.current?.pause()}
          onResume={() => ctrlRef.current?.resume()}
          onCancel={() => ctrlRef.current?.cancel()}
        />
      )}

      {snap && snap.status === "done" && (
        <div className="card">
          <strong>{t("downloadTitle")}</strong>
          <p className="muted small">{t("autoSaved")}</p>
          <ul className="queue">
            {snap.files.map((f) => (
              <li key={f.id}>
                <span className="fname">{f.relPath}</span>
                <a className="btn small primary" href={f.url} download={f.name}>
                  {t("download")}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      {receipt && <Receipt receipt={receipt} />}

      {finished && (
        <button type="button" className="btn primary big" onClick={reset}>
          {t("newTransfer")}
        </button>
      )}
    </section>
  );
}
