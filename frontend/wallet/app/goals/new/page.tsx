"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { WalletFrame } from "@/components/WalletFrame";
import { IconFingerprint } from "@/components/Icons";
import { savedAddress } from "@/lib/wallet";
import {
  EMERGENCY_WAIT_DEMO_SECS,
  EMERGENCY_WAIT_REAL_SECS,
  GOAL_TEMPLATES,
  createGoal,
  fromUnits,
  isGoalVaultConfigured,
  toUnits,
  weeklyPlan,
  type GoalAsset,
} from "@/lib/goalvault";
import { AllowUsdcButton, ContractNotSetCard, MsgCard, ReminderButton, RoundUpDemo } from "../ui";
import { WEEKDAY_NAMES, saveAutoSaveDraft } from "@/lib/autosave";

function defaultDate(): string {
  const d = new Date(Date.now() + 90 * 24 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}

export default function NewGoal() {
  const router = useRouter();
  const configured = isGoalVaultConfigured();
  const [owner, setOwner] = useState("");
  const [name, setName] = useState("");
  const [asset, setAsset] = useState<GoalAsset>("USDC");
  const [target, setTarget] = useState("100");
  const [date, setDate] = useState(defaultDate());
  const [wait, setWait] = useState<number>(EMERGENCY_WAIT_REAL_SECS);
  const [privateGoal, setPrivateGoal] = useState(false);
  const [autoSave, setAutoSave] = useState(false);
  const [autoAmount, setAutoAmount] = useState("5");
  const [autoWeekday, setAutoWeekday] = useState(5); // Friday
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setOwner(savedAddress());
  }, []);

  const unlockAtSecs = useMemo(() => {
    const ms = Date.parse(`${date}T09:00:00`);
    return Number.isFinite(ms) ? Math.floor(ms / 1000) : 0;
  }, [date]);

  const plan = useMemo(() => {
    try {
      return weeklyPlan(
        toUnits(target || "0"),
        0n,
        unlockAtSecs,
        Math.floor(Date.now() / 1000),
        asset,
      );
    } catch {
      return null;
    }
  }, [target, unlockAtSecs, asset]);

  const isPasskeyWallet = owner.startsWith("C");
  const canSubmit = configured && !!owner && !busy;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    let targetStroops: bigint;
    try {
      targetStroops = toUnits(target);
    } catch {
      setError(`Enter a target like 100 or 25.50 ${asset}.`);
      return;
    }
    setBusy(true);
    try {
      const res = await createGoal({
        asset,
        name,
        targetStroops,
        unlockAtSecs,
        emergencyWaitSecs: wait,
        privateGoal,
      });
      if (autoSave) {
        saveAutoSaveDraft({ amount: autoAmount, weekday: autoWeekday, asset });
      }
      router.push(`/goals/${res.id}${asset === "USDC" ? "?asset=usdc" : ""}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the goal.");
      setBusy(false);
    }
  };

  return (
    <WalletFrame title="New goal" className="o-page-form">
      <form className="o-stack" onSubmit={submit}>
        {!configured ? <ContractNotSetCard /> : null}
        {configured && !owner ? (
          <MsgCard kind="info" title="Load your wallet first">
            Open <Link href="/dashboard" style={{ color: "var(--accent-hi)" }}>Home</Link> to
            load a wallet, or set up your fingerprint wallet in{" "}
            <Link href="/settings/passkeys" style={{ color: "var(--accent-hi)" }}>
              Settings → Passkeys
            </Link>
            .
          </MsgCard>
        ) : null}

        <div className="o-stack" style={{ gap: 8 }}>
          <span className="o-label">Start from a template</span>
          <div className="o-row" style={{ flexWrap: "wrap" }}>
            {GOAL_TEMPLATES.map((t) => (
              <button
                key={t.id}
                type="button"
                className="o-btn"
                onClick={() => {
                  setName(t.name);
                  setAsset(t.asset);
                  setTarget(t.target);
                  setDate(new Date(Date.now() + t.weeks * 7 * 24 * 3600 * 1000).toISOString().slice(0, 10));
                  setAutoSave(true);
                  setAutoAmount(String(Math.max(1, Math.ceil(Number(t.target) / t.weeks))));
                  setAutoWeekday(5);
                }}
              >
                {t.label}
              </button>
            ))}
          </div>
          <p className="o-muted" style={{ margin: 0, fontSize: "0.8rem", lineHeight: 1.5 }}>
            One tap fills the name, target and date. You can change everything after.
          </p>
        </div>

        <fieldset className="o-card o-stack" style={{ gap: 10, border: "none", margin: 0 }}>
          <legend className="o-label" style={{ padding: 0 }}>Save in</legend>
          <label className="o-row" style={{ cursor: "pointer", alignItems: "flex-start" }}>
            <input type="radio" name="asset" checked={asset === "USDC"}
              onChange={() => setAsset("USDC")} style={{ marginTop: 3 }} />
            <span style={{ fontSize: "0.9rem", lineHeight: 1.5 }}>
              <strong>USDC dollars</strong>{" "}
              <span className="o-muted">— steady value for rent and school. Test USDC is practice dollars, no real value.</span>
            </span>
          </label>
          <label className="o-row" style={{ cursor: "pointer", alignItems: "flex-start" }}>
            <input type="radio" name="asset" checked={asset === "XLM"}
              onChange={() => setAsset("XLM")} style={{ marginTop: 3 }} />
            <span style={{ fontSize: "0.9rem", lineHeight: 1.5 }}>
              <strong>XLM</strong>{" "}
              <span className="o-muted">— Stellar coin. Its price can go up and down.</span>
            </span>
          </label>
          {asset === "USDC" && !isGoalVaultConfigured("USDC") ? (
            <p className="o-muted" style={{ margin: 0, fontSize: "0.82rem", lineHeight: 1.5 }}>
              The USDC box is not set up on this deployment yet. XLM goals work now.
            </p>
          ) : null}
        </fieldset>

        {asset === "USDC" && owner ? <AllowUsdcButton address={owner} /> : null}

        <label className="o-stack" style={{ gap: 8 }}>
          <span className="o-label">Goal name</span>
          <input
            className="o-input"
            placeholder="Rent, school fees, new phone…"
            value={name}
            maxLength={64}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </label>

        <label className="o-stack" style={{ gap: 8 }}>
          <span className="o-label">Target ({asset})</span>
          <input
            className="o-input"
            inputMode="decimal"
            placeholder="100"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            required
          />
        </label>

        <label className="o-stack" style={{ gap: 8 }}>
          <span className="o-label">Unlock date — box opens on this day</span>
          <input
            className="o-input"
            type="date"
            value={date}
            min={new Date(Date.now() + 24 * 3600 * 1000).toISOString().slice(0, 10)}
            onChange={(e) => setDate(e.target.value)}
            required
          />
        </label>

        {plan && plan.remaining > 0n && unlockAtSecs > Math.floor(Date.now() / 1000) ? (
          <div className="o-card-inset" style={{ fontSize: "0.88rem", lineHeight: 1.55, padding: 16 }}>
            <span className="o-label">Save helper</span>
            <p style={{ margin: "6px 0 10px" }}>{plan.note}</p>
            <ReminderButton
              goalName={name || "your goal"}
              perWeekLabel={`${fromUnits(plan.perWeek)} ${asset}`}
              unlockAtSecs={unlockAtSecs}
            />
            <p className="o-muted" style={{ margin: "8px 0 0", fontSize: "0.78rem", lineHeight: 1.5 }}>
              Your phone calendar reminds you every Friday. Obsyd sends no push messages.
            </p>
          </div>
        ) : null}

        <fieldset className="o-card o-stack" style={{ gap: 12, border: "none", margin: 0 }}>
          <legend className="o-label" style={{ padding: 0 }}>Emergency opening wait</legend>
          <p className="o-muted" style={{ margin: 0, fontSize: "0.84rem", lineHeight: 1.55 }}>
            If a true emergency comes before unlock day, you can ask to open
            early — but you must wait first. The wait stops impulse spending
            and gives you time to change your mind and cancel.
          </p>
          <label className="o-row" style={{ cursor: "pointer", alignItems: "flex-start" }}>
            <input
              type="radio"
              name="wait"
              checked={wait === EMERGENCY_WAIT_REAL_SECS}
              onChange={() => setWait(EMERGENCY_WAIT_REAL_SECS)}
              style={{ marginTop: 3 }}
            />
            <span style={{ fontSize: "0.9rem", lineHeight: 1.5 }}>
              <strong>24 hours</strong> <span className="o-muted">(recommended, real wait)</span>
            </span>
          </label>
          <label className="o-row" style={{ cursor: "pointer", alignItems: "flex-start" }}>
            <input
              type="radio"
              name="wait"
              checked={wait === EMERGENCY_WAIT_DEMO_SECS}
              onChange={() => setWait(EMERGENCY_WAIT_DEMO_SECS)}
              style={{ marginTop: 3 }}
            />
            <span style={{ fontSize: "0.9rem", lineHeight: 1.5 }}>
              <strong>60 seconds</strong>{" "}
              <span className="o-muted">(demo only — for trying the flow, not real saving)</span>
            </span>
          </label>
        </fieldset>

        <fieldset className="o-card o-stack" style={{ gap: 12, border: "none", margin: 0 }}>
          <legend className="o-label" style={{ padding: 0 }}>Auto-save</legend>
          <label className="o-row" style={{ cursor: "pointer", alignItems: "flex-start" }}>
            <input
              type="checkbox"
              checked={autoSave}
              onChange={(e) => setAutoSave(e.target.checked)}
              style={{ marginTop: 3 }}
            />
            <span style={{ fontSize: "0.9rem", lineHeight: 1.55 }}>
              <strong>Save automatically every week</strong>
              <span className="o-muted" style={{ display: "block", fontSize: "0.82rem" }}>
                After this goal is created, finish setup on the goal page:
                your fingerprint approves a temporary key with a weekly cap.
                The save runs when you open Obsyd on save day. Templates
                pre-fill this for you.
              </span>
            </span>
          </label>
          {autoSave ? (
            <div className="o-row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
              <label className="o-stack" style={{ gap: 6, flex: 1, minWidth: 110 }}>
                <span className="o-label">Save ({asset})</span>
                <input
                  className="o-input"
                  inputMode="decimal"
                  value={autoAmount}
                  onChange={(e) => setAutoAmount(e.target.value)}
                />
              </label>
              <label className="o-stack" style={{ gap: 6, flex: 1, minWidth: 130 }}>
                <span className="o-label">Save day</span>
                <select
                  className="o-input"
                  value={autoWeekday}
                  onChange={(e) => setAutoWeekday(Number(e.target.value))}
                >
                  {WEEKDAY_NAMES.map((name, i) => (
                    <option key={name} value={i}>{name}</option>
                  ))}
                </select>
              </label>
            </div>
          ) : null}
        </fieldset>

        <label className="o-card o-row" style={{ cursor: "pointer", alignItems: "flex-start" }}>
          <input
            type="checkbox"
            checked={privateGoal}
            onChange={(e) => setPrivateGoal(e.target.checked)}
            style={{ marginTop: 3 }}
          />
          <span style={{ fontSize: "0.9rem", lineHeight: 1.55 }}>
            <strong>Private goal</strong>
            <span className="o-muted" style={{ display: "block", fontSize: "0.82rem" }}>
              Hides the name and balance in this app and in the family support
              link. It does not hide them on-chain — blockchain data is public.
            </span>
          </span>
        </label>

        {owner ? (
          <p className="o-muted" style={{ margin: 0, fontSize: "0.82rem", lineHeight: 1.55, display: "flex", gap: 8 }}>
            <IconFingerprint width={16} height={16} />
            {isPasskeyWallet
              ? "This goal will belong to your passkey wallet. Only your fingerprint can open it."
              : "This goal will belong to your device wallet (fallback — no fingerprint wallet loaded). Set one up in Settings → Passkeys for fingerprint opening."}
          </p>
        ) : null}

        {error ? <MsgCard kind="bad" title="Could not create goal">{error}</MsgCard> : null}

        <button type="submit" className="o-btn o-btn-primary o-btn-block" disabled={!canSubmit}>
          {busy
            ? isPasskeyWallet
              ? "Confirm with fingerprint…"
              : "Creating your locked box…"
            : isPasskeyWallet
              ? "Create goal with fingerprint"
              : "Create goal"}
        </button>

        {!configured ? <RoundUpDemo /> : null}
      </form>
    </WalletFrame>
  );
}
