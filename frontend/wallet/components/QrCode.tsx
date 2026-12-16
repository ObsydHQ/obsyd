"use client";

// QR code generated on this device with the qrcode package already in the
// app. No external QR service ever sees the link.
import { useEffect, useState } from "react";
import QRCode from "qrcode";

export function QrCode({
  value,
  size = 190,
  label,
}: {
  value: string;
  size?: number;
  label: string;
}) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let alive = true;
    if (!value) {
      setSrc("");
      return;
    }
    QRCode.toDataURL(value, {
      width: size * 2,
      margin: 2,
      // Dark code on a light card: phone cameras read this best.
      color: { dark: "#0a1220", light: "#eaf1fb" },
      errorCorrectionLevel: "M",
    })
      .then((url) => {
        if (alive) setSrc(url);
      })
      .catch(() => {
        if (alive) setSrc("");
      });
    return () => {
      alive = false;
    };
  }, [value, size]);

  return (
    <div
      style={{
        width: size,
        maxWidth: "100%",
        aspectRatio: "1",
        borderRadius: 20,
        background: "#eaf1fb",
        display: "grid",
        placeItems: "center",
        margin: "0 auto",
        overflow: "hidden",
        flexShrink: 0,
      }}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={label} width={size} height={size} style={{ maxWidth: "100%", height: "auto" }} />
      ) : (
        <span style={{ color: "#33415c", fontSize: "0.8rem", padding: 12, textAlign: "center" }}>
          QR code loading…
        </span>
      )}
    </div>
  );
}
