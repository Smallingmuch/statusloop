import { describe, expect, it } from "vitest";
import { dayLabel, groupStatuses, progressPct, relativeTime } from "./dashboard";
import type { Status } from "./types";

const NOW = Date.parse("2026-11-23T12:00:00Z");
const mk = (o: Partial<Status>): Status => ({
  id: Math.random().toString(36).slice(2),
  media_type: "text",
  media_path: null,
  media_mime: null,
  caption: "c",
  total_days: 7,
  days_completed: 0,
  reminder_time: "09:00:00",
  timezone: "UTC",
  next_due_at: "2026-11-24T09:00:00Z",
  state: "active",
  created_at: "2026-11-20T00:00:00Z",
  updated_at: "2026-11-20T00:00:00Z",
  ...o,
});

describe("groupStatuses", () => {
  it("splits into due / active / paused / completed", () => {
    const due = mk({ next_due_at: "2026-11-23T09:00:00Z" });
    const exactlyNow = mk({ next_due_at: "2026-11-23T12:00:00Z" });
    const future = mk({ next_due_at: "2026-11-23T12:00:01Z" });
    const paused = mk({ state: "paused", next_due_at: "2026-11-01T00:00:00Z" }); // overdue but paused: not "due"
    const done = mk({ state: "completed", next_due_at: null, days_completed: 7 });
    const g = groupStatuses([future, done, paused, due, exactlyNow], NOW);
    expect(g.due).toEqual([due, exactlyNow]);
    expect(g.active).toEqual([future]);
    expect(g.paused).toEqual([paused]);
    expect(g.completed).toEqual([done]);
  });

  it("sorts soonest first, and completed newest first", () => {
    const a = mk({ next_due_at: "2026-11-25T00:00:00Z" });
    const b = mk({ next_due_at: "2026-11-24T00:00:00Z" });
    expect(groupStatuses([a, b], NOW).active).toEqual([b, a]);
    const c1 = mk({ state: "completed", updated_at: "2026-11-01T00:00:00Z" });
    const c2 = mk({ state: "completed", updated_at: "2026-11-10T00:00:00Z" });
    expect(groupStatuses([c1, c2], NOW).completed).toEqual([c2, c1]);
  });

  it("treats an active row without next_due_at as active (not due)", () => {
    const s = mk({ next_due_at: null });
    expect(groupStatuses([s], NOW).active).toEqual([s]);
  });
});

describe("dayLabel / progressPct", () => {
  it("shows the day you're about to post", () => {
    expect(dayLabel({ state: "active", days_completed: 0, total_days: 7 })).toBe("Day 1 of 7");
    expect(dayLabel({ state: "active", days_completed: 3, total_days: 7 })).toBe("Day 4 of 7");
    expect(dayLabel({ state: "active", days_completed: 6, total_days: 7 })).toBe("Day 7 of 7");
  });
  it("never exceeds the total, and completed reads as done", () => {
    expect(dayLabel({ state: "active", days_completed: 7, total_days: 7 })).toBe("Day 7 of 7");
    expect(dayLabel({ state: "completed", days_completed: 7, total_days: 7 })).toBe("7 of 7 days done");
  });
  it("computes progress", () => {
    expect(progressPct({ days_completed: 0, total_days: 7 })).toBe(0);
    expect(progressPct({ days_completed: 3, total_days: 7 })).toBe(43);
    expect(progressPct({ days_completed: 7, total_days: 7 })).toBe(100);
    expect(progressPct({ days_completed: 9, total_days: 7 })).toBe(100);
  });
});

describe("relativeTime", () => {
  const at = (offsetMs: number) => new Date(NOW + offsetMs).toISOString();
  it("formats the future", () => {
    expect(relativeTime(at(30_000), NOW)).toBe("in <1m");
    expect(relativeTime(at(12 * 60_000), NOW)).toBe("in 12m");
    expect(relativeTime(at(3 * 3600_000 + 20 * 60_000), NOW)).toBe("in 3h 20m");
    expect(relativeTime(at(2 * 3600_000), NOW)).toBe("in 2h");
    expect(relativeTime(at(52 * 3600_000), NOW)).toBe("in 2d 4h");
    expect(relativeTime(at(48 * 3600_000), NOW)).toBe("in 2d");
  });
  it("formats the past", () => {
    expect(relativeTime(at(0), NOW)).toBe("due now");
    expect(relativeTime(at(-30_000), NOW)).toBe("due now");
    expect(relativeTime(at(-5 * 60_000), NOW)).toBe("5m overdue");
    expect(relativeTime(at(-90 * 60_000), NOW)).toBe("1h 30m overdue");
  });
  it("handles null", () => expect(relativeTime(null, NOW)).toBe(""));
});
