// Pure scheduling rules for pause/resume and time-zone changes (step 9).
import { isValidTimeZone, nextOccurrence } from "./time";
import type { Status } from "./types";

type Sched = Pick<Status, "state" | "timezone" | "reminder_time" | "next_due_at">;

/**
 * Resuming never creates a backlog of missed reminders: the next reminder is the next
 * occurrence of the reminder time after *now*, in the status's own time zone.
 */
export function planResume(s: Sched, now: Date = new Date()): { state: "active"; next_due_at: string } {
  return { state: "active", next_due_at: nextOccurrence(s.timezone, s.reminder_time, now).toISOString() };
}

export interface TimezonePatch {
  timezone: string;
  /** Present only when the pending reminder must move. Omitted = leave next_due_at as it is. */
  next_due_at?: string;
}

/**
 * Moves a status to a new time zone, keeping the same wall-clock reminder time
 * (09:00 stays 09:00, just in the new zone).
 *  - Upcoming reminder (active, not yet due): recomputed from now in the new zone.
 *  - Reminder already due: left alone, so a pending reminder isn't pushed up to 24h away.
 *    The cycle after confirming uses the new zone automatically.
 *  - Paused: only the zone changes; resume computes a fresh time.
 *  - Completed: nothing to change.
 * Returns null when there is nothing to do.
 */
export function planTimezoneChange(s: Sched, newTz: string, now: Date = new Date()): TimezonePatch | null {
  if (!isValidTimeZone(newTz)) throw new Error(`Invalid time zone: ${newTz}`);
  if (s.state === "completed" || s.timezone === newTz) return null;
  const patch: TimezonePatch = { timezone: newTz };
  const upcoming = s.state === "active" && s.next_due_at !== null && Date.parse(s.next_due_at) > now.getTime();
  if (upcoming) patch.next_due_at = nextOccurrence(newTz, s.reminder_time, now).toISOString();
  return patch;
}

/** Active/paused statuses whose stored zone differs from the device's current one. */
export function statusesWithTimezoneMismatch<T extends Pick<Status, "state" | "timezone">>(list: T[], deviceTz: string): T[] {
  return list.filter((s) => s.state !== "completed" && s.timezone !== deviceTz);
}

/**
 * Identifies a specific "device zone vs. status zones" situation, so a dismissed prompt stays dismissed
 * until the situation changes (e.g. the person travels again).
 */
export function timezoneMismatchKey<T extends Pick<Status, "state" | "timezone">>(list: T[], deviceTz: string): string {
  const zones = [...new Set(statusesWithTimezoneMismatch(list, deviceTz).map((s) => s.timezone))].sort();
  return zones.length ? `${deviceTz}|${zones.join(",")}` : "";
}
