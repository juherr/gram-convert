/**
 * An ISO 8601 duration (`PT1H30M`) written as Gram reads durations (`1 h 30 min`). Gram's
 * `parseDuration` refuses ISO 8601 itself, so each component is written with its own unit, as
 * stated: `PT90M` stays `90 min`, nothing is summed or normalised.
 */
import { parseDuration } from '@gram-lang/i18n';

const ISO_DURATION = /^P(?:(\d+(?:[.,]\d+)?)Y)?(?:(\d+(?:[.,]\d+)?)M)?(?:(\d+(?:[.,]\d+)?)W)?(?:(\d+(?:[.,]\d+)?)D)?(?:T(?:(\d+(?:[.,]\d+)?)H)?(?:(\d+(?:[.,]\d+)?)M)?(?:(\d+(?:[.,]\d+)?)S)?)?$/;

/**
 * Why a duration is not written: `notIsoDuration` (not ISO 8601), `calendarUnit` (years,
 * months or weeks, which Gram has no unit for), `zero` (plugins write `PT0M` for an empty field).
 */
export type DurationLoss = 'notIsoDuration' | 'calendarUnit' | 'zero';

export function gramDuration(value: string): { ok: true; text: string } | { ok: false; reason: DurationLoss } {
  const match = ISO_DURATION.exec(value.trim());
  if (!match || match.slice(1).every((part) => part === undefined) || /T$/.test(value.trim())) return { ok: false, reason: 'notIsoDuration' };
  const [, years, months, weeks, days, hours, minutes, seconds] = match;
  if (years !== undefined || months !== undefined || weeks !== undefined) return { ok: false, reason: 'calendarUnit' };
  const parts: [string | undefined, string, number][] = [
    [days, 'd', 1440],
    [hours, 'h', 60],
    [minutes, 'min', 1],
    [seconds, 's', 1 / 60],
  ];
  const number = (part: string) => Number(part.replace(',', '.'));
  const total = parts.reduce((sum, [part, , factor]) => sum + (part === undefined ? 0 : number(part) * factor), 0);
  if (total === 0) return { ok: false, reason: 'zero' };
  const text = parts.flatMap(([part, unit]) => (part === undefined || number(part) === 0 ? [] : [`${String(number(part))} ${unit}`])).join(' ');
  // Gram must read back what the source states.
  const read = parseDuration(text);
  if (!read.ok || Math.abs(read.minutes - total) > 1e-9) return { ok: false, reason: 'notIsoDuration' };
  return { ok: true, text };
}
