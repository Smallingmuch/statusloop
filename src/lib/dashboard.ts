import type { Status } from "./types";

export interface Groups {
  due: Status[];
  active: Status[];
  paused: Status[];
  completed: Status[];
}

const ms = (iso: string | null) => (iso ? Date.parse(iso) : Number.POSITIVE_INFINITY);

/** Buckets statuses for the dashboard. "Due now" = active and next_due_at has arrived. */
export function groupStatuses(list: Status[], now: number = Date.now()): Groups {
  const g: Groups = { due: [], active: [], paused: [], completed: [] };
  for (const s of list) {
    if (s.state === "completed") g.completed.push(s);
    else if (s.state === "paused") g.paused.push(s);
    else if (s.next_due_at && ms(s.next_due_at) <= now) g.due.push(s);
    else g.active.push(s);
  }
  const byDue = (a: Status, b: Status) => ms(a.next_due_at) - ms(b.next_due_at);
  g.due.sort(byDue);
  g.active.sort(byDue);
  g.paused.sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
  g.completed.sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
  return g;
}

/** "Day 3 of 7" = the day you are about to post. Completed shows "7 of 7 days". */
export function dayLabel(s: Pick<Status, "state" | "days_completed" | "total_days">): string {
  if (s.state === "completed") return `${s.total_days} of ${s.total_days} days done`;
  const day = Math.min(s.days_completed + 1, s.total_days);
  return `Day ${day} of ${s.total_days}`;
}

export function progressPct(s: Pick<Status, "days_completed" | "total_days">): number {
  if (s.total_days <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((s.days_completed / s.total_days) * 100)));
}

/** "in 3h 20m", "in 12m", "in 2d 4h", "due now", "5m overdue". */
export function relativeTime(targetIso: string | null, now: number = Date.now()): string {
  if (!targetIso) return "";
  const diff = Date.parse(targetIso) - now;
  const abs = Math.abs(diff);
  const mins = Math.floor(abs / 60_000);
  if (diff <= 0) return mins < 1 ? "due now" : `${fmt(mins)} overdue`;
  return mins < 1 ? "in <1m" : `in ${fmt(mins)}`;
}

function fmt(totalMins: number): string {
  const d = Math.floor(totalMins / 1440);
  const h = Math.floor((totalMins % 1440) / 60);
  const m = totalMins % 60;
  if (d > 0) return h > 0 ? `${d}d ${h}h` : `${d}d`;
  if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`;
  return `${m}m`;
}
