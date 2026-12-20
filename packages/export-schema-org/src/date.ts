// Ported from astro-gram src/date.ts at 567f1d7 (ADR-0001 stage 5), stricter on date-times:
// a time needs its zone (reviewed difference, PR #91).

/** A calendar date, or a date-time with a `Z` or `±hh:mm` offset. */
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|([+-])(\d{2}):(\d{2})))?$/;

/** The UTC offsets in use, from UTC−12:00 to UTC+14:00, in minutes. */
const OFFSET_MIN = -12 * 60;
const OFFSET_MAX = 14 * 60;

/**
 * Whether a string is an ISO 8601 date (`2026-12-06`) or a date-time with its zone
 * (`2026-12-06T08:30:00Z`, `2026-12-06T08:30:00+01:00`) that exists in the calendar. A date-time
 * without a zone is refused: it names no instant, and a reader would guess its zone. Offsets go
 * from `-12:00` to `+14:00`, minutes below 60. Schema.org validators read dates with `new Date()`,
 * which accepts `Dec 6 2026`, so the check is ours.
 */
export function isIsoDate(value: string): boolean {
  const match = ISO_DATE.exec(value);
  if (!match) return false;
  const [, y, mo, d, h, mi, se, sign, oh, om] = match;
  const [year, month, day, hour, minute, second, offsetHour, offsetMinute] = [y, mo, d, h, mi, se, oh, om].map((part) =>
    Number(part ?? 0),
  );
  if (year === undefined || month === undefined || day === undefined) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  if (days === undefined || day < 1 || day > days) return false;
  if (h === undefined) return true;
  if ((hour ?? 0) > 23 || (minute ?? 0) > 59 || (second ?? 0) > 59) return false;
  if (sign === undefined) return true; // `Z`
  if ((offsetMinute ?? 0) > 59) return false;
  const offset = (sign === '-' ? -1 : 1) * ((offsetHour ?? 0) * 60 + (offsetMinute ?? 0));
  return offset >= OFFSET_MIN && offset <= OFFSET_MAX;
}

/** A date-time: a calendar date and a time, with a `Z` or `±hh:mm` offset or without one. */
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/;

/**
 * Why `isIsoDate` refuses `value`, telling apart the two refusals a well-formed date-time can
 * meet: `noTimeZone` (`2026-12-06T08:30:00`, no `Z` nor offset) and `offsetOutOfRange` (an offset
 * outside `-12:00` to `+14:00`, `2026-12-06T08:30:00-13:00`); anything else is `notIsoDate`.
 * `undefined` for a value `isIsoDate` accepts.
 */
export function dateRefusal(value: string): 'notIsoDate' | 'noTimeZone' | 'offsetOutOfRange' | undefined {
  if (isIsoDate(value)) return undefined;
  const match = DATE_TIME.exec(value);
  if (!match) return 'notIsoDate';
  const zone = match[1];
  // The same date and time with `Z`: it exists in the calendar, so only the zone was refused.
  if (!isIsoDate(value.slice(0, value.length - (zone?.length ?? 0)) + 'Z')) return 'notIsoDate';
  if (zone === undefined) return 'noTimeZone';
  return Number(zone.slice(4, 6)) > 59 ? 'notIsoDate' : 'offsetOutOfRange';
}
