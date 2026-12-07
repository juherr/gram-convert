/**
 * Deterministic parser for French ingredient lines ("150 g de chocolat noir"). It only splits
 * what is written: it never converts units, resolves ranges or fills in missing quantities.
 * Anything it cannot read with certainty is reported in `issues` for human review.
 *
 * Every function reads its input through `normalizeTypography`, so no-break spaces and the
 * typographic apostrophe read like their ASCII forms.
 */
import { normalizeTypography } from '../../text/typography.js';
import type { IngredientIssue, IngredientLine, PlusQuantity, QuantityBefore } from '../types.js';
import { ALTERNATIVE, splitList } from './grammar.js';

/** A leading "facultatif :" marks the whole line optional ("facultatif : 20 g d'amandes"). */
const OPTIONAL = /^facultatifs?\s*:\s*/i;

const NUMBER = String.raw`\d+(?:[.,]\d+)?(?:\/\d+)?`;
const UNITS = [
  'cuillères? (?:à|a) (?:soupe|café|cafe)',
  'c\\. ?(?:à|a) ?(?:soupe|café|cafe)',
  'c\\. ?(?:à|a) ?(?:s|c)\\.?',
  'pointes? de couteau',
  'sachets?',
  'paquets?',
  'poignées?',
  'tranches?',
  'pincées?',
  'gousses?',
  'kg',
  'g',
  'cl',
  'ml',
  'dl',
  'l',
];
/**
 * Count words read as a unit after a number ("3 feuilles de gélatine" -> 3 feuilles of
 * gélatine). They are not measure units: after "quelques" the line keeps "quelques" as its
 * unit and the word in the name ("quelques feuilles de menthe"), so they stay out of
 * STARTS_WITH_UNIT.
 */
const COUNT_UNITS = ['feuilles?', 'gouttes?', 'branches?', 'brins?'];
/**
 * Measure qualifiers written between a unit and "de" ("1 cuillère à café bien bombée de
 * cannelle"). Longest first. They are kept verbatim as the preparation note; "et demie" is
 * not one: it is part of the amount.
 */
const QUALIFIERS = ['bien bombées?', 'un peu bombées?', 'bombées?', 'rases?'];
const QTY_RE = new RegExp(
  String.raw`^(${NUMBER})(?:(?:\s*(?:à|-)\s*|\s+ou\s+)(${NUMBER}))?` +
    // A "de" may sit between a fraction and its unit ("1/4 de cuillère à café de sel").
    String.raw`(?:(?:\s+de\s+)?\s*(${[...COUNT_UNITS, ...UNITS].join('|')})(?=\s|$)(?:\s+(${QUALIFIERS.join('|')})(?=\s+(?:de |d'|d’)))?)?` +
    String.raw`(?=\s|$)\s*(?:(?:de |d'|d’))?(.*)$`,
  'i',
);
const IMPRECISE = /^(quelques|un peu|une noix|une pincée|un filet|qs\b|q\.s\.)/i;
const UNIT_WORDS_IN_NAME = /^(pincées?|cuillères?|sachets?|paquets?|poignées?|tranches?|gousses?)\b/i;
/** "un paquet", "une poignée", "une tranche": the article counts one. */
const ONE = /^une?\s+(?=(?:paquets?|poignées?|tranches?)\s)/i;
/**
 * A leading "un peu de" or "quelques" without a number ("un peu de lait", "quelques graines
 * de sésame"): it leaves the name and becomes the unit, with no amount, so nothing invents a
 * quantity. Before a measure unit ("quelques cuillères à soupe de sucre") the line is left
 * whole.
 */
const QUANTIFIER = /^(un peu)\s+(?:de\s+|d['’])(.+)$|^(quelques)\s+(.+)$/i;
/**
 * A partitive or plural article opening a line without a quantity ("de la farine", "de
 * l'huile", "des noix"): it leaves the name. A leading "du" is not read, nor a leading
 * "environ": the name keeps them.
 */
const ARTICLE = /^(?:de la\s+|de l['’]\s*|des\s+)(.+)$/i;
const STARTS_WITH_UNIT = new RegExp(String.raw`^(?:${UNITS.join('|')}|cuillères?)(?=\s|$)`, 'i');
/**
 * A trailing taste qualifier ("lait à votre convenance", "piment à doser selon votre goût"):
 * a closed list, with or without a quantity. A generic "selon ..." is only split after a
 * quantity.
 */
const TASTE = /^(.+?)\s+((?:à doser\s+)?selon votre goût|à votre goût|à votre convenance)$/i;
/**
 * A distributive lead after the quantity, before the listed items: "de chaque épice
 * suivante :", "de chacune des épices suivantes :". A closed list of phrasings: each listed
 * item takes the line's quantity.
 */
const DISTRIBUTIVE =
  /^(.+?)\s+(?:de\s+chaque\s+\p{L}+\s+suivante?s?|de\s+chacune?\s+des\s+\p{L}+\s+suivante?s)\s*:\s*(.+)$/iu;
/**
 * A line without a quantity written "name : details" ("radis : une botte, lavés"): the
 * details are kept verbatim as the note.
 */
const COLON_NOTE = /^([^:]+?)\s*:\s*(.+)$/;
/** A sub-part label ("Pour la sauce : …") is never a name: its colon is not read as a note. */
const PART_LABEL = /^pour\s/i;
/** A "+" followed by a number inside the name ("oeuf entier + 2 jaunes"). */
const PLUS = /\s*\+\s*(?=\d)/;

/**
 * A quantity written at the end of a step text, right before an ingredient mention: a
 * number with or without a unit ("les 2 ", "100 g de ", "1/4 de cuillère à café de "),
 * "quelques" with a unit ("quelques cuillères à soupe de ") or "un"/"une" with a unit, read
 * as one ("une cuillère à café d'"). "quelques", "un" and "une" alone, other articles and
 * "un peu de" are not read.
 */
const QTY_BEFORE = new RegExp(
  String.raw`(?:^|[\s'’(])(?:(${NUMBER})(?:(?:\s*(?:à|-)\s*|\s+ou\s+)(${NUMBER}))?|(quelques|une?(?=\s)))` +
    String.raw`(?:\s*(?:de\s+)?(${[...COUNT_UNITS, ...UNITS].join('|')})(?=[\s'’]|$))?\s*(?:(?:de|d['’])\s*)?$`,
  'i',
);

/** The quantity the text right before a mention states, if any (see QTY_BEFORE). */
export function quantityBefore(text: string): QuantityBefore | null {
  const m = QTY_BEFORE.exec(normalizeTypography(text));
  if (!m) return null;
  const [whole, from, to, word, unit] = m;
  if (!from && !unit) return null;
  const article = word !== undefined && /^une?$/i.test(word);
  return {
    amount: from ? (to ? `${from}-${to}` : from) : article ? '1' : null,
    unit: unit ?? null,
    text: whole.trim(),
    article,
  };
}

/** A written amount as numbers ("1,5", "1/2", "35-40"). */
const amountRange = (amount: string) =>
  amount.split('-').map((part) => {
    const [num, den] = part.trim().replace(',', '.').split('/');
    return den ? Number(num) / Number(den) : Number(num);
  });

/** A unit compared word by word, without case, accents or plural marks. */
const unitWords = (unit: string | null) =>
  (unit ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.replace(/[sx]$/, ''))
    .join(' ');

/**
 * Whether the text right before a mention states exactly the given quantity ("50 g de " for
 * 50 g, "les 2 " for 2). A quantity without an amount is never stated.
 */
export function statesQuantity(text: string, amount: string | null, unit: string | null): boolean {
  if (amount === null) return false;
  const stated = quantityBefore(text);
  if (!stated?.amount || unitWords(stated.unit) !== unitWords(unit)) return false;
  const [said, listed] = [amountRange(stated.amount), amountRange(amount)];
  return said.length === listed.length && said.every((n, i) => Math.abs(n - (listed[i] ?? NaN)) < 1e-9);
}

export function parseIngredientLine(raw: string): IngredientLine {
  const issues: IngredientIssue[] = [];
  let body = normalizeTypography(raw).trim();
  let note: string | null = null;
  const optional = OPTIONAL.test(body);
  body = body.replace(OPTIONAL, '');

  // An emoticon closing the note ("(… ;))", "(… :))") is not a nested parenthesis: it is dropped.
  const paren = /^(.*?)\s*\(([^()]*?)(?:\s*[;:]-?\))?\)\s*$/.exec(body);
  if (paren?.[1] && paren[2]) {
    body = paren[1];
    note = paren[2].trim();
  }
  // One note only: a parenthesised note keeps the taste qualifier in the name.
  const taste = note === null ? TASTE.exec(body) : null;
  if (taste?.[1] && taste[2]) {
    body = taste[1];
    note = taste[2];
  }

  // "<quantity> de chaque … suivant : A, B": the quantity is read alone, the items become the name.
  const each = DISTRIBUTIVE.exec(body);
  const eachQty = each?.[1] && each[2] ? QTY_RE.exec(each[1].replace(ONE, '1 ')) : null;
  if (eachQty?.[1] && !eachQty[5]?.trim() && each?.[2]) {
    const [, from, to, u] = eachQty;
    const items = each[2].trim();
    issues.push('distributive');
    if (ALTERNATIVE.test(items)) issues.push('alternative');
    return { raw, amount: to ? `${from}-${to}` : (from ?? null), unit: u ?? null, name: items, note, plus: [], optional, issues };
  }

  const m = QTY_RE.exec(body.replace(ONE, '1 '));
  const plus: PlusQuantity[] = [];
  let amount: string | null = null;
  let unit: string | null = null;
  let name = body;
  if (m) {
    const [, from, to, u, qualifier, rest] = m;
    amount = to ? `${from}-${to}` : (from ?? null);
    unit = u ?? null;
    // A sentence period ending the line is not part of the name ("vanille en poudre.").
    name = (rest ?? '').trim().replace(/(\p{L}{2})\.$/u, '$1');
    // "+ <quantity>" is a second amount, of this ingredient or of another one
    // ("1 oeuf entier + 2 jaunes"): it leaves the name and is flagged.
    const [own, ...more] = name.split(PLUS);
    const extra = more.map((part) => QTY_RE.exec(part));
    if (more.length && extra.every((x) => x?.[1])) {
      name = (own ?? '').trim();
      for (const x of extra) {
        if (!x) continue;
        plus.push({ amount: x[2] ? `${x[1]}-${x[2]}` : (x[1] ?? ''), unit: x[3] ?? null, name: (x[5] ?? '').trim() });
      }
      issues.push('plus-quantity');
    }
    // A trailing "selon ..." qualifies the quantity ("70 à 80 g de sucre selon la maturité
    // des fruits"): it goes to the note, unless a note is already there.
    const selon = /^(.+?)\s+(selon\s.+)$/i.exec(name);
    if (selon?.[1] && selon[2] && note === null && !qualifier) {
      name = selon[1];
      note = selon[2];
    }
    if (qualifier) {
      // One note only: with a parenthesised note already there, the qualifier stays in the name.
      if (note === null) note = qualifier;
      else name = body.slice(body.indexOf(qualifier)).trim();
    }
    if (unit && UNIT_WORDS_IN_NAME.test(name)) issues.push('conflicting-unit-words');
    if (!name) issues.push('unparsed');
    // A later item stating its own quantity ("1 oignon, 2 échalotes") makes the line a
    // possible list; a detail without one ("200 g de farine, tamisée") does not.
    if (!plus.length && splitList(name).slice(1).some((item) => parseIngredientLine(item).amount !== null)) {
      issues.push('possible-list');
    }
  } else {
    issues.push('no-quantity');
    // One note only: with a parenthesised note already there, the colon stays in the name.
    const colon = note === null && !PART_LABEL.test(name) ? COLON_NOTE.exec(name) : null;
    if (colon?.[1] && colon[2]) {
      name = colon[1];
      note = colon[2];
      issues.push('colon-note');
    }
    if (name.includes(',')) issues.push('possible-list');
    if (IMPRECISE.test(name)) issues.push('imprecise-quantity');
    const q = QUANTIFIER.exec(name);
    const [quantifier, rest] = q ? [q[1] ?? q[3], (q[2] ?? q[4] ?? '').trim()] : [undefined, ''];
    const article = ARTICLE.exec(name)?.[1]?.trim();
    if (quantifier && rest && !STARTS_WITH_UNIT.test(rest)) {
      unit = quantifier;
      name = rest;
    } else if (article && !STARTS_WITH_UNIT.test(article)) {
      name = article;
    }
  }
  if (ALTERNATIVE.test(name)) issues.push('alternative');

  return { raw, amount, unit, name, note, plus, optional, issues };
}
