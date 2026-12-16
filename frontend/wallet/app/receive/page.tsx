"use client";

import { useEffect, useState } from "react";
import { WalletFrame } from "@/components/WalletFrame";
import { loadIdentity } from "@/lib/passkey";
import QRCode from "qrcode";

export default function Receive() {
  const [identity, setIdentity] = useState("");
  const [address, setAddress] = useState("");
  const [copied, setCopied] = useState(false);
  const [qr, setQr] = useState("");

  useEffect(() => {
    setIdentity(loadIdentity()?.identity || "");
    const receivingAddress = localStorage.getItem("obsyd.address") || "";
    setAddress(receivingAddress);
  }, []);

  useEffect(() => {
    if (!address) {
      setQr("");
      return;
    }
    QRCode.toDataURL(`web+stellar:pay?destination=${address}`, {
      width: 190,
      margin: 2,
      color: { dark: "#eaf1fb", light: "#0f1826" },
      errorCorrectionLevel: "M",
    }).then(setQr).catch(() => setQr(""));
  }, [address]);

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {}
  };

  return (
    <WalletFrame title="Receive" className="o-page-form">
      <section className="o-card" style={{ display: "grid", gap: 20, textAlign: "center" }}>
        <div style={{ width: 190, height: 190, borderRadius: 20, background: "var(--bg-2)", boxShadow: "var(--shadow-inset)", display: "grid", placeItems: "center", margin: "0 auto", overflow: "hidden" }}>
          {qr ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={qr} alt={`Stellar payment QR for ${address}`} width={190} height={190} />
          ) : (
            <span className="o-muted" style={{ fontSize: "0.8rem" }}>No address</span>
          )}
        </div>

        <div style={{ textAlign: "left" }}>
          <div className="o-label" style={{ marginBottom: 8 }}>Smart-wallet identity (passkey-derived)</div>
          <div className="o-card-inset o-mono" style={{ wordBreak: "break-all", fontSize: "0.82rem" }}>
            {identity || "Register a passkey in Settings to derive this"}
          </div>
        </div>

        <div style={{ textAlign: "left" }}>
          <div className="o-label" style={{ marginBottom: 8 }}>Receiving address (testnet smart wallet)</div>
          <div className="o-card-inset o-mono" style={{ wordBreak: "break-all", fontSize: "0.82rem" }}>
            {address || "Load a demo wallet on Home to get a fundable address"}
          </div>
          {address ? (
            <div className="o-row" style={{ marginTop: 12 }}>
              <button className="o-btn o-btn-block" onClick={() => copy(address)}>
                {copied ? "Copied ✓" : "Copy address"}
              </button>
              <button
                className="o-btn o-btn-block"
                type="button"
                onClick={async () => {
                  if (!navigator.share) {
                    await copy(address);
                    return;
                  }
                  await navigator.share({ title: "My Stellar address", text: address });
                }}
              >
                Share
              </button>
            </div>
          ) : null}
        </div>

        <p className="o-muted" style={{ fontSize: "0.76rem" }}>
          A passkey wallet deploys from the proven testnet factory and is bound to the P-256 credential.
          The demo ed25519 key is used only to pay deployment fees and does not control the smart wallet.
        </p>
      </section>
    </WalletFrame>
  );
}
