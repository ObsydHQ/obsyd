import { describe, expect, it } from "vitest";
import { ONE } from "../soroban";
import {
  autoSaveStateLabel,
  dateKey,
  dueDateFor,
  isAutoSaveDue,
  nextDueDate,
  validateAutoSaveInput,
  type AutoSavePlan,
} from "../autosave";

// Local dates: Fri 18 Dec 2026, Sat 19 Dec, Wed 16 Dec.
const fri = new Date(2026, 11, 18, 10, 0, 0);
const sat = new Date(2026, 11, 19, 10, 0, 0);
const wed = new Date(2026, 11, 16, 10, 0, 0);

const plan = (patch: Partial<AutoSavePlan> = {}): AutoSavePlan => ({
  goalId: "1",
  asset: "XLM",
  owner: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4",
  amountStroops: (5n * ONE).toString(),
  capStroops: (5n * ONE).toString(),
  weekday: 5, // Friday
  status: "active",
  sessionId: "ab".repeat(32),
  sessionPublicKey: "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
  sessionSecret: "SAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4",
  expiresAt: Math.floor(fri.getTime() / 1000) + 7 * 24 * 3600,
  startDate: "2026-12-14",
  lastRunDate: "",
  lastAttemptDate: "",
  history: [],
  ...patch,
});

describe("auto-save due dates", () => {
  it("finds the most recent save day", () => {
    expect(dateKey(dueDateFor(5, fri))).toBe("2026-12-18");
    expect(dateKey(dueDateFor(5, sat))).toBe("2026-12-18");
    expect(dateKey(dueDateFor(5, wed))).toBe("2026-12-11");
  });

  it("is due on save day and after, until a save covers it", () => {
    expect(isAutoSaveDue(plan(), fri)).toBe(true);
    expect(isAutoSaveDue(plan(), sat)).toBe(true);
    expect(isAutoSaveDue(plan({ lastRunDate: "2026-12-18" }), sat)).toBe(false);
    expect(isAutoSaveDue(plan({ lastRunDate: "2026-12-11" }), fri)).toBe(true);
  });

  it("is not due before the first save day after plan start", () => {
    // Created Saturday, save day Friday: first save is next Friday.
    const p = plan({ startDate: "2026-12-19" });
    expect(isAutoSaveDue(p, sat)).toBe(false);
    expect(dateKey(nextDueDate(p, sat))).toBe("2026-12-25");
  });

  it("next due is today when due, otherwise the coming weekday", () => {
    expect(dateKey(nextDueDate(plan(), fri))).toBe("2026-12-18");
    expect(dateKey(nextDueDate(plan({ lastRunDate: "2026-12-18" }), fri))).toBe("2026-12-25");
    expect(dateKey(nextDueDate(plan({ startDate: "2026-12-14" }), wed))).toBe("2026-12-18");
  });

  it("paused and cancelled plans are never due", () => {
    expect(isAutoSaveDue(plan({ status: "paused" }), fri)).toBe(false);
    expect(isAutoSaveDue(plan({ status: "cancelled" }), fri)).toBe(false);
  });
});

describe("auto-save input and state", () => {
  it("cap must cover the amount and stay a small ceiling", () => {
    expect(() => validateAutoSaveInput(5n * ONE, 5n * ONE)).not.toThrow();
    expect(() => validateAutoSaveInput(5n * ONE, 4n * ONE)).toThrow(/cap/);
    expect(() => validateAutoSaveInput(0n, 5n * ONE)).toThrow(/above zero/);
    expect(() => validateAutoSaveInput(5n * ONE, 100n * ONE)).toThrow(/small/);
  });

  it("state label is plain English", () => {
    expect(autoSaveStateLabel(plan(), fri)).toBe("Save due now");
    expect(autoSaveStateLabel(plan({ status: "paused" }), fri)).toContain("Paused");
    expect(
      autoSaveStateLabel(plan({ expiresAt: Math.floor(fri.getTime() / 1000) - 1 }), fri),
    ).toContain("expired");
    expect(
      autoSaveStateLabel(plan({ lastRunDate: "2026-12-18" }), fri),
    ).toContain("Friday");
  });
});
