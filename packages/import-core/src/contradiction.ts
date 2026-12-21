/**
 * The one rule telling whether the quantity a step text states right before a mention
 * contradicts the quantity that mention carries. The generator avoids placing a list quantity on
 * such a mention, and the faithfulness check reports one that carries it: sharing the rule keeps
 * the two from drifting apart.
 */

import type { CompiledAmount } from '@gram-convert/core';
import type { LanguagePack, QuantityBefore } from './language/types.js';

/** A written amount ("200", "1,5", "5-10") as a range; null when none is written. */
export type Amount = { min: number; max: number } | null;

/** A written amount as numbers, a range ("5-10") read as its bounds. */
export function sourceAmount(amount: string | null, pack: LanguagePack): Amount {
  if (amount === null) return null;
  const [a, b] = amount.split('-');
  const min = pack.parseNumber(a ?? '');
  return { min, max: b ? pack.parseNumber(b) : min };
}

/**
 * A list line's written amount as Gram compiles it: a number or a range, `'text'` when it is no
 * number, null when none is written.
 */
export function listAmount(amount: string | null, pack: LanguagePack): CompiledAmount {
  const parsed = sourceAmount(amount, pack);
  if (parsed === null) return null;
  return Number.isNaN(parsed.min) || Number.isNaN(parsed.max) ? 'text' : parsed;
}

/**
 * The quantity `before` states right before a mention carrying `amount` and `unit`, when it
 * contradicts them; null otherwise. The text may use part of the quantity (half the butter now,
 * the rest later), so only a larger amount, or another unit, contradicts. A bare number before a
 * measured mention counts something else (two sugars of 80 g in all). An indefinite article with
 * a unit before a counted mention takes a measure of one item (a spoonful of one can).
 */
export function contradictingQuantity(
  before: string,
  amount: CompiledAmount,
  unit: string | null,
  pack: LanguagePack,
): QuantityBefore | null {
  const stated = pack.quantityBefore(before);
  if (!stated || amount === null || (stated.unit === null && unit !== null)) return null;
  if (stated.article && unit === null) return null;
  const said = sourceAmount(stated.amount, pack);
  const contradicts =
    (stated.unit !== null && !pack.sameUnitWord(stated.unit, unit)) || (said !== null && (amount === 'text' || said.max > amount.max + 1e-9));
  return contradicts ? stated : null;
}

/**
 * Whether a quantity `contradictingQuantity` found states demonstrably more than `amount` and
 * `unit`: the same unit (or none on either side) and a larger amount. Another unit, or a list
 * amount written as text, cannot be compared without a conversion, which is never guessed.
 */
export function exceedsQuantity(stated: QuantityBefore, amount: CompiledAmount, unit: string | null, pack: LanguagePack): boolean {
  if (amount === null || amount === 'text') return false;
  const sameUnit = stated.unit === null ? unit === null : unit !== null && pack.sameUnitWord(stated.unit, unit);
  const said = sourceAmount(stated.amount, pack);
  return sameUnit && said !== null && said.max > amount.max + 1e-9;
}
