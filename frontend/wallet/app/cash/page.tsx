"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { WalletFrame } from "@/components/WalletFrame";
import { createLocalWallet, fundDemoWallet, localSigner } from "@/lib/wallet";
import {
  anchorAuth,
  anchorStatusText,
  anchorTxStatus,
  ensureTrustline,
  fetchAnchorInfo,
  isAnchorDone,
  sendToAnchor,
  startAnchorFlow,
  validateAnchorAmount,
  type AnchorAsset,
  type AnchorInfo,
  type AnchorTx,
} from "@/lib/anchor";

type Kind = "deposit" | "withdraw";

export default function CashPage() {
  const [kind, setKind] = useState<Kind>("deposit");
  const [info, setInfo] = useState<AnchorInfo | null>(null);
  const [assetCode, setAssetCode] = useState("USDC");
  const [amount, setAmount] = useState("5");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [tx, setTx] = useState<AnchorTx | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const sessionRef = useRef<{ info: AnchorInfo; token: string; id: string } | null>(null);

  useEffect(() => {
    fetchAnchorInfo()
      .then(setInfo)
      .catch((e) => setError(String(e?.message || e)));
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  const assets: AnchorAsset[] = info
    ? kind === "deposit"
      ? info.deposit
      : info.withdraw
    : [];
  const asset = assets.find((a) => a.code === assetCode) || assets[0];

  const poll = useCallback(() => {
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = setInterval(async () => {
      const s = sessionRef.current;
      if (!s) return;
      try {
        const t = await anchorTxStatus(s.info, s.token, s.id);
        setTx(t);
        if (isAnchorDone(t.status) && pollRef.current) {
          clearInterval(pollRef.current);
        }
      } catch {
        /* keep polling; anchor can be slow */
      }
    }, 5000);
  }, []);

  // SEP-24 interactive windows can postMessage the result back to the wallet.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const s = sessionRef.current;
      if (!s) return;
      const data: any = e.data;
      const t = data?.transaction || data;
      if (t && t.id === s.id && t.status) {
        setTx(t as AnchorTx);
        if (isAnchorDone(t.status) && pollRef.current) {
          clearInterval(pollRef.current);
        }
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  async function start() {
    setError("");
    setMsg("");
    setTx(null);
    if (!info || !asset) return;
    const bad = validateAnchorAmount(amount, asset);
    if (bad) {
      setError(bad);
      return;
    }
    try {
      let signer = localSigner();
      if (!signer) {
        setBusy("Making a practice wallet…");
        const fresh = createLocalWallet();
        await fundDemoWallet(fresh.address);
        signer = localSigner();
        if (!signer) throw new Error("Could not make a practice wallet.");
      }
      if (kind === "deposit") {
        setBusy("Allowing the asset in your wallet…");
        await ensureTrustline(signer, asset);
      }
      setBusy("Logging in to the test anchor…");
      const token = await anchorAuth(info, signer);
      setBusy("Opening anchor window…");
      const flow = await startAnchorFlow(
        info,
        token,
        kind,
        asset.code,
        signer.publicKey(),
        amount,
      );
      sessionRef.current = { info, token, id: flow.id };
      const popup = window.open(flow.url, "obsyd-anchor", "width=520,height=760");
      if (!popup) {
        setMsg("Popup was blocked. Use the link below to open the anchor window.");
      }
      setTx({ id: flow.id, kind, status: "incomplete", more_info_url: flow.url });
      poll();
    } catch (e: any) {
      setError(String(e?.message || e));
    } finally {
      setBusy("");
    }
  }

  async function payAnchor() {
    setError("");
    const signer = localSigner();
    if (!signer || !asset || !tx) return;
    try {
      setBusy("Sending practice money to the anchor…");
      const hash = await sendToAnchor(signer, asset, amount, tx);
      setMsg(`Sent to anchor. Transaction ${hash.slice(0, 10)}…`);
      poll();
    } catch (e: any) {
      setError(String(e?.message || e));
    } finally {
      setBusy("");
    }
  }

  return (
    <WalletFrame title="Cash in / cash out" className="o-page-form">
      <div className="o-stack">
        <section className="o-card" style={{ borderLeft: "3px solid var(--accent)" }}>
          <div style={{ fontWeight: 800 }}>Practice cash — testnet only</div>
          <p className="o-muted" style={{ margin: "6px 0 0", lineHeight: 1.6, fontSize: "0.9rem" }}>
            This uses Stellar&apos;s public test anchor. No real cash moves and
            there is no naira yet. Real cash-out needs a licensed partner —
            that is on our roadmap, not live today.
          </p>
          <p className="o-muted" style={{ margin: "8px 0 0", lineHeight: 1.6, fontSize: "0.9rem" }}>
            Journey: cash in → save in your goal box → only your fingerprint
            opens it → cash out.
          </p>
        </section>

        <div className="o-row" style={{ gap: 10 }}>
          <button
            className={kind === "deposit" ? "o-btn o-btn-primary" : "o-btn"}
            style={{ flex: 1 }}
            onClick={() => setKind("deposit")}
          >
            Cash in
          </button>
          <button
            className={kind === "withdraw" ? "o-btn o-btn-primary" : "o-btn"}
            style={{ flex: 1 }}
            onClick={() => setKind("withdraw")}
          >
            Cash out
          </button>
        </div>

        <label className="o-stack" style={{ gap: 8 }}>
          <span className="o-label">Asset</span>
          <select
            className="o-input"
            value={asset?.code || ""}
            onChange={(e) => setAssetCode(e.target.value)}
            disabled={!info}
          >
            {assets.map((a) => (
              <option key={a.code} value={a.code}>
                {a.label} ({a.min}–{a.max})
              </option>
            ))}
          </select>
        </label>

        <label className="o-stack" style={{ gap: 8 }}>
          <span className="o-label">Amount</span>
          <input
            className="o-input"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>

        <button
          className="o-btn o-btn-primary o-btn-block"
          onClick={start}
          disabled={!!busy || !info}
        >
          {busy || (kind === "deposit" ? "Start practice cash-in" : "Start practice cash-out")}
        </button>

        {error ? (
          <div className="o-card" style={{ borderLeft: "3px solid var(--bad)" }}>
            <span className="o-muted" style={{ fontSize: "0.88rem" }}>⚠ {error}</span>
          </div>
        ) : null}
        {msg ? <div className="o-card-inset" style={{ fontSize: "0.88rem" }}>{msg}</div> : null}

        {tx ? (
          <section className="o-card o-stack" style={{ gap: 10 }}>
            <div className="o-label">Anchor status</div>
            <div style={{ fontWeight: 700 }}>{anchorStatusText(tx.status)}</div>
            <div className="o-muted o-mono" style={{ fontSize: "0.76rem", wordBreak: "break-all" }}>
              {tx.id}
            </div>
            {tx.more_info_url ? (
              <a className="o-btn o-btn-block" href={tx.more_info_url} target="_blank" rel="noreferrer">
                Open anchor window
              </a>
            ) : null}
            {kind === "withdraw" && tx.status === "pending_user_transfer_start" ? (
              <button className="o-btn o-btn-primary o-btn-block" onClick={payAnchor} disabled={!!busy}>
                {busy || "Send practice money to anchor"}
              </button>
            ) : null}
            {tx.status === "completed" && kind === "deposit" ? (
              <Link href="/goals" className="o-btn o-btn-primary o-btn-block">
                Now save it in a goal box
              </Link>
            ) : null}
          </section>
        ) : null}
      </div>
    </WalletFrame>
  );
}
