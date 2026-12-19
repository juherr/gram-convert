/**
 * The structured fidelity check: compares a Gram draft (and its article) with the JSON-LD recipe
 * it was mapped from, on what the source states, and lists every difference neither the review
 * nor a reported loss accounts for (ADR-0001 "Unstructured and structured import"):
 *
 * - every `recipeIngredient` item paired with a usage of its id, amount and unit equal;
 * - every step text kept, in its section and in order (or moved to the article, as the review says);
 * - every `HowToSection` boundary kept as a Gram section with its name;
 * - every yield, duration and mapped property carried, or reported as a loss.
 *
 * Comparisons go through `normalizeTypography` and ignore whitespace, as the Line[] check does.
 * The toolchain verdict (parse, format, warnings) stays apart from fidelity.
 */
import { parseDuration } from '@gram-lang/i18n';
import { slugify } from '@gram-lang/kitchen';
import type { Loss } from '@wordpress-to-gram/core';
import { compiledAmount, ingredientToken, runToolchain, stepsOf, type Compiled, type CompiledAmount } from '@wordpress-to-gram/core';
import {
  listItems,
  normalizeTypography,
  tokenText,
  sourceAmount,
  type Amount,
  type ConversionReview,
  type LanguagePack,
} from '@wordpress-to-gram/import-core';
import { gramDuration } from './duration.js';
import type { JsonLdRecipe, JsonLdText } from './read.js';

export type JsonLdFidelityCode =
  | 'gram-parse-error'
  | 'gram-not-formatted'
  | 'gram-warning'
  | 'ingredient-missing'
  | 'ingredient-mismatch'
  | 'ingredient-added'
  | 'step-missing'
  | 'step-changed'
  | 'step-moved'
  | 'text-added'
  | 'section-lost'
  | 'section-added'
  | 'yield-missing'
  | 'duration-missing'
  | 'property-missing';

/** The codes that come from the official toolchain, not from the source. */
export const TOOLCHAIN_CODES: ReadonlySet<JsonLdFidelityCode> = new Set(['gram-parse-error', 'gram-not-formatted', 'gram-warning']);

export interface JsonLdFidelityError {
  code: JsonLdFidelityCode;
  detail: string;
  /** JSON Pointer of the source value, when the error is about one. */
  pointer?: string;
}

export interface JsonLdFidelityInput {
  recipe: JsonLdRecipe;
  gram: string;
  article: string;
  review: ConversionReview;
  /** The losses the import reported: a source value they locate is accounted for. */
  losses: Loss[];
}

const squash = (s: string) => normalizeTypography(s).replace(/\s+/g, '').normalize('NFC');

/** Checks a draft against its JSON-LD source. */
export function checkJsonLdFidelity(input: JsonLdFidelityInput, { pack }: { pack: LanguagePack }): JsonLdFidelityError[] {
  const errors: JsonLdFidelityError[] = [];
  const { recipe, review } = input;
  const reported = new Set(input.losses.flatMap((l) => (l.location?.kind === 'pointer' ? [l.location.pointer] : [])));
  const toolchain = runToolchain(input.gram);
  if (toolchain.parseError !== null || toolchain.compiled === null) {
    errors.push({ code: 'gram-parse-error', detail: toolchain.parseError ?? 'no compiled recipe' });
    return errors;
  }
  if (!toolchain.formatted) errors.push({ code: 'gram-not-formatted', detail: 'formatGram changes the document' });
  const accepted = new Set(review.acceptedWarnings.map((w) => w.code));
  for (const w of toolchain.warnings) if (!accepted.has(w.code)) errors.push({ code: 'gram-warning', detail: `${w.code}: ${w.message}` });
  const compiled = toolchain.compiled;
  const article = squash(input.article);
  checkIngredients(recipe, compiled, input.article, pack, reported, errors);
  checkSteps(recipe, compiled, review, article, errors);
  checkFrontmatter(recipe, compiled, article, reported, errors);
  return errors;
}

type Usage = { id: string; amount: CompiledAmount; unit: string | null; claimed: boolean };

function checkIngredients(recipe: JsonLdRecipe, compiled: Compiled, article: string, pack: LanguagePack, reported: Set<string>, errors: JsonLdFidelityError[]) {
  const usages: Usage[] = [];
  for (const section of compiled.sections) {
    for (const step of stepsOf(section)) {
      for (const token of step.content) {
        const u = typeof token === 'string' ? null : ingredientToken(token, section);
        if (u === null || compiled.registry.ingredients[u.id]?.is_intermediate) continue;
        usages.push({ id: u.id, amount: compiledAmount(u.qty), unit: u.unit, claimed: false });
      }
    }
  }
  const listed = new Set<string>();
  for (const ing of recipe.ingredients) {
    const text = ing.text.replace(/\s+/g, ' ').trim();
    const parsed = pack.parseIngredientLine(text);
    const items = listItems(parsed, pack);
    for (const item of items) listed.add(slugify(item.name.toLowerCase()));
    // A line kept in the article's list is carried there.
    if (article.split('\n').some((l) => squash(l.replace(/\\(.)/g, '$1')) === squash(`- ${text}`))) continue;
    const quantities = items.length === 1 && parsed.plus.length ? [{ name: items[0]?.name ?? '', amount: parsed.amount, unit: parsed.unit }, ...parsed.plus.map((p) => ({ ...p, name: items[0]?.name ?? '' }))] : items;
    for (const q of quantities) {
      const id = slugify(q.name.toLowerCase());
      const wanted = sourceAmount(q.amount, pack);
      const same = (u: Usage) => sameAmount(wanted, u.amount) && (q.unit === null ? u.unit === null : pack.sameUnitWord(q.unit, u.unit));
      const usage = usages.find((u) => !u.claimed && u.id === id && same(u)) ?? usages.find((u) => !u.claimed && u.id === id);
      if (usage === undefined) {
        if (!reported.has(ing.pointer)) errors.push({ code: 'ingredient-missing', detail: `${JSON.stringify(text)}: no usage of ${id}`, pointer: ing.pointer });
        continue;
      }
      usage.claimed = true;
      if (!same(usage) && !reported.has(ing.pointer)) {
        errors.push({
          code: 'ingredient-mismatch',
          detail: `${JSON.stringify(text)}: ${id} is ${JSON.stringify([usage.amount, usage.unit])}, the source states ${JSON.stringify([q.amount, q.unit])}`,
          pointer: ing.pointer,
        });
      }
    }
  }
  for (const u of usages) {
    if (u.claimed) continue;
    // A later mention of a listed ingredient without a quantity adds nothing.
    if (listed.has(u.id) && u.amount === null) continue;
    errors.push({ code: 'ingredient-added', detail: `${u.id} ${JSON.stringify([u.amount, u.unit])} is in no recipeIngredient` });
  }
}

const sameAmount = (a: Amount, b: CompiledAmount) =>
  b !== 'text' && (a === null ? b === null : b !== null && Math.abs(a.min - b.min) < 1e-9 && Math.abs(a.max - b.max) < 1e-9);

function checkSteps(recipe: JsonLdRecipe, compiled: Compiled, review: ConversionReview, article: string, errors: JsonLdFidelityError[]) {
  const rewrite = (text: string) => review.rewrites.reduce((t, r) => t.split(r.from).join(r.to), text);
  const moved = review.movedToArticle.map((m) => squash(m.source));
  // The source steps the Gram should hold, each with the ordinal of its section among the kept ones.
  const expected: { text: string; section: number; source: JsonLdText }[] = [];
  const names: string[] = [];
  for (const section of recipe.sections) {
    const kept: { text: string; source: JsonLdText }[] = [];
    for (const step of section.steps) {
      const text = squash(step.text);
      const m = moved.indexOf(text);
      if (m >= 0) {
        moved.splice(m, 1);
        if (!article.includes(text)) errors.push({ code: 'step-missing', detail: `moved to the article but not found there: ${JSON.stringify(step.text)}`, pointer: step.pointer });
        continue;
      }
      kept.push({ text: squash(rewrite(step.text)), source: step });
    }
    if (!kept.length) continue;
    names.push(section.name?.replace(/\s+/g, ' ').trim() ?? '');
    for (const k of kept) expected.push({ ...k, section: names.length - 1 });
  }
  // The Gram steps, declaration lines (ingredient markup and commas only) left out, each with
  // the ordinal of its section among those holding one.
  const actual: { text: string; section: number }[] = [];
  const titles: string[] = [];
  for (const section of compiled.sections) {
    const steps = stepsOf(section).filter(
      (step) => !step.content.every((t) => (typeof t === 'string' ? /^[\s,]*$/.test(t) : ingredientToken(t, section) !== null)),
    );
    if (!steps.length) continue;
    titles.push(section.title ?? '');
    for (const step of steps) actual.push({ text: squash(step.content.map((t) => tokenText(t, compiled)).join(' ')), section: titles.length - 1 });
  }
  const titledSource = names.some((n) => n !== '');
  if (titledSource || titles.some((t) => t !== '')) {
    for (const name of names) if (name !== '' && !titles.includes(name)) errors.push({ code: 'section-lost', detail: `section ${JSON.stringify(name)}` });
    for (const title of titles) if (title !== '' && !names.includes(title)) errors.push({ code: 'section-added', detail: `section ${JSON.stringify(title)}` });
  }
  let j = 0;
  for (const [i, want] of expected.entries()) {
    const found = actual.findIndex((a, k) => k >= j && a.text === want.text);
    if (found < 0) {
      const here = actual[j];
      // The Gram step at this place matches no later source step: the source step was changed.
      if (here && !expected.slice(i + 1).some((e) => e.text === here.text)) {
        errors.push({ code: 'step-changed', detail: `${JSON.stringify(want.source.text)} reads ${JSON.stringify(here.text)}`, pointer: want.source.pointer });
        j += 1;
      } else errors.push({ code: 'step-missing', detail: JSON.stringify(want.source.text), pointer: want.source.pointer });
      continue;
    }
    for (const extra of actual.slice(j, found)) errors.push({ code: 'text-added', detail: JSON.stringify(extra.text) });
    const got = actual[found];
    if (got && got.section !== want.section) {
      errors.push({ code: 'step-moved', detail: `${JSON.stringify(want.source.text)} is in section ${JSON.stringify(titles[got.section])}`, pointer: want.source.pointer });
    }
    j = found + 1;
  }
  for (const extra of actual.slice(j)) errors.push({ code: 'text-added', detail: JSON.stringify(extra.text) });
}

function checkFrontmatter(recipe: JsonLdRecipe, compiled: Compiled, article: string, reported: Set<string>, errors: JsonLdFidelityError[]) {
  const meta: Record<string, unknown> = compiled.meta;
  const text = (key: string): string[] => {
    const v = meta[key];
    return (Array.isArray(v) ? v : [v]).flatMap((x) => (typeof x === 'string' || typeof x === 'number' ? [squash(String(x))] : []));
  };
  const carried = (code: JsonLdFidelityCode, value: JsonLdText, ok: boolean) => {
    if (!ok && !reported.has(value.pointer)) errors.push({ code, detail: JSON.stringify(value.text), pointer: value.pointer });
  };
  const portions = text('portions')[0];
  for (const y of recipe.yields) {
    const numbers = y.text.match(/\d+(?:[.,]\d+)?/g) ?? [];
    const restates = portions !== undefined && numbers.length === 1 && Number(numbers[0]) === Number(portions);
    carried('yield-missing', y, restates || text('makes').includes(squash(y.text)));
  }
  for (const [property, key] of [
    ['prepTime', 'prep_time'],
    ['cookTime', 'cook_time'],
    ['totalTime', 'total_time'],
  ] as const) {
    const value = recipe.durations[property];
    if (!value) continue;
    const iso = gramDuration(value.text);
    const written = meta[key];
    const read = typeof written === 'string' ? parseDuration(written) : null;
    const want = iso.ok ? parseDuration(iso.text) : null;
    carried('duration-missing', value, read !== null && read.ok && want !== null && want.ok && Math.abs(read.minutes - want.minutes) < 1e-9);
  }
  const has = (key: string, value: JsonLdText | undefined) => {
    if (value) carried('property-missing', value, text(key).includes(squash(value.text)));
  };
  has('title', recipe.name);
  has('description', recipe.description);
  has('source', recipe.url);
  has('category', recipe.category[0]);
  has('cuisine', recipe.cuisine[0]);
  for (const a of recipe.authors) has('author', a);
  for (const k of recipe.keywords) {
    carried('property-missing', k, k.text.split(',').every((t) => t.trim() === '' || text('tags').includes(squash(t.trim()))));
  }
  const [image] = recipe.images;
  if (image) carried('property-missing', image, text('image').length > 0);
  if (recipe.datePublished) carried('property-missing', recipe.datePublished, text('published').length > 0);
  if (recipe.dateModified) carried('property-missing', recipe.dateModified, text('updated').length > 0);
  for (const tip of recipe.tips) carried('property-missing', tip, article.includes(squash(tip.text)));
}
