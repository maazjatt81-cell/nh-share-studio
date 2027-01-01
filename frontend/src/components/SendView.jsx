import { useEffect, useRef, useState } from "react";
import { useApp } from "../context.jsx";
import {
  FREE_FILE_LIMIT,
  REWARDED_FILE_LIMIT,
  SIGNALING_URL,
} from "../config.js";
import { ads } from "../lib/ads.js";
import { prepareFile } from "../lib/compress.js";
import { formatBytes } from "../lib/format.js";
import { errorKey } from "../lib/i18n.js";
import { copyText } from "../lib/share.js";
import { createSender, TERMINAL } from "../lib/transfer.js";
import { addHistory } from "../lib/history.js";
import QrCode from "./QrCode.jsx";
import TransferProgress from "./TransferProgress.jsx";
import Receipt from "./Receipt.jsx";

const newId = () =>
  Math.random().toString(36).slice(2) + Date.now().toString(36);

export default function SendView({ onBack }) {
  const { t, mode } = useApp();
  const [queue, setQueue] = useState([]);
  const [quality, setQuality] = useState("lossless");
  const [unlocked, setUnlocked] = useState(false);
  const [phase, setPhase] = useState("pick"); // pick | starting | live
  const [snap, setSnap] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState(false);
  const senderRef = useRef(null);

  const limit = unlocked ? REWARDED_FILE_LIMIT : FREE_FILE_LIMIT;
  const totalBytes = queue.reduce((sum, q) => sum + q.file.size, 0);
  const code = snap?.code || "";
  const link = code ? `${window.location.origin}/room/${code}` : "";
  const finished = snap ? TERMINAL.has(snap.status) : false;

  useEffect(() => () => senderRef.current?.destroy(), []);

  function addFiles(fileList, folder = false) {
    const picked = Array.from(fileList || []).filter(
      (file) => !file.name.startsWith("."),
    );
    if (!picked.length) return;
    const space = limit - queue.length;
    if (space <= 0) {
      setNotice(t("limitReached", { limit }));
      return;
    }
    setNotice(picked.length > space ? t("limitTrim", { limit }) : "");
    const items = picked.slice(0, space).map((file) => ({
      id: newId(),
      file,
      relPath: (folder && file.webkitRelativePath) || file.name,
    }));
    setQueue((prev) => [...prev, ...items]);
  }

  async function unlockMore() {
    const granted = await ads.requestRewarded();
    if (granted) {
      setUnlocked(true);
      setNotice("");
    }
  }

  async function startRoom() {
    if (!queue.length || phase !== "pick") return;
    setPhase("starting");
    setNotice("");
    setReceipt(null);
    try {
      const prepared = [];
      for (const item of queue) {
        prepared.push(await prepareFile(item.file, item.relPath, quality));
      }
      senderRef.current?.destroy();
      const sender = createSender({
        url: SIGNALING_URL,
        files: prepared,
        mode,
        onUpdate: setSnap,
        onDone: (result) => {
          addHistory(result, "sender");
          setReceipt(result);
          ads.showInterstitial(); // sirf transfer complete hone ke baad
        },
      });
      senderRef.current = sender;
      setPhase("live");
      await sender.start();
    } catch (err) {
      senderRef.current?.destroy();
      senderRef.current = null;
      setNotice(t(errorKey(err)));
      setPhase("pick");
    }
  }

  function reset() {
    senderRef.current?.destroy();
    senderRef.current = null;
    setSnap(null);
    setReceipt(null);
    setQueue([]);
    setPhase("pick");
    setNotice("");
  }

  async function handleCopyLink() {
    if (await copyText(link)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  }

  return (
    <section className="view">
      <div className="view-head">
        <button type="button" className="ghost" onClick={onBack}>
          ← {t("back")}
        </button>
        <h2>{t("sendTitle")}</h2>
      </div>

      {phase === "pick" && (
        <>
          <div className="card">
            <div className="row gap wrap">
              <label className="btn primary">
                {t("pickFiles")}
                <input
                  type="file"
                  multiple
                  hidden
                  onChange={(e) => {
                    addFiles(e.target.files);
                    e.target.value = "";
                  }}
                />
              </label>
              <label className="btn">
                {t("pickFolder")}
                <input
                  type="file"
                  multiple
                  hidden
                  webkitdirectory=""
                  directory=""
                  onChange={(e) => {
                    addFiles(e.target.files, true);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>

            {queue.length === 0 ? (
              <p className="muted">{t("queueEmpty")}</p>
            ) : (
              <ul className="queue">
                {queue.map((q) => (
                  <li key={q.id}>
                    <span className="fname">{q.relPath}</span>
                    <small>{formatBytes(q.file.size)}</small>
                    <button
                      type="button"
                      className="ghost"
                      onClick={() =>
                        setQueue((prev) => prev.filter((x) => x.id !== q.id))
                      }
                    >
                      {t("remove")}
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <div className="row between wrap">
              <small className="muted">
                {t("queueCount", {
                  count: queue.length,
                  limit,
                  size: formatBytes(totalBytes),
                })}
              </small>
              {queue.length > 0 && (
                <button
                  type="button"
                  className="ghost"
                  onClick={() => setQueue([])}
                >
                  {t("clearQueue")}
                </button>
              )}
            </div>

            {unlocked ? (
              <p className="muted small">
                {t("unlocked", { limit: REWARDED_FILE_LIMIT })}
              </p>
            ) : (
              <div className="limit">
                <small className="muted">
                  {t("freeLimit", { limit: FREE_FILE_LIMIT })}
                </small>
                <button
                  type="button"
                  className="btn small"
                  onClick={unlockMore}
                >
                  {t("unlockMore", { limit: REWARDED_FILE_LIMIT })}
                </button>
              </div>
            )}
          </div>

          <div className="card">
            <strong>{t("quality")}</strong>
            <div className="segmented">
              <button
                type="button"
                className={quality === "lossless" ? "on" : ""}
                onClick={() => setQuality("lossless")}
              >
                {t("lossless")}
              </button>
              <button
                type="button"
                className={quality === "smart" ? "on" : ""}
                onClick={() => setQuality("smart")}
              >
                {t("smart")}
              </button>
            </div>
            <small className="muted">{t("smartNote")}</small>
          </div>

          {notice && <p className="error">{notice}</p>}

          <button
            type="button"
            className="btn primary big"
            disabled={!queue.length}
            onClick={startRoom}
          >
            {t("createRoom")}
          </button>
        </>
      )}

      {phase === "starting" && <p className="muted center">{t("preparing")}</p>}

      {phase === "live" && (
        <>
          {code && (
            <div className="card code-card">
              <small className="muted">{t("roomCode")}</small>
              <div className="code" aria-label={code}>
                {code.split("").map((digit, i) => (
                  <span key={i}>{digit}</span>
                ))}
              </div>
              <QrCode text={link} />
              <small className="muted">{t("scanQr")}</small>
              <small className="muted">{t("roomLink")}</small>
              <div className="link-box">
                <code>{link}</code>
                <button
                  type="button"
                  className="btn small"
                  onClick={handleCopyLink}
                >
                  {copied ? t("copied") : t("copy")}
                </button>
              </div>
              {snap.status === "waiting" && (
                <p className="muted">{t("waitingPeer")}</p>
              )}
              <p className="muted small">{t("webFallback")}</p>
            </div>
          )}

          {snap && snap.status !== "waiting" && (
            <TransferProgress
              snap={snap}
              onPause={() => senderRef.current?.pause()}
              onResume={() => senderRef.current?.resume()}
              onCancel={() => senderRef.current?.cancel()}
            />
          )}

          {receipt && <Receipt receipt={receipt} />}

          {finished && (
            <button type="button" className="btn primary big" onClick={reset}>
              {t("newTransfer")}
            </button>
          )}
        </>
      )}
    </section>
  );
}
