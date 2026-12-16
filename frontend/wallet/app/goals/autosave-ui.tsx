"use client";

// Auto-save card for a goal. Plain, simple English on purpose.
// Fingerprint approves a capped temporary key (7 days max, contract rule);
// the save then runs when Obsyd is opened on/after save day. No server,
// no background cron — the card says so.
import { useCallback, useEffect, useRef, useState } from "react";
import {
  WEEKDAY_NAMES,
  autoSaveStateLabel,
  clearAutoSaveDraft,
  createAutoSavePlan,
  isAutoSaveDue,
  loadAutoSaveDraft,
  loadAutoSavePlan,
  nextDueDate,
  runAutoSave,
  runDueAutoSaves,
  stopAutoSave,
  type AutoSavePlan,
} from "@/lib/autosave";
import { fromUnits, toUnits, type Goal } from "@/lib/goalvault";
import { MsgCard, fmtDate, txUrl } from "./ui";

export function AutoSaveCard({
  goal,
  isOwner,
  onChanged,
}: {
  goal: Goal;
  isOwner: boolean;
  onChanged: () => void;
}) {
  const [plan, setPlan] = useState<AutoSavePlan | null>(null);
  const [amount, setAmount] = useState("5");
  const [cap, setCap] = useState("5");
  const [weekday, setWeekday] = useState(5); // Friday
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [confirmStop, setConfirmStop] = useState<"" | "paused" | "cancelled">("");
  const ranDue = useRef(false);

  const refresh = useCallback(() => {
    const p = loadAutoSavePlan(String(goal.id), goal.asset);
    setPlan(p);
    if (p) {
      setAmount(fromUnits(BigInt(p.amountStroops)));
      setCap(fromUnits(BigInt(p.capStroops)));
      setWeekday(p.weekday);
    } else {
      const draft = loadAutoSaveDraft();
      if (draft && draft.asset === goal.asset) {
        setAmount(draft.amount);
        setCap(draft.amount);
        setWeekday(draft.weekday);
      }
    }
  }, [goal.id, goal.asset]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Opening Obsyd on/after save day runs the due save once.
  useEffect(() => {
    if (ranDue.current || !isOwner || goal.withdrawn) return;
    ranDue.current = true;
    void runDueAutoSaves().then((results) => {
      const mine = results.find(
        (r) => r.plan.goalId === String(goal.id) && r.plan.asset === goal.asset,
      );
      if (mine) {
        setMsg(mine.message);
        refresh();
        if (mine.status === "saved") onChanged();
      }
    });
  }, [goal.id, goal.asset, goal.withdrawn, isOwner, onChanged, refresh]);

  if (!isOwner || goal.withdrawn) return null;

  const isPasskeyWallet = goal.owner.startsWith("C");
  const expired =
    !!plan && plan.status === "active" && plan.expiresAt <= Math.floor(Date.now() / 1000);

  const run = async (label: string, fn: () => Promise<string>) => {
    setBusy(label);
    setError("");
    setMsg("");
    try {
      setMsg(await fn());
      setConfirmStop("");
      refresh();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Nothing was sent.");
    } finally {
      setBusy("");
    }
  };

  const create = () =>
    run("create", async () => {
      let amountStroops: bigint;
      let capStroops: bigint;
      try {
        amountStroops = toUnits(amount);
        capStroops = toUnits(cap);
      } catch {
        throw new Error(`Enter amounts like 5 or 2.50 ${goal.asset}.`);
      }
      const p = await createAutoSavePlan({
        goalId: String(goal.id),
        asset: goal.asset,
        owner: goal.owner,
        amountStroops,
        capStroops,
        weekday,
        onProgress: (m) => setMsg(m),
      });
      clearAutoSaveDraft();
      return `Auto-save is on: ${fromUnits(amountStroops)} ${goal.asset} every ${WEEKDAY_NAMES[weekday]}, cap ${fromUnits(capStroops)} ${goal.asset} per week. Key expires ${fmtDate(p.expiresAt)} — renew with fingerprint before then.`;
    });

  const runNow = () =>
    run("run", async () => {
      if (!plan) throw new Error("No auto-save plan yet.");
      const res = await runAutoSave(plan);
      if (res.status === "failed") throw new Error(res.message);
      return res.message;
    });

  const stop = (mode: "paused" | "cancelled") =>
    run(mode, async () => {
      if (!plan) throw new Error("No auto-save plan yet.");
      await stopAutoSave(plan, mode);
      return mode === "paused"
        ? "Paused. The temporary key was revoked on-chain, so nothing can auto-save until you resume with your fingerprint."
        : "Cancelled. The temporary key was revoked on-chain and deleted from this device.";
    });

  return (
    <div className="o-card o-stack" style={{ gap: 12 }}>
      <div>
        <div className="o-label">Auto-save</div>
        <p className="o-muted" style={{ margin: "6px 0 0", fontSize: "0.84rem", lineHeight: 1.55 }}>
          Save the same amount every week without thinking about it. Your
          fingerprint approves a temporary key with a weekly cap. The save
          runs when you open Obsyd on or after save day — there is no server,
          so nothing moves while the app is closed.
        </p>
      </div>

      {!isPasskeyWallet ? (
        <p className="o-muted" style={{ margin: 0, fontSize: "0.84rem", lineHeight: 1.55 }}>
          Auto-save needs your fingerprint wallet. This goal belongs to a
          device wallet, so save manually with one tap above. Set up a
          fingerprint wallet in Settings → Passkeys for auto-save.
        </p>
      ) : (
        <>
          {plan && plan.status !== "cancelled" ? (
            <div className="o-card-inset" style={{ padding: 14, fontSize: "0.86rem", lineHeight: 1.6 }}>
              <strong>
                {fromUnits(BigInt(plan.amountStroops))} {goal.asset} every{" "}
                {WEEKDAY_NAMES[plan.weekday]}
              </strong>
              <br />
              <span className="o-muted">
                {autoSaveStateLabel(plan)}
                {plan.status === "active"
                  ? ` · next save ${nextDueDate(plan).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}`
                  : ""}
                <br />
                Weekly cap: {fromUnits(BigInt(plan.capStroops))} {goal.asset} — the
                wallet contract refuses anything above it.
                {plan.expiresAt > 0
                  ? ` Temporary key expires ${fmtDate(plan.expiresAt)} (7-day limit).`
                  : ""}
              </span>
              {plan.history.length > 0 ? (
                <div style={{ marginTop: 8 }}>
                  {plan.history.slice(0, 5).map((h, i) => (
                    <div key={i} className="o-muted" style={{ fontSize: "0.8rem" }}>
                      {h.date} · {h.status} · {fromUnits(BigInt(h.amountStroops))} {goal.asset}
                      {h.hash ? (
                        <>
                          {" "}·{" "}
                          <a href={txUrl(h.hash)} target="_blank" rel="noreferrer">
                            tx
                          </a>
                        </>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="o-row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
            <label className="o-stack" style={{ gap: 6, flex: 1, minWidth: 110 }}>
              <span className="o-label">Save ({goal.asset})</span>
              <input
                className="o-input"
                inputMode="decimal"
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  if (!plan) setCap(e.target.value);
                }}
              />
            </label>
            <label className="o-stack" style={{ gap: 6, flex: 1, minWidth: 110 }}>
              <span className="o-label">Weekly cap ({goal.asset})</span>
              <input
                className="o-input"
                inputMode="decimal"
                value={cap}
                onChange={(e) => setCap(e.target.value)}
              />
            </label>
            <label className="o-stack" style={{ gap: 6, flex: 1, minWidth: 130 }}>
              <span className="o-label">Save day</span>
              <select
                className="o-input"
                value={weekday}
                onChange={(e) => setWeekday(Number(e.target.value))}
              >
                {WEEKDAY_NAMES.map((name, i) => (
                  <option key={name} value={i}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <p className="o-muted" style={{ margin: 0, fontSize: "0.78rem", lineHeight: 1.55 }}>
            Fingerprint approves 3 steps: set cap, block the other asset,
            approve the temporary key. The key lives only on this device,
            expires in 7 days, and cannot change your wallet security.
            Pause or cancel revokes it on-chain. Testnet practice money only.
          </p>

          {msg ? <MsgCard kind="good" title="Auto-save">{msg}</MsgCard> : null}
          {error ? <MsgCard kind="bad" title="Auto-save not done">{error}</MsgCard> : null}

          <button
            className="o-btn o-btn-primary o-btn-block"
            onClick={() => void create()}
            disabled={!!busy}
          >
            {busy === "create"
              ? "Confirm with fingerprint…"
              : !plan || plan.status === "cancelled"
                ? "Turn on auto-save with fingerprint"
                : plan.status === "paused"
                  ? "Resume auto-save with fingerprint"
                  : expired
                    ? "Renew auto-save with fingerprint"
                    : "Update auto-save with fingerprint"}
          </button>

          {plan && plan.status === "active" && !expired ? (
            <button className="o-btn o-btn-block" onClick={() => void runNow()} disabled={!!busy}>
              {busy === "run"
                ? "Auto-saving…"
                : isAutoSaveDue(plan)
                  ? "Run due save now"
                  : "Save now with auto-save key (counts as this week's save)"}
            </button>
          ) : null}

          {plan && plan.status !== "cancelled" ? (
            confirmStop ? (
              <div className="o-stack" style={{ gap: 10 }}>
                <p style={{ margin: 0, fontSize: "0.88rem", lineHeight: 1.55 }}>
                  {confirmStop === "paused"
                    ? "Pause auto-save? The temporary key will be revoked on-chain. You can resume later with your fingerprint."
                    : "Cancel auto-save? The temporary key will be revoked on-chain and deleted from this device."}
                </p>
                <div className="o-row">
                  <button
                    className="o-btn"
                    style={{ flex: 1 }}
                    onClick={() => void stop(confirmStop)}
                    disabled={!!busy}
                  >
                    {busy ? "Revoking key…" : confirmStop === "paused" ? "Yes, pause it" : "Yes, cancel it"}
                  </button>
                  <button className="o-btn o-btn-ghost" onClick={() => setConfirmStop("")} disabled={!!busy}>
                    Keep auto-save
                  </button>
                </div>
              </div>
            ) : (
              <div className="o-row">
                {plan.status === "active" ? (
                  <button className="o-btn" style={{ flex: 1 }} onClick={() => setConfirmStop("paused")} disabled={!!busy}>
                    Pause
                  </button>
                ) : null}
                <button className="o-btn o-btn-ghost" style={{ flex: 1 }} onClick={() => setConfirmStop("cancelled")} disabled={!!busy}>
                  Cancel auto-save
                </button>
              </div>
            )
          ) : null}
        </>
      )}
    </div>
  );
}
