import { describe, expect, it } from "vitest";
import { applyConfirm } from "./confirm";
import type { Status } from "./types";

const mk = (o: Partial<Status> = {}): Status => ({
  id: "s1", media_type: "text", media_path: null, media_mime: null, caption: "hi", total_days: 3, days_completed: 0,
  reminder_time: "09:00", timezone: "UTC", next_due_at: "2026-11-23T09:00:00.000Z", state: "active",
  created_at: "2026-11-20T00:00:00.000Z", updated_at: "2026-11-20T00:00:00.000Z", ...o,
});
const at = (s: string) => new Date(s);

describe("applyConfirm (port of the SQL confirm_repost rules)", () => {
  it("counts the day and schedules the same time tomorrow", () => {
    const r = applyConfirm(mk(), at("2026-11-23T09:05:00Z"));
    expect(r.logged).toBe(true);
    expect(r.status).toMatchObject({ days_completed: 1, state: "active", next_due_at: "2026-11-24T09:00:00.000Z", updated_at: "2026-11-23T09:05:00.000Z" });
  });

  it("is +24h in the status's own time zone (Africa/Lagos 09:00 = 08:00Z)", () => {
    const r = applyConfirm(mk({ timezone: "Africa/Lagos", next_due_at: "2026-11-23T08:00:00.000Z" }), at("2026-11-23T08:30:00Z"));
    expect(r.status.next_due_at).toBe("2026-11-24T08:00:00.000Z");
  });

  it("keeps wall-clock time across a DST change (23h gap, no drift)", () => {
    const r = applyConfirm(mk({ timezone: "America/New_York", next_due_at: "2027-03-13T14:00:00.000Z" }), at("2027-03-13T14:10:00Z"));
    expect(r.status.next_due_at).toBe("2027-03-14T13:00:00.000Z");
  });

  it("does not drift when confirmed late", () => {
    expect(applyConfirm(mk(), at("2026-11-23T17:45:00Z")).status.next_due_at).toBe("2026-11-24T09:00:00.000Z");
  });

  it("when very late, skips to the next future slot instead of re-reminding immediately", () => {
    const r = applyConfirm(mk({ next_due_at: "2026-11-20T09:00:00.000Z" }), at("2026-11-23T10:00:00Z"));
    expect(r.status.days_completed).toBe(1); // still only one day counted
    expect(r.status.next_due_at).toBe("2026-11-24T09:00:00.000Z");
  });

  it("completes on the last day and clears next_due_at", () => {
    const r = applyConfirm(mk({ days_completed: 2 }), at("2026-11-23T09:01:00Z"));
    expect(r.logged).toBe(true);
    expect(r.status).toMatchObject({ days_completed: 3, total_days: 3, state: "completed", next_due_at: null });
  });

  it("a one-day status completes on its first confirmation", () => {
    expect(applyConfirm(mk({ total_days: 1 }), at("2026-11-23T09:01:00Z")).status).toMatchObject({ days_completed: 1, state: "completed" });
  });

  it("is idempotent: confirming again in the same cycle changes nothing", () => {
    const first = applyConfirm(mk({ total_days: 5 }), at("2026-11-23T09:01:00Z"));
    const second = applyConfirm(first.status, at("2026-11-23T09:01:05Z"));
    expect(second.logged).toBe(false);
    expect(second.status).toBe(first.status);
  });

  it("confirming a completed status is a no-op", () => {
    const done = applyConfirm(mk({ total_days: 1 }), at("2026-11-23T09:01:00Z")).status;
    expect(applyConfirm(done, at("2026-11-23T09:02:00Z"))).toEqual({ logged: false, status: done });
  });

  it("does nothing when not due yet", () => {
    const s = mk({ next_due_at: "2026-11-24T09:00:00.000Z" });
    expect(applyConfirm(s, at("2026-11-23T20:00:00Z"))).toEqual({ logged: false, status: s });
  });

  it("rejects paused statuses", () => {
    expect(() => applyConfirm(mk({ state: "paused" }), at("2026-11-23T10:00:00Z"))).toThrow(/paused/);
  });

  it("walks a whole 3-day run: due, confirm, due, confirm, due, confirm -> completed", () => {
    let s = mk();
    const logged: boolean[] = [];
    for (const d of ["2026-11-23", "2026-11-24", "2026-11-25"]) {
      const r = applyConfirm(s, at(`${d}T09:10:00Z`));
      logged.push(r.logged);
      s = r.status;
    }
    expect(logged).toEqual([true, true, true]);
    expect(s).toMatchObject({ days_completed: 3, state: "completed", next_due_at: null });
  });

  it("does not mutate its input", () => {
    const s = mk();
    const copy = structuredClone(s);
    applyConfirm(s, at("2026-11-23T09:05:00Z"));
    expect(s).toEqual(copy);
  });
});
