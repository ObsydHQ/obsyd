import { describe, expect, it } from "vitest";
import { scValToNative } from "@stellar/stellar-sdk";
import { ONE } from "../soroban";
import {
  GOAL_TEMPLATES,
  canWithdraw,
  computeStreak,
  emergencyReadyAt,
  goalHref,
  isSaveDay,
  parseGoalAsset,
  parseCertificate,
  parseGoal,
  progressPct,
  roundUp,
  supportLink,
  timeLeftLabel,
  weeklyPlan,
  weeklyReminderIcs,
  type Goal,
} from "../goalvault";
import { assertionScVal, derToRawLowS, hexToBytes } from "../passkey-sign";

const WEEK = 7 * 24 * 60 * 60;
const NOW = 1_800_000_000; // fixed "now" (unix seconds)

describe("weeklyPlan (save helper)", () => {
  it("spreads what is left over the weeks until unlock", () => {
    const plan = weeklyPlan(100n * ONE, 40n * ONE, NOW + 6 * WEEK, NOW);
    expect(plan.weeksLeft).toBe(6);
    expect(plan.remaining).toBe(60n * ONE);
    expect(plan.perWeek).toBe(10n * ONE);
    expect(plan.done).toBe(false);
    expect(plan.note).toContain("10 XLM each week");
  });

  it("rounds the weekly step up so the target is actually reached", () => {
    const plan = weeklyPlan(10n * ONE, 0n, NOW + 3 * WEEK, NOW);
    expect(plan.perWeek).toBe(33_333_334n); // ceil(10 XLM / 3)
    expect(plan.perWeek * 3n >= 10n * ONE).toBe(true);
  });

  it("counts a part-week as a week", () => {
    const plan = weeklyPlan(10n * ONE, 0n, NOW + WEEK + 1, NOW);
    expect(plan.weeksLeft).toBe(2);
    expect(plan.perWeek).toBe(5n * ONE);
  });

  it("shows the missed-week adjustment with no penalty language", () => {
    const plan = weeklyPlan(60n * ONE, 0n, NOW + 6 * WEEK, NOW);
    expect(plan.perWeek).toBe(10n * ONE);
    expect(plan.perWeekIfMissOneWeek).toBe(12n * ONE); // 60 over 5 weeks
    expect(plan.note).toContain("miss one week");
    expect(plan.note).toContain("12 XLM");
    expect(plan.note).toContain("no penalty");
  });

  it("recomputes after a missed week from the real balance", () => {
    // Saved 10 of 60, one week passed with no save: 50 left over 4 weeks.
    const plan = weeklyPlan(60n * ONE, 10n * ONE, NOW + 4 * WEEK, NOW);
    expect(plan.perWeek).toBe(125_000_000n); // 50 XLM / 4 weeks = 12.5 XLM
  });

  it("handles target already reached", () => {
    const plan = weeklyPlan(50n * ONE, 55n * ONE, NOW + 2 * WEEK, NOW);
    expect(plan.done).toBe(true);
    expect(plan.remaining).toBe(0n);
    expect(plan.perWeek).toBe(0n);
  });

  it("handles unlock day arriving short of target", () => {
    const plan = weeklyPlan(50n * ONE, 20n * ONE, NOW - 10, NOW);
    expect(plan.overdue).toBe(true);
    expect(plan.weeksLeft).toBe(0);
    expect(plan.perWeek).toBe(30n * ONE);
    expect(plan.note).toContain("30 XLM short");
  });
});

describe("computeStreak", () => {
  // 2026-12-16 is a Wednesday; its Monday is 2026-12-14.
  const wed = new Date("2026-12-16T10:00:00Z");

  it("counts consecutive weeks ending this week", () => {
    const streak = computeStreak(
      ["2026-11-30T09:00:00Z", "2026-12-07T09:00:00Z", "2026-12-15T09:00:00Z"],
      wed,
    );
    expect(streak.currentWeeks).toBe(3);
    expect(streak.savedThisWeek).toBe(true);
    expect(streak.lastSavedISO).toBe("2026-12-15T09:00:00.000Z");
  });

  it("keeps the streak alive before this week's save", () => {
    const streak = computeStreak(
      ["2026-12-01T09:00:00Z", "2026-12-08T09:00:00Z"],
      wed,
    );
    expect(streak.currentWeeks).toBe(2);
    expect(streak.savedThisWeek).toBe(false);
  });

  it("breaks after a whole week with no save", () => {
    const streak = computeStreak(["2026-11-24T09:00:00Z"], wed);
    expect(streak.currentWeeks).toBe(0);
    expect(streak.savedThisWeek).toBe(false);
  });

  it("counts several saves in one week once, ignores junk and future dates", () => {
    const streak = computeStreak(
      ["2026-12-14T08:00:00Z", "2026-12-16T08:00:00Z", "not-a-date", "2027-01-01T00:00:00Z"],
      wed,
    );
    expect(streak.currentWeeks).toBe(1);
    expect(streak.savedThisWeek).toBe(true);
  });

  it("is zero with no saves", () => {
    expect(computeStreak([], wed)).toEqual({
      currentWeeks: 0,
      savedThisWeek: false,
      lastSavedISO: null,
    });
  });
});

describe("roundUp (demo)", () => {
  it("rounds a spend up to the next whole XLM", () => {
    const r = roundUp("3.40");
    expect(r.spend).toBe(34_000_000n);
    expect(r.roundedTo).toBe(4n * ONE);
    expect(r.save).toBe(6_000_000n); // 0.60 XLM
  });

  it("saves nothing on a whole-XLM spend", () => {
    expect(roundUp("5").save).toBe(0n);
    expect(roundUp("5.0000000").save).toBe(0n);
  });

  it("handles tiny amounts", () => {
    const r = roundUp("0.0000001");
    expect(r.save).toBe(ONE - 1n);
    expect(r.roundedTo).toBe(ONE);
  });

  it("rejects bad amounts", () => {
    expect(() => roundUp("abc")).toThrow();
    expect(() => roundUp("-1")).toThrow();
  });
});

describe("supportLink", () => {
  it("builds a plain support URL with no name or balance", () => {
    expect(supportLink("https://obsyd.example", 7n, false)).toBe(
      "https://obsyd.example/support/7",
    );
  });

  it("marks private goals without leaking details", () => {
    const link = supportLink("https://obsyd.example/", "12", true);
    expect(link).toBe("https://obsyd.example/support/12?private=1");
    expect(link).not.toContain("Rent");
  });
});

const goal = (patch: Partial<Goal> = {}): Goal => ({
  id: 1n,
  owner: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4",
  name: "Rent",
  target: 100n * ONE,
  balance: 40n * ONE,
  unlockAt: NOW + 6 * WEEK,
  emergencyWaitSecs: 86400,
  emergencyRequestedAt: 0,
  withdrawn: false,
  createdAt: NOW - WEEK,
  ...patch,
});

describe("lock rules", () => {
  it("blocks early opening and explains the lock", () => {
    const check = canWithdraw(goal(), NOW);
    expect(check.ok).toBe(false);
    expect(check.reason).toContain("locked until");
  });

  it("allows opening on/after unlock day", () => {
    expect(canWithdraw(goal(), NOW + 6 * WEEK).ok).toBe(true);
  });

  it("allows opening after the emergency wait, not before", () => {
    const g = goal({ emergencyRequestedAt: NOW - 3600 });
    expect(emergencyReadyAt(g)).toBe(NOW - 3600 + 86400);
    expect(canWithdraw(g, NOW).ok).toBe(false);
    expect(canWithdraw(g, NOW).reason).toContain("waiting");
    expect(canWithdraw(g, NOW - 3600 + 86400).ok).toBe(true);
  });

  it("blocks opening an empty box", () => {
    const check = canWithdraw(goal({ balance: 0n }), NOW + 99 * WEEK);
    expect(check.ok).toBe(false);
    expect(check.reason).toContain("empty");
  });

  it("never reopens a withdrawn goal", () => {
    expect(canWithdraw(goal({ withdrawn: true }), NOW + 99 * WEEK).ok).toBe(false);
  });

  it("progress is clamped to 0–100", () => {
    expect(progressPct(goal())).toBe(40);
    expect(progressPct(goal({ balance: 250n * ONE }))).toBe(100);
    expect(progressPct(goal({ target: 0n }))).toBe(0);
  });

  it("timeLeftLabel is plain and short", () => {
    expect(timeLeftLabel(NOW + 45, NOW)).toBe("45s left");
    expect(timeLeftLabel(NOW + 3600 + 300, NOW)).toBe("1h 5m left");
    expect(timeLeftLabel(NOW + 90000, NOW)).toBe("1d 1h left");
    expect(timeLeftLabel(NOW - 5, NOW)).toBe("ready now");
  });
});

describe("on-chain value parsing", () => {
  it("parses a Goal struct as scValToNative returns it", () => {
    const parsed = parseGoal({
      id: 3n,
      owner: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4",
      name: "School fees",
      target: 100n * ONE,
      balance: 40n * ONE,
      unlock_at: BigInt(NOW + WEEK),
      emergency_wait_secs: 86400n,
      emergency_requested_at: 0n,
      withdrawn: false,
      created_at: BigInt(NOW),
    });
    expect(parsed.id).toBe(3n);
    expect(parsed.name).toBe("School fees");
    expect(parsed.unlockAt).toBe(NOW + WEEK);
    expect(parsed.emergencyWaitSecs).toBe(86400);
  });

  it("parses a certificate and a missing certificate", () => {
    expect(parseCertificate(null)).toBeNull();
    const cert = parseCertificate({
      goal_id: 3n,
      owner: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4",
      name: "School fees",
      target: 100n * ONE,
      amount: 100n * ONE,
      completed_at: BigInt(NOW),
      was_emergency: false,
      target_met: true,
    });
    expect(cert?.targetMet).toBe(true);
    expect(cert?.amount).toBe(100n * ONE);
  });
});

describe("passkey signature helpers", () => {
  const P256_N =
    0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;

  const der = (r: bigint, s: bigint): Uint8Array => {
    const int = (v: bigint) => {
      let hex = v.toString(16);
      if (hex.length % 2) hex = "0" + hex;
      const bytes = hexToBytes(hex);
      const body = bytes[0] & 0x80 ? [0, ...bytes] : [...bytes];
      return [0x02, body.length, ...body];
    };
    const body = [...int(r), ...int(s)];
    return new Uint8Array([0x30, body.length, ...body]);
  };

  it("converts DER to raw r‖s and normalises high s to low s", () => {
    const r = 0x1234n;
    const highS = P256_N - 5n;
    const raw = derToRawLowS(der(r, highS));
    expect(raw.length).toBe(64);
    const outR = BigInt("0x" + Buffer.from(raw.slice(0, 32)).toString("hex"));
    const outS = BigInt("0x" + Buffer.from(raw.slice(32)).toString("hex"));
    expect(outR).toBe(r);
    expect(outS).toBe(5n); // n - (n - 5)
    expect(outS <= P256_N / 2n).toBe(true);
  });

  it("keeps an already-low s unchanged", () => {
    const raw = derToRawLowS(der(7n, 9n));
    expect(raw[31]).toBe(7);
    expect(raw[63]).toBe(9);
  });

  it("rejects non-DER input", () => {
    expect(() => derToRawLowS(new Uint8Array([1, 2, 3]))).toThrow();
  });

  it("builds the assertion ScMap with sorted symbol keys", () => {
    const val = assertionScVal({
      publicKey: new Uint8Array(65).fill(4),
      authData: new Uint8Array([1, 2, 3]),
      clientDataJSON: new TextEncoder().encode('{"type":"webauthn.get"}'),
      signature: new Uint8Array(64).fill(9),
      nonce: 41n,
    });
    const native = scValToNative(val) as Record<string, unknown>;
    expect(Object.keys(native)).toEqual([
      "auth_data",
      "client_data_json",
      "nonce",
      "public_key",
      "signature",
    ]);
    expect(native.nonce).toBe(41n);
    expect((native.public_key as Uint8Array).length).toBe(65);
    expect((native.signature as Uint8Array).length).toBe(64);
  });
});

describe("USDC dollar boxes + templates + reminders", () => {
  it("parses asset from links, defaulting to XLM", () => {
    expect(parseGoalAsset("usdc")).toBe("USDC");
    expect(parseGoalAsset("USDC")).toBe("USDC");
    expect(parseGoalAsset(null)).toBe("XLM");
    expect(parseGoalAsset("eur")).toBe("XLM");
  });

  it("support and goal links carry the asset only for USDC", () => {
    expect(supportLink("https://obsyd.example", 3, false, "USDC")).toBe(
      "https://obsyd.example/support/3?asset=usdc",
    );
    expect(supportLink("https://obsyd.example", 3, true, "USDC")).toBe(
      "https://obsyd.example/support/3?asset=usdc&private=1",
    );
    expect(supportLink("https://obsyd.example", 3, false)).toBe(
      "https://obsyd.example/support/3",
    );
    expect(goalHref(3, "USDC")).toBe("/goals/3?asset=usdc");
    expect(goalHref(3, "XLM")).toBe("/goals/3");
  });

  it("weekly plan speaks the goal asset", () => {
    const plan = weeklyPlan(60n * ONE, 0n, NOW + 6 * WEEK, NOW, "USDC");
    expect(plan.note).toContain("10 USDC each week");
  });

  it("templates cover rent, school, business, emergency", () => {
    expect(GOAL_TEMPLATES.map((t) => t.id)).toEqual([
      "rent", "school", "business", "emergency",
    ]);
    for (const t of GOAL_TEMPLATES) {
      expect(Number(t.target)).toBeGreaterThan(0);
      expect(t.weeks).toBeGreaterThan(0);
    }
  });

  it("save day is Friday with no save this week", () => {
    const friday = new Date(2026, 11, 18, 10, 0, 0); // Fri 18 Dec 2026 local
    expect(friday.getDay()).toBe(5);
    expect(isSaveDay([], friday)).toBe(true);
    expect(isSaveDay([friday.toISOString()], friday)).toBe(false);
    const saturday = new Date(2026, 11, 19, 10, 0, 0);
    expect(isSaveDay([], saturday)).toBe(false);
  });

  it("builds a weekly .ics reminder ending at unlock", () => {
    const ics = weeklyReminderIcs({
      goalName: "Rent",
      perWeekLabel: "12 USDC",
      unlockAtSecs: NOW + 6 * WEEK,
      now: new Date(2026, 11, 16, 10, 0, 0),
    });
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("RRULE:FREQ=WEEKLY");
    expect(ics).toContain("Save 12 USDC for Rent");
    expect(ics).toContain("END:VCALENDAR");
  });
});
