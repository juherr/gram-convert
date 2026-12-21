/**
 * Deterministic, conservative Gram annotations over instruction text. Each function only adds
 * markup around words already present, except for the rewrites it returns explicitly so they can
 * be declared in the review. Language-dependent words and patterns come from the language pack.
 */
import { cleanRegistryName } from '@gram-lang/kitchen';

import type { LanguagePack, LanguageVocabulary } from './language/types.js';
import { withinOneEdit } from './text/edit-distance.js';
import { normalizeTypography } from './text/typography.js';
import { contradictingQuantity, exceedsQuantity, listAmount } from './contradiction.js';
import type { CompiledAmount } from '@gram-convert/core';
import type { QuantityBefore } from './language/types.js';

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

export interface IngredientSpec {
  name: string;
  amount: string | null;
  unit: string | null;
  note: string | null;
  /** Declared with Gram's optional marker `@?`. */
  optional?: boolean;
  /** Written as a reference `@&` to the ingredient defined by an earlier mention. */
  reference?: boolean;
}

/** The start of an ingredient's markup: `@`, `@?` when optional, `@&` for a reference. */
export const ingredientSigil = (spec: IngredientSpec): '@' | '@?' | '@&' => (spec.reference ? '@&' : spec.optional ? '@?' : '@');

/**
 * Characters Gram 1.6.2 never keeps in an ingredient name or alias written `@name{...}`, read
 * from its grammar (`@gram-lang/parser`): `refName` stops at a `syntaxChar`
 * (`={ { } [ ] ( ) < | :`) or a `refSigil` (`@ # ~ ^ &`), and the alias after `:` is a `refName`
 * too. `=` ends a name only before `{`, which is already reserved. A line break ends any element.
 */
export const GRAM_NAME_RESERVED: readonly string[] = ['{', '}', '[', ']', '(', ')', '<', '|', ':', '@', '#', '~', '^', '&', '\n', '\r'];

/** A note is Gram's `preparation`, `(...)`: it ends at the first `)` or line break. */
const GRAM_NOTE_RESERVED: readonly string[] = [')', '\n', '\r'];

const holdsAny = (text: string, reserved: readonly string[]) => reserved.some((c) => text.includes(c));

/** Whether a name or an alias can be written in ingredient markup without Gram misreading it. */
const writableName = (name: string): boolean => cleanRegistryName(name) !== '' && !holdsAny(name, GRAM_NAME_RESERVED);

/** Whether an ingredient's markup can carry its name and note as written. */
export const writableSpec = (spec: IngredientSpec): boolean =>
  writableName(spec.name) && !holdsAny(spec.note ?? '', GRAM_NOTE_RESERVED);

/** The quantity part of an ingredient's markup: `{amount unit}(note)`; `{}` when none is known. */
export function gramQuantity(spec: IngredientSpec): string {
  const qty = [spec.amount, spec.unit].filter(Boolean).join(' ');
  return `{${qty}}${spec.note ? `(${spec.note})` : ''}`;
}

/**
 * The markup of an ingredient whose id is `name` lower-cased, shown as `written`. Gram drops the
 * trailing sentence punctuation of a name from its registry (kitchen's `cleanRegistryName`) and
 * from the step text, without a warning: it is written after the markup, as text.
 */
export function ingredientMarkup(spec: IngredientSpec, name: string, written: string): string {
  // A space before the punctuation ("sel !", French typography) is not part of the name either.
  const id = cleanRegistryName(name).trimEnd().toLowerCase();
  const shown = cleanRegistryName(written).trimEnd();
  const trailing = written.trim().slice(shown.length);
  return `${ingredientSigil(spec)}${id}${shown === id ? '' : `:${shown}`}${gramQuantity(spec)}${trailing}`;
}

/** Whether a word is the "of" word, whole or elided onto the next word. */
const isOf = (word: string, vocabulary: LanguageVocabulary) =>
  vocabulary.ofWord.test(word) || vocabulary.elidedOf.test(word);

/** The words after a leading "of" word, the elided word kept. */
function afterOf(words: string[], vocabulary: LanguageVocabulary): string[] {
  const first = words[0] ?? '';
  return vocabulary.ofWord.test(first) ? words.slice(1) : [first.replace(vocabulary.elidedOf, ''), ...words.slice(1)];
}

/** Whether a phrase holds nothing but quantifier, shape, number and linking words. */
function contentFree(words: string[], vocabulary: LanguageVocabulary): boolean {
  return words.every((w) => {
    const word = w.toLowerCase().replace(vocabulary.elidedOf, '');
    return (
      word === '' ||
      /^\d/.test(word) ||
      vocabulary.linkingWords.has(word) ||
      vocabulary.quantifierWords.has(word) ||
      vocabulary.shapeWord.test(word)
    );
  });
}

/**
 * The head noun phrase a step may use instead of the whole name: the words after a leading size
 * adjective, after "<part word> of", or after a flavouring word and an optional "of". Null
 * otherwise.
 */
function headNoun(words: string[], vocabulary: LanguageVocabulary): string[] | null {
  const [first = '', second = ''] = words;
  if (words.length > 1 && vocabulary.sizeAdjective.test(first) && !vocabulary.sizeCompound.test(`${first} ${second}`)) {
    return words.slice(1);
  }
  if (vocabulary.partWord.test(first) && isOf(second, vocabulary)) return afterOf(words.slice(1), vocabulary);
  if (words.length > 1 && vocabulary.flavourWord.test(first)) {
    return isOf(second, vocabulary) ? afterOf(words.slice(1), vocabulary) : words.slice(1);
  }
  return null;
}

/** Whether a phrase is written, as whole words and in either number, in another list line's name. */
function namedIn(others: string[], forms: string[], pack: LanguagePack): boolean {
  return forms.some((f) => {
    const words = f.split(/\s+/);
    const other = [...words.slice(0, -1), pack.pluralVariant(words.at(-1) ?? '')].join(' ');
    const re = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${escapeRe(f)}|${escapeRe(other)})(?![\p{L}\p{N}])`, 'iu');
    return others.some((o) => re.test(normalizeTypography(o)));
  });
}

/**
 * Phrases a text may use to mention the ingredient, longest first. A level holds one phrase,
 * with its shape word in both numbers: the first mention of either wins. The head noun ranks
 * after the whole name with the name's shorter phrases, by length, and only when no other list
 * line (`others`) names it too.
 */
function candidates(name: string, others: string[], pack: LanguagePack): string[][] {
  const offered = pack.alternatives(name);
  if (offered.length > 1) return alternativeCandidates(name, offered, others, pack);
  const vocabulary = pack.vocabulary;
  const words = name.split(/\s+/);
  if (vocabulary.unitWord.test(words[0] ?? '')) return [];
  const core = name.replace(vocabulary.quantifierPrefix, '').split(/\s+/);
  if (vocabulary.unitWord.test(core[0] ?? '')) return [];
  const quantified = vocabulary.quantifierPrefix.test(name);
  const shaped = vocabulary.shapeWord.test(core[0] ?? '') && isOf(core[1] ?? '', vocabulary);
  const levels = prefixLevels(words, shaped ? words.length - core.length : -1, pack);
  const whole = levels.findIndex((forms) => wordCount(forms) < words.length);
  const head = headNoun(core, vocabulary);
  const turned = pack.turnedAround(core);
  const headLevels = head ? prefixLevels(head, -1, pack).filter((forms) => !namedIn(others, forms, pack)) : [];
  // Longer phrases first, the name's own before the head noun's at equal length; a lone size
  // adjective or part word only after the head noun.
  const rank = (forms: string[]) =>
    wordCount(forms) === 1 && (vocabulary.sizeAdjective.test(forms[0] ?? '') || vocabulary.partWord.test(forms[0] ?? ''))
      ? 0.5
      : wordCount(forms);
  // A shorter phrase another list line, or an alternative of one, also names may be that
  // line's ("flour" of "plain flour" and "rice flour"): never an anchor.
  const otherAlternatives = others.flatMap((o) => pack.alternatives(normalizeTypography(o)).flat());
  const shorter = (whole < 0 ? [] : levels.splice(whole)).filter((forms) => !namedIn([...others, ...otherAlternatives], forms, pack));
  levels.push(...(turned.length ? [turned] : []), ...[...shorter, ...headLevels].sort((a, b) => rank(b) - rank(a)));
  // Without its quantifier.
  if (quantified) levels.push(...prefixLevels(core, shaped ? 0 : -1, pack));
  // The ingredient's own words, after "<shape> of".
  if (shaped) levels.push(...prefixLevels(afterOf(core.slice(1), vocabulary), -1, pack));
  // Some seasonings are often written only as the verb that adds them: the verb is a last
  // resort, after any mention of the ingredient itself.
  const key = (core[0] ?? '').toLowerCase();
  const verb = Object.hasOwn(vocabulary.seasoningVerb, key) ? vocabulary.seasoningVerb[key] : undefined;
  if (verb) levels.push([verb]);
  const seen = new Set<string>();
  return levels.map((forms) => forms.filter((f) => !seen.has(f) && seen.add(f))).filter((forms) => forms.length > 0);
}

/**
 * The phrases of each alternative a name offers (`pack.alternatives`), as `candidates` gives them
 * for that alternative alone, without those another list line (`others`) names: such a phrase
 * may be that line's.
 */
function alternativePhrases(offered: string[][], others: string[], pack: LanguagePack): string[][][] {
  return offered.map((names) => names.flatMap((n) => candidates(n, others, pack)).filter((forms) => !namedIn(others, forms, pack)));
}

/**
 * Phrases a text may use to mention a name offering alternatives ("A or B"): the whole name,
 * then the phrases of each alternative, a level of each joined into one so that the first
 * mention of either wins. Never a shorter phrase of the whole name, which would end on the
 * alternative word.
 */
function alternativeCandidates(name: string, offered: string[][], others: string[], pack: LanguagePack): string[][] {
  const words = name.split(/\s+/);
  const levels = prefixLevels(words, -1, pack).filter((forms) => wordCount(forms) === words.length);
  const own = alternativePhrases(offered, others, pack);
  const depth = Math.max(0, ...own.map((l) => l.length));
  for (let k = 0; k < depth; k++) levels.push(own.flatMap((l) => l[k] ?? []));
  const seen = new Set<string>();
  return levels.map((forms) => forms.filter((f) => !seen.has(f) && seen.add(f))).filter((forms) => forms.length > 0);
}

/**
 * Whether a phrase a text may use to mention `name` (`candidates`, no list line set aside) is
 * written in one of `names`: a mention of that phrase may then name either ingredient.
 */
export function sharesMentionPhrase(name: string, names: string[], pack: LanguagePack): boolean {
  return candidates(normalizeTypography(name), [], pack).some((forms) => namedIn(names, forms, pack));
}

/**
 * Every mention of `name` in plain `texts` (no markup) as a phrase `candidates` gives, no list
 * line set aside, the longest phrase at each place: its line, offset and the text before it.
 */
export function mentionsOf(texts: string[], name: string, pack: LanguagePack): { line: number; at: number; lead: string }[] {
  const alternatives = candidates(normalizeTypography(name), [], pack)
    .flat()
    .sort((a, b) => b.length - a.length)
    .map(escapeRe)
    .join('|');
  if (!alternatives) return [];
  const re = new RegExp(String.raw`(?<![\p{L}\p{N}@&#])(?:${alternatives})(?![\p{L}\p{N}])`, 'giu');
  return texts.flatMap((raw, line) => {
    const text = normalizeTypography(raw);
    return [...text.matchAll(re)].map((m) => ({ line, at: m.index ?? 0, lead: text.slice(0, m.index ?? 0) }));
  });
}

/**
 * The mentions of `name` in `lines` whose text states `stated` (`mentionsOf`, then the pack's
 * `statesQuantity`), with the markup of `lines` hidden: offsets are those of `lines`.
 */
export function statingMentions(lines: string[], name: string, stated: StatedQuantity, pack: LanguagePack): { line: number; at: number }[] {
  return mentionsOf(lines.map(maskMarkup), name, pack)
    .filter((m) => pack.statesQuantity(m.lead, stated.amount, stated.unit))
    .map(({ line, at }) => ({ line, at }));
}

/**
 * Every place outside markup where `lines` mention one of `names` with a phrase `candidates`
 * gives (no list line set aside, the seasoning verbs left out): the longest phrase at each
 * place, as written, and every name it is a phrase of.
 */
export function mentionSpans(lines: string[], names: string[], pack: LanguagePack): { line: number; at: number; written: string; names: string[] }[] {
  const verbs = new Set(Object.values(pack.vocabulary.seasoningVerb).map((v) => v.toLowerCase()));
  const owners = new Map<string, string[]>();
  for (const name of names) {
    for (const phrase of candidates(normalizeTypography(name), [], pack).flat()) {
      const key = phrase.toLowerCase();
      if (verbs.has(key)) continue;
      const known = owners.get(key) ?? [];
      if (!known.includes(name)) owners.set(key, [...known, name]);
    }
  }
  const alternatives = [...owners.keys()]
    .sort((a, b) => b.length - a.length)
    .map(escapeRe)
    .join('|');
  if (!alternatives) return [];
  const re = new RegExp(String.raw`(?<![\p{L}\p{N}@&#])(?:${alternatives})(?![\p{L}\p{N}])`, 'giu');
  return lines.flatMap((raw, line) => {
    const text = normalizeTypography(raw);
    return [...text.matchAll(re)].flatMap((m) => {
      const at = m.index ?? 0;
      if (!outsideMarkup(text, at, m[0].length) || !writableName(m[0])) return [];
      return [{ line, at, written: raw.slice(at, at + m[0].length), names: owners.get(m[0].toLowerCase()) ?? [] }];
    });
  });
}

/**
 * The shorter phrases of `words` that keep its head noun, longest first: its prefixes when the
 * language puts the head first (`pack.headFirst`, French "chocolat noir"), its suffixes when it
 * puts it last (English "dark chocolate"). Each is followed by its other-number last word, with
 * the shape word at `shapeAt` in both numbers. A phrase never starts or ends on a linking word
 * on the side it was cut, and a lone letter is never one: it matches elisions.
 */
function prefixLevels(words: string[], shapeAt: number, pack: LanguagePack): string[][] {
  const out: string[][] = [];
  const first = pack.headFirst(words);
  for (let n = words.length; n >= 1; n--) {
    const cut = first ? 0 : words.length - n;
    const phrase = words.slice(cut, cut + n);
    const edge = (first ? phrase[n - 1] : phrase[0]) ?? '';
    const last = phrase[n - 1] ?? '';
    if (
      pack.vocabulary.linkingWords.has(edge.toLowerCase()) ||
      contentFree(phrase, pack.vocabulary) ||
      (n === 1 && [...last].length === 1)
    ) {
      continue;
    }
    const shape = shapeAt - cut;
    for (const lastForm of [last, pack.pluralVariant(last)]) {
      const form = [...phrase.slice(0, -1), lastForm];
      const forms = [form.join(' ')];
      if (shape >= 0 && shape < n - 1) {
        form[shape] = pack.pluralVariant(form[shape] ?? '');
        forms.push(form.join(' '));
      }
      out.push(forms);
    }
  }
  return out;
}

/**
 * Phrases of `lines` that write a multi-word form with one word one letter off: a typo in the
 * list or in the step. The tolerance is the gate's own for aliases (`withinOneEdit`, words of 3+
 * letters). A one-word form gets none: two short nouns can be one letter apart.
 */
function nearMentions(forms: string[], lines: string[]): string[] {
  const near = new Set<string>();
  for (const form of forms) {
    const words = form.toLowerCase().split(/\s+/);
    if (words.length < 2) continue;
    const phrase = words.map(() => String.raw`[\p{L}\p{N}'’-]+`).join(String.raw`\s+`);
    // A lookahead at every word start, so that overlapping phrases are all read.
    const re = new RegExp(String.raw`(?<![\p{L}\p{N}'’@&#-])(?=(${phrase})(?![\p{L}\p{N}]))`, 'gu');
    for (const text of lines) {
      for (const m of text.matchAll(re)) {
        const written = m[1] ?? '';
        const off = written
          .toLowerCase()
          .split(/\s+/)
          .flatMap((w, k): [string, string][] => (w === words[k] ? [] : [[w, words[k] ?? '']]));
        const [pair] = off;
        if (off.length === 1 && pair && pair[0].length >= 3 && pair[1].length >= 3 && withinOneEdit(...pair)) {
          near.add(written);
        }
      }
    }
  }
  return [...near];
}

/** The number of words of a level's first phrase. */
const wordCount = (forms: string[]) => (forms[0] ?? '').split(/\s+/).length;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The qualifier written next to a mention that shortens `name`, when it names another kind of
 * the ingredient than `name` does; null otherwise. The mention `written` dropped some of the
 * name's words ("sucre" of "sucre en poudre"), and the word on that side of the mention (after
 * it when the language puts the head noun first, before it otherwise: `pack.headFirst`) is a
 * variety word (`varietyWord`) the name does not hold, while the words it dropped hold one
 * too: "le sucre glace" names icing sugar, not "sucre en poudre". A name stating no kind
 * ("gros oignon", "crème liquide") is never contradicted ("l'oignon rouge", "la crème
 * entière"), nor is a word the name holds. `before` and `after` are the text around the mention.
 */
export function contradictingQualifier(name: string, written: string, before: string, after: string, pack: LanguagePack): string | null {
  const stems = (text: string) => pack.contentWords(text).map((w) => pack.stem(w));
  const own = stems(name);
  const shown = new Set(stems(written));
  // The name must state a kind itself, in the words the mention dropped: "crème liquide" says
  // nothing of its fat, so "la crème entière" may be it.
  const dropped = normalizeTypography(name)
    .split(/\s+/)
    .filter((w) => pack.vocabulary.varietyWord.test(w) && stems(w).some((s) => !shown.has(s)));
  if (!dropped.length) return null;
  const word = pack.headFirst(normalizeTypography(name).split(/\s+/))
    ? /^\s*([\p{L}'’-]+)/u.exec(normalizeTypography(after))?.[1]
    : /([\p{L}'’-]+)\s*$/u.exec(normalizeTypography(before))?.[1];
  if (!word || !pack.vocabulary.varietyWord.test(word)) return null;
  if (stems(word).every((s) => own.includes(s))) return null;
  // "le sucre semoule" may be the "sucre en poudre" listed: one kind under two names.
  const words = normalizeTypography(written).toLowerCase().split(/\s+/);
  const head = pack.headFirst(words) ? words[0] : words[words.length - 1];
  const same = head === undefined ? undefined : (pack.vocabulary.sameVariety[head] ?? pack.vocabulary.sameVariety[pack.pluralVariant(head)]);
  if (same?.test(word) && dropped.some((w) => same.test(w))) return null;
  return word;
}

/** Whether `name` is `written`, case and number of the last word aside. */
function sameName(name: string, written: string, pack: LanguagePack): boolean {
  const a = normalizeTypography(name).toLowerCase().split(/\s+/);
  const b = normalizeTypography(written).toLowerCase().split(/\s+/);
  if (a.length !== b.length || a.slice(0, -1).join(' ') !== b.slice(0, -1).join(' ')) return false;
  const last = a[a.length - 1] ?? '';
  const other = b[b.length - 1] ?? '';
  return last === other || pack.pluralVariant(last).toLowerCase() === other;
}

/** Whether `name` holds a variety word (`varietyWord`) the mention `written` does not write. */
function statesUnwrittenKind(name: string, written: string, pack: LanguagePack): boolean {
  const shown = new Set(pack.contentWords(written).map((w) => pack.stem(w)));
  return normalizeTypography(name)
    .split(/\s+/)
    .some((w) => pack.vocabulary.varietyWord.test(w) && pack.contentWords(w).some((c) => !shown.has(pack.stem(c))));
}

/** A list line's quantity for one ingredient, as `contradictedTextMentions` compares it. */
export interface ListedQuantity {
  id: string;
  amount: CompiledAmount;
  unit: string | null;
  /** The quantity as the list writes it ("200 g"). */
  shown: string;
}

/** A mention left as text whose stated quantity contradicts every list line it may name. */
export interface ContradictedMention {
  line: number;
  at: number;
  written: string;
  /** The ids of the list lines it may name. */
  ids: string[];
  stated: QuantityBefore;
  /** The list quantities it contradicts, as written. */
  listed: string[];
  /**
   * It states demonstrably more than each of them (`exceedsQuantity`); otherwise the
   * quantities cannot be compared (another unit), and which is right is the reviewer's call.
   */
  overage: boolean;
}

/**
 * The mentions outside markup in `lines` (`mentionSpans` over the names of `listed`) whose
 * stated quantity contradicts every list line they may name (`contradictingQuantity`). A list
 * name the qualifier next to the mention excludes (`contradictingQualifier`) is not one it may
 * name; a list name holding the mention's head noun is one it may name too, whether it owns
 * the phrase or not; but when a list line is named exactly as the mention is written, a list
 * name stating a kind (`varietyWord`) the mention does not write is not one it names. A mention followed by the "of" word may name a longer ingredient no list line holds
 * ("beurre de cacahuète"): it is not read.
 */
export function contradictedTextMentions(lines: string[], listed: ReadonlyMap<string, ListedQuantity[]>, pack: LanguagePack): ContradictedMention[] {
  return mentionSpans(lines, [...listed.keys()], pack).flatMap((span): ContradictedMention[] => {
    const text = normalizeTypography(lines[span.line] ?? '');
    const lead = text.slice(0, span.at);
    const after = text.slice(span.at + span.written.length);
    const next = /^\s+(\S+)/u.exec(after)?.[1] ?? '';
    if (pack.vocabulary.ofWord.test(next) || pack.vocabulary.elidedOf.test(next)) return [];
    // Every list line whose name holds the mention's head noun may be the one it names, the
    // owner of its phrase or not: "2 cuillères de lait" may be the "quelques cuillères de lait
    // froid" listed as well as the "12 cl de lait tiède" owning "lait", and "quelques cuillères
    // de sucre en poudre" the "quelques cuillères à soupe de sucre" as well as "sucre en poudre".
    const words = normalizeTypography(span.written).split(/\s+/);
    const head = (pack.headFirst(words) ? words[0] : words[words.length - 1]) ?? '';
    const phrase = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${[head, pack.pluralVariant(head)].map(escapeRe).join('|')})(?![\p{L}\p{N}])`, 'iu');
    const holders = [...listed.keys()].filter((n) => !span.names.includes(n) && phrase.test(normalizeTypography(n)));
    const names = [...span.names, ...holders].filter((n) => contradictingQualifier(n, span.written, lead, after, pack) === null);
    // A list line named exactly as the mention is written is the one it names, over a line
    // stating a kind it does not write: "150 g de sucre" is the "100 g de sucre" listed, not the
    // "200 g de sucre glace".
    const exact = names.some((n) => sameName(n, span.written, pack));
    const quantities = names.filter((n) => !exact || !statesUnwrittenKind(n, span.written, pack)).flatMap((n) => listed.get(n) ?? []);
    const stated = quantities.map((q) => contradictingQuantity(lead, q.amount, q.unit, pack));
    const [first] = stated;
    if (!first || stated.some((s) => s === null)) return [];
    return [
      {
        line: span.line,
        at: span.at,
        written: span.written,
        ids: [...new Set(quantities.map((q) => q.id))],
        stated: first,
        listed: quantities.map((q) => q.shown),
        overage: quantities.every((q, i) => exceedsQuantity(stated[i] ?? first, q.amount, q.unit, pack)),
      },
    ];
  });
}

/** A list line's quantity, as a step text may state it. */
type StatedQuantity = { amount: string | null; unit: string | null };

/**
 * Annotates the first mention of an ingredient across `lines`. Returns the index of the
 * annotated line and the offset of the markup in it, or -1 for both when the text never names
 * it (the ingredient then needs a human decision). By default the longest phrase the text uses wins; with `readingOrder`, list lines
 * sharing an id take their mentions as the gate pairs them: the earliest mention of any phrase
 * whose text states the line's quantity (`stated`, by default the spec's), else the earliest
 * whose text states no quantity of `claims` (the later list lines sharing the id), else the
 * earliest; with `onlyStated` too, only a mention whose text states `stated` is taken. Either
 * way a mention in parentheses is taken only when no phrase of the name is
 * written outside one, and a mention whose text contradicts the spec's quantity (the gate's
 * `contradictingQuantity`) only when every mention does. `others` holds the names of the
 * recipe's other list lines, which keep a shared head noun from anchoring this one.
 *
 * The name and the lines are compared through `normalizeTypography`, which keeps every
 * character at its index: only the annotated span of the returned line is rewritten, the rest
 * of every line is returned as given. The markup never carries a quantity the spec lacks.
 */
export function linkIngredient(
  lines: string[],
  spec: IngredientSpec,
  pack: LanguagePack,
  {
    readingOrder = false,
    others = [],
    stated = spec,
    claims = [],
    onlyStated = false,
  }: {
    readingOrder?: boolean;
    others?: string[];
    stated?: StatedQuantity;
    claims?: StatedQuantity[];
    onlyStated?: boolean;
  } = {},
): { lines: string[]; line: number; at: number; matched: string | null } {
  type Mention = { i: number; at: number; written: string };
  const before = (a: Mention, b: Mention | null) =>
    !b || a.i < b.i || (a.i === b.i && (a.at < b.at || (a.at === b.at && a.written.length > b.written.length)));
  // Markup Gram would misread is never written: the ingredient stays unlinked.
  if (!writableSpec(spec)) return { lines, line: -1, at: -1, matched: null };
  const vocabulary = pack.vocabulary;
  const name = normalizeTypography(spec.name);
  const texts = lines.map(normalizeTypography);
  const levels = candidates(name, others, pack);
  const amount = listAmount(spec.amount, pack);
  // A mention whose text contradicts the quantity ranks after every other one; when all do, the
  // choice stays as it was, and the gate reports the contradiction.
  const chosen =
    mentionOf(levels, (text, at) => contradictingQuantity(text.slice(0, at), amount, spec.unit, pack) !== null) ??
    mentionOf(levels, () => false);
  if (!chosen) return { lines, line: -1, at: -1, matched: null };
  const linked = annotateAt(lines, spec, name, chosen);
  return spec.reference ? linked : { ...linked, lines: referToOtherAlternatives(linked.lines, spec, name, others, pack, linked) };

  /** The mention to annotate among those `skip` lets through, or null. */
  function mentionOf(levels: string[][], skip: (text: string, at: number) => boolean): Mention | null {
    let earliest: Mention | null = null;
    let earliestStated: Mention | null = null;
    let earliestUnclaimed: Mention | null = null;
    let earliestFallback: Mention | null = null;
    // A mention in an aside, used only when no phrase of the name is written elsewhere.
    let aside: Mention | null = null;
    for (const forms of levels) {
      const alternatives = [...forms, ...nearMentions(forms, texts)]
        .sort((a, b) => b.length - a.length)
        .map(escapeRe)
        .join('|');
      const re = new RegExp(String.raw`(?<![\p{L}\p{N}@&#])(?:${alternatives})(?![\p{L}\p{N}])`, 'giu');
      let fallback: Mention | null = null;
      for (let i = 0; i < texts.length; i++) {
        const text = texts[i] ?? '';
        for (const m of text.matchAll(re)) {
          const at = m.index ?? 0;
          if (!outsideMarkup(text, at, m[0].length) || skip(text, at)) continue;
          // The written form becomes the markup's alias: one Gram would misread is never chosen.
          if (!writableName(m[0])) continue;
          // A qualifier naming another kind of the ingredient: the mention is not this line's.
          if (contradictingQualifier(name, m[0], text.slice(0, at), text.slice(at + m[0].length), pack) !== null) continue;
          const mention = { i, at, written: m[0] };
          // A parenthetical is often an aside or an alternative: the last resort, after every
          // phrase of the name.
          if (enclosingParentheses(text, at) !== null) {
            if (readingOrder ? before(mention, aside) : !aside) aside = mention;
            continue;
          }
          // A conditional clause is a step done only sometimes, an exclusion names what the step
          // does not use, a variant is one of several ways to do it, and a heading-like line
          // heads the steps that use it: keep them as a fallback for this phrase.
          if (
            inClauseMatching(text, at, (clause) => vocabulary.conditional.test(clause)) ||
            inClauseMatching(text, at, (clause, start) => vocabulary.exclusion.test(clause.slice(0, at - start))) ||
            headingLike(text) ||
            inVariant(texts, i)
          ) {
            fallback ??= mention;
            continue;
          }
          if (!readingOrder) return mention;
          if (before(mention, earliest)) earliest = mention;
          const lead = text.slice(0, at);
          if (pack.statesQuantity(lead, stated.amount, stated.unit)) {
            if (before(mention, earliestStated)) earliestStated = mention;
          } else if (!claims.some((c) => pack.statesQuantity(lead, c.amount, c.unit))) {
            if (before(mention, earliestUnclaimed)) earliestUnclaimed = mention;
          }
        }
      }
      if (fallback && !readingOrder) return fallback;
      if (fallback && before(fallback, earliestFallback)) earliestFallback = fallback;
    }
    if (onlyStated) return earliestStated;
    return earliestStated ?? earliestUnclaimed ?? earliest ?? earliestFallback ?? aside;
  }
}

/**
 * Places each quantity of a list line written with "+" for one ingredient ("100 g + 1 spoon")
 * on the mention whose text states it, never on another: which use takes which quantity is
 * otherwise a guess. The first placed mention in reading order defines the ingredient, the
 * others refer to it (`@&`). Returns the lines and, per quantity, whether it was placed.
 */
export function linkStatedQuantities(
  lines: string[],
  spec: IngredientSpec,
  quantities: StatedQuantity[],
  pack: LanguagePack,
  { others = [] }: { others?: string[] } = {},
): { lines: string[]; placed: boolean[] } {
  const name = normalizeTypography(spec.name);
  let next = lines;
  // Every quantity is first written as a reference, without the note. Each markup keeps the
  // offset it was written at, moved along when a later one is written before it on its line:
  // identical markup may already sit elsewhere on the line.
  const markups: { line: number; at: number; markup: string; definition: string }[] = [];
  const placed = quantities.map((q) => {
    const part = { ...spec, amount: q.amount, unit: q.unit };
    const reference = { ...part, note: null, reference: true };
    const r = linkIngredient(next, reference, pack, { readingOrder: true, others, stated: q, onlyStated: true });
    if (r.line < 0 || r.matched === null) return false;
    next = r.lines;
    const markup = ingredientMarkup(reference, name, r.matched);
    for (const m of markups) if (m.line === r.line && m.at > r.at) m.at += markup.length - r.matched.length;
    markups.push({ line: r.line, at: r.at, markup, definition: ingredientMarkup(part, name, r.matched) });
    return true;
  });
  // The earliest in reading order then becomes the definition, note included.
  const [first] = markups.sort((a, b) => a.line - b.line || a.at - b.at);
  if (first) {
    const text = next[first.line] ?? '';
    next = next.with(first.line, text.slice(0, first.at) + first.definition + text.slice(first.at + first.markup.length));
  }
  return { lines: next, placed };
}

/** A bullet opening with a short label and a colon ("- label : step text"). */
const LABELLED_BULLET = /^\s*-\s+[^\s:,.;!?()][^:,.;!?()]{0,29}\s:\s+\S/;

/**
 * Whether line `i` is one of several labelled bullets in a row: alternative ways to do a step.
 * A lone labelled bullet is a plain step.
 */
function inVariant(lines: string[], i: number): boolean {
  if (!LABELLED_BULLET.test(lines[i] ?? '')) return false;
  const neighbour = (step: number) => {
    for (let j = i + step; j >= 0 && j < lines.length; j += step) if ((lines[j] ?? '').trim()) return lines[j] ?? '';
    return '';
  };
  return LABELLED_BULLET.test(neighbour(-1)) || LABELLED_BULLET.test(neighbour(1));
}

/**
 * A short line ending with ":" and holding no other punctuation heads the steps that follow it.
 * A long step introducing a list does not.
 */
function headingLike(text: string): boolean {
  const body = text.trimEnd();
  if (!body.endsWith(':')) return false;
  const words = body.slice(0, -1).trim();
  return !/[,.;!?]/.test(words) && words.split(/\s+/).length <= 8;
}

/**
 * After the definition of a name offering alternatives, written at `defined` on the mention
 * `defined.matched`, the first later mention of each other alternative becomes an unquantified
 * reference (`@&`): the step uses the same ingredient, and its quantity is counted once. A
 * phrase another list line (`others`) names is never one, nor is a repeat of the alternative
 * already defined, which stays text as any repeated mention does. Nor is a mention whose text
 * contradicts the list quantity (`contradictingQuantity`): a reference carries no quantity the
 * check could compare, so such a mention stays text, as a repeated mention does.
 */
function referToOtherAlternatives(
  lines: string[],
  spec: IngredientSpec,
  name: string,
  others: string[],
  pack: LanguagePack,
  defined: { line: number; at: number; matched: string | null },
): string[] {
  const offered = pack.alternatives(name);
  if (offered.length < 2 || defined.matched === null) return lines;
  const matched = normalizeTypography(defined.matched).toLowerCase();
  const all = alternativePhrases(offered, others, pack).map((levels) => levels.flat());
  // A phrase the defined alternative shares with another ("pâte" in "pâte feuilletée ou
  // brisée") is a repeat of it, not the other one.
  const own = new Set(all.filter((forms) => forms.some((f) => f.toLowerCase() === matched)).flatMap((forms) => forms.map((f) => f.toLowerCase())));
  const phrases = all.map((forms) => forms.filter((f) => !own.has(f.toLowerCase())));
  const reference = { ...spec, amount: null, unit: null, note: null, reference: true };
  const amount = listAmount(spec.amount, pack);
  // Past the definition's markup on its line.
  const from = defined.at + ingredientMarkup(spec, name, defined.matched).length;
  let next = lines;
  for (const forms of phrases) {
    if (!forms.length || forms.some((f) => f.toLowerCase() === matched) || name.toLowerCase() === matched) continue;
    const alternation = [...forms]
      .sort((a, b) => b.length - a.length)
      .map(escapeRe)
      .join('|');
    const re = new RegExp(String.raw`(?<![\p{L}\p{N}@&#])(?:${alternation})(?![\p{L}\p{N}])`, 'giu');
    const mention = (() => {
      for (let i = defined.line; i < next.length; i++) {
        const text = normalizeTypography(next[i] ?? '');
        for (const m of text.matchAll(re)) {
          const at = m.index ?? 0;
          if (i === defined.line && at < from) continue;
          if (contradictingQuantity(text.slice(0, at), amount, spec.unit, pack) !== null) continue;
          if (outsideMarkup(text, at, m[0].length) && writableName(m[0])) return { i, at, written: (next[i] ?? '').slice(at, at + m[0].length) };
        }
      }
      return null;
    })();
    if (mention) next = annotateAt(next, reference, name, mention).lines;
  }
  return next;
}

function annotateAt(lines: string[], spec: IngredientSpec, name: string, { i, at, written }: { i: number; at: number; written: string }) {
  const text = lines[i] ?? '';
  const markup = ingredientMarkup(spec, name, written);
  const next = [...lines];
  next[i] = text.slice(0, at) + markup + text.slice(at + written.length);
  return { lines: next, line: i, at, matched: written };
}

/**
 * Whether the clause holding `index`, bounded by the punctuation around it and read with Gram
 * markup hidden, satisfies `test` (given the clause and the index where it starts).
 */
function inClauseMatching(text: string, index: number, test: (clause: string, start: number) => boolean): boolean {
  for (const m of maskMarkup(text).matchAll(/[^,;:.!?()]+/g)) {
    const start = m.index ?? 0;
    if (index < start || index >= start + m[0].length) continue;
    return test(m[0], start);
  }
  return false;
}
