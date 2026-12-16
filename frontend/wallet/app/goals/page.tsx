"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { WalletFrame } from "@/components/WalletFrame";
import { PriceEstimate } from "@/components/PriceEstimate";
import { certificateHref } from "@/lib/share";
import { IconShield } from "@/components/Icons";
import { savedAddress } from "@/lib/wallet";
import {
  WEEKDAY_NAMES,
  autoSaveStateLabel,
  loadAutoSavePlan,
  runDueAutoSaves,
} from "@/lib/autosave";
import {
  computeStreak,
  goalHref,
  isGoalVaultConfigured,
  isSaveDay,
  listGoals,
  loadGoalMeta,
  loadHideAmounts,
  progressPct,
  saveGoalMeta,
  saveHideAmounts,
  supportLink,
  weeklyPlan,
  type Goal,
  type GoalMeta,
} from "@/lib/goalvault";
import {
  ContractNotSetCard,
  MsgCard,
  ProgressBar,
  RoundUpDemo,
  SaveHelperDemo,
  copyText,
  fmtDate,
  fmtAmount,
} from "./ui";

export default function Goals() {
  const configured = isGoalVaultConfigured();
  const [owner, setOwner] = useState("");
  const [goals, setGoals] = useState<Goal[]>([]);
  const [metas, setMetas] = useState<Record<string, GoalMeta>>({});
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [hideAmounts, setHideAmounts] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const [autoMsg, setAutoMsg] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    const me = savedAddress();
    setOwner(me);
    setHideAmounts(loadHideAmounts());
    if (!configured) {
      setLoading(false);
      return;
    }
    if (!me) {
      setLoading(false);
      return;
    }
    try {
      const list = await listGoals(me);
      setGoals(list);
      const m: Record<string, GoalMeta> = {};
      for (const g of list) m[`${g.asset}:${g.id}`] = loadGoalMeta(g.id, g.asset);
      setMetas(m);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load your goals.");
    } finally {
      setLoading(false);
    }
  }, [configured]);

  useEffect(() => {
    void load();
    // Opening Obsyd on/after save day runs due auto-saves once.
    void runDueAutoSaves().then((results) => {
      if (results.length > 0) {
        setAutoMsg(results.map((r) => r.message).join(" "));
        void load();
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const togglePrivate = (goal: Goal) => {
    const key = `${goal.asset}:${goal.id}`;
    const next = saveGoalMeta(
      goal.id,
      { privateGoal: !metas[key]?.privateGoal },
      goal.asset,
    );
    setMetas((prev) => ({ ...prev, [key]: next }));
  };

  const toggleHideAmounts = () => {
    const next = !hideAmounts;
    setHideAmounts(next);
    saveHideAmounts(next);
  };

  const copySupport = async (goal: Goal) => {
    const link = supportLink(
      window.location.origin,
      goal.id,
      !!metas[`${goal.asset}:${goal.id}`]?.privateGoal,
      goal.asset,
    );
    const ok = await copyText(link);
    setCopied(ok ? `${goal.asset}:${goal.id}` : `manual:${link}`);
  };

  const nowSecs = Math.floor(Date.now() / 1000);

  return (
    <WalletFrame title="Goals">
      <div className="o-stack o-goals-stack">
        <div className="o-card o-stack" style={{ gap: 10 }}>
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
              <div style={{ fontWeight: 700 }}>Your money. Your locked box.</div>
              <div className="o-muted" style={{ fontSize: "0.82rem", lineHeight: 1.5 }}>
                Save toward a target. The box stays locked until your date.
                Only your fingerprint opens it. Family can add, never remove.
              </div>
            </div>
          </div>
          <div className="o-row">
            <Link href="/goals/new" className="o-btn o-btn-primary" style={{ flex: 1, textAlign: "center" }}>
              New goal
            </Link>
            <button className="o-btn" onClick={toggleHideAmounts} aria-pressed={hideAmounts}>
              {hideAmounts ? "Show amounts" : "Hide amounts"}
            </button>
          </div>
        </div>

        {autoMsg ? (
          <MsgCard kind="good" title="Auto-save">{autoMsg}</MsgCard>
        ) : null}

        {!configured ? (
          <>
            <ContractNotSetCard />
            <SaveHelperDemo />
            <RoundUpDemo />
          </>
        ) : !owner ? (
          <MsgCard kind="info" title="Load your wallet first">
            Open <Link href="/dashboard" style={{ color: "var(--accent-hi)" }}>Home</Link> to
            load a wallet, or set up your fingerprint wallet in{" "}
            <Link href="/settings/passkeys" style={{ color: "var(--accent-hi)" }}>
              Settings → Passkeys
            </Link>
            . Then your goals will show here.
          </MsgCard>
        ) : loading ? (
          <div className="o-card o-muted">Loading your goals…</div>
        ) : error ? (
          <>
            <MsgCard kind="bad" title="Could not load goals">{error}</MsgCard>
            <button className="o-btn o-btn-block" onClick={() => void load()}>
              Try again
            </button>
          </>
        ) : goals.length === 0 ? (
          <>
            <MsgCard kind="info" title="No goals yet">
              Make your first locked box — rent, school fees, a new phone.
              Pick a target and a date. Small weekly steps get you there.
            </MsgCard>
            <SaveHelperDemo />
          </>
        ) : (
          goals.map((goal) => {
            const metaKey = `${goal.asset}:${goal.id}`;
            const meta = metas[metaKey] ?? {};
            const isPrivate = !!meta.privateGoal;
            const hidden = hideAmounts || (isPrivate && !revealed[metaKey]);
            const streak = computeStreak(meta.depositDates ?? [], Date.now());
            const plan = weeklyPlan(goal.target, goal.balance, goal.unlockAt, nowSecs, goal.asset);
            const pct = progressPct(goal);
            return (
              <div key={metaKey} className="o-card o-stack" style={{ gap: 12 }}>
                <div className="o-between">
                  <Link href={goalHref(goal.id, goal.asset)} style={{ fontWeight: 700, fontSize: "1.02rem" }}>
                    {hidden && isPrivate ? "Private goal" : goal.name}
                  </Link>
                  <span className="o-pill">
                    {goal.asset} · {goal.withdrawn
                      ? "Opened"
                      : nowSecs >= goal.unlockAt
                        ? "Ready to open"
                        : `Locked · ${fmtDate(goal.unlockAt)}`}
                  </span>
                </div>

                <div className="o-between" style={{ fontSize: "0.9rem" }}>
                  <span>
                    <strong>{fmtAmount(goal.balance, goal.asset, hidden)}</strong>{" "}
                    <span className="o-muted">of {fmtAmount(goal.target, goal.asset, hidden)}</span>
                  </span>
                  {!hidden ? <span className="o-muted">{Math.floor(pct)}%</span> : null}
                </div>
                {!hidden ? <ProgressBar pct={pct} /> : null}
                {!hidden ? (
                  <div>
                    <PriceEstimate stroops={goal.balance} asset={goal.asset} />
                  </div>
                ) : null}

                {!goal.withdrawn && !hidden ? (
                  <p className="o-muted" style={{ margin: 0, fontSize: "0.82rem", lineHeight: 1.5 }}>
                    {plan.note}
                  </p>
                ) : null}
                {!goal.withdrawn && isSaveDay(meta.depositDates ?? []) ? (
                  <p style={{ margin: 0, fontSize: "0.86rem", lineHeight: 1.5 }}>
                    <strong>Today is save day.</strong>{" "}
                    <span className="o-muted">One small save keeps your streak alive.</span>
                  </p>
                ) : null}

                <div className="o-between" style={{ fontSize: "0.82rem" }}>
                  <span className="o-muted">
                    {streak.currentWeeks > 0
                      ? `Saving streak: ${streak.currentWeeks} ${streak.currentWeeks === 1 ? "week" : "weeks"}${streak.savedThisWeek ? " · saved this week" : " · save this week to keep it"}`
                      : "No saving streak yet — one save starts it."}
                  </span>
                </div>

                {(() => {
                  const auto = loadAutoSavePlan(String(goal.id), goal.asset);
                  return auto && auto.status !== "cancelled" && !goal.withdrawn ? (
                    <p className="o-muted" style={{ margin: 0, fontSize: "0.82rem", lineHeight: 1.5 }}>
                      Auto-save: {WEEKDAY_NAMES[auto.weekday]} · {autoSaveStateLabel(auto)}
                    </p>
                  ) : null;
                })()}

                <div className="o-row" style={{ flexWrap: "wrap" }}>
                  <Link href={goalHref(goal.id, goal.asset)} className="o-btn" style={{ flex: 1, textAlign: "center" }}>
                    Open goal
                  </Link>
                  <button className="o-btn" onClick={() => void copySupport(goal)}>
                    {copied === metaKey ? "Link copied" : "Family link"}
                  </button>
                  {goal.withdrawn ? (
                    <Link
                      href={certificateHref(goal.id, goal.asset, isPrivate)}
                      className="o-btn"
                      style={{ textAlign: "center" }}
                    >
                      Certificate
                    </Link>
                  ) : null}
                  {isPrivate ? (
                    <button
                      className="o-btn o-btn-ghost"
                      onClick={() =>
                        setRevealed((prev) => ({
                          ...prev,
                          [metaKey]: !prev[metaKey],
                        }))
                      }
                    >
                      {revealed[metaKey] ? "Hide" : "Show"}
                    </button>
                  ) : null}
                  <button
                    className="o-btn o-btn-ghost"
                    onClick={() => togglePrivate(goal)}
                    aria-pressed={isPrivate}
                  >
                    {isPrivate ? "Private: on" : "Make private"}
                  </button>
                </div>
                {copied.startsWith("manual:") ? (
                  <p className="o-muted o-mono" style={{ margin: 0, fontSize: "0.72rem", wordBreak: "break-all" }}>
                    Copy this link: {copied.slice("manual:".length)}
                  </p>
                ) : null}
                {isPrivate ? (
                  <p className="o-muted" style={{ margin: 0, fontSize: "0.74rem", lineHeight: 1.5 }}>
                    Private hides the name and balance in this app and in the
                    family link only. On-chain data is public.
                  </p>
                ) : null}
              </div>
            );
          })
        )}
      </div>
    </WalletFrame>
  );
}
