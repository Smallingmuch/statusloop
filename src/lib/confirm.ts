import { nextOccurrence } from "./time";
import type { ConfirmResult, Status } from "./types";

/**
 * "Did you post it?" -> Yes. Pure: returns the updated status; the caller persists it and appends the log entry.
 *
 * - Only a *due* active status counts. Anything else is a no-op (idempotent: double taps and a stale second tab
 *   can't count the same day twice).
 * - The next reminder is the same wall-clock reminder time on the next day ("+24h", but DST-safe and
 *   without drifting if the person confirms late). If they are so late that slot has also passed, the next
 *   future slot is used so they are not reminded again immediately.
 * - The last day completes the status and clears next_due_at.
 */
export function applyConfirm(s: Status, now: Date): ConfirmResult {
  if (s.state === "paused") throw new Error("This status is paused. Resume it first.");

  const due = s.state === "active" && s.next_due_at !== null && Date.parse(s.next_due_at) <= now.getTime();
  if (!due) return { logged: false, status: s };

  const days = Math.min(s.days_completed + 1, s.total_days);
  const stamp = now.toISOString();

  if (days >= s.total_days) {
    return { logged: true, status: { ...s, days_completed: s.total_days, state: "completed", next_due_at: null, updated_at: stamp } };
  }

  let next = nextOccurrence(s.timezone, s.reminder_time, new Date(s.next_due_at as string));
  if (next.getTime() <= now.getTime()) next = nextOccurrence(s.timezone, s.reminder_time, now);
  return { logged: true, status: { ...s, days_completed: days, next_due_at: next.toISOString(), updated_at: stamp } };
}
