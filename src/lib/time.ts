// Timezone helpers built on Intl only (no date library).
// The database has the same logic in public.next_occurrence(); keep them in sync.

/** Offset (ms) of `tz` from UTC at the instant `date`. Positive = east of UTC. */
export function tzOffsetMs(tz: string, date: Date): number {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  });
  const p: Record<string, number> = {};
  for (const part of dtf.formatToParts(date)) {
    if (part.type !== "literal") p[part.type] = Number(part.value);
  }
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function parseTimeOfDay(time: string): { h: number; m: number } | null {
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(time.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 23 || m > 59) return null;
  return { h, m };
}

/** Wall-clock date/time in `tz` -> the UTC instant. Handles DST transitions. */
export function wallTimeToUtc(
  y: number,
  mo: number, // 1-12
  d: number,
  h: number,
  mi: number,
  tz: string,
): Date {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const off1 = tzOffsetMs(tz, new Date(guess));
  let utc = guess - off1;
  const off2 = tzOffsetMs(tz, new Date(utc));
  if (off2 !== off1) utc = guess - off2; // crossed a DST boundary
  return new Date(utc);
}

/** Calendar date (in `tz`) of an instant. */
export function localDate(date: Date, tz: string): { y: number; mo: number; d: number } {
  const dtf = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const [y, mo, d] = dtf.format(date).split("-").map(Number);
  return { y, mo, d };
}

/**
 * First instant strictly after `after` whose wall-clock time in `tz` is `time` ("HH:MM").
 * Mirrors public.next_occurrence() in the database.
 */
export function nextOccurrence(tz: string, time: string, after: Date = new Date()): Date {
  const t = parseTimeOfDay(time);
  if (!t) throw new Error(`Invalid time of day: ${time}`);
  if (!isValidTimeZone(tz)) throw new Error(`Invalid time zone: ${tz}`);

  const { y, mo, d } = localDate(after, tz);
  for (let i = 0; i < 3; i++) {
    // Date.UTC normalises day overflow (e.g. Jan 32 -> Feb 1).
    const day = new Date(Date.UTC(y, mo - 1, d + i));
    const cand = wallTimeToUtc(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), t.h, t.m, tz);
    if (cand.getTime() > after.getTime()) return cand;
  }
  throw new Error("Could not compute next occurrence");
}

export function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

export function listTimeZones(): string[] {
  const fn = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf;
  const zones = fn ? fn("timeZone") : [];
  const here = browserTimeZone();
  return zones.includes(here) ? zones : [here, ...zones];
}

/** "Mon, 23 Nov, 09:00" in the given zone (defaults to the viewer's own). */
export function formatDue(iso: string | Date, tz?: string): string {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: tz,
  }).format(d);
}
