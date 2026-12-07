/**
 * The ingredients one list line declares. The generator writes one declaration per item and
 * the faithfulness check expects one quantity per item: both read the items here, so they
 * agree on each item's name and quantity.
 */
import type { IngredientLine, LanguagePack } from '../language/types.js';

export interface ListItem {
  name: string;
  amount: string | null;
  unit: string | null;
}

/**
 * The items of a parsed list line, each with its quantity:
 *
 * - a line holding an alternative is one item: splitting it would make the items around the
 *   alternative mandatory;
 * - each item of a distributive line takes the line's quantity, as the source says;
 * - the first item of a possible list keeps the line's quantity, and every later item is
 *   parsed on its own: one stating a quantity takes it, one stating none gets none (the
 *   first item's quantity, "un peu de" included, is never copied to it). A later item whose quantity leaves no name, or holds a "+",
 *   keeps the line whole, as does a measured line whose later items do not all state their
 *   own quantity: splitting either would need a guess;
 * - any other line is one item.
 */
export function listItems(parsed: IngredientLine, pack: LanguagePack): ListItem[] {
  const whole: ListItem[] = [{ name: parsed.name, amount: parsed.amount, unit: parsed.unit }];
  if (parsed.issues.includes('alternative')) return whole;
  const lineQuantity = (name: string): ListItem => ({ name, amount: parsed.amount, unit: parsed.unit });
  if (parsed.issues.includes('distributive')) return pack.splitList(parsed.name).map(lineQuantity);
  if (!parsed.issues.includes('possible-list')) return whole;

  const [first = '', ...rest] = pack.splitList(parsed.name);
  const later = rest.map((text) => ({ text, own: pack.parseIngredientLine(text) }));
  const stated = later.filter(({ own }) => own.amount !== null);
  if (stated.some(({ own }) => !own.name || own.plus.length)) return whole;
  if (parsed.amount !== null && stated.length < later.length) return whole;
  return [
    lineQuantity(first),
    ...later.map(({ text, own }) => (own.amount === null ? { name: text, amount: null, unit: null } : { name: own.name, amount: own.amount, unit: own.unit })),
  ];
}
