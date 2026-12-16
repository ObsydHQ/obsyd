"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { WalletFrame } from "@/components/WalletFrame";
import { PriceEstimate } from "@/components/PriceEstimate";
import { QrCode } from "@/components/QrCode";
import { certificateHref, certificateLink } from "@/lib/share";
import { IconFingerprint, IconShield } from "@/components/Icons";
import { savedAddress } from "@/lib/wallet";
import {
  EMERGENCY_WAIT_DEMO_SECS,
  canWithdraw,
  cancelEmergency,
  computeStreak,
  depositToGoal,
  emergencyReadyAt,
  fromUnits,
  getCertificate,
  getGoal,
  isGoalVaultConfigured,
  loadGoalMeta,
  parseGoalAsset,
  progressPct,
  requestEmergency,
  saveGoalMeta,
  signPathFor,
  supportLink,
  timeLeftLabel,
  toUnits,
  weeklyPlan,
  withdrawGoal,
  type Certificate,
  type Goal,
  type GoalMeta,
} from "@/lib/goalvault";
import {
  ContractNotSetCard,
  MsgCard,
  ProgressBar,
  RoundUpDemo,
  copyText,
  fmtDate,
  fmtDateTime,
  fmtAmount,
  AllowUsdcButton,
  ReminderButton,
  shortAddr,
  txUrl,
} from "../ui";
import { AutoSaveCard } from "../autosave-ui";

export default function GoalDetail({ params }: { params: { id: string } }) {
  return (
    <Suspense fallback={<WalletFrame title="Goal"><div className="o-card o-muted">Loading goal…</div></WalletFrame>}>
      <GoalDetailInner goalId={params.id} />
    </Suspense>
  );
}

function GoalDetailInner({ goalId }: { goalId: string }) {
  const asset = parseGoalAsset(useSearchParams().get("asset"));
  const configured = isGoalVaultConfigured(asset);
  const [goal, setGoal] = useState<Goal | null>(null);
  const [cert, setCert] = useState<Certificate | null>(null);
  const [meta, setMeta] = useState<GoalMeta>({});
  const [me, setMe] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [amount, setAmount] = useState("");
  const [confirm, setConfirm] = useState<"" | "withdraw" | "emergency">("");
  const [copied, setCopied] = useState("");
  const [nowSecs, setNowSecs] = useState(() => Math.floor(Date.now() / 1000));

  const load = useCallback(async () => {
    setMe(savedAddress());
    setMeta(loadGoalMeta(goalId, asset));
    if (!configured) {
      setLoading(false);
      return;
    }
    try {
      const g = await getGoal(goalId, asset);
      setGoal(g);
      setCert(g.withdrawn ? await getCertificate(goalId, asset) : null);
      setError("");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not load this goal. Check the link and your connection.",
      );
    } finally {
      setLoading(false);
    }
  }, [configured, goalId, asset]);

  useEffect(() => {
    void load();
  }, [load]);

  // Tick once a second so emergency / unlock countdowns stay honest.
  useEffect(() => {
    const t = setInterval(() => setNowSecs(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);

  const run = async (label: string, fn: () => Promise<string>) => {
    setBusy(label);
    setError("");
    setNotice("");
    try {
      const msg = await fn();
      setNotice(msg);
      setConfirm("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Nothing was sent.");
    } finally {
      setBusy("");
    }
  };

  const deposit = () =>
    run("deposit", async () => {
      let stroops: bigint;
      try {
        stroops = toUnits(amount);
      } catch {
        throw new Error(`Enter an amount like 5 or 2.50 ${asset}.`);
      }
      const res = await depositToGoal({ goalId, amountStroops: stroops, asset });
      setAmount("");
      return `Saved. New balance: ${fromUnits(res.newBalance)} ${asset}. Tx ${res.hash.slice(0, 10)}…`;
    });

  const withdraw = () =>
    run("withdraw", async () => {
      const res = await withdrawGoal(goalId, asset);
      return `Box opened. ${fromUnits(res.amount)} ${asset} went back to the owner wallet. Tx ${res.hash.slice(0, 10)}…`;
    });

  const emergency = () =>
    run("emergency", async () => {
      const res = await requestEmergency(goalId, asset);
      return `Emergency opening requested. You can open after ${fmtDateTime(res.readyAt)}. You can cancel any time before that.`;
    });

  const cancel = () =>
    run("cancel", async () => {
      await cancelEmergency(goalId, asset);
      return "Emergency request cancelled. Your box stays locked until unlock day.";
    });

  const copySupport = async () => {
    const link = supportLink(window.location.origin, goalId, !!meta.privateGoal, asset);
    const ok = await copyText(link);
    setCopied(ok ? "copied" : link);
  };

  const togglePrivate = () => {
    setMeta(saveGoalMeta(goalId, { privateGoal: !meta.privateGoal }, asset));
    setCopied("");
  };

  if (!configured) {
    return (
      <WalletFrame title="Goal">
        <div className="o-stack">
          <ContractNotSetCard />
          <RoundUpDemo />
          <Link href="/goals" className="o-btn o-btn-block" style={{ textAlign: "center" }}>
            Back to goals
          </Link>
        </div>
      </WalletFrame>
    );
  }

  if (loading) {
    return (
      <WalletFrame title="Goal">
        <div className="o-card o-muted">Loading goal…</div>
      </WalletFrame>
    );
  }

  if (!goal) {
    return (
      <WalletFrame title="Goal">
        <div className="o-stack">
          <MsgCard kind="bad" title="Goal not found">
            {error || "This goal could not be loaded."}
          </MsgCard>
          <Link href="/goals" className="o-btn o-btn-block" style={{ textAlign: "center" }}>
            Back to goals
          </Link>
        </div>
      </WalletFrame>
    );
  }

  const isOwner = !!me && goal.owner === me;
  const isPrivate = !!meta.privateGoal;
  const hidden = isPrivate && !isOwner;
  const check = canWithdraw(goal, nowSecs);
  const readyAt = emergencyReadyAt(goal);
  const plan = weeklyPlan(goal.target, goal.balance, goal.unlockAt, nowSecs, asset);
  const streak = computeStreak(meta.depositDates ?? [], Date.now());
  const pct = progressPct(goal);
  let ownerPath: "passkey" | "device" | null = null;
  try {
    ownerPath = signPathFor(goal.owner);
  } catch {
    ownerPath = null;
  }
  const openLabel =
    ownerPath === "passkey"
      ? "Open with fingerprint"
      : "Open with device wallet (fallback)";
  const waitLabel =
    goal.emergencyWaitSecs === EMERGENCY_WAIT_DEMO_SECS
      ? "60 seconds (demo wait)"
      : goal.emergencyWaitSecs >= 3600
        ? `${Math.round(goal.emergencyWaitSecs / 3600)} hours`
        : `${Math.round(goal.emergencyWaitSecs / 60)} minutes`;

  return (
    <WalletFrame title="Goal">
      <div className="o-stack o-goal-detail">
        {/* ── summary ─────────────────────────────────────────────── */}
        <div className="o-card o-stack" style={{ gap: 12 }}>
          <div className="o-between">
            <div style={{ fontWeight: 800, fontSize: "1.15rem" }}>
              {hidden ? "Private goal" : goal.name}
            </div>
            <span className="o-pill">
              {goal.withdrawn
                ? "Opened"
                : check.ok
                  ? "Ready to open"
                  : readyAt
                    ? "Emergency waiting"
                    : "Locked"}
            </span>
          </div>
          <div style={{ fontSize: "1rem" }}>
            <strong>{fmtAmount(goal.balance, asset, hidden)}</strong>{" "}
            <span className="o-muted">of {fmtAmount(goal.target, asset, hidden)}</span>
            {!hidden ? <span className="o-muted"> · {Math.floor(pct)}%</span> : null}
          </div>
          {!hidden ? <ProgressBar pct={pct} /> : null}
          {!hidden ? <PriceEstimate stroops={goal.balance} asset={asset} variant="full" /> : null}
          <div className="o-muted" style={{ fontSize: "0.84rem", lineHeight: 1.6 }}>
            Unlock day: <strong style={{ color: "var(--text)" }}>{fmtDate(goal.unlockAt)}</strong>
            {nowSecs < goal.unlockAt && !goal.withdrawn
              ? ` (${timeLeftLabel(goal.unlockAt, nowSecs)})`
              : ""}
            <br />
            Owner: <span className="o-mono">{shortAddr(goal.owner)}</span>
            {isOwner ? " (you)" : ""}
            <br />
            Emergency wait: {waitLabel}
          </div>
          {isOwner && !goal.withdrawn ? (
            <>
            <p className="o-muted" style={{ margin: 0, fontSize: "0.86rem", lineHeight: 1.55 }}>
              {plan.note}
              {streak.currentWeeks > 0
                ? ` Saving streak: ${streak.currentWeeks} ${streak.currentWeeks === 1 ? "week" : "weeks"}${streak.savedThisWeek ? " — saved this week." : " — save this week to keep it."}`
                : ""}
            </p>
            <ReminderButton
              goalName={goal.name}
              perWeekLabel={`${fromUnits(plan.perWeek)} ${asset}`}
              unlockAtSecs={goal.unlockAt}
            />
            </>
          ) : null}
        </div>

        {notice ? <MsgCard kind="good" title="Done">{notice}</MsgCard> : null}
        {error ? <MsgCard kind="bad" title="Not done">{error}</MsgCard> : null}

        {/* ── certificate ─────────────────────────────────────────── */}
        {goal.withdrawn ? (
          <div className="o-card o-stack" style={{ gap: 10, borderLeft: "3px solid var(--good)" }}>
            <div className="o-row">
              <IconShield width={18} height={18} />
              <strong>Saving certificate</strong>
            </div>
            {cert ? (
              <div className="o-muted" style={{ fontSize: "0.88rem", lineHeight: 1.65 }}>
                <strong style={{ color: "var(--text)" }}>{cert.name}</strong> — saved{" "}
                {fromUnits(cert.amount)} {asset} of {fromUnits(cert.target)} {asset} target.
                <br />
                {cert.targetMet ? "Target reached. Well done." : "Opened before the target was reached."}
                <br />
                {cert.wasEmergency ? "Opened through the emergency wait." : "Opened on or after unlock day."}
                <br />
                Finished {fmtDate(cert.completedAt)}.
              </div>
            ) : (
              <p className="o-muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                This goal is opened. The certificate is still loading from the chain.
              </p>
            )}
            <div className="o-row" style={{ flexWrap: "wrap" }}>
              <Link
                href={certificateHref(goalId, asset, isPrivate)}
                className="o-btn o-btn-primary"
                style={{ flex: 1, textAlign: "center" }}
              >
                View + share certificate
              </Link>
              <button
                className="o-btn"
                style={{ flex: 1 }}
                onClick={async () => {
                  const ok = await copyText(
                    certificateLink(window.location.origin, goalId, asset, isPrivate),
                  );
                  setCopied(ok ? "cert-copied" : "cert-manual");
                }}
              >
                {copied === "cert-copied" ? "Certificate link copied" : "Copy certificate link"}
              </button>
            </div>
            {isPrivate ? (
              <p className="o-muted" style={{ margin: 0, fontSize: "0.78rem", lineHeight: 1.5 }}>
                This goal is private, so the shared certificate page hides
                the name and amount. On-chain data is still public.
              </p>
            ) : null}
            {meta.certificateTxHash ? (
              <a className="o-btn o-btn-block" href={txUrl(meta.certificateTxHash)} target="_blank" rel="noreferrer">
                View opening transaction
              </a>
            ) : null}
            <div className="o-card-inset" style={{ padding: 14, fontSize: "0.84rem", lineHeight: 1.55 }}>
              <strong>Naira cash-out — demo / roadmap only.</strong>{" "}
              <span className="o-muted">
                There is no payout partner yet, so {asset} cannot be turned into
                naira inside this app today. When a licensed partner is added,
                cash-out will appear here with its real rate and fees shown
                before you confirm.
              </span>
              <Link href="/cash" className="o-btn o-btn-block" style={{ marginTop: 10 }}>
                Try practice cash-out (test anchor)
              </Link>
            </div>
          </div>
        ) : (
          <>
            {/* ── save / support deposit ────────────────────────────── */}
            <div className="o-card o-stack" style={{ gap: 12 }}>
              <div>
                <div className="o-label">{isOwner ? "Save into this goal" : "Add support"}</div>
                <p className="o-muted" style={{ margin: "6px 0 0", fontSize: "0.84rem", lineHeight: 1.55 }}>
                  {isOwner
                    ? "Money you add is locked with the rest until unlock day. Only you can open the box."
                    : "You can add money to this goal. You cannot remove money — only the owner can open the box, on or after unlock day."}
                </p>
              </div>
              {asset === "USDC" && me ? <AllowUsdcButton address={me} /> : null}
              <Link href="/cash" className="o-btn o-btn-block">
                Need practice money first? Cash in
              </Link>
              <label className="o-stack" style={{ gap: 6 }}>
                <span className="o-label">Amount ({asset})</span>
                <input
                  className="o-input"
                  inputMode="decimal"
                  placeholder="5.00"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </label>
              <button
                className="o-btn o-btn-primary o-btn-block"
                onClick={() => void deposit()}
                disabled={!!busy || !amount}
              >
                {busy === "deposit"
                  ? "Saving…"
                  : isOwner && ownerPath === "passkey"
                    ? "Save with fingerprint"
                    : isOwner
                      ? "Save with device wallet (fallback)"
                      : "Add support"}
              </button>
            </div>

            <AutoSaveCard goal={goal} isOwner={isOwner} onChanged={() => void load()} />

            {/* ── family link + private ─────────────────────────────── */}
            {isOwner ? (
              <div className="o-card o-stack" style={{ gap: 12 }}>
                <div>
                  <div className="o-label">Family support link</div>
                  <p className="o-muted" style={{ margin: "6px 0 0", fontSize: "0.84rem", lineHeight: 1.55 }}>
                    Share this link so family can add money. They can only add —
                    they can never remove money or open the box.
                    {isPrivate
                      ? " This goal is private, so the link shows a plain “support this goal” page with no name or balance."
                      : " The link page shows the goal name and progress."}
                  </p>
                </div>
                <div className="o-row" style={{ flexWrap: "wrap" }}>
                  <button className="o-btn" style={{ flex: 1 }} onClick={() => void copySupport()}>
                    {copied === "copied" ? "Link copied" : "Copy family link"}
                  </button>
                  <button className="o-btn o-btn-ghost" onClick={togglePrivate} aria-pressed={isPrivate}>
                    {isPrivate ? "Private: on" : "Make private"}
                  </button>
                </div>
                {copied && copied !== "copied" ? (
                  <p className="o-muted o-mono" style={{ margin: 0, fontSize: "0.72rem", wordBreak: "break-all" }}>
                    Copy this link: {copied}
                  </p>
                ) : null}
                <div style={{ textAlign: "center" }}>
                  <QrCode
                    value={supportLink(
                      typeof window !== "undefined" ? window.location.origin : "",
                      goalId,
                      isPrivate,
                      asset,
                    )}
                    size={170}
                    label="QR code for the family support link"
                  />
                  <p className="o-muted" style={{ margin: "8px 0 0", fontSize: "0.78rem", lineHeight: 1.5 }}>
                    Family can scan this QR code to open the support page.
                    Add-only: scanning can never take money out.
                  </p>
                </div>
                <p className="o-muted" style={{ margin: 0, fontSize: "0.74rem", lineHeight: 1.5 }}>
                  Private hides the name and balance in this app and in the
                  family link only. On-chain data is public.
                </p>
              </div>
            ) : null}

            {/* ── open / emergency ──────────────────────────────────── */}
            {isOwner ? (
              <div className="o-card o-stack" style={{ gap: 12 }}>
                <div className="o-label">Open the box</div>
                <p className="o-muted" style={{ margin: 0, fontSize: "0.86rem", lineHeight: 1.55 }}>
                  {check.reason}
                </p>
                {readyAt && !check.ok ? (
                  <p style={{ margin: 0, fontSize: "0.92rem" }}>
                    Emergency opening {timeLeftLabel(readyAt, nowSecs)} — ready{" "}
                    {fmtDateTime(readyAt)}.
                  </p>
                ) : null}

                {confirm === "withdraw" ? (
                  <div className="o-stack" style={{ gap: 10 }}>
                    <p style={{ margin: 0, fontSize: "0.9rem", lineHeight: 1.55 }}>
                      Open now? The full {fmtAmount(goal.balance, asset)} goes back to
                      your owner wallet and this goal closes.
                    </p>
                    <div className="o-row">
                      <button
                        className="o-btn o-btn-primary"
                        style={{ flex: 1 }}
                        onClick={() => void withdraw()}
                        disabled={!!busy}
                      >
                        {busy === "withdraw" ? "Opening…" : "Yes, open it"}
                      </button>
                      <button className="o-btn" onClick={() => setConfirm("")} disabled={!!busy}>
                        Not yet
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    className="o-btn o-btn-primary o-btn-block"
                    onClick={() => setConfirm("withdraw")}
                    disabled={!check.ok || !!busy}
                  >
                    <IconFingerprint width={16} height={16} /> {openLabel}
                  </button>
                )}
                {!check.ok ? (
                  <p className="o-muted" style={{ margin: 0, fontSize: "0.78rem", lineHeight: 1.5 }}>
                    Early opening is blocked by the contract itself, not just
                    this screen. That lock is what protects the saving.
                  </p>
                ) : null}

                {nowSecs < goal.unlockAt ? (
                  readyAt ? (
                    <button
                      className="o-btn o-btn-block"
                      onClick={() => void cancel()}
                      disabled={!!busy}
                    >
                      {busy === "cancel" ? "Cancelling…" : "Cancel emergency request"}
                    </button>
                  ) : confirm === "emergency" ? (
                    <div className="o-stack" style={{ gap: 10 }}>
                      <p style={{ margin: 0, fontSize: "0.9rem", lineHeight: 1.55 }}>
                        Start the emergency wait of {waitLabel}? After the
                        wait you can open early. You can cancel any time
                        before the wait ends.
                      </p>
                      <div className="o-row">
                        <button
                          className="o-btn"
                          style={{ flex: 1 }}
                          onClick={() => void emergency()}
                          disabled={!!busy}
                        >
                          {busy === "emergency" ? "Starting wait…" : "Yes, start the wait"}
                        </button>
                        <button className="o-btn o-btn-ghost" onClick={() => setConfirm("")} disabled={!!busy}>
                          Keep it locked
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      className="o-btn o-btn-block"
                      onClick={() => setConfirm("emergency")}
                      disabled={!!busy}
                    >
                      Emergency? Start the {waitLabel} wait
                    </button>
                  )
                ) : null}
              </div>
            ) : (
              <MsgCard kind="info" title="Only the owner can open this box">
                This goal belongs to another wallet. You can add support
                above, but opening needs the owner fingerprint after unlock
                day ({fmtDate(goal.unlockAt)}).
              </MsgCard>
            )}

            {isOwner ? (
              <RoundUpDemo goalId={goalId} asset={asset} canDeposit onDeposited={() => void load()} />
            ) : null}
          </>
        )}

        <Link href="/goals" className="o-btn o-btn-ghost o-btn-block" style={{ textAlign: "center" }}>
          Back to goals
        </Link>
      </div>
    </WalletFrame>
  );
}
