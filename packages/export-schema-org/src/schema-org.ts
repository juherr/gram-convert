// Ported from astro-gram src/json-ld.ts and the helpers it takes from src/view.ts and
// src/optional.ts, at 567f1d7 (ADR-0001 stage 5). Read through the types of
// `@gram-lang/kitchen` 1.7, with no type assertion (#20).
import { getDictionary } from '@gram-lang/i18n';
import {
  isUsage,
  tokenKind,
  type CompilationResult,
  type ProcessedSection,
  type ProcessedStep,
  type StepToken,
} from '@gram-lang/kitchen';
import type { ComposedCompilationResult } from '@gram-lang/modules';
import { formatUsageQuantity, joinStepTokens } from '@gram-lang/renderer';
import type { ExportResult, Loss } from '@gram-convert/core';
import { isIsoDate } from './date.js';
import { READ_KEYS, recipeMetadata, type RecipeMetadata } from './meta.js';

/**
 * Publication data that Gram does not hold, supplied by the caller. Nothing here is inferred: an
 * option left out stays out of the structured data, unless the frontmatter holds it. An option
 * set to `undefined` counts as left out (the frontmatter value applies); `''` or `[]` is the way to
 * leave a frontmatter value out.
 */
export interface SchemaOrgOptions {
  /**
   * The language quantities and markers are formatted in when the recipe has no `language`
   * key (default `en`). It is not the recipe's language: `inLanguage` never publishes it.
   */
  locale?: string | undefined;
  /** The recipe's summary. Defaults to the frontmatter `description`; `''` leaves it out. */
  description?: string | undefined;
  /** The author name(s), published as `Person`s. Default to the frontmatter `author` key; `''` or `[]` leaves them out. */
  author?: string | readonly string[] | undefined;
  /**
   * ISO 8601 date (`2026-12-06`) or date-time with its zone (`2026-12-06T08:30:00+01:00`), or a `Date`,
   * published as `toISOString()`; anything else throws a `SchemaOrgOptionError`. Left
   * undefined, the frontmatter `published` key is used when it is ISO 8601 (a loss otherwise);
   * `''` leaves the property out, frontmatter included.
   */
  datePublished?: string | Date | undefined;
  /** Same format as `datePublished`; defaults to the frontmatter `updated` key. */
  dateModified?: string | Date | undefined;
  /** Absolute URL(s) of the recipe photo(s). Google requires an image for recipe rich results. */
  image?: string | readonly string[] | undefined;
  /** Canonical URL of the recipe page. */
  url?: string | undefined;
  /**
   * The URL of the `ordinal`th step, counted across the recipe from 1, empty steps included
   * (anchors are the site's). Each URL must be absolute http(s), or a `SchemaOrgOptionError`
   * is thrown.
   */
  stepUrl?: ((ordinal: number) => string) | undefined;
  /**
   * Also publish Gram's computed total time when the author wrote no `total_time`. It includes
   * Gram's estimates (default step and mise en place durations). Prep and cook times are never
   * computed. Off by default: authored durations only.
   */
  computedDurations?: boolean | undefined;
}

export interface SchemaOrgPerson {
  '@type': 'Person';
  name: string;
}

export interface SchemaOrgHowToStep {
  '@type': 'HowToStep';
  text: string;
  url?: string;
}

export interface SchemaOrgHowToSection {
  '@type': 'HowToSection';
  name: string;
  itemListElement: SchemaOrgHowToStep[];
}

/** A Schema.org `Recipe`, with the properties this exporter can publish, in its key order. */
export interface SchemaOrgRecipe {
  '@context': 'https://schema.org';
  '@type': 'Recipe';
  name?: string;
  description?: string;
  image?: string[];
  url?: string;
  inLanguage?: string;
  author?: SchemaOrgPerson[];
  datePublished?: string;
  dateModified?: string;
  keywords?: string;
  recipeCategory?: string;
  recipeCuisine?: string;
  isBasedOn?: string[];
  recipeYield?: string[];
  prepTime?: string;
  cookTime?: string;
  totalTime?: string;
  recipeIngredient?: string[];
  recipeInstructions?: SchemaOrgHowToStep[] | SchemaOrgHowToSection[];
}

/** An invalid option: a programming error of the caller, never a property of the recipe. */
export class SchemaOrgOptionError extends Error {
  override readonly name = 'SchemaOrgOptionError';
  constructor(
    readonly code: 'invalid-date' | 'invalid-step-url',
    message: string,
  ) {
    super(message);
  }
}

/**
 * What the mapper reads: a composed recipe, or a plain compiled one (it has no module), as Gram's
 * compiler returns it. A model built by hand must hold every field the compiler writes (each
 * section's `cookware` list included, which Gram's `tokenKind` reads): a missing one makes a Gram
 * helper throw, and the export `failed`.
 */
export type SchemaOrgInput = ComposedCompilationResult | CompilationResult;

/**
 * Maps a compiled Gram recipe to a Schema.org `Recipe`.
 *
 * Only data written by the author is published: frontmatter keys, ingredients and steps. An
 * ingredient Gram marks optional (`@?` on every mention) keeps the localized marker
 * (`(optional)`); quantities and markers are formatted in the recipe's `language`, else
 * `locale`, else English, while `inLanguage` stays the recipe's own `language`. Durations come
 * from `prep_time`, `cook_time` and `total_time`; Gram's computed total only with
 * `computedDurations`. A Gram helper that throws on the model gives `failed`; an invalid option
 * throws a `SchemaOrgOptionError`.
 *
 * Losses: what the author wrote that the structured data does not carry, and only that. A value
 * an option replaces is the caller's choice, not a loss; a value published as written (a
 * `portions` range is still the first `recipeYield`) is not one either. Reported: frontmatter
 * values left out (an unreadable or unpaired duration, a date that is not ISO 8601, the items
 * after the first of a text key holding a list, a key with no Schema.org property here), and the
 * step content Schema.org text has no place for (comments, mention preparations, timer names,
 * temperature and checkpoint notes, cookware counts, the section titles of a flat step list,
 * section retro planning).
 */
export function exportSchemaOrgRecipe(recipe: SchemaOrgInput, options: SchemaOrgOptions = {}): ExportResult<SchemaOrgRecipe> {
  const meta = recipeMetadata(recipe);
  const datePublished = isoDate('datePublished', options.datePublished ?? meta.published);
  const dateModified = isoDate('dateModified', options.dateModified ?? meta.updated);
  const losses = frontmatterLosses(recipe.meta, meta, options);
  let value: SchemaOrgRecipe;
  try {
    value = mapRecipe(recipe, options, { datePublished, dateModified }, losses);
  } catch (error) {
    if (error instanceof SchemaOrgOptionError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    return {
      status: 'failed',
      diagnostics: [{ code: 'model-unreadable', severity: 'error', message: `A Gram helper could not read the compiled recipe: ${message}` }],
      losses,
    };
  }
  return { status: 'exported', value, diagnostics: [], losses };
}

function mapRecipe(
  recipe: SchemaOrgInput,
  options: SchemaOrgOptions,
  dates: { datePublished: string | undefined; dateModified: string | undefined },
  losses: Loss[],
): SchemaOrgRecipe {
  const meta = recipeMetadata(recipe);
  const lang = meta.language ?? (options.locale || undefined) ?? 'en';
  const value: SchemaOrgRecipe = { '@context': 'https://schema.org', '@type': 'Recipe' };
  const name = filled(recipe.title ?? meta.title);
  if (name !== undefined) value.name = name;
  const description = filled(options.description ?? meta.description);
  if (description !== undefined) value.description = description;
  const image = list(options.image);
  if (image) value.image = image;
  const url = filled(options.url);
  if (url !== undefined) value.url = url;
  if (meta.language !== undefined) value.inLanguage = meta.language;
  const author = list(options.author ?? meta.author)?.map((person): SchemaOrgPerson => ({ '@type': 'Person', name: person }));
  if (author) value.author = author;
  if (dates.datePublished !== undefined) value.datePublished = dates.datePublished;
  if (dates.dateModified !== undefined) value.dateModified = dates.dateModified;
  const keywords = filled(meta.tags?.join(', '));
  if (keywords !== undefined) value.keywords = keywords;
  if (meta.category !== undefined) value.recipeCategory = meta.category;
  if (meta.cuisine !== undefined) value.recipeCuisine = meta.cuisine;
  if (meta.source) value.isBasedOn = meta.source;
  if (meta.yield) value.recipeYield = meta.yield;
  const { prepTime, cookTime, totalTime } = meta.durations;
  if (prepTime !== undefined && cookTime !== undefined) {
    const prep = isoDuration(prepTime);
    const cook = isoDuration(cookTime);
    if (prep !== undefined) value.prepTime = prep;
    if (cook !== undefined) value.cookTime = cook;
  }
  const computed = options.computedDurations ? recipe.schedule.totalTime : undefined;
  const total = isoDuration(totalTime ?? computed);
  if (total !== undefined) value.totalTime = total;
  const ingredients = recipeIngredients(recipe, lang);
  if (ingredients) value.recipeIngredient = ingredients;
  const instructions = recipeInstructions(recipe, lang, options.stepUrl, losses);
  if (instructions) value.recipeInstructions = instructions;
  return value;
}

/** The keys an option replaces when it is given: their frontmatter value is then not a loss. */
function replaced(key: string, options: SchemaOrgOptions): boolean {
  if (key === 'description') return options.description !== undefined;
  if (key === 'author') return options.author !== undefined;
  if (key === 'published') return options.datePublished !== undefined;
  if (key === 'updated') return options.dateModified !== undefined;
  if (key === 'image') return options.image !== undefined;
  return false;
}

/**
 * The frontmatter values the structured data does not carry: issues of `recipeMetadata` (but a
 * `portions` that is not a number, which `recipeYield` publishes as written), then every
 * non-blank key it does not read, in the frontmatter's order.
 */
function frontmatterLosses(frontmatter: Readonly<Record<string, string | string[]>>, meta: RecipeMetadata, options: SchemaOrgOptions): Loss[] {
  const what = (key: string, value: string | readonly string[]) => `frontmatter ${key}: ${JSON.stringify(value)}`;
  const losses: Loss[] = meta.issues
    .filter((issue) => issue.reason !== 'notANumber' && !replaced(issue.key, options))
    .map((issue) => ({ what: what(issue.key, issue.value), reason: issue.reason }));
  for (const [key, value] of Object.entries(frontmatter)) {
    const blank = (typeof value === 'string' ? [value] : value).every((item) => item.trim() === '');
    if (blank || READ_KEYS.includes(key) || replaced(key, options)) continue;
    // `image` is published through the `image` option only: the caller resolves its path.
    losses.push({ what: what(key, value), reason: key === 'image' ? 'needsOption' : 'unmapped' });
  }
  return losses;
}

/** A publication date as ISO 8601: a `Date` as `toISOString()`, a string as written once checked by `isIsoDate`. */
function isoDate(option: string, value: string | Date | undefined): string | undefined {
  if (value === undefined || value === '') return undefined;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) throw new SchemaOrgOptionError('invalid-date', `${option} "${String(value)}" is not a valid date.`);
    return value.toISOString();
  }
  if (!isIsoDate(value)) {
    throw new SchemaOrgOptionError(
      'invalid-date',
      `${option} "${value}" is not an ISO 8601 date (2026-12-06) or date-time with its zone (2026-12-06T08:30:00+01:00, 2026-12-06T07:30:00Z).`,
    );
  }
  return value;
}

/** Minutes as an ISO 8601 duration (`PT1H30M`), to the second, days written as hours. */
function isoDuration(minutes: number | undefined): string | undefined {
  const seconds = minutes === undefined ? 0 : Math.round(minutes * 60);
  if (seconds <= 0) return undefined;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return `PT${h ? `${h}H` : ''}${m ? `${m}M` : ''}${s ? `${s}S` : ''}`;
}

/**
 * One entry per shopping list item: its quantity, its name, then the optional marker, in
 * `lang`. Amounts are formatted for buying: mentions are added up, and a compound amount follows
 * Gram's buying rules for the language (`1 cup + 2 tbsp` in English, `18 tbsp` in French).
 *
 * An alternative (`@butter{20 g}|@margarine{20 g}`) stays one entry: each option in order with
 * its own quantity and marker, joined with Gram's localized `or`. Options are never split or
 * chosen between. Preparations are not published.
 */
function recipeIngredients(recipe: SchemaOrgInput, lang: string): string[] | undefined {
  const strings = getDictionary(lang).renderer;
  const marker = `(${localeLowerCase(strings.optional, lang)})`;
  const quantityOf = (entry: object): string => formatUsageQuantity(entry, { lang, buying: true });
  const withMarker = (entry: string, optional: boolean): string => (optional ? `${entry} ${marker}` : entry);
  return list(
    recipe.shopping_list.map((item) => {
      if (item.type === 'alternative' && 'options' in item && Array.isArray(item.options)) {
        return item.options
          .map((option) =>
            isUsage(option)
              ? withMarker(`${quantityOf(option)} ${ingredientName(recipe, option.id, option.name)}`.trim(), isOptional(option))
              : '',
          )
          .join(` ${strings.or} `);
      }
      return withMarker(`${quantityOf(item)} ${item.name ?? item.id}`.trim(), isOptional(item));
    }),
  );
}

/** Whether Gram marked a mention or an entry optional (since Gram 1.6.4, an entry is optional only when every mention it gathers is). */
function isOptional(item: { modifiers?: string[] | undefined }): boolean {
  return item.modifiers?.includes('optional') === true;
}

function recipeInstructions(
  recipe: SchemaOrgInput,
  lang: string,
  stepUrl: ((ordinal: number) => string) | undefined,
  losses: Loss[],
): SchemaOrgHowToStep[] | SchemaOrgHowToSection[] | undefined {
  // An alternative reads as the steps show it: its options joined with the UI language's `or`.
  const or = getDictionary(lang).renderer.or;
  let ordinal = 0;
  const sections = recipe.sections.map((section) => {
    const where = section.title ? `section ${JSON.stringify(section.title)}` : 'recipe';
    if (section.retro_planning?.raw) losses.push({ what: `${where}: retro planning ${JSON.stringify(section.retro_planning.raw)}`, reason: 'noProperty' });
    const steps: SchemaOrgHowToStep[] = [];
    for (const item of section.steps) {
      if (item.type === 'comment') {
        losses.push({ what: `${where}: comment ${JSON.stringify(item.value.trim())}`, reason: 'comment' });
        continue;
      }
      // Every step counts, empty ones included, so the numbering is the page's.
      ordinal += 1;
      const context: StepContext = { recipe, section, or, lang, losses, where: `step ${ordinal}` };
      const howTo: SchemaOrgHowToStep = { '@type': 'HowToStep', text: stepText(item, context) };
      if (stepUrl) howTo.url = checkedStepUrl(stepUrl, ordinal);
      if (howTo.text !== '') steps.push(howTo);
    }
    return { name: section.title ?? undefined, steps };
  });
  const named = sections.filter((section) => section.steps.length > 0);
  for (const section of sections) {
    if (section.name && section.steps.length === 0) losses.push({ what: `section ${JSON.stringify(section.name)}: title`, reason: 'noSteps' });
  }
  const titled = named.flatMap((section) =>
    section.name ? [{ '@type': 'HowToSection' as const, name: section.name, itemListElement: section.steps }] : [],
  );
  if (named.length > 1 && titled.length === named.length) return titled;
  for (const section of named) {
    if (section.name) losses.push({ what: `section ${JSON.stringify(section.name)}: title`, reason: 'flatSteps' });
  }
  const steps = named.flatMap((section) => section.steps);
  return steps.length > 0 ? steps : undefined;
}

/** What reading the tokens of one step needs, and where its losses go. */
interface StepContext {
  recipe: SchemaOrgInput;
  section: ProcessedSection;
  or: string;
  lang: string;
  losses: Loss[];
  /** `step <ordinal>`, for the losses. */
  where: string;
}

function checkedStepUrl(stepUrl: (ordinal: number) => string, ordinal: number): string {
  const url = stepUrl(ordinal);
  const parsed = URL.canParse(url) ? new URL(url) : undefined;
  if (!parsed || (parsed.protocol !== 'https:' && parsed.protocol !== 'http:')) {
    throw new SchemaOrgOptionError('invalid-step-url', `stepUrl(${ordinal}) gave "${url}", not an absolute http(s) URL.`);
  }
  return url;
}

function stepText(step: ProcessedStep, context: StepContext): string {
  // An intermediate preparation declared on the step (`->&fond{}`) names its result, not an
  // instruction: its name leaves the text, as a loss.
  const content = step.content.filter((token) => {
    if (typeof token === 'string' || token.type !== 'declaration') return true;
    context.losses.push({ what: `${context.where}: declaration ${JSON.stringify(token.name)}`, reason: 'declaration' });
    return false;
  });
  const body = joinStepTokens(
    content,
    (token) => tokenText(token, context),
    (token) => typeof token !== 'string' && token.type !== 'comment',
  );
  return [step.action, body].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

function tokenText(token: StepToken, context: StepContext): string {
  const { recipe, section, or, losses, where } = context;
  if (typeof token === 'string') return token;
  const lose = (what: string, reason: string) => losses.push({ what: `${where}: ${what}`, reason });
  switch (token.type) {
    case 'comment':
      lose(`comment ${JSON.stringify(token.value.trim())}`, 'comment');
      return '';
    // `@butter|@margarine`, and cookware (`#pan|#pot`), which Gram compiles the same way.
    case 'alternative':
      return token.options.map((option) => tokenText(option, context)).join(` ${or} `);
    case 'timer':
    case 'temperature': {
      if (token.type === 'timer' && token.name) lose(`timer name ${JSON.stringify(token.name)}`, 'noProperty');
      if (token.type === 'temperature' && token.note) lose(`temperature note ${JSON.stringify(token.note)}`, 'noProperty');
      const quantity = typeof token.quantity === 'object' ? token.quantity.text : undefined;
      return quantity ? `${quantity} ${token.unit ?? ''}`.trim() : 'raw' in token ? (token.raw ?? '') : '';
    }
    case 'checkpoint':
      if (token.note) lose(`checkpoint note ${JSON.stringify(token.note)}`, 'noProperty');
      return token.state;
    // `&dough{400g}`: the step shows the preparation's name only, as astro-gram does, so the
    // amount used is a loss.
    case 'reference': {
      const amount = formatUsageQuantity(token, { lang: context.lang });
      if (amount !== '') lose(`amount ${JSON.stringify(amount)} of ${token.name}`, 'noProperty');
      return token.name;
    }
    case 'declaration':
      return ownEntry(recipe.registry.ingredients, token.id)?.name ?? token.name;
    default: {
      // A mention shows its alias first (astro-gram #114), then its registry name: an id says
      // nothing of the registry (`@pan{1}` beside `#pan`), so `tokenKind` picks it.
      const cookware = tokenKind(token, section) === 'cookware';
      const label = token.alias || token.name || token.id;
      if (!cookware && token.preparation) lose(`preparation ${JSON.stringify(token.preparation)} of ${label}`, 'noProperty');
      if (cookware) {
        const count = formatUsageQuantity(token, { lang: context.lang });
        if (count !== '' && count !== '1') lose(`count ${JSON.stringify(count)} of ${label}`, 'noProperty');
      }
      const first = cookware ? recipe.registry.cookware : recipe.registry.ingredients;
      const second = cookware ? recipe.registry.ingredients : recipe.registry.cookware;
      return token.alias || (ownEntry(first, token.id)?.name ?? ownEntry(second, token.id)?.name ?? token.name ?? token.id);
    }
  }
}

/** The registry name (step tokens and alternative options carry an id), else the mention's own. */
function ingredientName(recipe: SchemaOrgInput, id: string, name: string | undefined): string {
  return ownEntry(recipe.registry.ingredients, id)?.name ?? name ?? id;
}

/** A registry entry by id, never one of `Object.prototype` (`constructor`, astro-gram #112). */
function ownEntry<T>(record: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

/** `text` lowercased by the rules of `lang`, or by the default rules when the runtime rejects the tag (`fr_FR`). */
function localeLowerCase(text: string, lang: string): string {
  try {
    return text.toLocaleLowerCase(lang);
  } catch (error) {
    if (error instanceof RangeError) return text.toLowerCase();
    throw error;
  }
}

function filled(value: string | undefined): string | undefined {
  return value === '' ? undefined : value;
}

function list(value: string | readonly string[] | undefined): string[] | undefined {
  if (value === undefined) return undefined;
  const kept = (typeof value === 'string' ? [value] : value).filter((item) => item !== '');
  return kept.length > 0 ? kept : undefined;
}
