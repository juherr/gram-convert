/**
 * The structured mapper: a read `Recipe` to a Gram draft, keeping what the source states and
 * re-inferring nothing it states (ADR-0001 "Unstructured and structured import"):
 *
 * - each `HowToSection` is a Gram section with its name, each step one Gram step, its text
 *   annotated by `import-core` (temperatures, durations, ingredient mentions);
 * - each `recipeIngredient` is read by the language pack's ingredient-line parser, its quantity
 *   placed on the step mention that names it, else on a declaration line: Schema.org has no
 *   ingredient groups, so that placement is a loss, never a guessed step;
 * - yields and ISO 8601 durations go to the frontmatter when Gram can say them as written,
 *   otherwise they are losses; nothing is computed.
 *
 * Every value the draft does not carry is a loss, located by its JSON Pointer.
 */
import { slugify } from '@gram-lang/kitchen';
import type { Diagnostic, Loss } from '@gram-convert/core';
import { runToolchain } from '@gram-convert/core';
import {
  annotateDurations,
  annotateTemperatures,
  documentFrontmatter,
  isLanguageTag,
  emptyReview,
  ingredientMarkup,
  linkIngredient,
  linkStatedQuantities,
  listItems,
  markdownLiteral,
  unsafeInGram,
  writableSpec,
  type ConversionReview,
  type FrontmatterExtras,
  type ImageResolver,
  type IngredientLine,
  type LanguagePack,
  type SourceMetadata,
} from '@gram-convert/import-core';
import { sourceDate } from './date.js';
import { gramDuration } from './duration.js';
import type { DurationProperty, JsonLdRecipe, JsonLdText } from './read.js';

/** How a JSON-LD draft was produced, as recorded in its review. */
export const JSONLD_REVIEW_METHOD = 'structured mapping (JSON-LD)';

/** Why a step left the Gram for the article. */
export const MOVED_STEP_REASON = 'links or Gram-reserved characters cannot live in Gram text';
/** Why a quantity written after "+" is not in the Gram: no step states it. */
export const PLUS_REASON = 'plusQuantity';

/**
 * The `what` of the loss of one "+" quantity of a `recipeIngredient` line: the fidelity check
 * waives that quantity, and only it, when the reported losses hold this exact entry.
 */
export const plusLossWhat = (p: { amount: string | null; unit: string | null }, line: string): string =>
  `quantity after "+" ${JSON.stringify([p.amount, p.unit].filter(Boolean).join(' '))} of ${JSON.stringify(line)}`;

/** Why a section name left the Gram for the article: every step of the section went there. */
export const MOVED_SECTION_REASON = 'every step of the section moved to the article';
/** Why an ingredient no step names is declared in a step of its own. */
export const DECLARATION_REASON = 'step declaring recipeIngredient entries no instruction names';
/** The loss a declaration line records: the source does not say which step uses them. */
export const UNPLACED_REASON = 'noGrouping';

export interface JsonLdDraft {
  gram: string;
  /** The editorial article (tips, steps Gram cannot hold, unwritable ingredient lines); `'\n'` when empty. */
  article: string;
  review: ConversionReview;
  /** The metadata the draft's frontmatter was written from: the caller's, completed by the source. */
  metadata: SourceMetadata;
  yields: { portions?: string; makes?: string };
  extras: FrontmatterExtras;
  diagnostics: Diagnostic[];
  losses: Loss[];
}

export interface MapOptions {
  language: LanguagePack;
  /** What the caller knows; it wins over what the source states, which is then a loss. */
  metadata?: SourceMetadata;
  resolveImage?: ImageResolver;
}

const DURATION_KEY: Readonly<Record<DurationProperty, 'prep_time' | 'cook_time' | 'total_time'>> = {
  prepTime: 'prep_time',
  cookTime: 'cook_time',
  totalTime: 'total_time',
};


/** Maps a read recipe to a Gram draft. */
export function mapJsonLdRecipe(recipe: JsonLdRecipe, { language: pack, metadata: given = {}, resolveImage = () => null }: MapOptions): JsonLdDraft {
  const losses: Loss[] = [...recipe.losses];
  const diagnostics: Diagnostic[] = [];
  const lose = (what: string, reason: string, value?: JsonLdText) =>
    losses.push({ what, reason, ...(value ? { location: { kind: 'pointer' as const, pointer: value.pointer } } : {}) });
  const review = emptyReview(given.slug ?? '');
  review.method = JSONLD_REVIEW_METHOD;
  const article: string[] = [];

  // Metadata: the caller's first; the source fills what it lacks, and a value it states that
  // the caller replaced is a loss.
  const metadata: SourceMetadata = { ...given };
  const fill = <K extends keyof SourceMetadata>(key: K, value: SourceMetadata[K] | undefined, from: JsonLdText | undefined, what: string) => {
    if (value === undefined || from === undefined) return;
    if (metadata[key] === undefined) metadata[key] = value;
    else if (JSON.stringify(metadata[key]) !== JSON.stringify(value)) lose(`${what} ${JSON.stringify(from.text)}`, 'overridden', from);
  };
  fill('title', recipe.name?.text.trim(), recipe.name, 'name');
  fill('sourceUrl', recipe.url?.text.trim(), recipe.url, 'url');
  for (const [key, value, what] of [
    ['published', recipe.datePublished, 'datePublished'],
    ['updated', recipe.dateModified, 'dateModified'],
  ] as const) {
    if (!value) continue;
    const date = sourceDate(value.text);
    if (date === null) lose(`${what} ${JSON.stringify(value.text)}`, 'notIsoDate', value);
    else fill(key, date, value, what);
  }
  const [category, ...categories] = recipe.category;
  fill('category', category?.text.trim(), category, 'category');
  for (const c of categories) lose(`category ${JSON.stringify(c.text)}`, 'list', c);
  if (recipe.keywords.length) {
    // Keywords are one comma-separated text (or several): each item becomes a tag.
    const tags = recipe.keywords.flatMap((k) => k.text.split(',').map((t) => t.trim()).filter(Boolean));
    if (metadata.tags === undefined) {
      metadata.tags = tags;
      review.interpretations.push({ source: recipe.keywords.map((k) => k.text).join(', '), as: 'tags', reason: 'keywords split at commas' });
    } else if (JSON.stringify(metadata.tags) !== JSON.stringify(tags)) {
      for (const k of recipe.keywords) lose(`keywords ${JSON.stringify(k.text)}`, 'overridden', k);
    }
  }
  const [image, ...images] = recipe.images;
  if (image) fill('image', { url: image.text.trim() }, image, 'image');
  for (const i of images) lose(`image ${JSON.stringify(i.text)}`, 'list', i);
  // The source's tag when it names the pack's language, region included (`fr-FR`): Gram's
  // `language` holds a full tag, and the pack's code would drop the region silently.
  const stated = recipe.inLanguage?.text.trim();
  const language = stated !== undefined && isLanguageTag(stated) && primary(stated) === primary(pack.code) ? stated : pack.code;
  if (recipe.inLanguage && primary(recipe.inLanguage.text) !== primary(pack.code)) {
    diagnostics.push({
      code: 'language-mismatch',
      severity: 'warning',
      message: `the recipe states inLanguage ${JSON.stringify(recipe.inLanguage.text)}, imported with the ${pack.code} language pack`,
      location: { kind: 'pointer', pointer: recipe.inLanguage.pointer },
    });
  }

  // Frontmatter values only the structured source states.
  const extras: FrontmatterExtras = {};
  if (recipe.description) extras.description = recipe.description.text.trim();
  const [cuisine, ...cuisines] = recipe.cuisine;
  if (cuisine) extras.cuisine = cuisine.text.trim();
  for (const c of cuisines) lose(`cuisine ${JSON.stringify(c.text)}`, 'list', c);
  if (recipe.authors.length) extras.author = recipe.authors.map((a) => a.text.trim());
  for (const property of ['prepTime', 'cookTime', 'totalTime'] as const) {
    const value = recipe.durations[property];
    if (!value) continue;
    const duration = gramDuration(value.text);
    if (duration.ok) extras[DURATION_KEY[property]] = duration.text;
    else lose(`${property} ${JSON.stringify(value.text)}`, duration.reason, value);
  }
  const yields = yieldsOf(recipe.yields, lose);

  // Steps: each section keeps its name; a step Gram cannot hold goes to the article.
  type Step = { text: string; source: JsonLdText };
  const sections: { name: string | null; steps: Step[] }[] = recipe.sections.map((section) => ({ name: section.name, steps: [] }));
  recipe.sections.forEach((section, s) => {
    // A named section whose every step goes to the article takes its name there, as a heading
    // above them, so the boundary is not lost.
    const name = section.name?.replace(/\s+/g, ' ').trim() ?? '';
    if (name !== '' && section.steps.length && section.steps.every((step) => unsafeInGram(step.text.replace(/\s+/g, ' ').trim()))) {
      article.push(`## ${markdownLiteral(name)}`);
      review.movedToArticle.push({ source: name, reason: MOVED_SECTION_REASON });
    }
    for (const step of section.steps) {
      const text = step.text.replace(/\s+/g, ' ').trim();
      if (unsafeInGram(text)) {
        article.push(markdownLiteral(text));
        review.movedToArticle.push({ source: text, reason: MOVED_STEP_REASON });
        continue;
      }
      const t = annotateTemperatures(text);
      const d = annotateDurations(t.text, pack);
      for (const r of [...t.rewrites, ...d.rewrites]) {
        if (review.rewrites.some((x) => x.from === r.from)) continue;
        review.rewrites.push({
          from: r.from,
          to: r.to,
          reason: r.to.endsWith('°C') ? 'Gram temperatures need a unit; Celsius assumed' : `Gram ranges use '-'; '${r.rangeWord ?? ''}' is mis-read`,
        });
      }
      sections[s]?.steps.push({ text: d.text, source: step });
    }
  });
  for (const section of recipe.sections) {
    if (section.name !== null && !section.steps.length) {
      lose(`section name ${JSON.stringify(section.name)}`, 'noSteps', { text: section.name, pointer: `${section.pointer ?? ''}/name` });
    }
  }

  // Ingredients, linked over every step in reading order.
  let lines = sections.flatMap((section) => section.steps.map((step) => step.text));
  const parsedLines = recipe.ingredients.map((ing) => ({ ing, text: ing.text.replace(/\s+/g, ' ').trim(), parsed: pack.parseIngredientLine(ing.text.replace(/\s+/g, ' ').trim()) }));
  const namesOf = (parsed: IngredientLine) => listItems(parsed, pack).map((item) => item.name);
  const slug = (name: string) => slugify(name.toLowerCase());
  const allNames = parsedLines.flatMap(({ parsed }) => namesOf(parsed));
  const idsOf = (parsed: IngredientLine) => new Set(namesOf(parsed).map(slug));
  const seenIds = new Set<string>();
  const sharedIds = new Set<string>();
  for (const { parsed } of parsedLines) {
    for (const id of idsOf(parsed)) {
      if (seenIds.has(id)) sharedIds.add(id);
      seenIds.add(id);
    }
  }
  const statedOf = (parsed: IngredientLine, id: string) => {
    if (parsed.plus.length) return { amount: null, unit: null };
    const item = listItems(parsed, pack).find((i) => slug(i.name) === id);
    return item ? { amount: item.amount, unit: item.unit } : { amount: parsed.amount, unit: parsed.unit };
  };
  const linkedIds = new Set<string>();
  const unlinked: { markup: string; text: string; after: boolean; source: JsonLdText }[] = [];
  const unwritable: string[] = [];
  for (const [n, { ing, text, parsed }] of parsedLines.entries()) {
    const items = listItems(parsed, pack);
    const specs = items.map(({ name, amount, unit, note, optional }) => ({ name, amount, unit, note, optional }));
    const names = specs.map((spec) => spec.name);
    if (names.length > 1) review.ingredientIds[text] = names.map(slug);
    const othersOf = (id: string) => allNames.filter((o) => slug(o) !== id);
    const [single] = specs;
    const plus =
      single && specs.length === 1 && parsed.plus.length && parsed.plus.every((p) => !p.name) && writableSpec(single)
        ? linkStatedQuantities(lines, single, [single, ...parsed.plus], pack, { others: othersOf(slug(single.name)) })
        : null;
    const plusLinked = plus?.placed.some(Boolean) ? plus : null;
    for (const [k, p] of parsed.plus.entries()) {
      if (plusLinked?.placed[k + 1]) continue;
      lose(plusLossWhat(p, text), PLUS_REASON, ing);
    }
    if (specs.some((spec) => !writableSpec(spec))) {
      unwritable.push(`- ${markdownLiteral(text)}`);
      review.losses.push(`recipeIngredient not declared in the Gram, kept in the article (Gram-reserved character): ${text}`);
      lose(`ingredient ${JSON.stringify(text)}`, 'reservedCharacter', ing);
    }
    for (const spec of specs) {
      if (!writableSpec(spec)) continue;
      const id = slug(spec.name);
      if (plusLinked) {
        lines = plusLinked.lines;
        linkedIds.add(id);
        continue;
      }
      const claims = parsedLines
        .slice(n + 1)
        .filter((l) => idsOf(l.parsed).has(id))
        .map((l) => statedOf(l.parsed, id));
      const r = linkIngredient(lines, spec, pack, { readingOrder: sharedIds.has(id), others: othersOf(id), stated: statedOf(parsed, id), claims });
      if (r.line < 0) {
        unlinked.push({ markup: ingredientMarkup(spec, spec.name, spec.name), text: spec.name, after: linkedIds.has(id), source: ing });
      } else {
        lines = r.lines;
        linkedIds.add(id);
      }
    }
  }

  // Back into their sections, then the declaration lines: before the first step, or after the
  // last one for an id an earlier recipeIngredient already linked.
  let k = 0;
  const bodies = sections.map((section) => section.steps.map(() => lines[k++] ?? ''));
  const declare = (decls: typeof unlinked, where: 'leading' | 'trailing') => {
    if (!decls.length) return;
    const target = where === 'leading' ? bodies.find((b) => b.length) : bodies.findLast((b) => b.length);
    const line = decls.map((u) => u.markup).join(', ');
    if (target === undefined) bodies.push([line]);
    else if (where === 'leading') target.unshift(line);
    else target.push(line);
    review.additions.push({ text: decls.map((u) => u.text).join(', '), reason: `${where} ${DECLARATION_REASON}` });
    for (const u of decls) lose(`placement of ${JSON.stringify(u.source.text)}`, UNPLACED_REASON, u.source);
  };
  declare(unlinked.filter((u) => !u.after), 'leading');
  declare(unlinked.filter((u) => u.after), 'trailing');

  const titled = sections.some((s) => s.name !== null);
  const body: string[] = [];
  bodies.forEach((steps, i) => {
    if (!steps.length) return;
    const name = sections[i]?.name ?? null;
    // An untitled run of steps after a section opens an untitled section, so it does not join it.
    if (titled && (name !== null || body.length)) body.push(name !== null ? `## ${name.replace(/\s+/g, ' ').trim()}` : '##');
    body.push(...steps);
  });

  for (const tip of recipe.tips) article.push(markdownLiteral(tip.text.replace(/\s+/g, ' ').trim()));
  if (unwritable.length) article.push(unwritable.join('\n'));
  const gram = `${documentFrontmatter(metadata, language, resolveImage, yields, extras)}\n${body.join('\n\n')}\n`;
  if (runToolchain(gram).warnings.some((w) => w.code === 'DAY_OVERFLOW')) {
    review.acceptedWarnings.push({ code: 'DAY_OVERFLOW', reason: 'a duration of the source longer than a day' });
  }
  const articleBody = article.filter(Boolean).join('\n\n');
  return {
    gram,
    article: articleBody ? `${documentFrontmatter(metadata, language, resolveImage)}\n${articleBody}\n` : '\n',
    review,
    metadata,
    yields,
    extras,
    diagnostics,
    losses,
  };
}

/** The primary subtag of a language tag, lower-cased (`fr-FR` → `fr`). */
const primary = (tag: string) => tag.trim().toLowerCase().split('-')[0] ?? '';

/**
 * `recipeYield` as the frontmatter can say it: the first whole number is `portions`, the first
 * other text `makes`, as written ("6" and "6 tartes" give both). Nothing is collapsed on a shared
 * number, since "6 tartes" beside "6" may say what the 6 are; any further value is a loss.
 */
function yieldsOf(values: JsonLdText[], lose: (what: string, reason: string, value: JsonLdText) => void): { portions?: string; makes?: string } {
  const yields: { portions?: string; makes?: string } = {};
  const whole = values.find((v) => /^\s*\d+\s*$/.test(v.text) && Number(v.text) > 0);
  if (whole) yields.portions = String(Number(whole.text));
  for (const value of values) {
    if (value === whole) continue;
    if (yields.makes === undefined && value.text.trim() !== '' && !/^\s*\d+\s*$/.test(value.text)) {
      yields.makes = value.text.replace(/\s+/g, ' ').trim();
      continue;
    }
    lose(`yield ${JSON.stringify(value.text)}`, 'list', value);
  }
  return yields;
}
