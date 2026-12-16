"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { WalletFrame } from "@/components/WalletFrame";
import { IconShield } from "@/components/Icons";
import { createLocalWallet, fundDemoWallet, localSigner } from "@/lib/wallet";
import { PriceEstimate } from "@/components/PriceEstimate";
import {
  fromUnits,
  getGoal,
  isGoalVaultConfigured,
  loadGoalMeta,
  parseGoalAsset,
  progressPct,
  supportDeposit,
  toUnits,
  type Goal,
} from "@/lib/goalvault";
import {
  VARIAL_INSTALL_URL,
  connectVarial,
  varialAllowUsdc,
  varialSupportDeposit,
} from "@/lib/varial";
import { hasUsdcTrustline } from "@/lib/goalvault";
import {
  ContractNotSetCard,
  MsgCard,
  ProgressBar,
  fmtDate,
  fmtAmount,
  AllowUsdcButton,
  shortAddr,
  txUrl,
} from "../../goals/ui";

function SupportInner({ goalId }: { goalId: string }) {
  const search = useSearchParams();
  const asset = parseGoalAsset(search.get("asset"));
  const configured = isGoalVaultConfigured(asset);
  // Private goals show a plain page: no name, no balance, no progress.
  // The flag comes from the link (?private=1) or this device's own setting.
  const [isPrivate, setIsPrivate] = useState(search.get("private") === "1");
  const [goal, setGoal] = useState<Goal | null>(null);
  const [from, setFrom] = useState("");
  const [amount, setAmount] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ hash: string; newBalance: bigint } | null>(null);
  const [makingWallet, setMakingWallet] = useState(false);
  // Payer choice: device test wallet, or the supporter's own Varial
  // (formerly Freighter) wallet. Both are add-only.
  const [payer, setPayer] = useState<"device" | "varial">("device");
  const [varialAddr, setVarialAddr] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [varialMsg, setVarialMsg] = useState("");
  const [needsTrustline, setNeedsTrustline] = useState(false);

  const load = useCallback(async () => {
    const signer = localSigner();
    setFrom(signer ? signer.publicKey() : "");
    if (loadGoalMeta(goalId, asset).privateGoal) setIsPrivate(true);
    if (!configured) {
      setLoading(false);
      return;
    }
    try {
      // Read the goal to know if it is still open. For a private goal we
      // deliberately never render its name, balance, or owner below.
      setGoal(await getGoal(goalId, asset));
      setError("");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "This support link could not be loaded. Check the link and your connection.",
      );
    } finally {
      setLoading(false);
    }
  }, [configured, goalId, asset]);

  useEffect(() => {
    void load();
  }, [load]);

  // Fresh visitor with no Obsyd wallet: make a free test wallet on this
  // device and fund it with test money, right here on the support page.
  // A Varial signer plugs in beside this — same add-only deposit, signed
  // in the supporter's own wallet extension.
  const makeWallet = async () => {
    setMakingWallet(true);
    setError("");
    try {
      const { address } = createLocalWallet();
      await fundDemoWallet(address);
      setFrom(address);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not make a test wallet. Check your connection and try again.",
      );
    } finally {
      setMakingWallet(false);
    }
  };

  const connect = async () => {
    setConnecting(true);
    setVarialMsg("");
    setError("");
    try {
      const { address } = await connectVarial();
      setVarialAddr(address);
      setPayer("varial");
      if (asset === "USDC") setNeedsTrustline(!(await hasUsdcTrustline(address)));
    } catch (err) {
      setVarialMsg(err instanceof Error ? err.message : "Could not connect Varial.");
    } finally {
      setConnecting(false);
    }
  };

  const allowUsdcVarial = async () => {
    setConnecting(true);
    setVarialMsg("");
    try {
      await varialAllowUsdc(varialAddr);
      setNeedsTrustline(false);
      setVarialMsg("USDC allowed. You can add practice-dollar support now.");
    } catch (err) {
      setVarialMsg(err instanceof Error ? err.message : "Could not allow USDC.");
    } finally {
      setConnecting(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setDone(null);
    let stroops: bigint;
    try {
      stroops = toUnits(amount);
    } catch {
      setError(`Enter an amount like 5 or 2.50 ${asset}.`);
      return;
    }
    if (stroops <= 0n) {
      setError("Enter an amount above zero.");
      return;
    }
    setBusy(true);
    try {
      const res =
        payer === "varial" && varialAddr
          ? await varialSupportDeposit({ from: varialAddr, goalId, amountStroops: stroops, asset })
          : await supportDeposit({ goalId, amountStroops: stroops, asset });
      setDone({ hash: res.hash, newBalance: res.newBalance });
      setAmount("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add support. Nothing was sent.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <WalletFrame title="Support a goal">
      <div className="o-stack o-support-stack">
        <div className="o-card o-stack" style={{ gap: 12 }}>
          <div className="o-row">
            <span
              style={{
                width: 40,
                height: 40,
                borderRadius: "50%",
                display: "grid",
                placeItems: "center",
                background: "var(--accent-soft)",
                color: "var(--accent-hi)",
                flexShrink: 0,
              }}
            >
              <IconShield width={18} height={18} />
            </span>
            <div>
              <div style={{ fontWeight: 700 }}>
                {isPrivate
                  ? "Support this goal"
                  : goal
                    ? `Support “${goal.name}”`
                    : "Support this goal"}
              </div>
              <div className="o-muted" style={{ fontSize: "0.84rem", lineHeight: 1.55 }}>
                You can add money to this locked savings goal. You cannot
                remove money — only the owner can open the box, with their
                fingerprint, on or after unlock day.
              </div>
            </div>
          </div>

          {!isPrivate && goal && !loading ? (
            <>
              <div style={{ fontSize: "0.95rem" }}>
                <strong>{fmtAmount(goal.balance, asset)}</strong>{" "}
                <span className="o-muted">
                  of {fmtAmount(goal.target, asset)} · {Math.floor(progressPct(goal))}%
                </span>
              </div>
              <ProgressBar pct={progressPct(goal)} />
              <div>
                <PriceEstimate stroops={goal.balance} asset={asset} />
              </div>
              <p className="o-muted" style={{ margin: 0, fontSize: "0.84rem", lineHeight: 1.55 }}>
                Locked until {fmtDate(goal.unlockAt)}. Every amount you add
                is locked with the rest until then.
              </p>
            </>
          ) : null}
          {isPrivate ? (
            <p className="o-muted" style={{ margin: 0, fontSize: "0.84rem", lineHeight: 1.55 }}>
              This is a private goal, so its name and balance are not shown
              here. Your support still goes into the same locked box.
            </p>
          ) : null}
        </div>

        {!configured ? (
          <ContractNotSetCard />
        ) : loading ? (
          <div className="o-card o-muted">Loading…</div>
        ) : goal?.withdrawn ? (
          <MsgCard kind="info" title="This goal is already opened">
            The owner has opened the box, so support can no longer be added.
            Thank you for wanting to help.
          </MsgCard>
        ) : (
          <form className="o-card o-stack" style={{ gap: 14 }} onSubmit={submit}>
            <label className="o-stack" style={{ gap: 8 }}>
              <span className="o-label">Your support ({asset}){asset === "USDC" ? " — practice dollars" : ""}</span>
              <input
                className="o-input"
                inputMode="decimal"
                placeholder="5.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                required
              />
            </label>

            <div className="o-stack" style={{ gap: 10 }}>
              <span className="o-label">Pay with</span>
              {varialAddr ? (
                <p className="o-muted" style={{ margin: 0, fontSize: "0.84rem", lineHeight: 1.55 }}>
                  Connected: <strong>Varial (formerly Freighter)</strong>{" "}
                  <span className="o-mono">{shortAddr(varialAddr)}</span> on testnet.
                  You sign in your own wallet. Add-only — you cannot remove money.
                </p>
              ) : (
                <>
                  <button type="button" className="o-btn o-btn-block" onClick={() => void connect()} disabled={connecting}>
                    {connecting ? "Opening Varial…" : "Connect Varial (formerly Freighter)"}
                  </button>
                  <p className="o-muted" style={{ margin: 0, fontSize: "0.78rem", lineHeight: 1.5 }}>
                    Already have a Stellar wallet? Support from it — no Obsyd
                    account needed. No Varial yet?{" "}
                    <a href={VARIAL_INSTALL_URL} target="_blank" rel="noreferrer" style={{ color: "var(--accent-hi)" }}>
                      Get it free
                    </a>
                    , or use the free test wallet below.
                  </p>
                </>
              )}
              {varialMsg ? (
                <p className="o-muted" style={{ margin: 0, fontSize: "0.82rem", lineHeight: 1.55 }}>{varialMsg}</p>
              ) : null}
              {payer === "varial" && asset === "USDC" && needsTrustline ? (
                <button type="button" className="o-btn o-btn-block" onClick={() => void allowUsdcVarial()} disabled={connecting}>
                  {connecting ? "Opening Varial…" : "Allow USDC with Varial"}
                </button>
              ) : null}
              {varialAddr && from ? (
                <button type="button" className="o-btn o-btn-block" onClick={() => setPayer(payer === "varial" ? "device" : "varial")}>
                  {payer === "varial" ? "Use device test wallet instead" : "Use Varial instead"}
                </button>
              ) : null}
            </div>

            {asset === "USDC" && from && payer === "device" ? <AllowUsdcButton address={from} /> : null}
            {payer === "varial" && varialAddr ? null : from ? (
              <p className="o-muted" style={{ margin: 0, fontSize: "0.82rem", lineHeight: 1.55 }}>
                Paid from your device wallet{" "}
                <span className="o-mono">{shortAddr(from)}</span>. No
                fingerprint of the owner is needed to add support.
              </p>
            ) : (
              <div className="o-stack" style={{ gap: 10 }}>
                <p className="o-muted" style={{ margin: 0, fontSize: "0.84rem", lineHeight: 1.55 }}>
                  New here? You do not need the owner&apos;s fingerprint, and
                  you do not need an Obsyd account to look at this goal. To
                  add support, make a free test wallet on this device — it
                  comes with test money, no real money involved.
                </p>
                <button
                  type="button"
                  className="o-btn o-btn-block"
                  onClick={() => void makeWallet()}
                  disabled={makingWallet}
                >
                  {makingWallet ? "Making your test wallet…" : "Make a free test wallet"}
                </button>
                <p className="o-muted" style={{ margin: 0, fontSize: "0.78rem", lineHeight: 1.5 }}>
                  Already have an Obsyd wallet? Open{" "}
                  <Link href="/dashboard" style={{ color: "var(--accent-hi)" }}>Home</Link>{" "}
                  to load it, then come back to this link.
                </p>
              </div>
            )}

            {error ? <MsgCard kind="bad" title="Not sent">{error}</MsgCard> : null}
            {done ? (
              <MsgCard kind="good" title="Support added. Thank you.">
                {isPrivate
                  ? "Your money is now locked in the goal with the rest."
                  : `New balance: ${fromUnits(done.newBalance)} ${asset}.`}{" "}
                <a href={txUrl(done.hash)} target="_blank" rel="noreferrer" style={{ color: "var(--accent-hi)" }}>
                  View transaction
                </a>
              </MsgCard>
            ) : null}

            <button
              type="submit"
              className="o-btn o-btn-primary o-btn-block"
              disabled={busy || !amount || (payer === "varial" ? !varialAddr : !from)}
            >
              {busy ? "Adding support…" : payer === "varial" ? "Add support with Varial" : "Add support"}
            </button>
            <p className="o-muted" style={{ margin: 0, fontSize: "0.76rem", lineHeight: 1.5 }}>
              Add-only, by contract: this page has no way to take money out,
              and neither does the owner before unlock day.
            </p>
          </form>
        )}
      </div>
    </WalletFrame>
  );
}

export default function Support({ params }: { params: { id: string } }) {
  return (
    <Suspense
      fallback={
        <WalletFrame title="Support a goal">
          <div className="o-card o-muted">Loading…</div>
        </WalletFrame>
      }
    >
      <SupportInner goalId={params.id} />
    </Suspense>
  );
}
