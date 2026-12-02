import { describe, expect, it } from "vitest";
import { isValidTimeZone, nextOccurrence, parseTimeOfDay, tzOffsetMs, wallTimeToUtc } from "./time";

const iso = (d: Date) => d.toISOString();

describe("tzOffsetMs", () => {
  it("returns fixed offsets", () => {
    expect(tzOffsetMs("Africa/Lagos", new Date("2026-11-23T00:00:00Z"))).toBe(3600_000);
    expect(tzOffsetMs("America/La_Paz", new Date("2026-11-23T00:00:00Z"))).toBe(-4 * 3600_000);
    expect(tzOffsetMs("UTC", new Date("2026-11-23T00:00:00Z"))).toBe(0);
  });
  it("tracks DST", () => {
    expect(tzOffsetMs("America/New_York", new Date("2026-07-01T12:00:00Z"))).toBe(-4 * 3600_000);
    expect(tzOffsetMs("America/New_York", new Date("2026-12-01T12:00:00Z"))).toBe(-5 * 3600_000);
  });
});

describe("parseTimeOfDay / isValidTimeZone", () => {
  it("parses valid and rejects invalid times", () => {
    expect(parseTimeOfDay("09:05")).toEqual({ h: 9, m: 5 });
    expect(parseTimeOfDay("9:05:30")).toEqual({ h: 9, m: 5 });
    expect(parseTimeOfDay("24:00")).toBeNull();
    expect(parseTimeOfDay("12:60")).toBeNull();
    expect(parseTimeOfDay("noon")).toBeNull();
  });
  it("validates time zones", () => {
    expect(isValidTimeZone("Europe/Paris")).toBe(true);
    expect(isValidTimeZone("Mars/Olympus")).toBe(false);
  });
});

describe("nextOccurrence (matches the SQL tests)", () => {
  it("later today when the time hasn't passed", () => {
    expect(iso(nextOccurrence("Africa/Lagos", "09:00", new Date("2026-11-23T06:00:00Z")))).toBe(
      "2026-11-23T08:00:00.000Z",
    );
  });
  it("tomorrow when it already passed, and strictly after", () => {
    expect(iso(nextOccurrence("Africa/Lagos", "09:00", new Date("2026-11-23T09:00:00Z")))).toBe(
      "2026-11-24T08:00:00.000Z",
    );
    expect(iso(nextOccurrence("Africa/Lagos", "09:00", new Date("2026-11-23T08:00:00Z")))).toBe(
      "2026-11-24T08:00:00.000Z",
    );
  });
  it("keeps wall-clock time across spring-forward", () => {
    expect(iso(nextOccurrence("America/New_York", "09:00", new Date("2027-03-13T14:00:00Z")))).toBe(
      "2027-03-14T13:00:00.000Z",
    );
  });
  it("keeps wall-clock time across fall-back", () => {
    // New York falls back on 2026-11-01 (06:00Z). Before that, 09:00 is EDT (13:00Z);
    // from then on it is EST (14:00Z). So the 09:00 on Oct 31 -> the 09:00 on Nov 1 is 25h apart.
    expect(iso(nextOccurrence("America/New_York", "09:00", new Date("2026-10-31T13:00:00Z")))).toBe(
      "2026-11-01T14:00:00.000Z",
    );
    expect(iso(nextOccurrence("America/New_York", "09:00", new Date("2026-11-01T14:00:00Z")))).toBe(
      "2026-11-02T14:00:00.000Z",
    );
  });
  it("uses the zone's calendar date, not UTC's", () => {
    expect(iso(nextOccurrence("Pacific/Auckland", "08:00", new Date("2026-11-22T23:30:00Z")))).toBe(
      "2026-11-23T19:00:00.000Z",
    );
  });
  it("rolls over month and year ends", () => {
    expect(iso(nextOccurrence("UTC", "09:00", new Date("2026-12-31T10:00:00Z")))).toBe("2027-01-01T09:00:00.000Z");
  });
  it("throws on bad input", () => {
    expect(() => nextOccurrence("Mars/Olympus", "09:00")).toThrow(/time zone/i);
    expect(() => nextOccurrence("UTC", "99:99")).toThrow(/time of day/i);
  });
});

describe("wallTimeToUtc", () => {
  it("converts a plain wall time", () => {
    expect(iso(wallTimeToUtc(2026, 11, 23, 9, 0, "America/La_Paz"))).toBe("2026-11-23T13:00:00.000Z");
  });
});
