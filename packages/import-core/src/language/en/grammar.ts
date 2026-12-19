/**
 * English grammar of the pack: headings, yields, list splitting, word normalisation and the
 * small word-form rules the core uses to match ingredient names. Functions returning text read
 * their input through `normalizeTypography`, so no-break spaces and the typographic apostrophe
 * come out as their ASCII forms.
 */
import { normalizeTypography } from '../../text/typography.js';
import { COOKING_VERBS } from './vocabulary.js';

/**
 * A yield written bare at the end of a heading, after "serves", "makes" or "for" and starting
 * with a number ("Serves 4-6:", "makes 12 cookies"). A bare "for the sauce" names a part, not
 * a yield, and is never read as one.
 */
const BARE_YIELD = /\b(serves|makes|for)\s+(\d[^():]*?)\s*:?\s*$/i;
/** A parenthesised yield after "serves", "makes" or "for": "(serves 4)", "(makes 2 loaves)". */
const LED_PAREN_YIELD = /\((serves|makes|for)\s+([^)]*)\)/i;
/** A parenthesised yield that starts with a number: a quantity ("(2 litres)") or a count. */
const PAREN_YIELD = /\((\d[^()]*?)\s*\)/;
/** A number of people: "4", "4 people", "4 servings". */
const PEOPLE = /^(\d+)(?:\s+(?:people|persons?|servings?|portions?))?$/i;

/** The yield a heading states: "(serves 4)", "(for 2)", "Makes 9 pancakes:". */
export function yieldOf(heading: string): { portions?: string; makes?: string } {
  const text = normalizeTypography(heading);
  const led = LED_PAREN_YIELD.exec(text) ?? BARE_YIELD.exec(text);
  const [lead, stated] = led ? [led[1] ?? '', led[2]?.trim()] : ['', PAREN_YIELD.exec(text)?.[1]?.trim()];
  if (!stated) return {};
  // "makes 12 cookies" is what the recipe makes; "makes 4 servings" is still a number of people.
  const p = PEOPLE.exec(stated);
  const people = p?.[1] && !(/^makes$/i.test(lead) && /^\d+$/.test(stated)) ? p[1] : undefined;
  return people ? { portions: people } : { makes: stated };
}

/**
 * A heading without its "Ingredients for" lead, its yield and its colon: "Ingredients for the
 * crumble (serves 4):" gives "crumble". A yield, in parentheses or bare, never becomes part of
 * the title.
 */
export function sectionTitle(heading: string): string {
  return normalizeTypography(heading)
    .replace(/\([^)]*\)/g, '')
    .replace(BARE_YIELD, '')
    .replace(/:\s*$/, '')
    .replace(/^[*•-]\s*/, '')
    .replace(/^ingredients?\s*(for the|for|of the|of)?\s*/i, '')
    .replace(/^for (the\s+)?/i, '')
    .trim();
}

const LEAD_VERB = new RegExp(String.raw`^\s*(?:${COOKING_VERBS.join('|')})(?![\p{L}'’-])`, 'iu');

/**
 * An instruction introducing what follows: a line ending with a colon whose first word is a
 * cooking imperative ("Make the sauce:", "Mix:"). List headings open with "Ingredients", "For",
 * an article or a noun, so such a line is never one.
 */
export function isInstructionLead(text: string): boolean {
  const line = normalizeTypography(text);
  return /:\s*$/.test(line) && LEAD_VERB.test(line);
}

/** A heading names an ingredient list ("Ingredients for the icing"). */
export function mentionsIngredients(text: string): boolean {
  return /\bingredients?\b/i.test(text);
}

const ALIAS_STOPWORDS = new Set(['a', 'an', 'and', 'for', 'in', 'of', 'on', 'the', 'to', 'with']);

/** Accent- and case-free words of a name, without articles and prepositions. */
export function contentWords(text: string): string[] {
  return normalizeTypography(text)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !ALIAS_STOPWORDS.has(w));
}

/**
 * Crude stem: drops a plural ("berries", "tomatoes", "peaches", "eggs"), then a final `y`
 * becomes `i` and a final `ed` or `e` goes after a stem of 3+ letters, so "berry" and
 * "berries", "slice" and "sliced", "cookie" and "cookies" meet. Expects a word from
 * `contentWords`.
 */
export function stem(word: string): string {
  return word
    .replace(/ies$/, 'i')
    .replace(/(ch|sh|x|ss|z|o)es$/, '$1')
    .replace(/([^s])s$/, '$1')
    .replace(/y$/, 'i')
    .replace(/(.{3})(?:ed|e)$/, '$1');
}

/**
 * Units compared word by word without plural marks, a final abbreviation dot or case ("cups",
 * "cup"; "tbsp.", "tbsp"; "pinches", "pinch"). An abbreviation is never read as its full word.
 */
export function sameUnitWord(a: string | null, b: string | null): boolean {
  const words = (s: string | null) =>
    normalizeTypography(s ?? '')
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .map((w) => w.replace(/\.$/, '').replace(/(ch|sh)es$/, '$1').replace(/([^s])s$/, '$1'))
      .join(' ');
  return words(a) === words(b);
}

/**
 * A written list split into its items: "salt, pepper and nutmeg" and "salt, pepper, and nutmeg"
 * give three items. A comma between two digits ("1,000 g") separates nothing.
 */
export function splitList(text: string): string[] {
  return normalizeTypography(text).split(/\s*,(?!(?<=\d,)\d)\s*(?:and\s+)?|\s+and\s+/);
}

/** A text offering alternatives: "or" between two words. */
export const ALTERNATIVE = /(?:^|\s)or\s/i;

/** An article leading an alternative ("or a little margarine" keeps "little margarine"). */
const LEADING_ARTICLE = /^(?:(?:a|an|the|some)\s+)+/i;

/**
 * The alternatives a name offers, "butter or margarine" giving two, each without the article
 * leading it; empty when the name offers none (`ALTERNATIVE`, the line parser's rule). Items
 * listed before the "or" are alternatives too ("butter, oil or margarine"). English puts the
 * shared noun last: a one-word alternative before a longer last one may only qualify that noun
 * ("puff or shortcrust pastry"), so it is also given completed with the last one's trailing
 * words, first. A completion that names nothing is never written in a step, so it never matches.
 */
export function alternatives(text: string): string[][] {
  const name = normalizeTypography(text).trim();
  if (!ALTERNATIVE.test(name)) return [];
  const items = name
    .split(/\s*,(?!(?<=\d,)\d)\s*(?:or\s+)?|\s+or\s+/i)
    .map((item) => item.replace(LEADING_ARTICLE, '').trim())
    .filter(Boolean);
  const tail = (items.at(-1) ?? '').split(/\s+/).slice(1);
  return items.map((item, k) => (k < items.length - 1 && tail.length && !/\s/.test(item) ? [[item, ...tail].join(' '), item] : [item]));
}

/**
 * The other grammatical number of a word, by the regular English rules: "berries" and "berry",
 * "tomatoes" and "tomato", "peaches" and "peach", "eggs" and "egg". Crude on purpose: irregular
 * plurals ("leaves", "loaves") are not known.
 */
export function pluralVariant(word: string): string {
  if (/ies$/i.test(word)) return word.replace(/ies$/i, 'y');
  if (/(?:ch|sh|x|ss|z|o)es$/i.test(word)) return word.slice(0, -2);
  if (/[^s]s$/i.test(word)) return word.slice(0, -1);
  if (/[^aeiou]y$/i.test(word)) return `${word.slice(0, -1)}ies`;
  if (/(?:ch|sh|x|ss|z|o)$/i.test(word)) return `${word}es`;
  return `${word}s`;
}

/**
 * English puts the head noun last ("dark chocolate", "vegetable stock"), except before "of"
 * ("zest of lemon", "cloves of garlic"), where it comes first.
 */
export function headFirst(words: string[]): boolean {
  return words.some((w) => /^of$/i.test(w));
}

/** English writes "ground cinnamon" and "cinnamon powder" as different names: none is turned. */
export function turnedAround(): string[] {
  return [];
}

const VULGAR: Readonly<Record<string, number>> = { '½': 1 / 2, '¼': 1 / 4, '¾': 3 / 4, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 1 / 8 };

/**
 * A written number: a decimal point, a fraction ("1/2"), a mixed number ("1 1/2") or a vulgar
 * fraction, alone or after a whole number ("½", "1½"), as Gram reads them; NaN otherwise.
 */
export function parseNumber(text: string): number {
  const t = text.trim();
  const vulgar = /^(\d+)?\s*([½¼¾⅓⅔⅛])$/.exec(t);
  if (vulgar?.[2]) return Number(vulgar[1] ?? 0) + (VULGAR[vulgar[2]] ?? NaN);
  const mixed = /^(\d+)\s+(\d+)\/(\d+)$/.exec(t);
  if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  const [num, den] = t.split('/');
  return den ? Number(num) / Number(den) : Number(num);
}
