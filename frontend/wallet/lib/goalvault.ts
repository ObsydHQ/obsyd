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
import { Asset, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { config } from "./config";
import {
  NETWORK_PASSPHRASE,
  ONE,
  horizon,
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

export type GoalAsset = "XLM" | "USDC";

export type Goal = {
  id: bigint;
  asset: GoalAsset;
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
  asset: GoalAsset;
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

export function goalVaultContractId(asset: GoalAsset = "XLM"): string {
  const raw =
    asset === "USDC" ? config.goalVaultUsdcContract : config.goalVaultContract;
  return (raw || "").trim();
}

export function isGoalVaultConfigured(asset: GoalAsset = "XLM"): boolean {
  return /^C[A-Z2-7]{55}$/.test(goalVaultContractId(asset));
}

/** Parse an asset coming from a link (?asset=usdc). Anything else is XLM. */
export function parseGoalAsset(v: string | null | undefined): GoalAsset {
  return v?.toLowerCase() === "usdc" ? "USDC" : "XLM";
}

function requireContract(asset: GoalAsset = "XLM"): string {
  if (!isGoalVaultConfigured(asset)) {
    throw new Error(
      asset === "USDC"
        ? "The USDC goal box is not set up yet, so dollar goals cannot be created or opened on-chain. XLM goals still work. This is a setup step, not a problem with your money."
        : "GoalVault contract is not set yet, so goals cannot be created or opened on-chain. This is a setup step, not a problem with your money.",
    );
  }
  return goalVaultContractId(asset);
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
  asset: GoalAsset = "XLM",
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
      note: `Unlock day is here and you are ${fromUnits(remaining)} ${asset} short of the target. You can still open the box, or keep saving first.`,
    };
  }
  const perWeek = ceilDiv(remaining, weeksLeft);
  const perWeekIfMissOneWeek =
    weeksLeft > 1 ? ceilDiv(remaining, weeksLeft - 1) : remaining;
  const weekWord = weeksLeft === 1 ? "week" : "weeks";
  const note =
    weeksLeft === 1
      ? `Save ${fromUnits(perWeek)} ${asset} this last week to reach your target.`
      : `Save ${fromUnits(perWeek)} ${asset} each week for ${weeksLeft} ${weekWord}. If you miss one week, it becomes ${fromUnits(perWeekIfMissOneWeek)} ${asset} each week after that — no penalty, just a bigger step.`;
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
  asset: GoalAsset = "XLM",
): string {
  const base = origin.replace(/\/+$/, "");
  const id = encodeURIComponent(String(goalId));
  const params = new URLSearchParams();
  if (asset === "USDC") params.set("asset", "usdc");
  if (privateGoal) params.set("private", "1");
  const qs = params.toString();
  return `${base}/support/${id}${qs ? `?${qs}` : ""}`;
}

/** Link to a goal inside the app, carrying its asset. */
export function goalHref(goalId: bigint | number | string, asset: GoalAsset): string {
  return `/goals/${goalId}${asset === "USDC" ? "?asset=usdc" : ""}`;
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

export function parseGoal(raw: unknown, asset: GoalAsset = "XLM"): Goal {
  const r = asRecord(raw);
  return {
    id: asBigInt(r.id),
    asset,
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

export function parseCertificate(raw: unknown, asset: GoalAsset = "XLM"): Certificate | null {
  if (raw === null || raw === undefined) return null;
  const r = asRecord(raw);
  return {
    goalId: asBigInt(r.goal_id),
    asset,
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

const metaKey = (goalId: bigint | number | string, asset: GoalAsset = "XLM") =>
  `goalvault.meta.${asset}.${String(goalId)}`;
const legacyMetaKey = (goalId: bigint | number | string) =>
  `goalvault.meta.${String(goalId)}`;
const HIDE_AMOUNTS_KEY = "goalvault.hideAmounts";

const hasWindow = () => typeof window !== "undefined";

export function loadGoalMeta(
  goalId: bigint | number | string,
  asset: GoalAsset = "XLM",
): GoalMeta {
  if (!hasWindow()) return {};
  try {
    const raw =
      localStorage.getItem(metaKey(goalId, asset)) ??
      (asset === "XLM" ? localStorage.getItem(legacyMetaKey(goalId)) : null);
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
  asset: GoalAsset = "XLM",
): GoalMeta {
  const next = { ...loadGoalMeta(goalId, asset), ...patch };
  if (hasWindow()) {
    try {
      localStorage.setItem(metaKey(goalId, asset), JSON.stringify(next));
    } catch {
      // Storage full/blocked: metadata is a nicety, never block saving.
    }
  }
  return next;
}

export function recordDepositDate(
  goalId: bigint | number | string,
  when: Date = new Date(),
  asset: GoalAsset = "XLM",
): void {
  const meta = loadGoalMeta(goalId, asset);
  const dates = [...(meta.depositDates ?? []), when.toISOString()].slice(-400);
  saveGoalMeta(goalId, { depositDates: dates }, asset);
}

export function loadHideAmounts(): boolean {
  return hasWindow() && localStorage.getItem(HIDE_AMOUNTS_KEY) === "1";
}

export function saveHideAmounts(hide: boolean): void {
  if (hasWindow()) localStorage.setItem(HIDE_AMOUNTS_KEY, hide ? "1" : "0");
}


// ── goal templates + reminders (no backend, no fake push) ──────────────────

export type GoalTemplate = {
  id: string;
  label: string;
  name: string;
  asset: GoalAsset;
  target: string; // human amount, editable
  weeks: number;
  blurb: string;
};

export const GOAL_TEMPLATES: GoalTemplate[] = [
  { id: "rent", label: "Rent", name: "Rent", asset: "USDC", target: "300", weeks: 26,
    blurb: "Save small-small for rent, in steady dollars." },
  { id: "school", label: "School fees", name: "School fees", asset: "USDC", target: "200", weeks: 16,
    blurb: "Fees ready before term starts. Family can help." },
  { id: "business", label: "Business", name: "Business", asset: "XLM", target: "500", weeks: 26,
    blurb: "Stock, tools, or a new shop step." },
  { id: "emergency", label: "Emergency", name: "Emergency fund", asset: "USDC", target: "100", weeks: 12,
    blurb: "A safety cushion. Emergency opening waits 24 hours." },
];

/** Is today the weekly save day (Friday) and no save yet this week? */
export function isSaveDay(datesISO: string[], now: Date = new Date()): boolean {
  if (now.getDay() !== 5) return false; // Friday
  return !computeStreak(datesISO, now).savedThisWeek;
}

const icsDate = (d: Date) =>
  d.toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";

/**
 * Weekly calendar reminder file (.ics). The phone calendar does the
 * reminding — Obsyd has no server and sends no push notifications.
 */
export function weeklyReminderIcs(input: {
  goalName: string;
  perWeekLabel: string;
  unlockAtSecs: number;
  now?: Date;
}): string {
  const now = input.now ?? new Date();
  const first = new Date(now);
  first.setHours(9, 0, 0, 0);
  // Next Friday 9am (today if Friday before 9am).
  const add = (5 - first.getDay() + 7) % 7;
  first.setDate(first.getDate() + add);
  if (first.getTime() <= now.getTime()) first.setDate(first.getDate() + 7);
  const until = new Date(input.unlockAtSecs * 1000);
  const esc = (t: string) => t.replace(/\\/g, "\\\\").replace(/,/g, "\\,").replace(/;/g, "\\;");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Obsyd//GoalVault//EN",
    "BEGIN:VEVENT",
    `UID:goalvault-${first.getTime()}@obsyd`,
    `DTSTAMP:${icsDate(now)}`,
    `DTSTART:${icsDate(first)}`,
    `RRULE:FREQ=WEEKLY;UNTIL=${icsDate(until)}`,
    `SUMMARY:${esc(`Save ${input.perWeekLabel} for ${input.goalName}`)}`,
    "DESCRIPTION:Weekly GoalVault save day. Open Obsyd and save into your locked box. Only your fingerprint can open it.",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
}

// ── USDC trustline (classic G… wallets must allow USDC first) ──────────────

export async function hasUsdcTrustline(address: string): Promise<boolean> {
  if (!address.startsWith("G")) return true; // contract wallets need none
  try {
    const acct = await horizon.loadAccount(address);
    return acct.balances.some(
      (b) =>
        "asset_code" in b &&
        b.asset_code === "USDC" &&
        b.asset_issuer === config.usdcIssuer,
    );
  } catch {
    return false;
  }
}

/** One-tap "Allow USDC": signs a changeTrust with the device key. */
export async function allowUsdc(): Promise<string> {
  const signer = localSigner();
  if (!signer) throw new Error("Load a wallet on Home first.");
  const account = await horizon.loadAccount(signer.publicKey());
  const tx = new TransactionBuilder(account, {
    fee: "1000",
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(
      Operation.changeTrust({ asset: new Asset("USDC", config.usdcIssuer) }),
    )
    .setTimeout(120)
    .build();
  tx.sign(signer);
  const res = await horizon.submitTransaction(tx);
  return res.hash;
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
export function plainDeviceError(err: unknown, action = "", asset: GoalAsset = "XLM"): string {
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
    return `Not enough ${asset} in the paying wallet for this amount. Nothing moved.`;
  }
  const cleaned = msg.replace(/^sim:\s*/i, "").split("\n")[0].slice(0, 180);
  return `This action cannot go through: ${cleaned}`;
}

async function submitFor(
  owner: string,
  op: ReturnType<typeof callOp>,
  action: string,
  asset: GoalAsset = "XLM",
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
    throw new Error(plainDeviceError(err, action, asset));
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

export async function getGoal(
  goalId: bigint | number | string,
  asset: GoalAsset = "XLM",
): Promise<Goal> {
  const contract = requireContract(asset);
  const raw = await readCall(readerPub(), contract, "get_goal", [
    u64(BigInt(goalId)),
  ]);
  return parseGoal(raw, asset);
}

export async function getCertificate(
  goalId: bigint | number | string,
  asset: GoalAsset = "XLM",
): Promise<Certificate | null> {
  const contract = requireContract(asset);
  const raw = await readCall(readerPub(), contract, "get_certificate", [
    u64(BigInt(goalId)),
  ]);
  return parseCertificate(raw, asset);
}

export async function listGoals(owner?: string): Promise<Goal[]> {
  const who = owner || savedAddress();
  if (!who) throw new Error("Open Home and load your wallet first.");
  const assets: GoalAsset[] = (["XLM", "USDC"] as GoalAsset[]).filter((a) =>
    isGoalVaultConfigured(a),
  );
  if (assets.length === 0) requireContract("XLM"); // throws the plain setup error
  const perAsset = await Promise.all(
    assets.map(async (asset) => {
      const rawIds = await readCall(readerPub(), requireContract(asset), "goals_of", [
        addr(who),
      ]);
      const ids = Array.isArray(rawIds) ? rawIds.map((v) => asBigInt(v)) : [];
      return Promise.all(ids.map((id) => getGoal(id, asset)));
    }),
  );
  return perAsset
    .flat()
    .sort((a, b) => b.createdAt - a.createdAt || Number(b.id - a.id));
}

// ── writes ──────────────────────────────────────────────────────────────────

export async function createGoal(input: {
  asset?: GoalAsset;
  name: string;
  targetStroops: bigint;
  unlockAtSecs: number;
  emergencyWaitSecs: number;
  privateGoal: boolean;
}): Promise<{ id: bigint; hash: string; path: SignPath }> {
  const asset = input.asset ?? "XLM";
  const contract = requireContract(asset);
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
    asset,
  );
  const id = asBigInt(res.returnValue);
  saveGoalMeta(id, { privateGoal: input.privateGoal, createdTxHash: res.hash }, asset);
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
  asset?: GoalAsset;
}): Promise<{ newBalance: bigint; hash: string; path: SignPath }> {
  const asset = input.asset ?? "XLM";
  const contract = requireContract(asset);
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
    asset,
  );
  if (from === savedAddress()) recordDepositDate(input.goalId, new Date(), asset);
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
  asset?: GoalAsset;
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
  asset: GoalAsset = "XLM",
): Promise<GoalTxResult> {
  const contract = requireContract(asset);
  const goal = await getGoal(goalId, asset);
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
  return submitFor(goal.owner, callOp(contract, method, [u64(BigInt(goalId))]), method, asset);
}

/** Open the box: full balance back to the owner. Owner signature only. */
export async function withdrawGoal(
  goalId: bigint | number | string,
  asset: GoalAsset = "XLM",
): Promise<{ amount: bigint; hash: string; path: SignPath }> {
  const res = await ownerAction(goalId, "withdraw", asset);
  saveGoalMeta(goalId, { certificateTxHash: res.hash }, asset);
  return { amount: asBigInt(res.returnValue), hash: res.hash, path: res.path };
}

export async function requestEmergency(
  goalId: bigint | number | string,
  asset: GoalAsset = "XLM",
): Promise<{ readyAt: number; hash: string; path: SignPath }> {
  const res = await ownerAction(goalId, "request_emergency", asset);
  return { readyAt: asNumber(res.returnValue), hash: res.hash, path: res.path };
}

export async function cancelEmergency(
  goalId: bigint | number | string,
  asset: GoalAsset = "XLM",
): Promise<{ hash: string; path: SignPath }> {
  const res = await ownerAction(goalId, "cancel_emergency", asset);
  return { hash: res.hash, path: res.path };
}
