"use client";

import { useEffect, useMemo, useState } from "react";
import { WalletFrame } from "@/components/WalletFrame";
import { QrCode } from "@/components/QrCode";
import { loadIdentity } from "@/lib/passkey";
import { config } from "@/lib/config";
import { sep7PayUri } from "@/lib/share";

export default function Receive() {
  const [identity, setIdentity] = useState("");
  const [address, setAddress] = useState("");
  const [copied, setCopied] = useState("");
  const [amount, setAmount] = useState("");
  const [assetCode, setAssetCode] = useState<"XLM" | "USDC">("XLM");

  useEffect(() => {
    setIdentity(loadIdentity()?.identity || "");
    setAddress(localStorage.getItem("obsyd.address") || "");
  }, []);

  // SEP-7 payment link: amount + asset already filled for other Stellar
  // wallets. It pays this wallet address — it cannot put money inside a
  // locked GoalVault box (that is what the family support link does).
  const payUri = useMemo(() => {
    if (!address) return "";
    try {
      return sep7PayUri({
        destination: address,
        amount: amount || undefined,
        assetCode,
        assetIssuer: assetCode === "USDC" ? config.usdcIssuer : undefined,
        msg: "Obsyd receive",
      });
    } catch {
      return "";
    }
  }, [address, amount, assetCode]);

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied(""), 1600);
    } catch {}
  };

  return (
    <WalletFrame title="Receive" className="o-page-form">
      <section className="o-card o-stack" style={{ gap: 20, textAlign: "center" }}>
        {address ? (
          <QrCode
            value={payUri || address}
            size={190}
            label={`Stellar payment QR for ${address}`}
          />
        ) : (
          <div style={{ width: 190, height: 190, borderRadius: 20, background: "var(--bg-2)", boxShadow: "var(--shadow-inset)", display: "grid", placeItems: "center", margin: "0 auto" }}>
            <span className="o-muted" style={{ fontSize: "0.8rem" }}>No address</span>
          </div>
        )}

        <div className="o-stack" style={{ gap: 12, textAlign: "left" }}>
          <div className="o-row" style={{ gap: 10 }}>
            <label className="o-stack" style={{ gap: 6, flex: 1 }}>
              <span className="o-label">Amount (optional)</span>
              <input
                className="o-input"
                inputMode="decimal"
                placeholder="5.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </label>
            <label className="o-stack" style={{ gap: 6 }}>
              <span className="o-label">Asset</span>
              <select
                className="o-input"
                value={assetCode}
                onChange={(e) => setAssetCode(e.target.value as "XLM" | "USDC")}
                aria-label="Asset to receive"
              >
                <option value="XLM">XLM</option>
                <option value="USDC">USDC</option>
              </select>
            </label>
          </div>
          <p className="o-muted" style={{ margin: 0, fontSize: "0.8rem", lineHeight: 1.55 }}>
            The QR code is a SEP-7 payment link: other Stellar wallets scan it
            and the {amount ? `${amount} ${assetCode} ` : ""}amount and asset
            are already filled. It pays this wallet — to add money inside a
            locked goal box, share the goal&apos;s family support link instead.
            {assetCode === "USDC"
              ? " USDC here is test USDC (practice dollars); the receiving wallet must allow USDC first."
              : ""}
          </p>
          {address && payUri ? (
            <button className="o-btn o-btn-block" onClick={() => copy(payUri, "link")}>
              {copied === "link" ? "Payment link copied ✓" : "Copy SEP-7 payment link"}
            </button>
          ) : null}
        </div>

        <div style={{ textAlign: "left" }}>
          <div className="o-label" style={{ marginBottom: 8 }}>Smart-wallet identity (passkey-derived)</div>
          <div className="o-card-inset o-mono" style={{ wordBreak: "break-all", fontSize: "0.82rem" }}>
            {identity || "Register a passkey in Settings to derive this"}
          </div>
        </div>

        <div style={{ textAlign: "left" }}>
          <div className="o-label" style={{ marginBottom: 8 }}>Receiving address (testnet)</div>
          <div className="o-card-inset o-mono" style={{ wordBreak: "break-all", fontSize: "0.82rem" }}>
            {address || "Load a demo wallet on Home to get a fundable address"}
          </div>
          {address ? (
            <div className="o-row" style={{ marginTop: 12 }}>
              <button className="o-btn o-btn-block" onClick={() => copy(address, "address")}>
                {copied === "address" ? "Copied ✓" : "Copy address"}
              </button>
              <button
                className="o-btn o-btn-block"
                type="button"
                onClick={async () => {
                  if (!navigator.share) {
                    await copy(payUri || address, "link");
                    return;
                  }
                  await navigator.share({ title: "Pay me on Stellar", text: payUri || address });
                }}
              >
                Share
              </button>
            </div>
          ) : null}
        </div>

        <p className="o-muted" style={{ fontSize: "0.76rem", margin: 0 }}>
          A passkey wallet deploys from the proven testnet factory and is bound to the P-256 credential.
          The demo ed25519 key is used only to pay deployment fees and does not control the smart wallet.
        </p>
      </section>
    </WalletFrame>
  );
}
