/**
 * The structured fidelity check: compares a Gram draft (and its article) with the JSON-LD recipe
 * it was mapped from, on what the source states, and lists every difference neither the review
 * nor a reported loss accounts for (ADR-0001 "Unstructured and structured import"):
 *
 * - every `recipeIngredient` item paired with a usage of its id, amount and unit equal;
 * - every step text kept, in its section and in order (or moved to the article, as the review says);
 * - every `HowToSection` boundary kept as a Gram section with its name, in the source's order;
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
  type ImageResolver,
  type LanguagePack,
} from '@wordpress-to-gram/import-core';
import { sourceDate } from './date.js';
import { gramDuration } from './duration.js';
import { MOVED_SECTION_REASON, PLUS_REASON, plusLossWhat } from './map.js';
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

export interface JsonLdFidelityOptions {
  pack: LanguagePack;
  /** The resolver the mapping used: the frontmatter `image` is its answer, else the URL. */
  resolveImage?: ImageResolver;
}

/** Checks a draft against its JSON-LD source. */
export function checkJsonLdFidelity(input: JsonLdFidelityInput, { pack, resolveImage = () => null }: JsonLdFidelityOptions): JsonLdFidelityError[] {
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
  const article = squash(unliteral(input.article));
  checkIngredients(recipe, compiled, input.article, pack, input.losses, errors);
  checkSteps(recipe, compiled, review, articleBlocks(input.article), errors);
  checkFrontmatter(recipe, compiled, article, resolveImage, reported, errors);
  return errors;
}

type Usage = { id: string; amount: CompiledAmount; unit: string | null; claimed: boolean };

/**
 * Ingredients are checked whatever loss their line carries: a placement loss (`noGrouping`) or a
 * kept-in-the-article one (`reservedCharacter`) says where the line went, not that its amount may
 * differ, so neither waives an amount, a unit or the usage itself. Only a "+" quantity no step
 * states, reported by its own `plusQuantity` entry, is waived, and only that quantity.
 */
function checkIngredients(recipe: JsonLdRecipe, compiled: Compiled, article: string, pack: LanguagePack, losses: Loss[], errors: JsonLdFidelityError[]) {
  const waivedPlus = new Set(
    losses.flatMap((l) => (l.reason === PLUS_REASON && l.location?.kind === 'pointer' ? [`${l.location.pointer} ${l.what}`] : [])),
  );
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
    const name = items[0]?.name ?? '';
    const quantities =
      items.length === 1 && parsed.plus.length
        ? [
            { name, amount: parsed.amount, unit: parsed.unit },
            ...parsed.plus.filter((p) => !waivedPlus.has(`${ing.pointer} ${plusLossWhat(p, text)}`)).map((p) => ({ ...p, name })),
          ]
        : items;
    for (const q of quantities) {
      const id = slugify(q.name.toLowerCase());
      const wanted = sourceAmount(q.amount, pack);
      const same = (u: Usage) => sameAmount(wanted, u.amount) && (q.unit === null ? u.unit === null : pack.sameUnitWord(q.unit, u.unit));
      const usage = usages.find((u) => !u.claimed && u.id === id && same(u)) ?? usages.find((u) => !u.claimed && u.id === id);
      if (usage === undefined) {
        errors.push({ code: 'ingredient-missing', detail: `${JSON.stringify(text)}: no usage of ${id}`, pointer: ing.pointer });
        continue;
      }
      usage.claimed = true;
      if (!same(usage)) {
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

/** The article writes source text literally (Markdown escapes, HTML entities): read it back. */
const unliteral = (text: string) =>
  text
    .replace(/\\(.)/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

/** The blocks of the article body (frontmatter left out), each read back and squashed. */
function articleBlocks(article: string): string[] {
  const body = article.startsWith('---\n') ? article.slice(article.indexOf('\n---\n', 3) + 5) : article;
  return body
    .split(/\n[ \t]*\n/)
    .map((block) => squash(unliteral(block)))
    .filter(Boolean);
}

/**
 * The moved steps and the headings of fully moved sections are paragraphs and `##` headings of
 * the article, found whole and in source order: each block counts once, so one paragraph does not
 * stand for two identical steps, and a name said in a step is no heading.
 */
function checkSteps(recipe: JsonLdRecipe, compiled: Compiled, review: ConversionReview, blocks: string[], errors: JsonLdFidelityError[]) {
  let cursor = 0;
  const take = (block: string) => {
    const found = blocks.indexOf(block, cursor);
    if (found >= 0) cursor = found + 1;
    return found >= 0;
  };
  const rewrite = (text: string) => review.rewrites.reduce((t, r) => t.split(r.from).join(r.to), text);
  const moved = review.movedToArticle.filter((m) => m.reason !== MOVED_SECTION_REASON).map((m) => squash(m.source));
  // The source steps the Gram should hold, each with the ordinal of its section among the kept ones.
  const expected: { text: string; section: number; source: JsonLdText }[] = [];
  const names: string[] = [];
  for (const section of recipe.sections) {
    const kept: { text: string; source: JsonLdText }[] = [];
    const away: JsonLdText[] = [];
    for (const step of section.steps) {
      const text = squash(step.text);
      const m = moved.indexOf(text);
      if (m >= 0) {
        moved.splice(m, 1);
        away.push(step);
      } else kept.push({ text: squash(rewrite(step.text)), source: step });
    }
    // Every step moved: the section's name heads them in the article.
    const name = section.name?.replace(/\s+/g, ' ').trim() ?? '';
    if (!kept.length && name !== '' && away.length && !take(squash(`## ${name}`))) {
      errors.push({ code: 'section-lost', detail: `section ${JSON.stringify(name)}, moved to the article without its heading`, pointer: `${section.pointer ?? ''}/name` });
    }
    for (const step of away) {
      if (!take(squash(step.text))) errors.push({ code: 'step-missing', detail: `moved to the article but not found there: ${JSON.stringify(step.text)}`, pointer: step.pointer });
    }
    if (!kept.length) continue;
    names.push(section.name?.replace(/\s+/g, ' ').trim() ?? '');
    for (const k of kept) expected.push({ ...k, section: names.length - 1 });
  }
  // The Gram steps, declaration lines (ingredient markup and commas only) left out, each with
  // the ordinal of its section among the kept ones.
  const actual: { text: string; section: number }[] = [];
  const titles: string[] = [];
  for (const section of compiled.sections) {
    const steps = stepsOf(section).filter(
      (step) => !step.content.every((t) => (typeof t === 'string' ? /^[\s,]*$/.test(t) : ingredientToken(t, section) !== null)),
    );
    // A section of declaration lines only is no boundary of the source; a titled one with no
    // step at all is a heading the source does not have.
    if (!steps.length && (stepsOf(section).length > 0 || !section.title)) continue;
    titles.push(section.title ?? '');
    for (const step of steps) actual.push({ text: squash(step.content.map((t) => tokenText(t, compiled)).join(' ')), section: titles.length - 1 });
  }
  // Boundaries are a sequence, untitled sections included: a heading removed, added, repeated
  // or put in another order leaves a name or a title out of their longest common subsequence.
  const { left, right, pairs } = aligned(names, titles);
  if (names.some((n) => n !== '') || titles.some((t) => t !== '')) {
    const label = (name: string) => (name === '' ? 'untitled section' : `section ${JSON.stringify(name)}`);
    for (const i of left) errors.push({ code: 'section-lost', detail: `${label(names[i] ?? '')} (${i + 1} of ${names.length})` });
    for (const i of right) errors.push({ code: 'section-added', detail: `${label(titles[i] ?? '')} (${i + 1} of ${titles.length})` });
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
    // A step is moved when its Gram section stands for another source section; one in a
    // section the source does not have is already reported by section-added.
    const got = actual[found];
    const stands = got ? pairs.get(got.section) : undefined;
    if (got && (stands === undefined ? !right.includes(got.section) : stands !== want.section)) {
      errors.push({ code: 'step-moved', detail: `${JSON.stringify(want.source.text)} is in section ${JSON.stringify(titles[got.section])}`, pointer: want.source.pointer });
    }
    j = found + 1;
  }
  for (const extra of actual.slice(j)) errors.push({ code: 'text-added', detail: JSON.stringify(extra.text) });
}

/**
 * A longest common subsequence of `a` and `b`: the indexes each leaves out, and, for each index
 * of `b` in it, the index of `a` it stands for.
 */
function aligned(a: readonly string[], b: readonly string[]): { left: number[]; right: number[]; pairs: Map<number, number> } {
  const length: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  const at = (i: number, j: number) => length[i]?.[j] ?? 0;
  for (let i = a.length - 1; i >= 0; i -= 1) {
    const row = length[i];
    for (let j = b.length - 1; j >= 0; j -= 1) if (row) row[j] = a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
  }
  const left: number[] = [];
  const right: number[] = [];
  const pairs = new Map<number, number>();
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      pairs.set(j, i);
      i += 1;
      j += 1;
    } else if (at(i + 1, j) >= at(i, j + 1)) left.push(i++);
    else right.push(j++);
  }
  while (i < a.length) left.push(i++);
  while (j < b.length) right.push(j++);
  return { left, right, pairs };
}

function checkFrontmatter(
  recipe: JsonLdRecipe,
  compiled: Compiled,
  article: string,
  resolveImage: ImageResolver,
  reported: Set<string>,
  errors: JsonLdFidelityError[],
) {
  const meta: Record<string, unknown> = compiled.meta;
  const text = (key: string): string[] => {
    const v = meta[key];
    return (Array.isArray(v) ? v : [v]).flatMap((x) => (typeof x === 'string' || typeof x === 'number' ? [squash(String(x))] : []));
  };
  const carried = (code: JsonLdFidelityCode, value: JsonLdText, ok: boolean) => {
    if (!ok && !reported.has(value.pointer)) errors.push({ code, detail: JSON.stringify(value.text), pointer: value.pointer });
  };
  // A whole number is the portions, any other yield the makes: each is carried as stated.
  for (const y of recipe.yields) {
    const whole = /^\s*\d+\s*$/.test(y.text);
    carried('yield-missing', y, whole ? text('portions').includes(String(Number(y.text))) : text('makes').includes(squash(y.text)));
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
  // Values, not presence: the image as the resolver maps it, and each date as its day and its
  // instant (the day alone when the source gives no time).
  const exactly = (key: string, want: string | undefined) => want !== undefined && meta[key] === want;
  const [image] = recipe.images;
  if (image) {
    const url = image.text.trim();
    carried('property-missing', image, exactly('image', resolveImage(url) ?? url));
  }
  for (const [value, dayKey, instantKey] of [
    [recipe.datePublished, 'date', 'published'],
    [recipe.dateModified, 'lastUpdated', 'updated'],
  ] as const) {
    if (!value) continue;
    const date = sourceDate(value.text);
    carried('property-missing', value, date !== null && exactly(dayKey, date.day) && exactly(instantKey, date.instant ?? date.day));
  }
  for (const tip of recipe.tips) carried('property-missing', tip, article.includes(squash(tip.text)));
}
