import { assertValidIsoTimestamp, DomainInvariantError } from "@/domain/ids";

export interface LocalDateParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
  /** 0 = Sunday .. 6 = Saturday */
  readonly weekday: number;
}

export interface UtcDateRange {
  readonly startUtcIso: string;
  readonly endExclusiveUtcIso: string;
}

export interface InterpretNaturalDateOptions {
  readonly nowIso: string;
  readonly timezone: string;
}

const WEEKDAY_INDEX_BY_SHORT: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const WEEKDAY_NAME_MAP: Record<string, number> = {
  sunday: 0,
  sun: 0,
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thu: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
};

const CONTROL_OR_SPACE_PAD_PATTERN = /[\u0000-\u001F\u007F]/;

/**
 * Checks whether a timezone string is an explicit, valid IANA timezone identifier (including "UTC").
 */
export function isValidIanaTimezone(timezone: string): boolean {
  if (
    typeof timezone !== "string" ||
    timezone.length === 0 ||
    timezone.trim() !== timezone ||
    CONTROL_OR_SPACE_PAD_PATTERN.test(timezone) ||
    /\s/.test(timezone)
  ) {
    return false;
  }

  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

/**
 * Validates and returns an explicit IANA timezone or throws DomainInvariantError.
 */
export function assertValidIanaTimezone(timezone: string): string {
  if (!isValidIanaTimezone(timezone)) {
    throw new DomainInvariantError("VALIDATION_ERROR", `Invalid IANA timezone: "${timezone}".`);
  }
  return timezone;
}

/**
 * Extracts wall-clock date/time components for a UTC instant in an explicit IANA timezone.
 */
export function getLocalDateParts(instant: string | Date, timezone: string): LocalDateParts {
  const validTz = assertValidIanaTimezone(timezone);
  const date =
    typeof instant === "string"
      ? new Date(assertValidIsoTimestamp(instant, "instant"))
      : new Date(instant.getTime());

  if (!Number.isFinite(date.getTime())) {
    throw new DomainInvariantError("VALIDATION_ERROR", "Instant must be a valid Date.");
  }

  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: validTz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "short",
  });

  const partsMap = new Map<string, string>();
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== "literal") {
      partsMap.set(part.type, part.value);
    }
  }

  const year = Number(partsMap.get("year"));
  const month = Number(partsMap.get("month"));
  const day = Number(partsMap.get("day"));
  const rawHour = Number(partsMap.get("hour"));
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(partsMap.get("minute"));
  const second = Number(partsMap.get("second"));
  const weekdayLabel = partsMap.get("weekday") ?? "";
  const weekday = WEEKDAY_INDEX_BY_SHORT[weekdayLabel];

  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    !Number.isInteger(hour) ||
    !Number.isInteger(minute) ||
    !Number.isInteger(second) ||
    weekday === undefined
  ) {
    throw new DomainInvariantError("VALIDATION_ERROR", "Failed to extract timezone date parts.");
  }

  return { year, month, day, hour, minute, second, weekday };
}

function addCalendarDays(
  year: number,
  month: number,
  day: number,
  deltaDays: number,
): { year: number; month: number; day: number } {
  const shifted = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

/**
 * Converts a local wall-clock timestamp in an explicit IANA timezone to an exact UTC ISO string,
 * converging across DST spring-forward/fall-back transitions.
 */
export function zonedWallClockToUtcIso(
  components: {
    year: number;
    month: number;
    day: number;
    hour?: number;
    minute?: number;
    second?: number;
  },
  timezone: string,
): string {
  const validTz = assertValidIanaTimezone(timezone);
  const hour = components.hour ?? 0;
  const minute = components.minute ?? 0;
  const second = components.second ?? 0;

  const targetAsUtc = Date.UTC(
    components.year,
    components.month - 1,
    components.day,
    hour,
    minute,
    second,
  );

  let candidateMs = targetAsUtc;
  for (let i = 0; i < 4; i++) {
    const observed = getLocalDateParts(new Date(candidateMs), validTz);
    const observedAsUtc = Date.UTC(
      observed.year,
      observed.month - 1,
      observed.day,
      observed.hour,
      observed.minute,
      observed.second,
    );
    const diff = targetAsUtc - observedAsUtc;
    if (diff === 0) {
      break;
    }
    candidateMs += diff;
  }

  // Handle spring-forward nonexistent wall-clock times deterministically by resolving forward to valid local time.
  const finalParts = getLocalDateParts(new Date(candidateMs), validTz);
  if (
    finalParts.year !== components.year ||
    finalParts.month !== components.month ||
    finalParts.day !== components.day ||
    finalParts.hour !== hour ||
    finalParts.minute !== minute
  ) {
    const adjusted = new Date(candidateMs);
    if (finalParts.hour < hour || (finalParts.hour === hour && finalParts.minute < minute)) {
      adjusted.setUTCHours(adjusted.getUTCHours() + 1);
      return adjusted.toISOString();
    }
  }

  return new Date(candidateMs).toISOString();
}

/**
 * Computes the half-open UTC range [local 00:00:00, next local day 00:00:00) for the local day of `nowIso`.
 */
export function getTimezoneDayRange(nowIso: string, timezone: string): UtcDateRange {
  const validTz = assertValidIanaTimezone(timezone);
  const validNow = assertValidIsoTimestamp(nowIso, "nowIso");
  const today = getLocalDateParts(validNow, validTz);
  const tomorrow = addCalendarDays(today.year, today.month, today.day, 1);

  return {
    startUtcIso: zonedWallClockToUtcIso(
      { year: today.year, month: today.month, day: today.day, hour: 0, minute: 0, second: 0 },
      validTz,
    ),
    endExclusiveUtcIso: zonedWallClockToUtcIso(
      {
        year: tomorrow.year,
        month: tomorrow.month,
        day: tomorrow.day,
        hour: 0,
        minute: 0,
        second: 0,
      },
      validTz,
    ),
  };
}

/**
 * Computes the half-open UTC range for the Upcoming view starting at local today 00:00:00 for `days` local days.
 */
export function getUpcomingRange(nowIso: string, timezone: string, days = 7): UtcDateRange {
  if (!Number.isInteger(days) || days < 1 || days > 365) {
    throw new DomainInvariantError(
      "VALIDATION_ERROR",
      "days must be an integer between 1 and 365.",
    );
  }

  const validTz = assertValidIanaTimezone(timezone);
  const validNow = assertValidIsoTimestamp(nowIso, "nowIso");
  const today = getLocalDateParts(validNow, validTz);
  const endDay = addCalendarDays(today.year, today.month, today.day, days);

  return {
    startUtcIso: zonedWallClockToUtcIso(
      { year: today.year, month: today.month, day: today.day, hour: 0, minute: 0, second: 0 },
      validTz,
    ),
    endExclusiveUtcIso: zonedWallClockToUtcIso(
      { year: endDay.year, month: endDay.month, day: endDay.day, hour: 0, minute: 0, second: 0 },
      validTz,
    ),
  };
}

function parseExplicitIsoOrDateOnly(trimmed: string, timezone: string): string | null {
  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnlyMatch !== null) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    const check = new Date(Date.UTC(year, month - 1, day));
    if (
      check.getUTCFullYear() !== year ||
      check.getUTCMonth() + 1 !== month ||
      check.getUTCDate() !== day
    ) {
      return null;
    }
    return zonedWallClockToUtcIso({ year, month, day, hour: 23, minute: 59, second: 59 }, timezone);
  }

  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(trimmed)) {
    return assertValidIsoTimestamp(trimmed, "dateExpression");
  }

  return null;
}

/**
 * Deterministically interprets natural-language or ISO date expressions using an explicit timezone and reference instant.
 * Returns normalized UTC ISO-8601 string, or null if the expression is unrecognized.
 */
export function interpretNaturalDate(
  expression: string,
  options: InterpretNaturalDateOptions,
): string | null {
  const validTz = assertValidIanaTimezone(options.timezone);
  const validNowIso = assertValidIsoTimestamp(options.nowIso, "nowIso");
  const trimmed = expression.trim();
  if (trimmed.length === 0) {
    return null;
  }

  const explicit = parseExplicitIsoOrDateOnly(trimmed, validTz);
  if (explicit !== null) {
    return explicit;
  }

  const normalized = trimmed.toLowerCase().replace(/\s+/g, " ");
  const localNow = getLocalDateParts(validNowIso, validTz);

  if (normalized === "today") {
    return zonedWallClockToUtcIso(
      {
        year: localNow.year,
        month: localNow.month,
        day: localNow.day,
        hour: 23,
        minute: 59,
        second: 59,
      },
      validTz,
    );
  }

  if (normalized === "tonight") {
    return zonedWallClockToUtcIso(
      {
        year: localNow.year,
        month: localNow.month,
        day: localNow.day,
        hour: 21,
        minute: 0,
        second: 0,
      },
      validTz,
    );
  }

  if (normalized === "tomorrow") {
    const next = addCalendarDays(localNow.year, localNow.month, localNow.day, 1);
    return zonedWallClockToUtcIso(
      { year: next.year, month: next.month, day: next.day, hour: 23, minute: 59, second: 59 },
      validTz,
    );
  }

  if (normalized === "yesterday") {
    const prev = addCalendarDays(localNow.year, localNow.month, localNow.day, -1);
    return zonedWallClockToUtcIso(
      { year: prev.year, month: prev.month, day: prev.day, hour: 23, minute: 59, second: 59 },
      validTz,
    );
  }

  if (normalized === "next week") {
    const nextWeek = addCalendarDays(localNow.year, localNow.month, localNow.day, 7);
    return zonedWallClockToUtcIso(
      {
        year: nextWeek.year,
        month: nextWeek.month,
        day: nextWeek.day,
        hour: 9,
        minute: 0,
        second: 0,
      },
      validTz,
    );
  }

  const inDaysMatch = /^in (\d{1,3}) days?$/.exec(normalized);
  if (inDaysMatch !== null) {
    const deltaDays = Number(inDaysMatch[1]);
    const target = addCalendarDays(localNow.year, localNow.month, localNow.day, deltaDays);
    return zonedWallClockToUtcIso(
      { year: target.year, month: target.month, day: target.day, hour: 23, minute: 59, second: 59 },
      validTz,
    );
  }

  const inHoursMatch = /^in (\d{1,3}) hours?$/.exec(normalized);
  if (inHoursMatch !== null) {
    const deltaHours = Number(inHoursMatch[1]);
    const nowMs = Date.parse(validNowIso);
    return new Date(nowMs + deltaHours * 3_600_000).toISOString();
  }

  const weekdayMatch = /^(?:(next|this)\s+)?([a-z]+)$/.exec(normalized);
  if (weekdayMatch !== null) {
    const modifier = weekdayMatch[1];
    const dayWord = weekdayMatch[2] ?? "";
    const targetWeekday = WEEKDAY_NAME_MAP[dayWord];
    if (targetWeekday !== undefined) {
      let delta = (targetWeekday - localNow.weekday + 7) % 7;
      if (delta === 0) {
        delta = modifier === "this" ? 0 : 7;
      } else if (modifier === "next" && targetWeekday <= localNow.weekday) {
        delta += 0;
      }
      const target = addCalendarDays(localNow.year, localNow.month, localNow.day, delta);
      return zonedWallClockToUtcIso(
        {
          year: target.year,
          month: target.month,
          day: target.day,
          hour: 17,
          minute: 0,
          second: 0,
        },
        validTz,
      );
    }
  }

  return null;
}
