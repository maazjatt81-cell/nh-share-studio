import { useEffect, useState } from "react";
import QRCode from "qrcode";

// QR code offline banta hai (library bundle mein hai), is liye bina internet ke bhi chalta hai.
// Receiver phone ke camera se scan kare to link khul jata hai.
export default function QrCode({ text, size = 220 }) {
  const [src, setSrc] = useState("");

  useEffect(() => {
    let alive = true;
    QRCode.toDataURL(text, {
      width: size,
      margin: 1,
      errorCorrectionLevel: "M",
    })
      .then((url) => alive && setSrc(url))
      .catch(() => alive && setSrc(""));
    return () => {
      alive = false;
    };
  }, [text, size]);

  if (!src) return null;
  return (
    <img
      className="qr"
      src={src}
      width={size}
      height={size}
      alt={`QR ${text}`}
    />
  );
}
