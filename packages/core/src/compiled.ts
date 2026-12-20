/**
 * Every read of Gram's compiled model the faithfulness check makes, through the types
 * `@gram-lang/kitchen` 1.7.1 publishes: no type assertion (#20). Mentions are told apart with
 * `tokenKind`, since an ingredient and a piece of cookware carry no `type` in 1.7.
 */
import { isUsage, tokenKind, type MentionFields, type ProcessedSection, type ProcessedStep, type StepToken } from '@gram-lang/kitchen';

import type { Compiled } from './toolchain.js';

/** An ingredient token as compiled: a usage, a reference (`@&`) or an alias mention. */
export interface IngredientToken {
  id: string;
  qty: MentionFields['qty'];
  unit: string | null;
  /** The preparation note written in parentheses after the quantity. */
  note: string | null;
  alias: string | null;
  /** The mention points back to an earlier usage (`@&`). */
  reference: boolean;
}

/** A compiled amount: a number or a range, null when absent, `'text'` when not numeric. */
export type CompiledAmount = { min: number; max: number } | null | 'text';

/** The steps of a section, without its comments. */
export function stepsOf(section: ProcessedSection): ProcessedStep[] {
  return section.steps.filter((s) => s.type === 'step');
}

/** The plain text of a step, tokens left out. */
export function plainText(step: ProcessedStep): string {
  return step.content.map((t) => (typeof t === 'string' ? t : '')).join('');
}

/**
 * The token as an ingredient mention, or null for any other token: cookware (even one sharing an
 * ingredient's id), an alternative group, a reference to an intermediate (`&dough`), a timer…
 */
export function ingredientToken(token: StepToken, section: ProcessedSection): IngredientToken | null {
  if (!isUsage(token) || tokenKind(token, section) !== 'ingredient') return null;
  return {
    id: token.id,
    qty: token.qty,
    unit: token.unit ?? null,
    note: token.preparation ?? null,
    alias: token.alias ?? null,
    reference: token.modifiers?.includes('reference') ?? false,
  };
}

/** The registry entry of a raw ingredient, or null for an intermediate or unknown id. */
export function rawIngredientName(compiled: Compiled, id: string): string | null {
  const entry = compiled.registry.ingredients[id];
  return entry && !entry.is_intermediate ? entry.name : null;
}

/** The registry name of an ingredient id, intermediate or not. */
export function ingredientName(compiled: Compiled, id: string): string | null {
  return compiled.registry.ingredients[id]?.name ?? null;
}

/** A compiled timer, with the step text written right before and after it. */
export interface CompiledTimer {
  /** The duration as written, e.g. `13 minutes`. */
  raw: string;
  minutes: number;
  /** The step text right before the timer ("" after another token). */
  before: string;
  /** The step text right after the timer ("" before another token). */
  after: string;
}

/** Every timer of the recipe in reading order; a timer without a duration in minutes is left out. */
export function compiledTimers(compiled: Compiled): CompiledTimer[] {
  const out: CompiledTimer[] = [];
  for (const section of compiled.sections) {
    for (const step of stepsOf(section)) {
      step.content.forEach((t, i) => {
        if (typeof t === 'string' || t.type !== 'timer' || t.minutes === undefined) return;
        const [prev, next] = [step.content[i - 1], step.content[i + 1]];
        out.push({
          raw: t.raw ?? '',
          minutes: t.minutes,
          before: typeof prev === 'string' ? prev : '',
          after: typeof next === 'string' ? next : '',
        });
      });
    }
  }
  return out;
}

/**
 * A usage quantity as an amount: a number, a range (`{ range: { min, max } }`) or a single
 * value or fraction (`{ value }`); any other shape (text, a share or ratio of another
 * ingredient) is text.
 */
export function compiledAmount(qty: MentionFields['qty']): CompiledAmount {
  if (qty === undefined) return null;
  if (typeof qty === 'number') return { min: qty, max: qty };
  if (typeof qty === 'string') return 'text';
  if ('range' in qty) return { min: qty.range.min, max: qty.range.max };
  if ('value' in qty && typeof qty.value === 'number') return { min: qty.value, max: qty.value };
  return 'text';
}
