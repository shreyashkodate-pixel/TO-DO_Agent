import { describe, expect, it } from "vitest";
import { DomainInvariantError } from "@/domain/ids";
import {
  assertValidIanaTimezone,
  getLocalDateParts,
  getTimezoneDayRange,
  getUpcomingRange,
  interpretNaturalDate,
  isValidIanaTimezone,
  zonedWallClockToUtcIso,
} from "@/lib/date-time";

describe("lib/date-time (WP-1B FR-SCHED-005 & NFR-TIME-001)", () => {
  it("validates explicit IANA timezones and rejects invalid/padded timezones", () => {
    expect(isValidIanaTimezone("UTC")).toBe(true);
    expect(isValidIanaTimezone("Asia/Kolkata")).toBe(true);
    expect(isValidIanaTimezone("America/New_York")).toBe(true);

    expect(isValidIanaTimezone("")).toBe(false);
    expect(isValidIanaTimezone(" UTC")).toBe(false);
    expect(isValidIanaTimezone("UTC ")).toBe(false);
    expect(isValidIanaTimezone("Invalid/Zone")).toBe(false);
    expect(isValidIanaTimezone("Mars/Phobos")).toBe(false);
    expect(() => assertValidIanaTimezone("Invalid/Zone")).toThrow(DomainInvariantError);
  });

  it("computes timezone-aware Today & Upcoming ranges accurately for UTC and Asia/Kolkata", () => {
    // 2026-12-16T20:00:00Z is already 2026-12-17 01:30:00 in Asia/Kolkata (+05:30)
    const nowIso = "2026-12-16T20:00:00.000Z";

    const utcToday = getTimezoneDayRange(nowIso, "UTC");
    expect(utcToday).toEqual({
      startUtcIso: "2026-12-16T00:00:00.000Z",
      endExclusiveUtcIso: "2026-12-17T00:00:00.000Z",
    });

    const istToday = getTimezoneDayRange(nowIso, "Asia/Kolkata");
    expect(istToday).toEqual({
      startUtcIso: "2026-12-16T18:30:00.000Z",
      endExclusiveUtcIso: "2026-12-17T18:30:00.000Z",
    });

    const istUpcoming = getUpcomingRange(nowIso, "Asia/Kolkata", 7);
    expect(istUpcoming).toEqual({
      startUtcIso: "2026-12-16T18:30:00.000Z",
      endExclusiveUtcIso: "2026-12-23T18:30:00.000Z",
    });
  });

  it("handles America/New_York DST spring-forward and fall-back boundaries cleanly", () => {
    // 2026-03-08: DST springs forward at 02:00 EST -> 03:00 EDT (23-hour day)
    const springDay = getTimezoneDayRange("2026-03-08T15:00:00.000Z", "America/New_York");
    expect(springDay).toEqual({
      startUtcIso: "2026-03-08T05:00:00.000Z",
      endExclusiveUtcIso: "2026-03-09T04:00:00.000Z",
    });
    const springHours =
      (Date.parse(springDay.endExclusiveUtcIso) - Date.parse(springDay.startUtcIso)) / 3_600_000;
    expect(springHours).toBe(23);

    // 2026-11-01: DST falls back at 02:00 EDT -> 01:00 EST (25-hour day)
    const fallDay = getTimezoneDayRange("2026-11-01T15:00:00.000Z", "America/New_York");
    expect(fallDay).toEqual({
      startUtcIso: "2026-11-01T04:00:00.000Z",
      endExclusiveUtcIso: "2026-11-02T05:00:00.000Z",
    });
    const fallHours =
      (Date.parse(fallDay.endExclusiveUtcIso) - Date.parse(fallDay.startUtcIso)) / 3_600_000;
    expect(fallHours).toBe(25);

    const parts = getLocalDateParts("2026-03-08T08:00:00.000Z", "America/New_York");
    expect(parts.hour).toBe(4);
    expect(parts.day).toBe(8);
  });

  it("deterministically interprets natural-language dates in explicit timezones", () => {
    const nowIso = "2026-12-16T20:00:00.000Z"; // 2026-12-17 01:30 IST; 2026-12-16 15:00 EST

    // "today" in Asia/Kolkata is 2026-12-17 23:59:59 IST = 2026-12-17T18:29:59.000Z
    expect(interpretNaturalDate("today", { nowIso, timezone: "Asia/Kolkata" })).toBe(
      "2026-12-17T18:29:59.000Z",
    );
    // "today" in America/New_York is 2026-12-16 23:59:59 EST = 2026-12-17T04:59:59.000Z
    expect(interpretNaturalDate("today", { nowIso, timezone: "America/New_York" })).toBe(
      "2026-12-17T04:59:59.000Z",
    );

    expect(interpretNaturalDate("tomorrow", { nowIso, timezone: "UTC" })).toBe(
      "2026-12-17T23:59:59.000Z",
    );
    expect(interpretNaturalDate("yesterday", { nowIso, timezone: "UTC" })).toBe(
      "2026-12-15T23:59:59.000Z",
    );
    expect(interpretNaturalDate("tonight", { nowIso, timezone: "UTC" })).toBe(
      "2026-12-16T21:00:00.000Z",
    );
    expect(interpretNaturalDate("next week", { nowIso, timezone: "UTC" })).toBe(
      "2026-12-23T09:00:00.000Z",
    );
    expect(interpretNaturalDate("in 3 days", { nowIso, timezone: "UTC" })).toBe(
      "2026-12-19T23:59:59.000Z",
    );
    expect(interpretNaturalDate("in 2 hours", { nowIso, timezone: "UTC" })).toBe(
      "2026-12-16T22:00:00.000Z",
    );
    expect(interpretNaturalDate("2026-12-20", { nowIso, timezone: "UTC" })).toBe(
      "2026-12-20T23:59:59.000Z",
    );
    expect(interpretNaturalDate("2026-12-20T12:00:00+05:30", { nowIso, timezone: "UTC" })).toBe(
      "2026-12-20T06:30:00.000Z",
    );

    expect(interpretNaturalDate("   ", { nowIso, timezone: "UTC" })).toBeNull();
    expect(interpretNaturalDate("someday soon", { nowIso, timezone: "UTC" })).toBeNull();
    expect(interpretNaturalDate("2026-02-30", { nowIso, timezone: "UTC" })).toBeNull();
    expect(interpretNaturalDate("this wednesday", { nowIso, timezone: "UTC" })).toBe(
      "2026-12-16T17:00:00.000Z",
    );
    expect(interpretNaturalDate("wednesday", { nowIso, timezone: "UTC" })).toBe(
      "2026-12-23T17:00:00.000Z",
    );
    expect(interpretNaturalDate("next monday", { nowIso, timezone: "UTC" })).toBe(
      "2026-12-21T17:00:00.000Z",
    );

    const springGap = zonedWallClockToUtcIso(
      { year: 2026, month: 3, day: 8, hour: 2, minute: 30, second: 0 },
      "America/New_York",
    );
    expect(springGap).toMatch(/^2026-03-08T0[67]:30:00\.000Z$/);

    expect(() => getUpcomingRange(nowIso, "UTC", 0)).toThrow(DomainInvariantError);
    expect(() => interpretNaturalDate("tomorrow", { nowIso, timezone: "Invalid/Zone" })).toThrow(
      DomainInvariantError,
    );
  });
});
