"use client";

// Shared GoalVault screen pieces. Plain, simple English on purpose.
import { useMemo, useState } from "react";
import { config } from "@/lib/config";
import {
  depositToGoal,
  fromUnits,
  roundUp,
  toUnits,
  weeklyPlan,
} from "@/lib/goalvault";

export const fmtXlm = (stroops: bigint, hide = false) =>
  hide ? "••• XLM" : `${fromUnits(stroops)} XLM`;

export const fmtDate = (secs: number) =>
  new Date(secs * 1000).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

export const fmtDateTime = (secs: number) =>
  new Date(secs * 1000).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });

export const shortAddr = (a: string) =>
  a.length > 14 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a;

export const txUrl = (hash: string) =>
  `https://stellar.expert/explorer/${config.network === "public" ? "public" : "testnet"}/tx/${hash}`;

export function ProgressBar({ pct }: { pct: number }) {
  return (
    <div
      aria-hidden
      style={{
        height: 10,
        borderRadius: 999,
        background: "var(--bg-2)",
        boxShadow: "var(--shadow-inset-sm)",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          width: `${Math.max(0, Math.min(100, pct))}%`,
          height: "100%",
          borderRadius: 999,
          background: "linear-gradient(90deg, var(--accent-lo), var(--accent-hi))",
          transition: "width 0.4s var(--ease)",
        }}
      />
    </div>
  );
}

export function MsgCard({
  kind,
  title,
  children,
}: {
  kind: "good" | "bad" | "info";
  title: string;
  children?: React.ReactNode;
}) {
  const color =
    kind === "good" ? "var(--good)" : kind === "bad" ? "var(--bad)" : "var(--accent-hi)";
  return (
    <div className="o-card" style={{ borderLeft: `3px solid ${color}` }} role={kind === "bad" ? "alert" : undefined}>
      <div style={{ fontWeight: 700 }}>{title}</div>
      {children ? (
        <div className="o-muted" style={{ fontSize: "0.85rem", marginTop: 4, lineHeight: 1.5 }}>
          {children}
        </div>
      ) : null}
    </div>
  );
}

export function ContractNotSetCard() {
  return (
    <MsgCard kind="info" title="GoalVault contract is not set yet">
      Goals cannot be created or opened on-chain until the savings contract
      address is added to the app setup (<span className="o-mono">NEXT_PUBLIC_GOALVAULT_CONTRACT</span>).
      Nothing here is fake-saved. You can still try the save helper and the
      round-up demo below.
    </MsgCard>
  );
}

/** Weekly save helper demo: works with no contract and no wallet. */
export function SaveHelperDemo() {
  const [target, setTarget] = useState("100");
  const [weeks, setWeeks] = useState("10");
  const plan = useMemo(() => {
    try {
      const now = Math.floor(Date.now() / 1000);
      const w = Math.max(1, Math.min(520, Math.floor(Number(weeks) || 0)));
      return weeklyPlan(toUnits(target || "0"), 0n, now + w * 7 * 24 * 3600, now);
    } catch {
      return null;
    }
  }, [target, weeks]);
  return (
    <div className="o-card o-stack" style={{ gap: 12 }}>
      <div>
        <div className="o-label">Save helper</div>
        <p className="o-muted" style={{ fontSize: "0.85rem", margin: "6px 0 0", lineHeight: 1.5 }}>
          Tell it your target and your time. It splits the saving into small
          weekly steps. Miss a week and the step grows a little — no penalty.
        </p>
      </div>
      <div className="o-row" style={{ alignItems: "flex-end" }}>
        <label className="o-stack" style={{ gap: 6, flex: 1 }}>
          <span className="o-label">Target (XLM)</span>
          <input className="o-input" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} />
        </label>
        <label className="o-stack" style={{ gap: 6, flex: 1 }}>
          <span className="o-label">Weeks</span>
          <input className="o-input" inputMode="numeric" value={weeks} onChange={(e) => setWeeks(e.target.value)} />
        </label>
      </div>
      {plan && plan.remaining > 0n ? (
        <p style={{ margin: 0, fontSize: "0.92rem", lineHeight: 1.5 }}>{plan.note}</p>
      ) : (
        <p className="o-muted" style={{ margin: 0, fontSize: "0.85rem" }}>
          Enter a target above zero to see your weekly step.
        </p>
      )}
    </div>
  );
}

/**
 * Round-up demo. Calculation only — no card or bank is connected. When a
 * goal id is given and the contract is set, the user can confirm a real
 * deposit of the round-up amount into that goal.
 */
export function RoundUpDemo({
  goalId,
  canDeposit = false,
  onDeposited,
}: {
  goalId?: string;
  canDeposit?: boolean;
  onDeposited?: () => void;
}) {
  const [spend, setSpend] = useState("3.40");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const result = useMemo(() => {
    try {
      return roundUp(spend);
    } catch {
      return null;
    }
  }, [spend]);

  const saveIt = async () => {
    if (!goalId || !result || result.save <= 0n) return;
    setBusy(true);
    setMsg("");
    try {
      const res = await depositToGoal({ goalId, amountStroops: result.save });
      setMsg(`Saved ${fromUnits(result.save)} XLM to your goal. Tx ${res.hash.slice(0, 10)}…`);
      onDeposited?.();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Could not save the round-up.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="o-card o-stack" style={{ gap: 12 }}>
      <div>
        <div className="o-label">Round-up · demo</div>
        <p className="o-muted" style={{ fontSize: "0.85rem", margin: "6px 0 0", lineHeight: 1.5 }}>
          Demo only: no card or bank is connected, so nothing rounds up by
          itself. This shows what a round-up <em>would</em> save.
        </p>
      </div>
      <label className="o-stack" style={{ gap: 6 }}>
        <span className="o-label">You spend (XLM)</span>
        <input className="o-input" inputMode="decimal" value={spend} onChange={(e) => setSpend(e.target.value)} />
      </label>
      {result ? (
        <p style={{ margin: 0, fontSize: "0.92rem", lineHeight: 1.5 }}>
          {result.save > 0n ? (
            <>
              Round {fromUnits(result.spend)} up to {fromUnits(result.roundedTo)} XLM and{" "}
              <strong>save {fromUnits(result.save)} XLM</strong>.
            </>
          ) : (
            <>That is already a whole number of XLM, so the round-up saves 0.</>
          )}
        </p>
      ) : (
        <p className="o-muted" style={{ margin: 0, fontSize: "0.85rem" }}>Enter a valid amount.</p>
      )}
      {goalId && canDeposit && result && result.save > 0n ? (
        <button className="o-btn o-btn-block" onClick={saveIt} disabled={busy}>
          {busy ? "Saving…" : `Save ${fromUnits(result.save)} XLM to this goal`}
        </button>
      ) : null}
      {msg ? (
        <p className="o-muted" style={{ margin: 0, fontSize: "0.82rem", lineHeight: 1.5 }}>{msg}</p>
      ) : null}
    </div>
  );
}

/** Copy text, with a plain fallback message if the clipboard is blocked. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
