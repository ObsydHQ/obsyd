// Obsyd — GoalVault: your own money, in your own locked box.
//
// A goal is savings locked in the goal_vault contract until a date you pick.
// Only the owner can open it: with their fingerprint when the owner is the
// passkey wallet (C…), or with the device key in the labelled fallback when
// the owner is a plain device wallet (G…). Family can add money through a
// support link; nobody but the owner can take money out. This is not ajo /
// esusu rotation — there is no group pot and nobody collects early.
//
// Honest limits, repeated in the UI:
// - "Private goal" hides the name and balance in this app and in the support
//   link only. On-chain data is public; anyone with the goal id and a block
//   explorer can see it.
// - Round-up is a demo calculation. No card or bank is connected.
// - Naira cash-out is demo / roadmap only. There is no payout partner yet.
// - Emergency opening waits the full wait chosen at creation (24 hours by
//   default; the 60-second choice is a labelled demo wait).
import { config } from "./config";
import {
  ONE,
  addr,
  callOp,
  fromUnits,
  i128,
  readCall,
  str,
  submitOp,
  toUnits,
  u64,
} from "./soroban";
import { loadIdentity } from "./passkey";
import { submitWithPasskey } from "./passkey-sign";
import { localSigner, savedAddress } from "./wallet";

export { fromUnits, toUnits };

// ── types ───────────────────────────────────────────────────────────────────

export type Goal = {
  id: bigint;
  owner: string;
  name: string;
  target: bigint; // stroops
  balance: bigint; // stroops
  unlockAt: number; // unix seconds
  emergencyWaitSecs: number;
  emergencyRequestedAt: number; // unix seconds, 0 = none
  withdrawn: boolean;
  createdAt: number; // unix seconds
};

export type Certificate = {
  goalId: bigint;
  owner: string;
  name: string;
  target: bigint;
  amount: bigint;
  completedAt: number; // unix seconds
  wasEmergency: boolean;
  targetMet: boolean;
};

export type SignPath = "passkey" | "device";

export type GoalTxResult = {
  hash: string;
  path: SignPath;
  returnValue: unknown;
};

export const EMERGENCY_WAIT_REAL_SECS = 24 * 60 * 60;
export const EMERGENCY_WAIT_DEMO_SECS = 60;

// ── contract configuration ──────────────────────────────────────────────────

export function goalVaultContractId(): string {
  return (config.goalVaultContract || "").trim();
}

export function isGoalVaultConfigured(): boolean {
  return /^C[A-Z2-7]{55}$/.test(goalVaultContractId());
}

function requireContract(): string {
  if (!isGoalVaultConfigured()) {
    throw new Error(
      "GoalVault contract is not set yet, so goals cannot be created or opened on-chain. This is a setup step, not a problem with your money.",
    );
  }
  return goalVaultContractId();
}

// ── pure helpers (unit-tested) ──────────────────────────────────────────────

const WEEK_SECS = 7 * 24 * 60 * 60;

export type WeeklyPlan = {
  weeksLeft: number;
  remaining: bigint; // stroops still needed
  perWeek: bigint; // stroops to save each week from now
  perWeekIfMissOneWeek: bigint; // what perWeek becomes after one missed week
  done: boolean;
  overdue: boolean; // unlock day passed and target not reached
  note: string;
};

/**
 * "Save helper": spread what is left over the weeks until unlock day.
 * Recomputed from today's balance, so a missed week is fixed automatically:
 * the new per-week amount is simply higher, and the note says by how much
 * one more missed week would raise it.
 */
export function weeklyPlan(
  target: bigint,
  balance: bigint,
  unlockAtSecs: number,
  nowSecs: number,
): WeeklyPlan {
  const remaining = target > balance ? target - balance : 0n;
  const secsLeft = unlockAtSecs - nowSecs;
  const weeksLeft = secsLeft > 0 ? Math.ceil(secsLeft / WEEK_SECS) : 0;
  const ceilDiv = (a: bigint, b: number) =>
    b <= 0 ? a : (a + BigInt(b) - 1n) / BigInt(b);

  if (remaining === 0n) {
    return {
      weeksLeft,
      remaining,
      perWeek: 0n,
      perWeekIfMissOneWeek: 0n,
      done: true,
      overdue: false,
      note: "Target reached. You can keep adding, or wait for unlock day.",
    };
  }
  if (weeksLeft === 0) {
    return {
      weeksLeft,
      remaining,
      perWeek: remaining,
      perWeekIfMissOneWeek: remaining,
      done: false,
      overdue: true,
      note: `Unlock day is here and you are ${fromUnits(remaining)} XLM short of the target. You can still open the box, or keep saving first.`,
    };
  }
  const perWeek = ceilDiv(remaining, weeksLeft);
  const perWeekIfMissOneWeek =
    weeksLeft > 1 ? ceilDiv(remaining, weeksLeft - 1) : remaining;
  const weekWord = weeksLeft === 1 ? "week" : "weeks";
  const note =
    weeksLeft === 1
      ? `Save ${fromUnits(perWeek)} XLM this last week to reach your target.`
      : `Save ${fromUnits(perWeek)} XLM each week for ${weeksLeft} ${weekWord}. If you miss one week, it becomes ${fromUnits(perWeekIfMissOneWeek)} XLM each week after that — no penalty, just a bigger step.`;
  return {
    weeksLeft,
    remaining,
    perWeek,
    perWeekIfMissOneWeek,
    done: false,
    overdue: false,
    note,
  };
}

export type Streak = {
  currentWeeks: number; // consecutive weeks with at least one save
  savedThisWeek: boolean;
  lastSavedISO: string | null;
};

/** Monday (UTC) of the week containing `ms`, as a day number. */
function weekStartDay(ms: number): number {
  const d = new Date(ms);
  const day = Math.floor(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 86400000,
  );
  const dow = new Date(day * 86400000).getUTCDay(); // 0 = Sunday
  return day - ((dow + 6) % 7); // back to Monday
}

/**
 * Saving streak from deposit dates (ISO strings kept on this device).
 * The streak counts back from this week if you already saved, or from last
 * week if you have not saved yet this week — it only breaks once a whole
 * week passes with no save.
 */
export function computeStreak(datesISO: string[], now: Date | number): Streak {
  const nowMs = now instanceof Date ? now.getTime() : now;
  const weeks = new Set<number>();
  let lastMs: number | null = null;
  for (const iso of datesISO) {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms) || ms > nowMs) continue;
    weeks.add(weekStartDay(ms));
    if (lastMs === null || ms > lastMs) lastMs = ms;
  }
  const thisWeek = weekStartDay(nowMs);
  const savedThisWeek = weeks.has(thisWeek);
  let cursor = savedThisWeek ? thisWeek : thisWeek - 7;
  let currentWeeks = 0;
  while (weeks.has(cursor)) {
    currentWeeks++;
    cursor -= 7;
  }
  return {
    currentWeeks,
    savedThisWeek,
    lastSavedISO: lastMs === null ? null : new Date(lastMs).toISOString(),
  };
}

export type RoundUp = {
  spend: bigint; // stroops
  roundedTo: bigint; // next whole XLM
  save: bigint; // the difference — the demo round-up amount
};

/**
 * Demo round-up: spending 3.40 XLM rounds to 4 XLM and would save 0.60 XLM.
 * Calculation only — no card or bank is connected, and nothing moves until
 * the user confirms a real deposit of `save`.
 */
export function roundUp(amountXlm: string): RoundUp {
  const spend = toUnits(amountXlm);
  const rem = spend % ONE;
  const save = rem === 0n ? 0n : ONE - rem;
  return { spend, roundedTo: spend + save, save };
}

/**
 * Family support link. It never carries the goal name or balance. For a
 * private goal it carries only `private=1`, which tells the support page to
 * show a generic "support this goal" screen instead of the goal details.
 * (On-chain data stays public — see the note at the top of this file.)
 */
export function supportLink(
  origin: string,
  goalId: bigint | number | string,
  privateGoal: boolean,
): string {
  const base = origin.replace(/\/+$/, "");
  const id = encodeURIComponent(String(goalId));
  return `${base}/support/${id}${privateGoal ? "?private=1" : ""}`;
}

export function progressPct(goal: Pick<Goal, "target" | "balance">): number {
  if (goal.target <= 0n) return 0;
  const pct = Number((goal.balance * 10000n) / goal.target) / 100;
  return Math.max(0, Math.min(100, pct));
}

/** When an emergency opening becomes allowed, or null if none requested. */
export function emergencyReadyAt(
  goal: Pick<Goal, "emergencyRequestedAt" | "emergencyWaitSecs">,
): number | null {
  if (!goal.emergencyRequestedAt) return null;
  return goal.emergencyRequestedAt + goal.emergencyWaitSecs;
}

export function canWithdraw(
  goal: Goal,
  nowSecs: number,
): { ok: boolean; reason: string } {
  if (goal.withdrawn) {
    return { ok: false, reason: "This goal is already opened. The money went back to the owner." };
  }
  if (goal.balance <= 0n) {
    return {
      ok: false,
      reason: "This box is empty, so there is nothing to open yet. Save something into it first.",
    };
  }
  if (nowSecs >= goal.unlockAt) {
    return { ok: true, reason: "Unlock day is here. Only the owner fingerprint can open this box." };
  }
  const readyAt = emergencyReadyAt(goal);
  if (readyAt !== null && nowSecs >= readyAt) {
    return { ok: true, reason: "Emergency wait is finished. Only the owner fingerprint can open this box." };
  }
  if (readyAt !== null) {
    return {
      ok: false,
      reason: `Emergency opening is waiting. It can open after ${new Date(readyAt * 1000).toLocaleString()}. You can cancel the emergency request any time before that.`,
    };
  }
  return {
    ok: false,
    reason: `This box is locked until ${new Date(goal.unlockAt * 1000).toLocaleDateString()}. Early opening is blocked — that is the point of the lock. If it is a true emergency, start the emergency wait below.`,
  };
}

/** Short human label for a wait, e.g. "23h 5m left" / "45s left". */
export function timeLeftLabel(untilSecs: number, nowSecs: number): string {
  const left = Math.max(0, Math.floor(untilSecs - nowSecs));
  if (left === 0) return "ready now";
  const days = Math.floor(left / 86400);
  const hours = Math.floor((left % 86400) / 3600);
  const mins = Math.floor((left % 3600) / 60);
  const secs = left % 60;
  if (days > 0) return `${days}d ${hours}h left`;
  if (hours > 0) return `${hours}h ${mins}m left`;
  if (mins > 0) return `${mins}m ${secs}s left`;
  return `${secs}s left`;
}

// ── on-chain value parsing ──────────────────────────────────────────────────

function asBigInt(v: unknown): bigint {
  if (typeof v === "bigint") return v;
  if (typeof v === "number") return BigInt(Math.trunc(v));
  if (typeof v === "string" && /^-?\d+$/.test(v)) return BigInt(v);
  throw new Error("The contract sent back a value this app does not understand.");
}

function asNumber(v: unknown): number {
  return Number(asBigInt(v));
}

function asRecord(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== "object") {
    throw new Error("The contract sent back a value this app does not understand.");
  }
  return v as Record<string, unknown>;
}

export function parseGoal(raw: unknown): Goal {
  const r = asRecord(raw);
  return {
    id: asBigInt(r.id),
    owner: String(r.owner ?? ""),
    name: String(r.name ?? ""),
    target: asBigInt(r.target),
    balance: asBigInt(r.balance),
    unlockAt: asNumber(r.unlock_at),
    emergencyWaitSecs: asNumber(r.emergency_wait_secs),
    emergencyRequestedAt: asNumber(r.emergency_requested_at),
    withdrawn: r.withdrawn === true,
    createdAt: asNumber(r.created_at),
  };
}

export function parseCertificate(raw: unknown): Certificate | null {
  if (raw === null || raw === undefined) return null;
  const r = asRecord(raw);
  return {
    goalId: asBigInt(r.goal_id),
    owner: String(r.owner ?? ""),
    name: String(r.name ?? ""),
    target: asBigInt(r.target),
    amount: asBigInt(r.amount),
    completedAt: asNumber(r.completed_at),
    wasEmergency: r.was_emergency === true,
    targetMet: r.target_met === true,
  };
}

// ── local metadata (this device only) ───────────────────────────────────────
// Private flag, deposit dates for the streak, and tx hashes for the
// certificate. None of this is on-chain and none of it moves money.

export type GoalMeta = {
  privateGoal?: boolean;
  depositDates?: string[];
  createdTxHash?: string;
  certificateTxHash?: string;
};

const metaKey = (goalId: bigint | number | string) =>
  `goalvault.meta.${String(goalId)}`;
const HIDE_AMOUNTS_KEY = "goalvault.hideAmounts";

const hasWindow = () => typeof window !== "undefined";

export function loadGoalMeta(goalId: bigint | number | string): GoalMeta {
  if (!hasWindow()) return {};
  try {
    const raw = localStorage.getItem(metaKey(goalId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as GoalMeta;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function saveGoalMeta(
  goalId: bigint | number | string,
  patch: Partial<GoalMeta>,
): GoalMeta {
  const next = { ...loadGoalMeta(goalId), ...patch };
  if (hasWindow()) {
    try {
      localStorage.setItem(metaKey(goalId), JSON.stringify(next));
    } catch {
      // Storage full/blocked: metadata is a nicety, never block saving.
    }
  }
  return next;
}

export function recordDepositDate(
  goalId: bigint | number | string,
  when: Date = new Date(),
): void {
  const meta = loadGoalMeta(goalId);
  const dates = [...(meta.depositDates ?? []), when.toISOString()].slice(-400);
  saveGoalMeta(goalId, { depositDates: dates });
}

export function loadHideAmounts(): boolean {
  return hasWindow() && localStorage.getItem(HIDE_AMOUNTS_KEY) === "1";
}

export function saveHideAmounts(hide: boolean): void {
  if (hasWindow()) localStorage.setItem(HIDE_AMOUNTS_KEY, hide ? "1" : "0");
}

// ── signing path ────────────────────────────────────────────────────────────

/**
 * Which signature an action for `owner` will use:
 * - owner is the C… passkey wallet and a passkey is saved → fingerprint,
 *   with the device key as fee-paying relayer;
 * - owner is the G… device wallet → device key (labelled fallback in UI);
 * - anything else → a plain error, nothing is sent.
 */
export function signPathFor(owner: string): SignPath {
  const signer = localSigner();
  if (owner.startsWith("C")) {
    const identity = loadIdentity();
    if (!identity?.credentialId || !identity.publicKeyHex) {
      throw new Error(
        "This goal belongs to your passkey wallet, but no passkey is saved on this device. Open Settings → Passkeys on the device where you made it.",
      );
    }
    if (!signer) {
      throw new Error(
        "A small device wallet is needed to pay the network fee. Load one on Home first — it cannot open your goal, only your fingerprint can.",
      );
    }
    return "passkey";
  }
  if (owner.startsWith("G")) {
    if (!signer) {
      throw new Error("No device wallet is loaded. Load one on Home first.");
    }
    if (signer.publicKey() !== owner) {
      throw new Error(
        "This goal belongs to a different wallet than the one loaded on this device, so it cannot be opened from here.",
      );
    }
    return "device";
  }
  throw new Error("Open Home and load your wallet first.");
}

/** Turn device-path chain errors into plain English, keeping the detail. */
export function plainDeviceError(err: unknown, action = ""): string {
  const msg = err instanceof Error ? err.message : String(err);
  // GoalVault error codes, only mapped for the actions that can raise them
  // (a token-contract error with the same number must not be mislabelled).
  if (action === "withdraw" && /Error\(Contract, #7\)/.test(msg)) {
    return "This box is still locked, so the contract refused to open it. Nothing moved.";
  }
  if (action === "withdraw" && /Error\(Contract, #11\)/.test(msg)) {
    return "This box is empty, so there is nothing to open yet.";
  }
  if (
    ["deposit", "withdraw", "request_emergency", "cancel_emergency"].includes(action) &&
    /Error\(Contract, #6\)/.test(msg)
  ) {
    return "This goal is already opened, so nothing more can be added or taken out.";
  }
  if (/insufficient|balance/i.test(msg) && /Error\(Contract/.test(msg)) {
    return "Not enough XLM in the paying wallet for this amount. Nothing moved.";
  }
  const cleaned = msg.replace(/^sim:\s*/i, "").split("\n")[0].slice(0, 180);
  return `This action cannot go through: ${cleaned}`;
}

async function submitFor(
  owner: string,
  op: ReturnType<typeof callOp>,
  action: string,
): Promise<GoalTxResult> {
  const path = signPathFor(owner);
  const signer = localSigner()!;
  if (path === "passkey") {
    const identity = loadIdentity()!;
    const res = await submitWithPasskey({
      relayer: signer,
      walletAddress: owner,
      credentialId: identity.credentialId!,
      publicKeyHex: identity.publicKeyHex!,
      op,
    });
    return { hash: res.hash, path, returnValue: res.returnValue };
  }
  try {
    const res = await submitOp(signer, op, { returnValue: true });
    return { hash: res.hash, path, returnValue: res.returnValue };
  } catch (err) {
    throw new Error(plainDeviceError(err, action));
  }
}

/** A funded G… account to pay for read-only simulations. */
function readerPub(): string {
  const signer = localSigner();
  if (signer) return signer.publicKey();
  const saved = savedAddress();
  if (saved.startsWith("G")) return saved;
  throw new Error(
    "Load a wallet on Home first, so the app can read your goals from the chain.",
  );
}

// ── reads ───────────────────────────────────────────────────────────────────

export async function getGoal(goalId: bigint | number | string): Promise<Goal> {
  const contract = requireContract();
  const raw = await readCall(readerPub(), contract, "get_goal", [
    u64(BigInt(goalId)),
  ]);
  return parseGoal(raw);
}

export async function getCertificate(
  goalId: bigint | number | string,
): Promise<Certificate | null> {
  const contract = requireContract();
  const raw = await readCall(readerPub(), contract, "get_certificate", [
    u64(BigInt(goalId)),
  ]);
  return parseCertificate(raw);
}

export async function listGoals(owner?: string): Promise<Goal[]> {
  const contract = requireContract();
  const who = owner || savedAddress();
  if (!who) throw new Error("Open Home and load your wallet first.");
  const rawIds = await readCall(readerPub(), contract, "goals_of", [addr(who)]);
  const ids = Array.isArray(rawIds) ? rawIds.map((v) => asBigInt(v)) : [];
  const goals = await Promise.all(ids.map((id) => getGoal(id)));
  return goals.sort((a, b) => Number(b.id - a.id));
}

// ── writes ──────────────────────────────────────────────────────────────────

export async function createGoal(input: {
  name: string;
  targetStroops: bigint;
  unlockAtSecs: number;
  emergencyWaitSecs: number;
  privateGoal: boolean;
}): Promise<{ id: bigint; hash: string; path: SignPath }> {
  const contract = requireContract();
  const owner = savedAddress();
  if (!owner) throw new Error("Open Home and load your wallet first.");
  const name = input.name.trim();
  if (!name) throw new Error("Give your goal a name, like “Rent” or “School fees”.");
  if (name.length > 64) throw new Error("Goal name is too long. Keep it under 64 letters.");
  if (input.targetStroops <= 0n) throw new Error("Set a target above zero.");
  if (input.unlockAtSecs <= Math.floor(Date.now() / 1000)) {
    throw new Error("Pick an unlock date in the future.");
  }
  if (input.emergencyWaitSecs <= 0) throw new Error("Emergency wait must be above zero.");

  const res = await submitFor(
    owner,
    callOp(contract, "create_goal", [
      addr(owner),
      str(name),
      i128(input.targetStroops),
      u64(BigInt(input.unlockAtSecs)),
      u64(BigInt(input.emergencyWaitSecs)),
    ]),
    "create_goal",
  );
  const id = asBigInt(res.returnValue);
  saveGoalMeta(id, { privateGoal: input.privateGoal, createdTxHash: res.hash });
  return { id, hash: res.hash, path: res.path };
}

/**
 * Add money to a goal. `from` defaults to the saved wallet (own save).
 * Anybody can add; only the owner can ever take money out.
 */
export async function depositToGoal(input: {
  goalId: bigint | number | string;
  amountStroops: bigint;
  from?: string;
}): Promise<{ newBalance: bigint; hash: string; path: SignPath }> {
  const contract = requireContract();
  const from = input.from || savedAddress();
  if (!from) throw new Error("Open Home and load your wallet first.");
  if (input.amountStroops <= 0n) throw new Error("Enter an amount above zero.");
  const res = await submitFor(
    from,
    callOp(contract, "deposit", [
      addr(from),
      u64(BigInt(input.goalId)),
      i128(input.amountStroops),
    ]),
    "deposit",
  );
  if (from === savedAddress()) recordDepositDate(input.goalId);
  return { newBalance: asBigInt(res.returnValue), hash: res.hash, path: res.path };
}

/**
 * Family support deposit: always from the device (G…) wallet on this phone,
 * so a supporter never needs the owner's fingerprint — and can never remove
 * money, only add it.
 */
export async function supportDeposit(input: {
  goalId: bigint | number | string;
  amountStroops: bigint;
}): Promise<{ newBalance: bigint; hash: string; from: string }> {
  const signer = localSigner();
  if (!signer) {
    throw new Error(
      "You need a wallet on this device to add support. Load one on Home first.",
    );
  }
  const from = signer.publicKey();
  const res = await depositToGoal({ ...input, from });
  return { newBalance: res.newBalance, hash: res.hash, from };
}

async function ownerAction(
  goalId: bigint | number | string,
  method: "withdraw" | "request_emergency" | "cancel_emergency",
): Promise<GoalTxResult> {
  const contract = requireContract();
  const goal = await getGoal(goalId);
  const me = savedAddress();
  if (!me || goal.owner !== me) {
    throw new Error(
      "Only the owner wallet can do this, and it is not the wallet loaded on this device.",
    );
  }
  if (method === "withdraw") {
    const check = canWithdraw(goal, Math.floor(Date.now() / 1000));
    if (!check.ok) throw new Error(check.reason);
  }
  return submitFor(goal.owner, callOp(contract, method, [u64(BigInt(goalId))]), method);
}

/** Open the box: full balance back to the owner. Owner signature only. */
export async function withdrawGoal(
  goalId: bigint | number | string,
): Promise<{ amount: bigint; hash: string; path: SignPath }> {
  const res = await ownerAction(goalId, "withdraw");
  saveGoalMeta(goalId, { certificateTxHash: res.hash });
  return { amount: asBigInt(res.returnValue), hash: res.hash, path: res.path };
}

export async function requestEmergency(
  goalId: bigint | number | string,
): Promise<{ readyAt: number; hash: string; path: SignPath }> {
  const res = await ownerAction(goalId, "request_emergency");
  return { readyAt: asNumber(res.returnValue), hash: res.hash, path: res.path };
}

export async function cancelEmergency(
  goalId: bigint | number | string,
): Promise<{ hash: string; path: SignPath }> {
  const res = await ownerAction(goalId, "cancel_emergency");
  return { hash: res.hash, path: res.path };
}
