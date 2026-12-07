/**
 * The ingredients one list line declares. The generator writes one declaration per item and
 * the faithfulness check expects one quantity per item: both read the items here, so they
 * agree on each item's name, quantity, note and optional marker.
 */
import type { IngredientLine, LanguagePack } from '../language/types.js';

export interface ListItem {
  name: string;
  amount: string | null;
  unit: string | null;
  note: string | null;
  optional: boolean;
}

/**
 * The items of a parsed list line, each with its quantity and metadata:
 *
 * - a line holding an alternative is one item: splitting it would make the items around the
 *   alternative mandatory;
 * - each item of a distributive line takes the line's quantity, note and optional marker, as
 *   the source says;
 * - the first item of a possible list keeps the line's quantity, and every later item is
 *   parsed on its own: one stating a quantity takes it, one stating none gets none (the
 *   first item's quantity, "un peu de" included, is never copied to it). A later item whose
 *   quantity leaves no name, or holds a "+", keeps the line whole, as does a measured line
 *   whose later items do not all state their own quantity: splitting either would need a
 *   guess. When later items state their own quantities, each item takes the note and
 *   optional marker written in its own segment, never another item's; a note or optional
 *   marker the line parser read for the whole line (after the last item, or leading the
 *   line) may cover every item, so the line stays whole;
 * - any other line is one item.
 */
export function listItems(parsed: IngredientLine, pack: LanguagePack): ListItem[] {
  const lineMeta = { note: parsed.note, optional: parsed.optional };
  const whole: ListItem[] = [{ name: parsed.name, amount: parsed.amount, unit: parsed.unit, ...lineMeta }];
  if (parsed.issues.includes('alternative')) return whole;
  const lineQuantity = (name: string): ListItem => ({ name, amount: parsed.amount, unit: parsed.unit, ...lineMeta });
  if (parsed.issues.includes('distributive')) return pack.splitList(parsed.name).map(lineQuantity);
  if (!parsed.issues.includes('possible-list')) return whole;

  const [first = '', ...rest] = pack.splitList(parsed.name);
  const later = rest.map((text) => ({ text, own: pack.parseIngredientLine(text) }));
  const stated = later.filter(({ own }) => own.amount !== null);
  if (stated.some(({ own }) => !own.name || own.plus.length)) return whole;
  if (parsed.amount !== null && stated.length < later.length) return whole;
  if (!stated.length) {
    return [lineQuantity(first), ...later.map(({ text }) => ({ name: text, amount: null, unit: null, ...lineMeta }))];
  }
  // Whose item a line-level note or optional marker belongs to is not written: never guessed.
  if (parsed.note !== null || parsed.optional) return whole;
  return [
    { ...lineQuantity(first), ...firstMeta(first, pack) },
    ...later.map(({ text, own }) =>
      own.amount === null
        ? { name: text, amount: null, unit: null, note: null, optional: false }
        : { name: own.name, amount: own.amount, unit: own.unit, note: own.note, optional: own.optional },
    ),
  ];
}

/**
 * The name, note and optional marker the first item's own segment writes ("oignon (émincé)"),
 * read only when the segment states no quantity of its own; otherwise the segment as written.
 */
function firstMeta(first: string, pack: LanguagePack): Pick<ListItem, 'name' | 'note' | 'optional'> {
  const own = pack.parseIngredientLine(first);
  const meta = own.note !== null || own.optional;
  return meta && own.amount === null && own.unit === null && own.name ? { name: own.name, note: own.note, optional: own.optional } : { name: first, note: null, optional: false };
}
