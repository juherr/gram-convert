/**
 * Every read of Gram's compiled model the faithfulness check makes that its published types do
 * not cover. The fields below (`qty` shapes, `preparation`, `modifiers`, `alias`,
 * `is_intermediate`, step token discrimination) are those of `@gram-lang/kitchen` 1.6.2's
 * output; reading them goes through casts, gathered here so a Gram upgrade is checked in one
 * place.
 */
import type { Compiled } from '../gram/toolchain.js';

type Section = Compiled['sections'][number];
type StepItem = Section['steps'][number];
type Step = Extract<StepItem, { type: 'step' }>;
type Token = Step['content'][number];

/** An ingredient token as compiled: a usage, a reference (`@&`) or an alias mention. */
export interface IngredientToken {
  id: string;
  qty: unknown;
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
export function stepsOf(section: Section): Step[] {
  return section.steps.filter((s): s is Step => s.type === 'step');
}

/** The plain text of a step, tokens left out. */
export function plainText(step: Step): string {
  return step.content.map((t) => (typeof t === 'string' ? t : '')).join('');
}

/**
 * The token as an ingredient usage, or null for any other token. Usages carry no `type`;
 * every other token (timer, temperature, cookware…) does.
 */
export function ingredientToken(token: Token): IngredientToken | null {
  if (typeof token === 'string' || ('type' in token && token.type !== undefined)) return null;
  const u = token as { id: string; qty?: unknown; unit?: string | null; preparation?: string | null; modifiers?: string[]; alias?: string | null };
  return {
    id: u.id,
    qty: u.qty,
    unit: u.unit ?? null,
    note: u.preparation ?? null,
    alias: u.alias ?? null,
    reference: u.modifiers?.includes('reference') ?? false,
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

/**
 * A usage quantity as an amount: a number, a range (`{ range: { min, max } }`) or a single
 * value (`{ value }`); any other shape is text.
 */
export function compiledAmount(qty: unknown): CompiledAmount {
  if (qty === undefined || qty === null) return null;
  if (typeof qty === 'number') return { min: qty, max: qty };
  if (typeof qty === 'string') return 'text';
  const q = qty as { value?: number; range?: { min: number; max: number } };
  if (q.range) return { min: q.range.min, max: q.range.max };
  if (typeof q.value === 'number') return { min: q.value, max: q.value };
  return 'text';
}
