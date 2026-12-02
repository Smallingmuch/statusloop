import { describe, expect, it } from "vitest";
import { planResume, planTimezoneChange, statusesWithTimezoneMismatch, timezoneMismatchKey } from "./schedule";
import type { Status } from "./types";

const NOW = new Date("2026-11-23T12:00:00Z");
const s = (o: Partial<Pick<Status, "state" | "timezone" | "reminder_time" | "next_due_at">> = {}) => ({
  state: "active" as const, timezone: "UTC", reminder_time: "09:00:00", next_due_at: "2026-11-24T09:00:00Z", ...o,
});

describe("planResume", () => {
  it("schedules the next reminder-time occurrence after now (no backlog)", () => {
    expect(planResume(s({ state: "paused", next_due_at: "2026-11-01T09:00:00Z" }), NOW)).toEqual({ state: "active", next_due_at: "2026-11-24T09:00:00.000Z" });
  });
  it("can resume for later today", () => {
    expect(planResume(s({ state: "paused", reminder_time: "18:30:00" }), NOW).next_due_at).toBe("2026-11-23T18:30:00.000Z");
  });
  it("uses the status's own time zone", () => {
    // 09:00 in Lagos (UTC+1) is 08:00Z, already past at 12:00Z -> tomorrow
    expect(planResume(s({ state: "paused", timezone: "Africa/Lagos" }), NOW).next_due_at).toBe("2026-11-24T08:00:00.000Z");
  });
});

describe("planTimezoneChange", () => {
  it("moves an upcoming reminder to the same wall-clock time in the new zone", () => {
    // 09:00 UTC tomorrow -> 09:00 in La Paz (UTC-4) = 13:00Z. 09:00 La Paz today is 13:00Z too (after 12:00Z now) -> today.
    expect(planTimezoneChange(s(), "America/La_Paz", NOW)).toEqual({ timezone: "America/La_Paz", next_due_at: "2026-11-23T13:00:00.000Z" });
  });
  it("leaves an already-due reminder in place (only the zone changes)", () => {
    expect(planTimezoneChange(s({ next_due_at: "2026-11-23T09:00:00Z" }), "Asia/Tokyo", NOW)).toEqual({ timezone: "Asia/Tokyo" });
  });
  it("paused: only the zone changes", () => {
    expect(planTimezoneChange(s({ state: "paused" }), "Asia/Tokyo", NOW)).toEqual({ timezone: "Asia/Tokyo" });
  });
  it("completed or same zone: nothing to do", () => {
    expect(planTimezoneChange(s({ state: "completed", next_due_at: null }), "Asia/Tokyo", NOW)).toBeNull();
    expect(planTimezoneChange(s(), "UTC", NOW)).toBeNull();
  });
  it("rejects an invalid zone", () => {
    expect(() => planTimezoneChange(s(), "Mars/Olympus", NOW)).toThrow(/time zone/i);
  });
  it("the new reminder is always in the future and within ~a day", () => {
    for (const tz of ["Pacific/Auckland", "America/Los_Angeles", "Asia/Kolkata", "Europe/London"]) {
      const p = planTimezoneChange(s({ next_due_at: "2026-11-24T09:00:00Z" }), tz, NOW)!;
      const t = Date.parse(p.next_due_at!);
      expect(t).toBeGreaterThan(NOW.getTime());
      expect(t - NOW.getTime()).toBeLessThanOrEqual(24 * 3600e3);
    }
  });
});

describe("statusesWithTimezoneMismatch", () => {
  it("returns active/paused statuses whose zone differs from the device", () => {
    const list = [{ state: "active", timezone: "UTC" }, { state: "paused", timezone: "Asia/Tokyo" }, { state: "completed", timezone: "Asia/Tokyo" }, { state: "active", timezone: "Asia/Tokyo" }] as Pick<Status, "state" | "timezone">[];
    expect(statusesWithTimezoneMismatch(list, "Asia/Tokyo")).toEqual([list[0]]);
  });
});

describe("timezoneMismatchKey", () => {
  const mk = (state: string, timezone: string) => ({ state, timezone }) as Pick<Status, "state" | "timezone">;
  it("is empty when nothing mismatches (completed statuses are ignored)", () => {
    expect(timezoneMismatchKey([mk("active", "UTC"), mk("completed", "Asia/Tokyo")], "UTC")).toBe("");
  });
  it("is stable and order-independent, and changes when the situation changes", () => {
    const a = timezoneMismatchKey([mk("active", "Asia/Tokyo"), mk("paused", "Africa/Lagos"), mk("active", "Asia/Tokyo")], "UTC");
    const b = timezoneMismatchKey([mk("paused", "Africa/Lagos"), mk("active", "Asia/Tokyo")], "UTC");
    expect(a).toBe("UTC|Africa/Lagos,Asia/Tokyo");
    expect(a).toBe(b);
    expect(timezoneMismatchKey([mk("active", "Asia/Tokyo")], "America/La_Paz")).not.toBe(timezoneMismatchKey([mk("active", "Asia/Tokyo")], "UTC"));
  });
});
