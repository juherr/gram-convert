/**
 * French grammar of the pack: headings, yields, list splitting, word normalisation and the
 * small word-form rules the core uses to match ingredient names. Functions returning text read
 * their input through `normalizeTypography`, so no-break spaces and the typographic apostrophe
 * come out as their ASCII forms.
 */
import { normalizeTypography } from '../../text/typography.js';

/**
 * A yield written bare at the end of a heading, starting with a number ("pour 8-10 personnes
 * :"). A bare "pour la sauce" names a part, not a yield, and is never read as one.
 */
const BARE_YIELD = /\bpour\s+(\d[^():]*?)\s*:?\s*$/i;
/**
 * A parenthesised yield without "pour" that starts with a number: a measured quantity
 * ("(2 litres)") or a count ("(16 galettes)").
 */
const PAREN_YIELD = /\((\d[^()]*?)\s*\)/;

/** The yield a heading states: "(pour 4 personnes)", "(pour 2)", "pour 9 galettes :". */
export function yieldOf(heading: string): { portions?: string; makes?: string } {
  const text = normalizeTypography(heading);
  const m = /\(pour\s+([^)]*)\)/i.exec(text) ?? BARE_YIELD.exec(text) ?? PAREN_YIELD.exec(text);
  if (!m?.[1]) return {};
  // A bare count ("(pour 2)") is a number of people, as in "(pour 2 personnes)".
  const p = /^(\d+)(?:\s+personnes?)?$/i.exec(m[1].trim());
  return p?.[1] ? { portions: p[1] } : { makes: m[1].trim() };
}

/**
 * A heading without its "Ingrédients de" lead, its yield and its colon: "Ingrédients du
 * crumble (pour 4) :" gives "crumble". A yield, in parentheses or bare, never becomes part of
 * the title.
 */
export function sectionTitle(heading: string): string {
  return normalizeTypography(heading)
    .replace(/\([^)]*\)/g, '')
    .replace(BARE_YIELD, '')
    .replace(/:\s*$/, '')
    .replace(/^[*•-]\s*/, '')
    .replace(/^ingr[ée]dients?\s*(de la|du|des|de|pour la|pour les|pour le|pour)?\s*/i, '')
    .replace(/^pour (la|le|les)\s+/i, '')
    .trim();
}

/**
 * An instruction introducing what follows: a line ending with a colon whose first word reads
 * as an infinitive or an imperative ("Mélanger :", "Préparez la sauce :"). List headings open
 * with "Ingrédients", "Pour", an article or a noun, so such a line is never one. A bare noun
 * ending in -er, -ir or -ez ("Goûter :") would be misread as an instruction.
 */
export function isInstructionLead(text: string): boolean {
  const line = normalizeTypography(text);
  return /:\s*$/.test(line) && /^\s*[a-zàâçéèêëîïôûùüÿœ]+(?:er|ir|ez)\b/i.test(line);
}

/** A heading names an ingredient list ("Ingrédients de la sauce"). */
export function mentionsIngredients(text: string): boolean {
  return /ingr[ée]dients?\b/i.test(text);
}

const ALIAS_STOPWORDS = new Set(['a', 'au', 'aux', 'd', 'de', 'des', 'du', 'en', 'et', 'l', 'la', 'le', 'les', 'pour', 'un', 'une']);

/**
 * Accent- and case-free words of a name, without articles and prepositions. The ligatures have
 * no decomposition, so "œ" and "æ" are spelled out ("œufs" and "oeufs" are one word).
 */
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
 * Crude stem: drops a plural `s`/`x`, then a verb or feminine ending (`ez`, `er`, `e`). The
 * feminine `ère` of `er` ("fermière", "fermier") goes whole after a stem of 3+ letters, so both
 * forms meet. Expects a word from `contentWords`.
 */
export function stem(word: string): string {
  return word
    .replace(/[sx]$/, '')
    .replace(/(.{3})ere$/, '$1')
    .replace(/(ez|er|e)$/, '');
}

/**
 * Units compared word by word without plural marks or accents ("cuillères à soupe",
 * "cuillere a soupe"). Only a plural `s` is dropped.
 */
export function sameUnitWord(a: string | null, b: string | null): boolean {
  const words = (s: string | null) =>
    normalizeTypography(s ?? '')
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .map((w) => w.replace(/s$/, ''))
      .join(' ');
  return words(a) === words(b);
}

/**
 * A written list split into its items: "sel, poivre et muscade" gives three items. A decimal
 * comma between two digits ("0,5 L") separates nothing.
 */
export function splitList(text: string): string[] {
  return normalizeTypography(text).split(/\s*,(?!(?<=\d,)\d)\s*|\s+et\s+/);
}

/** A text offering alternatives: "ou" between two words. */
export const ALTERNATIVE = /(?:^|\s)ou\s/i;

/** An article or "of" word leading an alternative ("ou de la margarine"). */
const LEADING_ARTICLE = /^(?:(?:de|du|des|la|le|les|un|une)\s+|[ld]')+/i;

/**
 * The alternatives a name offers, "beurre ou margarine" giving two, each without the article
 * leading it; empty when the name offers none (`ALTERNATIVE`, the line parser's rule). Items
 * listed before the "ou" are alternatives too ("beurre, huile ou margarine"). A one-word
 * alternative after a longer first one may only qualify its noun ("pâte feuilletée ou
 * brisée"): it is also given completed with the first one's leading words, first. A completion
 * that names nothing ("crème yaourt") is never written in a step, so it never matches.
 */
export function alternatives(text: string): string[][] {
  const name = normalizeTypography(text).trim();
  if (!ALTERNATIVE.test(name)) return [];
  const items = name
    .split(/\s*,(?!(?<=\d,)\d)\s*|\s+ou\s+/i)
    .map((item) => item.replace(LEADING_ARTICLE, '').trim())
    .filter(Boolean);
  const lead = (items[0] ?? '').split(/\s+/).slice(0, -1);
  return items.map((item, k) => (k > 0 && lead.length && !/\s/.test(item) ? [[...lead, item].join(' '), item] : [item]));
}

/** French puts the head noun first: "chocolat noir", "bouillon de légumes". */
export function headFirst(): boolean {
  return true;
}

/**
 * The other grammatical number of a word: a final `s` or `x` is dropped, otherwise an `s` is
 * added. Crude on purpose: a word whose singular ends in `s` or `x` loses that letter.
 */
export function pluralVariant(word: string): string {
  return word.endsWith('s') || word.endsWith('x') ? word.slice(0, -1) : `${word}s`;
}

/**
 * The name turned around, in both numbers of its ingredient: "poudre de X" is written "X en
 * poudre" in steps, and the reverse, with "d'" before a vowel or a mute h. Only a name made of
 * "poudre" and one word; empty otherwise.
 */
export function turnedAround(words: string[]): string[] {
  const phrase = normalizeTypography(words.join(' '));
  const ofPowder = /^poudres?\s+(?:de\s+|d['’])(\S+)$/i.exec(phrase)?.[1];
  if (ofPowder) return [ofPowder, pluralVariant(ofPowder)].map((x) => `${x} en poudre`);
  const inPowder = /^(\S+)\s+en\s+poudre$/i.exec(phrase)?.[1];
  if (inPowder) {
    return [inPowder, pluralVariant(inPowder)].map((x) => (/^[aeiouyhéèêâîôû]/i.test(x) ? `poudre d'${x}` : `poudre de ${x}`));
  }
  return [];
}

/** A written number with a decimal comma or a fraction ("1,5", "1/2"); NaN otherwise. */
export function parseNumber(text: string): number {
  const [num, den] = text.replace(',', '.').split('/');
  return den ? Number(num) / Number(den) : Number(num);
}
