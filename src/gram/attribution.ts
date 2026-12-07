/**
 * The one rule telling which declaration a reference of a shared method belongs to when several
 * groups declare its ingredient. The generator writes a reference only on a mention this rule
 * attributes, and the faithfulness check credits a declaration only with the references it
 * attributes to it: sharing the rule keeps the two from drifting apart.
 */

import type { LanguagePack } from '../language/types.js';

/** A declaration's quantity, as a step text may state it. */
export type DeclaredQuantity = { amount: string | null; unit: string | null };

/**
 * The index of the one declaration in `declared` whose quantity the text right before a mention
 * (`before`) states (`statesQuantity`); null when none or several do. Reading order, position and
 * group cues are no evidence, and a declaration without an amount is never stated.
 */
export function statedDeclaration(before: string, declared: DeclaredQuantity[], pack: LanguagePack): number | null {
  const stating = declared.flatMap((q, i) => (pack.statesQuantity(before, q.amount, q.unit) ? [i] : []));
  return stating.length === 1 ? (stating[0] ?? null) : null;
}
