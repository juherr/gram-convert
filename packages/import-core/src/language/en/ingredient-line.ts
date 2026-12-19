/**
 * Deterministic parser for English ingredient lines ("150 g dark chocolate", "2 cups of
 * flour"). It only splits what is written: it never converts units, resolves ranges or fills in
 * missing quantities. Anything it cannot read with certainty is reported in `issues` for human
 * review.
 *
 * Every function reads its input through `normalizeTypography`, so no-break spaces and the
 * typographic apostrophe read like their ASCII forms.
 */
import { normalizeTypography } from '../../text/typography.js';
import type { IngredientIssue, IngredientLine, PlusQuantity, QuantityBefore } from '../types.js';
import { ALTERNATIVE, parseNumber, splitList } from './grammar.js';

/** A leading "optional:" marks the whole line optional ("optional: 20 g almonds"). */
const OPTIONAL = /^optional\s*:\s*/i;

/** A mixed number ("1 1/2"), a vulgar fraction ("½", "1½"), a decimal or a fraction. */
const NUMBER = String.raw`(?:\d+\s+\d+\/\d+|\d*\s?[½¼¾⅓⅔⅛]|\d+(?:\.\d+)?(?:\/\d+)?)`;
/** "2-3", "2 to 3", "2 or 3". */
const RANGE = String.raw`(?:\s*[-–]\s*|\s+to\s+|\s+or\s+)`;
const UNITS = [
  'tablespoons?',
  'tbsps?\\.?',
  'tbs\\.?',
  'teaspoons?',
  'tsps?\\.?',
  'cups?',
  'fluid ounces?',
  'fl\\.? ?oz\\.?',
  'ounces?',
  'oz\\.?',
  'pounds?',
  'lbs?\\.?',
  'kilograms?',
  'kilos?',
  'kg',
  'grams?',
  'g',
  'millilit(?:er|re)s?',
  'ml',
  'centilit(?:er|re)s?',
  'cl',
  'decilit(?:er|re)s?',
  'dl',
  'lit(?:er|re)s?',
  'l',
  'pints?',
  'quarts?',
  'pinch(?:es)?',
  'dash(?:es)?',
  'cloves?',
  'cans?',
  'tins?',
  'jars?',
  'packets?',
  'packages?',
  'sachets?',
  'sticks?',
  'slices?',
  'handfuls?',
  'bunch(?:es)?',
];
/**
 * Count words read as a unit after a number ("3 sheets gelatine" -> 3 sheets of gelatine).
 * They are not measure units: after "a few" the line keeps "a few" as its unit and the word in
 * the name ("a few sprigs of mint"), so they stay out of STARTS_WITH_UNIT.
 */
const COUNT_UNITS = ['sheets?', 'leaves', 'drops?', 'sprigs?', 'stalks?'];
/**
 * Measure qualifiers written between the number and the unit ("1 heaped teaspoon cinnamon").
 * They are kept verbatim as the preparation note.
 */
const QUALIFIERS = ['heaped', 'heaping', 'level', 'rounded', 'scant', 'generous'];
const QTY_RE = new RegExp(
  String.raw`^(${NUMBER})(?:${RANGE}(${NUMBER}))?` +
    String.raw`(?:(?:\s+(${QUALIFIERS.join('|')}))?\s*(${[...COUNT_UNITS, ...UNITS].join('|')})(?=\s|$))?` +
    String.raw`(?=\s|$)\s*(?:of\s+)?(.*)$`,
  'i',
);
const IMPRECISE = /^(?:a few|a little|some|a pinch|a dash|a drizzle|a splash|a knob|a handful|qs\b|q\.s\.)/i;
const UNIT_WORDS_IN_NAME = /^(?:pinch(?:es)?|tablespoons?|teaspoons?|spoons?|cups?|packets?|packages?|sachets?|slices?|handfuls?)\b/i;
/** "a cup", "a handful", "a slice": the article counts one. "a pinch" stays imprecise. */
const ONE = /^an?\s+(?=(?:cup|tablespoon|teaspoon|handful|slice|packet|package|sachet|can|tin|jar|stick|bunch)\s)/i;
/**
 * A leading "a little" or "some", or "a few", without a number ("a little milk", "a few sesame
 * seeds"): it leaves the name and becomes the unit, with no amount, so nothing invents a
 * quantity. Before a measure unit ("a few tablespoons of sugar") the line is left whole.
 */
const QUANTIFIER = /^(a little|some)\s+(?:of\s+)?(.+)$|^(a few)\s+(.+)$/i;
const STARTS_WITH_UNIT = new RegExp(String.raw`^(?:${UNITS.join('|')})(?=\s|$)`, 'i');
/**
 * A trailing taste qualifier ("salt, to taste", "milk as needed"): a closed list, with or
 * without a quantity; the comma before it goes with it. A generic "depending on ..." is only
 * split after a quantity.
 */
const TASTE = /^(.+?)\s*,?\s+((?:or\s+)?to taste|as needed|as desired)$/i;
/**
 * A distributive lead between the quantity and the listed items: "1 tsp each cumin and
 * coriander", "2 g of each: cumin, caraway", "1 pinch each of the following: thyme, bay". Each
 * listed item takes the line's quantity.
 */
const DISTRIBUTIVE = /^(.+?)\s+(?:of\s+each(?:\s+of\s+the\s+following)?|each(?:\s+of\s+the\s+following|\s+of)?)\s*:?\s+(.+)$/i;
/**
 * A line without a quantity written "name: details" ("radishes: one bunch, washed"): the
 * details are kept verbatim as the note.
 */
const COLON_NOTE = /^([^:]+?)\s*:\s*(.+)$/;
/** A sub-part label ("For the sauce: …") is never a name: its colon is not read as a note. */
const PART_LABEL = /^for\s/i;
/**
 * A preparation written after a comma: past participles, each with an optional adverb, joined
 * by commas, "and", "or" or "then" ("diced", "finely chopped", "peeled and chopped", "halved
 * lengthways"), and an optional phrase after a preposition ("cut into cubes", "beaten until
 * frothy"); or a closed list of leads ("at room temperature", "for greasing", "to serve",
 * "plus extra"). A participle followed by a noun ("smoked paprika") names an ingredient, and
 * anything else after a comma may be another ingredient.
 */
const PARTICIPLE = String.raw`(?:\p{L}+ly\s+)?(?:\p{L}{2,}ed|beaten|cut|ground|torn|frozen|shaken|split)(?:\s+(?:\p{L}+ly|\p{L}+ways|\p{L}+wise))?`;
const PREPARATION = new RegExp(
  String.raw`^(?:${PARTICIPLE}(?:(?:\s*,\s*(?:(?:and|or|then)\s+)?|\s+(?:and|or|then)\s+)${PARTICIPLE})*(?:\s+(?:into|in|to|until|for|with|at|from|on|off|if)\s.+)?` +
    String.raw`|at room temperature|for (?:greasing|dusting|brushing|frying|serving|garnish(?:ing)?|decoration)|to serve|plus (?:extra|more)(?:\s.+)?)$`,
  'iu',
);
/** A "+" followed by a number inside the name ("1 whole egg + 2 yolks"). */
const PLUS = /\s*\+\s*(?=\d)/;
/** A package size between the number and its unit: "1 (14 oz) can tomatoes". */
const SIZE = new RegExp(String.raw`^(${NUMBER})\s*\(([^()]+)\)\s+`);

/**
 * A quantity written at the end of a step text, right before an ingredient mention: a number
 * with or without a unit ("the 2 ", "100 g ", "2 cups of "), "a few" with a unit ("a few
 * tablespoons of ") or "a"/"an" with a unit, read as one ("a teaspoon of "). "a few", "a" and
 * "an" alone, "the" and "a little" are not read.
 */
const QTY_BEFORE = new RegExp(
  String.raw`(?:^|[\s(])(?:(${NUMBER})(?:${RANGE}(${NUMBER}))?|(a few|an?)(?=\s))` +
    String.raw`(?:\s*(${[...COUNT_UNITS, ...UNITS].join('|')})(?=\s|$))?\s*(?:of\s*)?$`,
  'i',
);

const range = (from: string | undefined, to: string | undefined) => (to ? `${from}-${to}` : (from ?? null));

/** The quantity the text right before a mention states, if any (see QTY_BEFORE). */
export function quantityBefore(text: string): QuantityBefore | null {
  const m = QTY_BEFORE.exec(normalizeTypography(text));
  if (!m) return null;
  const [whole, from, to, word, unit] = m;
  if (!from && !unit) return null;
  const article = word !== undefined && /^an?$/i.test(word);
  return {
    amount: from ? range(from.trim(), to?.trim()) : article ? '1' : null,
    unit: unit ?? null,
    text: whole.trim(),
    article,
  };
}

/** A written amount as numbers ("1.5", "1 1/2", "½", "35-40"). */
const amountRange = (amount: string) => amount.split('-').map(parseNumber);

/** A unit compared word by word, without case, a final abbreviation dot or plural marks. */
const unitWords = (unit: string | null) =>
  (unit ?? '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.replace(/\.$/, '').replace(/(ch|sh)es$/, '$1').replace(/([^s])s$/, '$1'))
    .join(' ');

/**
 * Whether the text right before a mention states exactly the given quantity ("50 g " for
 * 50 g, "the 2 " for 2). A quantity without an amount is never stated.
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

  const paren = /^(.*?)\s*\(([^()]*?)\)\s*$/.exec(body);
  if (paren?.[1] && paren[2]) {
    body = paren[1];
    note = paren[2].trim();
  }
  // "1 (14 oz) can": the package size, never at the end of the line, is the note unless one is
  // already there.
  const size = note === null ? SIZE.exec(body) : null;
  if (size?.[1] && size[2]) {
    body = `${size[1]} ${body.slice(size[0].length)}`;
    note = size[2].trim();
  }
  // One note only: a parenthesised note keeps the taste qualifier in the name.
  const taste = note === null ? TASTE.exec(body) : null;
  if (taste?.[1] && taste[2]) {
    body = taste[1];
    note = taste[2];
  }

  // "<quantity> each: A, B": the quantity is read alone, the items become the name.
  const each = DISTRIBUTIVE.exec(body);
  const eachQty = each?.[1] && each[2] ? QTY_RE.exec(each[1].replace(ONE, '1 ')) : null;
  if (eachQty?.[1] && !eachQty[5]?.trim() && each?.[2]) {
    const [, from, to, qualifier, u] = eachQty;
    const items = each[2].trim();
    issues.push('distributive');
    if (ALTERNATIVE.test(items)) issues.push('alternative');
    return { raw, amount: range(from, to), unit: u ?? null, name: items, note: note ?? qualifier ?? null, plus: [], optional, issues };
  }

  const m = QTY_RE.exec(body.replace(ONE, '1 '));
  const plus: PlusQuantity[] = [];
  let amount: string | null = null;
  let unit: string | null = null;
  let name = body;
  if (m) {
    const [, from, to, qualifier, u, rest] = m;
    amount = range(from?.trim(), to?.trim());
    unit = u ?? null;
    // A sentence period ending the line is not part of the name ("ground vanilla.").
    name = (rest ?? '').trim().replace(/(\p{L}{2})\.$/u, '$1');
    // "+ <quantity>" is a second amount, of this ingredient or of another one
    // ("1 whole egg + 2 yolks"): it leaves the name and is flagged.
    const [own, ...more] = name.split(PLUS);
    const extra = more.map((part) => QTY_RE.exec(part));
    if (more.length && extra.every((x) => x?.[1])) {
      name = (own ?? '').trim();
      for (const x of extra) {
        if (!x) continue;
        plus.push({ amount: range(x[1]?.trim(), x[2]?.trim()) ?? '', unit: x[4] ?? null, name: (x[5] ?? '').trim() });
      }
      issues.push('plus-quantity');
    }
    // A trailing "depending on ..." qualifies the quantity ("70-80 g sugar depending on the
    // fruit"): it goes to the note, unless a note is already there.
    const depending = /^(.+?)\s*,?\s+(depending on\s.+)$/i.exec(name);
    if (depending?.[1] && depending[2] && note === null && !qualifier) {
      name = depending[1];
      note = depending[2];
    }
    if (qualifier) {
      // One note only: with a note already there, the qualifier stays in the name.
      if (note === null) note = qualifier;
      else name = `${qualifier} ${name}`;
    }
    if (unit && UNIT_WORDS_IN_NAME.test(name)) issues.push('conflicting-unit-words');
    if (!name) issues.push('unparsed');
    // A later item stating its own quantity ("1 onion, 2 shallots") makes the line a possible
    // list; a detail without one ("200 g flour, sifted") does not.
    if (!plus.length && splitList(name).slice(1).some((item) => parseIngredientLine(item).amount !== null)) {
      issues.push('possible-list');
    } else if (name.includes(',')) {
      // English writes the preparation after a comma ("1 onion, finely chopped"): it is kept
      // verbatim as the note, so that steps writing "the onion" name the ingredient. Any other
      // text after a comma may be more ingredients ("2 tbsp parsley, basil and chives"): the
      // line stays whole and is flagged.
      const detail = /^([^,]+?)\s*,\s*(.+)$/.exec(name);
      // One note only: with a note already there, the preparation stays in the name.
      if (detail?.[1] && detail[2] && PREPARATION.test(detail[2])) {
        if (note === null && !plus.length) [name, note] = [detail[1], detail[2]];
      } else {
        issues.push('possible-list');
      }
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
    if (quantifier && rest && !STARTS_WITH_UNIT.test(rest)) {
      unit = quantifier;
      name = rest;
    }
  }
  if (ALTERNATIVE.test(name)) issues.push('alternative');

  return { raw, amount, unit, name, note, plus, optional, issues };
}
