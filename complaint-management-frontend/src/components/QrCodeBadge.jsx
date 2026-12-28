import { useEffect, useState } from "react";
import QRCode from "qrcode";

export function QrCodeBadge({ value, size = 112, label = "Ticket QR code" }) {
  const [dataUrl, setDataUrl] = useState("");

  useEffect(() => {
    let cancelled = false;
    if (!value) return undefined;

    QRCode.toDataURL(String(value), {
      width: size,
      margin: 1,
      color: { dark: "#0f172a", light: "#ffffff" },
    })
      .then((url) => {
        if (!cancelled) setDataUrl(url);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [value, size]);

  if (!dataUrl) {
    return <div className="qr-placeholder" style={{ width: size, height: size }} />;
  }

  return (
    <img
      src={dataUrl}
      width={size}
      height={size}
      alt={label}
      className="qr-code-img"
      loading="lazy"
      decoding="async"
    />
  );
}
