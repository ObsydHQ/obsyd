"use client";

import { useState } from "react";
import Link from "next/link";
import { WalletFrame } from "@/components/WalletFrame";
import { IconShield } from "@/components/Icons";

export default function Recover() {
  const [addr, setAddr] = useState("");
  const [step, setStep] = useState<null | "found">(null);

  return (
    <WalletFrame title="Restore wallet" className="o-page-form">
      <div className="o-stack">
        <div className="o-card" style={{ display: "flex", gap: 14, alignItems: "center" }}>
          <span style={{ width: 42, height: 42, borderRadius: "50%", display: "grid", placeItems: "center", background: "var(--accent-soft)", color: "var(--accent-hi)" }}>
            <IconShield width={20} height={20} />
          </span>
          <div className="o-muted" style={{ fontSize: "0.88rem" }}>
            Guardian recovery is ready in the contract, but this screen is not wired
            to it yet. It cannot restore a wallet today — do not rely on it.
          </div>
        </div>

        <label className="o-stack" style={{ gap: 8 }}>
          <span className="o-label">Wallet address</span>
          <input className="o-input o-mono" placeholder="G…" value={addr} onChange={(e) => setAddr(e.target.value)} />
        </label>

        <button className="o-btn o-btn-primary o-btn-block" onClick={() => addr && setStep("found")}>
          Preview recovery screen
        </button>

        {step === "found" ? (
          <div className="o-card" style={{ borderLeft: "3px solid var(--good)" }}>
            <div style={{ fontWeight: 700 }}>Preview only — nothing was verified</div>
            <div className="o-muted" style={{ fontSize: "0.86rem", marginTop: 4 }}>
              No passkey was checked and no wallet was restored. Real guardian recovery is roadmap work.
            </div>
            <Link href="/dashboard" className="o-btn o-btn-block" style={{ marginTop: 12 }}>Go to dashboard</Link>
          </div>
        ) : null}
      </div>
    </WalletFrame>
  );
}
