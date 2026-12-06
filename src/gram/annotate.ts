/**
 * Deterministic, conservative Gram annotations over instruction text. Each function only adds
 * markup around words already present, except for the rewrites it returns explicitly so they can
 * be declared in the review. Language-dependent words and patterns come from the language pack.
 */
import type { LanguagePack, LanguageVocabulary } from '../language/types.js';
import { normalizeTypography } from '../text/typography.js';

export interface Rewrite {
  from: string;
  to: string;
  /**
   * The range word replaced by `-`, as written in the source. Absent when the rewrite changes
   * no range word (a temperature unit).
   */
  rangeWord?: string;
}

export interface Annotated {
  text: string;
  rewrites: Rewrite[];
}

export interface AnnotatedDurations extends Annotated {
  /** Durations left as text because they are an alternative, an aside, a rate or a reference. */
  untimed: string[];
}

/** Spans already annotated: `@name{...}(note)`, `^{...}`, `~_{...}`, `#x{}`. */
const MARKUP = /[@#~^&][^{}@#~^]*\{[^}]*\}(?:\([^)]*\))?/g;

function outsideMarkup(text: string, index: number, length: number): boolean {
  for (const m of text.matchAll(MARKUP)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (index < end && index + length > start) return false;
  }
  return true;
}

/** Temperatures are read as Celsius: a core assumption, not a language one. */
export function annotateTemperatures(line: string): Annotated {
  const rewrites: Rewrite[] = [];
  // Only 2-3 digit values followed by "°": oven and cooking temperatures.
  const text = normalizeTypography(line).replace(
    /(?<![\d{])(\d{2,3})\s?°\s?(C\b)?/g,
    (match, value: string, unit?: string) => {
      if (!unit) rewrites.push({ from: match.trimEnd(), to: `${value}°C` });
      return `^{${value}°C}${match.endsWith(' ') ? ' ' : ''}`;
    },
  );
  return { text, rewrites };
}

interface DurationPatterns {
  duration: RegExp;
  hourMinutesRange: RegExp;
}

const patternsByVocabulary = new WeakMap<LanguageVocabulary, DurationPatterns>();

function durationPatterns(vocabulary: LanguageVocabulary): DurationPatterns {
  const cached = patternsByVocabulary.get(vocabulary);
  if (cached) return cached;
  const unit = vocabulary.durationUnit;
  const number = vocabulary.decimalNumber;
  const range = String.raw`(\s*(?:${vocabulary.rangeWord}|-)\s*)`;
  const patterns: DurationPatterns = {
    /**
     * A fraction ("1/2h") or a fraction character is timed whole, as Gram reads it; its
     * denominator is never timed alone. The fraction of a mixed number and an hour-and-fraction
     * (which Gram rejects) are left unannotated. A range is "N <range word> M unit", "N - M unit",
     * "N <alternative word> M unit" or, with mixed units, "N unit <range word> M unit"; the
     * alternative word between two full durations is an alternative, not a range.
     */
    duration: new RegExp(
      String.raw`(?<![\d{,./])((?<!\d\s)\d+\/\d+|${vocabulary.fractionCharacter}|${number})` +
        String.raw`(?:(?:\s*(${unit}))?${range}(${number})|(\s+(?:${vocabulary.alternativeWord})\s+)(${number}))?` +
        String.raw`\s*(${unit})(?![\p{L}\d])`,
      'gu',
    ),
    /**
     * An hour-and-minutes range, which Gram 1.6.2 times whole (`1h30-2 h` is 90-120 min). Its
     * minutes are never timed alone.
     */
    hourMinutesRange: new RegExp(
      String.raw`(?<![\d{,./])${vocabulary.hourAndMinutes}${range}${number}\s*(?:${unit})(?![\p{L}\d])`,
      'gu',
    ),
  };
  patternsByVocabulary.set(vocabulary, patterns);
  return patterns;
}

interface Timed {
  start: number;
  end: number;
}

const maskMarkup = (text: string) => text.replace(MARKUP, (m) => ' '.repeat(m.length));

/**
 * The balanced "( ... )" span holding `index`, ignoring Gram markup and its notes: its text
 * between the parentheses and the index where that text starts.
 */
function enclosingParentheses(text: string, index: number): { start: number; text: string } | null {
  for (const m of maskMarkup(text).matchAll(/\([^()]*\)/g)) {
    const start = m.index ?? 0;
    if (index > start && index < start + m[0].length) {
      return { start: start + 1, text: text.slice(start + 1, start + m[0].length - 1) };
    }
  }
  return null;
}

/**
 * Whether the duration at [start, end) of `text` is an alternative to, or an aside on, a
 * duration already timed in `earlier`: Gram would add it to the total time. A back-reference is
 * never timed, even as the step's only duration: it was timed where it was first given. A rate
 * per unit is never timed either. Conservative: a plain sequence and a step's only duration stay
 * timed.
 */
function alternativeDuration(
  text: string,
  start: number,
  end: number,
  earlier: Timed[],
  vocabulary: LanguageVocabulary,
): boolean {
  if (vocabulary.advicePrefix.test(text)) return true;
  if (vocabulary.durationBackReference.test(text.slice(0, start))) return true;
  if (vocabulary.ratePer.test(text.slice(end))) return true;
  const last = earlier.at(-1);
  if (!last) return false;
  if (vocabulary.alternativeGap.test(text.slice(last.end, start))) return true;
  if (
    vocabulary.forASize.test(text.slice(end)) &&
    earlier.some((e) => vocabulary.forASize.test(text.slice(e.end)))
  ) {
    return true;
  }
  const aside = enclosingParentheses(text, start);
  if (aside === null || !earlier.some((e) => enclosingParentheses(text, e.start) === null)) return false;
  const rest = aside.text.slice(0, start - aside.start) + aside.text.slice(end - aside.start);
  return !vocabulary.bareDurationAside.test(rest);
}

/** The rewrite of a range whose separator is replaced by `-`, naming the word it replaced. */
function rangeRewrite(match: string, inner: string, separator: string): Rewrite {
  return { from: match, to: inner, rangeWord: separator.trim() };
}

export function annotateDurations(line: string, pack: LanguagePack): AnnotatedDurations {
  const vocabulary = pack.vocabulary;
  const { duration, hourMinutesRange } = durationPatterns(vocabulary);
  const source = normalizeTypography(line);
  const rewrites: Rewrite[] = [];
  const untimed: string[] = [];
  const passive =
    (vocabulary.passiveTimer.test(source) || vocabulary.ovenOff.test(source)) &&
    !vocabulary.continuousAction.test(source);
  const sigil = passive ? '~_' : '~';
  // Any separator other than "-" is the range word, which Gram does not read.
  const isRangeWord = (separator: string | undefined): separator is string =>
    separator !== undefined && separator.trim() !== '-';
  // A duration's context is read in the line as written, before any markup.
  const hourTimers: Timed[] = [];
  const withHourMinutes = source.replace(hourMinutesRange, (match, separator: string, offset: number) => {
    const span = { start: offset, end: offset + match.length };
    if (alternativeDuration(source, span.start, span.end, hourTimers, vocabulary)) {
      untimed.push(match);
      return match;
    }
    hourTimers.push(span);
    // As for mixed units, only the separator changes.
    if (!isRangeWord(separator)) return `${sigil}{${match}}`;
    const inner = match.replace(separator, '-');
    rewrites.push(rangeRewrite(match, inner, separator));
    return `${sigil}{${inner}}`;
  });
  const timers: Timed[] = [...withHourMinutes.matchAll(MARKUP)]
    .filter((m) => m[0].startsWith('~'))
    .map((m) => ({ start: m.index ?? 0, end: (m.index ?? 0) + m[0].length }));
  const text = withHourMinutes.replace(
    duration,
    (
      match,
      from: string,
      fromUnit: string | undefined,
      separator: string | undefined,
      to: string | undefined,
      alternative: string | undefined,
      alternativeTo: string | undefined,
      unit: string,
      offset: number,
    ) => {
      if (!outsideMarkup(withHourMinutes, offset, match.length)) return match;
      const span = { start: offset, end: offset + match.length };
      const earlier = timers.filter((t) => t.end <= span.start);
      if (alternativeDuration(withHourMinutes, span.start, span.end, earlier, vocabulary)) {
        untimed.push(match);
        return match;
      }
      timers.push(span);
      timers.sort((a, b) => a.start - b.start);
      if (fromUnit && isRangeWord(separator)) {
        // Mixed units: only the separator changes.
        const inner = match.replace(separator, '-');
        rewrites.push(rangeRewrite(match, inner, separator));
        return `${sigil}{${inner}}`;
      }
      if (isRangeWord(separator) && to) {
        const inner = `${from}-${to} ${unit}`;
        rewrites.push(rangeRewrite(match, inner, separator));
        return `${sigil}{${inner}}`;
      }
      if (alternative && alternativeTo) {
        const inner = `${from}-${alternativeTo} ${unit}`;
        rewrites.push(rangeRewrite(match, inner, alternative));
        return `${sigil}{${inner}}`;
      }
      return `${sigil}{${match}}`;
    },
  );
  return { text, rewrites, untimed };
}
