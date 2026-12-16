// Obsyd auto-save — "Save 5 XLM every Friday", with a hard ceiling.
//
// How it works, plainly:
// - The owner approves once with their fingerprint. That approval sets a
//   per-token spend cap on the Obsyd wallet contract and elevates a
//   temporary ed25519 session key (the contract allows at most a 7-day
//   lease, so the plan must be renewed with a fingerprint each week).
// - On/after save day, when the user opens Obsyd, the app uses that
//   session key to deposit into the goal. There is no server and no cron:
//   nothing runs while the app is closed, and the UI says so.
// - The wallet contract enforces the cap: a deposit that would break it is
//   refused on-chain (SpendLimitExceeded), even if this app asked for it.
// - Pause and cancel revoke the session key on-chain (fingerprint), they
//   do not just hide the plan in the app.
//
// Honest limits:
// - The session secret lives in this device's local storage, like the
//   device fee-payer key. Only use auto-save on your own device.
// - Session keys are general "ordinary call" leases in the wallet
//   contract: they cannot change security settings, and auto-save caps
//   both XLM and USDC (the other asset is capped at zero), but a leaked
//   key could still authorise other ordinary calls until it expires or is
//   revoked. Scoping leases to GoalVault deposits only is roadmap work.
// - One active auto-save plan per wallet in this app, because the spend
//   cap is wallet-wide per token, not per goal.
// - Testnet only, practice money, not audited.
//
// Proven live on testnet: scripts/autosave-live.mjs (11/11 checks —
// elevate, session deposit lands, over-cap refused, revoke refused after).
import { Keypair, StrKey, xdr } from "@stellar/stellar-sdk";
import { config } from "./config";
import {
  getGoal,
  goalVaultContractId,
  recordDepositDate,
  type GoalAsset,
} from "./goalvault";
import { loadIdentity } from "./passkey";
import { submitWithPasskey, submitWithWalletAuth } from "./passkey-sign";
import { addr, callOp, i128, readCallPublic, u64 } from "./soroban";
import { localSigner } from "./wallet";

export const AUTOSAVE_LEASE_SECS = 7 * 24 * 60 * 60; // contract maximum
export const WEEKDAY_NAMES = [
  "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday",
];

export type AutoSaveStatus = "active" | "paused" | "cancelled";
export type AutoSaveHistoryEntry = {
  date: string; // local YYYY-MM-DD
  amountStroops: string;
  status: "saved" | "skipped" | "failed";
  message: string;
  hash?: string;
};

export type AutoSavePlan = {
  goalId: string;
  asset: GoalAsset;
  owner: string;
  amountStroops: string;
  capStroops: string; // per 7 days, enforced by the wallet contract
  weekday: number; // 0 Sunday … 6 Saturday, local time
  status: AutoSaveStatus;
  sessionId: string; // hex, "" when no live key
  sessionPublicKey: string;
  // Device-only secret for the temporary key. Never shown, never exported.
  sessionSecret: string;
  expiresAt: number; // unix seconds, 0 when no live key
  startDate: string; // local YYYY-MM-DD the plan was created
  lastRunDate: string; // local YYYY-MM-DD of last successful save, "" = none
  lastAttemptDate: string;
  history: AutoSaveHistoryEntry[];
};

const planKey = (goalId: string, asset: GoalAsset) =>
  `goalvault.autosave.${asset}.${goalId}`;
const DRAFT_KEY = "goalvault.autosave.draft";
const hasWindow = () => typeof window !== "undefined";

// ── pure date helpers (unit-tested) ─────────────────────────────────────────

export function dateKey(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

function addDays(d: Date, days: number): Date {
  const out = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  out.setDate(out.getDate() + days);
  return out;
}

/** Most recent save-day date on or before `now` (local time). */
export function dueDateFor(weekday: number, now: Date): Date {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const back = (today.getDay() - weekday + 7) % 7;
  return addDays(today, -back);
}

/**
 * Is a save due? Yes when the plan is active, the latest save day is today
 * or earlier, it is not before the plan start, and no successful save has
 * covered that save day yet.
 */
export function isAutoSaveDue(
  plan: Pick<AutoSavePlan, "status" | "weekday" | "startDate" | "lastRunDate">,
  now: Date = new Date(),
): boolean {
  if (plan.status !== "active") return false;
  const due = dateKey(dueDateFor(plan.weekday, now));
  if (due < plan.startDate) return false;
  return !plan.lastRunDate || plan.lastRunDate < due;
}

/** Next save day to show the user (today if due, else the coming weekday). */
export function nextDueDate(
  plan: Pick<AutoSavePlan, "weekday" | "startDate" | "lastRunDate" | "status">,
  now: Date = new Date(),
): Date {
  if (isAutoSaveDue(plan, now)) return dueDateFor(plan.weekday, now);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let ahead = (plan.weekday - today.getDay() + 7) % 7;
  if (ahead === 0) ahead = 7; // already saved today / plan starts later
  const next = addDays(today, ahead);
  return dateKey(next) < plan.startDate ? dueDateFor(plan.weekday, addDays(next, 7)) : next;
}

export function validateAutoSaveInput(amount: bigint, cap: bigint): void {
  if (amount <= 0n) throw new Error("Enter an auto-save amount above zero.");
  if (cap < amount) {
    throw new Error("The weekly cap must be at least the auto-save amount, or every save will be refused.");
  }
  if (cap > amount * 7n) {
    throw new Error("That cap is more than 7 saves. Keep the cap small — it is your safety ceiling.");
  }
}

export function autoSaveStateLabel(plan: AutoSavePlan, now: Date = new Date()): string {
  if (plan.status === "paused") return "Paused — session key revoked";
  if (plan.status === "cancelled") return "Cancelled";
  if (plan.expiresAt > 0 && plan.expiresAt <= Math.floor(now.getTime() / 1000)) {
    return "Key expired — renew with fingerprint";
  }
  if (isAutoSaveDue(plan, now)) return "Save due now";
  return `Next save ${WEEKDAY_NAMES[plan.weekday]}`;
}

// ── storage (this device only) ──────────────────────────────────────────────

export function loadAutoSavePlan(
  goalId: string | bigint,
  asset: GoalAsset,
): AutoSavePlan | null {
  if (!hasWindow()) return null;
  try {
    const raw = localStorage.getItem(planKey(String(goalId), asset));
    if (!raw) return null;
    const plan = JSON.parse(raw) as AutoSavePlan;
    return plan && typeof plan === "object" && plan.goalId ? plan : null;
  } catch {
    return null;
  }
}

function savePlan(plan: AutoSavePlan): AutoSavePlan {
  if (hasWindow()) {
    localStorage.setItem(planKey(plan.goalId, plan.asset), JSON.stringify(plan));
  }
  return plan;
}

export function listAutoSavePlans(): AutoSavePlan[] {
  if (!hasWindow()) return [];
  const out: AutoSavePlan[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || !key.startsWith("goalvault.autosave.") || key === DRAFT_KEY) continue;
    try {
      const plan = JSON.parse(localStorage.getItem(key) || "") as AutoSavePlan;
      if (plan && plan.goalId) out.push(plan);
    } catch {
      // Ignore damaged entries; they cannot move money.
    }
  }
  return out;
}

export type AutoSaveDraft = { amount: string; weekday: number; asset: GoalAsset };

export function saveAutoSaveDraft(draft: AutoSaveDraft): void {
  if (hasWindow()) localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
}
export function loadAutoSaveDraft(): AutoSaveDraft | null {
  if (!hasWindow()) return null;
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    return raw ? (JSON.parse(raw) as AutoSaveDraft) : null;
  } catch {
    return null;
  }
}
export function clearAutoSaveDraft(): void {
  if (hasWindow()) localStorage.removeItem(DRAFT_KEY);
}

// ── chain helpers ───────────────────────────────────────────────────────────

const tokenSac = (asset: GoalAsset) =>
  asset === "USDC" ? config.usdcSac : config.xlmSac;
const otherAsset = (asset: GoalAsset): GoalAsset => (asset === "USDC" ? "XLM" : "USDC");

const bytesToHex = (b: Uint8Array) =>
  Array.from(b).map((x) => x.toString(16).padStart(2, "0")).join("");
const hexToBytes = (hex: string) =>
  Uint8Array.from(hex.match(/.{2}/g)!.map((h) => parseInt(h, 16)));

async function ownerCall(owner: string, op: ReturnType<typeof callOp>) {
  const relayer = localSigner();
  const identity = loadIdentity();
  if (!relayer) {
    throw new Error("A small device wallet is needed to pay the network fee. Load one on Home first.");
  }
  if (!identity?.credentialId || !identity.publicKeyHex) {
    throw new Error("No passkey is saved on this device. Open Settings → Passkeys first.");
  }
  return submitWithPasskey({
    relayer,
    walletAddress: owner,
    credentialId: identity.credentialId,
    publicKeyHex: identity.publicKeyHex,
    op,
  });
}

/**
 * Create or renew an auto-save plan. Fingerprint approves each step:
 * cap for this asset, zero cap for the other asset, then elevate the
 * temporary session key (7-day lease, the contract maximum).
 */
export async function createAutoSavePlan(input: {
  goalId: string;
  asset: GoalAsset;
  owner: string;
  amountStroops: bigint;
  capStroops: bigint;
  weekday: number;
  onProgress?: (message: string) => void;
}): Promise<AutoSavePlan> {
  const { goalId, asset, owner, amountStroops, capStroops, weekday } = input;
  validateAutoSaveInput(amountStroops, capStroops);
  if (!owner.startsWith("C")) {
    throw new Error(
      "Auto-save needs your fingerprint wallet. This goal belongs to a device wallet, so save manually with one tap instead.",
    );
  }
  const clash = listAutoSavePlans().find(
    (p) =>
      p.owner === owner &&
      p.status === "active" &&
      !(p.goalId === goalId && p.asset === asset),
  );
  if (clash) {
    throw new Error(
      "You already have an active auto-save plan. The spending cap is wallet-wide, so pause or cancel that plan first.",
    );
  }

  const sessionKp = Keypair.random();
  const rawPub = StrKey.decodeEd25519PublicKey(sessionKp.publicKey());
  const sessionId = new Uint8Array(
    await crypto.subtle.digest("SHA-256", rawPub as BufferSource),
  );
  const progress = input.onProgress || (() => {});

  progress("Fingerprint 1 of 3: set the weekly cap…");
  await ownerCall(owner, callOp(owner, "set_spend_limit", [
    addr(tokenSac(asset)), i128(capStroops), u64(BigInt(AUTOSAVE_LEASE_SECS)),
  ]));
  progress("Fingerprint 2 of 3: block the other asset…");
  await ownerCall(owner, callOp(owner, "set_spend_limit", [
    addr(tokenSac(otherAsset(asset))), i128(0n), u64(BigInt(AUTOSAVE_LEASE_SECS)),
  ]));
  progress("Fingerprint 3 of 3: approve the temporary key…");
  await ownerCall(owner, callOp(owner, "elevate_session", [
    xdr.ScVal.scvBytes(rawPub),
    xdr.ScVal.scvSymbol("autosave"),
    u64(BigInt(AUTOSAVE_LEASE_SECS)),
  ]));

  let expiresAt = Math.floor(Date.now() / 1000) + AUTOSAVE_LEASE_SECS;
  try {
    const session = (await readCallPublic(owner, "get_session", [
      xdr.ScVal.scvBytes(sessionId),
    ])) as { expires_at?: unknown } | null;
    if (session?.expires_at) expiresAt = Number(BigInt(String(session.expires_at)));
  } catch {
    // Keep the local estimate; the contract is the source of truth at run time.
  }

  const existing = loadAutoSavePlan(goalId, asset);
  return savePlan({
    goalId,
    asset,
    owner,
    amountStroops: amountStroops.toString(),
    capStroops: capStroops.toString(),
    weekday,
    status: "active",
    sessionId: bytesToHex(sessionId),
    sessionPublicKey: sessionKp.publicKey(),
    sessionSecret: sessionKp.secret(),
    expiresAt,
    startDate: existing?.startDate || dateKey(new Date()),
    lastRunDate: existing?.lastRunDate || "",
    lastAttemptDate: existing?.lastAttemptDate || "",
    history: existing?.history || [],
  });
}

export type AutoSaveRunResult = {
  plan: AutoSavePlan;
  status: "saved" | "skipped" | "failed" | "not-due";
  message: string;
  hash?: string;
};

function recordRun(
  plan: AutoSavePlan,
  entry: AutoSaveHistoryEntry,
  patch: Partial<AutoSavePlan> = {},
): AutoSavePlan {
  return savePlan({
    ...plan,
    ...patch,
    lastAttemptDate: entry.date,
    history: [entry, ...plan.history].slice(0, 52),
  });
}

/** Run one plan's save now (due check is the caller's job for manual runs). */
export async function runAutoSave(plan: AutoSavePlan): Promise<AutoSaveRunResult> {
  const today = dateKey(new Date());
  const amount = BigInt(plan.amountStroops);
  const skip = (message: string): AutoSaveRunResult => ({
    plan: recordRun(plan, {
      date: today, amountStroops: plan.amountStroops, status: "skipped", message,
    }),
    status: "skipped",
    message,
  });

  if (plan.status !== "active") {
    return { plan, status: "not-due", message: "Auto-save is not active." };
  }
  if (!plan.sessionSecret || !plan.sessionId) {
    return skip("No live session key. Renew auto-save with your fingerprint.");
  }
  if (plan.expiresAt <= Math.floor(Date.now() / 1000)) {
    return skip("The temporary key expired (7-day limit). Renew with your fingerprint to keep auto-saving.");
  }
  const relayer = localSigner();
  if (!relayer) return skip("Load your device wallet on Home so the network fee can be paid.");

  // Low balance: skip with a clear message, never a failed transaction.
  try {
    const raw = await readCallPublic(tokenSac(plan.asset), "balance", [addr(plan.owner)]);
    const balance = BigInt(String(raw ?? "0"));
    if (balance < amount) {
      return skip(
        `Skipped: wallet balance is too low for this auto-save. Add ${plan.asset} and it will try again when you open Obsyd.`,
      );
    }
  } catch {
    return skip("Could not check your wallet balance. Auto-save will try again when you open Obsyd.");
  }

  try {
    const sessionKp = Keypair.fromSecret(plan.sessionSecret);
    const sessionId = hexToBytes(plan.sessionId);
    const nonceRaw = await readCallPublic(plan.owner, "session_nonce", [
      xdr.ScVal.scvBytes(sessionId),
    ]);
    const nonce = BigInt(String(nonceRaw ?? "0"));
    const res = await submitWithWalletAuth({
      relayer,
      walletAddress: plan.owner,
      op: callOp(goalVaultContractId(plan.asset), "deposit", [
        addr(plan.owner), u64(BigInt(plan.goalId)), i128(amount),
      ]),
      authFailureMessage:
        "Auto-save was refused. The weekly cap may already be used, or the key expired or was revoked. Nothing moved.",
      signWalletEntry: async (payload) =>
        xdr.ScVal.scvVec([
          xdr.ScVal.scvBytes(sessionId),
          xdr.ScVal.scvBytes(sessionKp.sign(payload)),
          xdr.ScVal.scvU64(nonce),
        ]),
    });
    recordDepositDate(plan.goalId, new Date(), plan.asset);
    const message = `Auto-saved into your goal. Tx ${res.hash.slice(0, 10)}…`;
    return {
      plan: recordRun(
        plan,
        { date: today, amountStroops: plan.amountStroops, status: "saved", message, hash: res.hash },
        { lastRunDate: today },
      ),
      status: "saved",
      message,
      hash: res.hash,
    };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Auto-save failed. Nothing moved.";
    return {
      plan: recordRun(plan, {
        date: today, amountStroops: plan.amountStroops, status: "failed", message,
      }),
      status: "failed",
      message,
    };
  }
}

let runningDue: Promise<AutoSaveRunResult[]> | null = null;

/**
 * On app open: run every due auto-save once. No backend, no cron — this
 * only happens while Obsyd is open, and the UI says so.
 */
export function runDueAutoSaves(now: Date = new Date()): Promise<AutoSaveRunResult[]> {
  if (runningDue) return runningDue;
  runningDue = (async () => {
    const results: AutoSaveRunResult[] = [];
    for (const plan of listAutoSavePlans()) {
      if (!isAutoSaveDue(plan, now)) continue;
      // One attempt per day per plan, so a low balance does not loop.
      if (plan.lastAttemptDate === dateKey(now) && plan.lastRunDate !== dateKey(now)) {
        continue;
      }
      try {
        const goal = await getGoal(plan.goalId, plan.asset);
        if (goal.withdrawn || goal.owner !== plan.owner) continue;
      } catch {
        continue;
      }
      results.push(await runAutoSave(plan));
    }
    return results;
  })().finally(() => {
    runningDue = null;
  });
  return runningDue;
}

/** Pause or cancel: revoke the session key on-chain, then update the plan. */
export async function stopAutoSave(
  plan: AutoSavePlan,
  mode: "paused" | "cancelled",
): Promise<AutoSavePlan> {
  if (plan.sessionId) {
    try {
      await ownerCall(plan.owner, callOp(plan.owner, "revoke_session", [
        xdr.ScVal.scvBytes(hexToBytes(plan.sessionId)),
      ]));
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      // Already expired/revoked on-chain is fine; anything else is real.
      if (!/not accepted|InvalidAction|SessionUnknown/i.test(msg)) throw err;
    }
  }
  return savePlan({
    ...plan,
    status: mode,
    sessionId: "",
    sessionPublicKey: "",
    sessionSecret: "",
    expiresAt: 0,
  });
}
