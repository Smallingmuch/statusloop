import { describe, expect, it, vi } from "vitest";
import { createSync, hashId, MAX_PER_STATUS, planReminders, webScheduler, type PlannedReminder } from "./reminders";
import type { Status } from "./types";

const mk = (o: Partial<Status> = {}): Status => ({
  id: "s1", media_type: "text", media_path: null, media_mime: null, caption: "Sale!", total_days: 3, days_completed: 0,
  reminder_time: "09:00", timezone: "UTC", next_due_at: "2026-11-24T09:00:00.000Z", state: "active",
  created_at: "2026-11-23T00:00:00.000Z", updated_at: "2026-11-23T00:00:00.000Z", ...o,
});
const now = new Date("2026-11-23T12:00:00Z");

describe("planReminders", () => {
  it("schedules one per remaining day at the same wall-clock time", () => {
    const p = planReminders([mk()], now);
    expect(p.map((r) => r.at.toISOString())).toEqual(["2026-11-24T09:00:00.000Z", "2026-11-25T09:00:00.000Z", "2026-11-26T09:00:00.000Z"]);
    expect(p[0]).toMatchObject({ url: "/repost/s1", statusId: "s1" });
    expect(p[0].body).toContain("Day 1 of 3");
    expect(p[2].body).toContain("Day 3 of 3");
  });
  it("only counts days still to do", () => {
    expect(planReminders([mk({ days_completed: 2 })], now)).toHaveLength(1);
  });
  it("skips paused, completed and already-due slots", () => {
    expect(planReminders([mk({ state: "paused" }), mk({ id: "c", state: "completed", next_due_at: null })], now)).toEqual([]);
    const due = mk({ next_due_at: "2026-11-23T09:00:00.000Z" }); // due this morning, remaining 3
    expect(planReminders([due], now).map((r) => r.at.toISOString())).toEqual(["2026-11-24T09:00:00.000Z", "2026-11-25T09:00:00.000Z"]);
  });
  it("keeps wall-clock time across DST", () => {
    const s = mk({ timezone: "America/New_York", next_due_at: "2027-03-13T14:00:00.000Z" });
    expect(planReminders([s], new Date("2027-03-13T00:00:00Z")).map((r) => r.at.toISOString())).toEqual([
      "2027-03-13T14:00:00.000Z", "2027-03-14T13:00:00.000Z", "2027-03-15T13:00:00.000Z"]);
  });
  it("caps per status and total, sorted by time", () => {
    expect(planReminders([mk({ total_days: 30 })], now)).toHaveLength(MAX_PER_STATUS);
    const many = Array.from({ length: 30 }, (_, i) => mk({ id: `s${i}`, total_days: 30 }));
    const p = planReminders(many, now, 7, 20);
    expect(p).toHaveLength(20);
    expect(p.map((r) => +r.at)).toEqual([...p.map((r) => +r.at)].sort((a, b) => a - b));
  });
  it("ids are stable, positive ints and unique per slot", () => {
    expect(hashId("s1", 0)).toBe(hashId("s1", 0));
    const ids = planReminders([mk({ total_days: 30 }), mk({ id: "other", total_days: 30 })], now).map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    ids.forEach((i) => { expect(Number.isInteger(i)).toBe(true); expect(i).toBeGreaterThan(0); expect(i).toBeLessThanOrEqual(0x7fffffff); });
  });
  it("shortens long captions", () => {
    expect(planReminders([mk({ caption: "x".repeat(100) })], now)[0].body.length).toBeLessThan(80);
  });
});

describe("createSync", () => {
  it("replaces the schedule with the current plan and serialises overlapping calls", async () => {
    const calls: number[] = [];
    let active = 0, maxActive = 0;
    const scheduler = { async replaceAll(items: PlannedReminder[]) { active++; maxActive = Math.max(maxActive, active); await new Promise((r) => setTimeout(r, 5)); calls.push(items.length); active--; } };
    const sync = createSync(async () => [mk()], scheduler, () => now);
    await Promise.all([sync(), sync(), sync()]);
    expect(calls).toEqual([3, 3, 3]);
    expect(maxActive).toBe(1);
  });
  it("swallows scheduler errors", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const sync = createSync(async () => [mk()], { replaceAll: async () => { throw new Error("denied"); } }, () => now);
    await expect(sync()).resolves.toBeUndefined();
    warn.mockRestore();
  });
});

describe("webScheduler", () => {
  it("fires at the right time and cancels on replace", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    const shown: number[] = [];
    const w = webScheduler((r) => { shown.push(r.id); });
    const r = (id: number, ms: number): PlannedReminder => ({ id, statusId: "s", at: new Date(now.getTime() + ms), title: "t", body: "b", url: "/" });
    await w.replaceAll([r(1, 1000), r(2, 5000)]);
    vi.advanceTimersByTime(1500);
    expect(shown).toEqual([1]);
    await w.replaceAll([r(3, 100)]);
    vi.advanceTimersByTime(10_000);
    expect(shown).toEqual([1, 3]);
    vi.useRealTimers();
  });
});
