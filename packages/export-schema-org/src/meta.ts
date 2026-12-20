// Ported from astro-gram src/meta.ts at 567f1d7 (ADR-0001 stage 5), without the keys only
// astro-gram reads (`image`, `image_alt`, `slug`).
import { parseDuration, type DurationFailure } from '@gram-lang/i18n';
import type { CompilationResult } from '@gram-lang/kitchen';
import { dateRefusal } from './date.js';

/**
 * The frontmatter of a compiled recipe, read with the types Gram gives its keys
 * (`FRONTMATTER_KEYS` in `@gram-lang/kitchen`). Gram stores every value as written, a string or
 * a list of strings; this is a reading of it, the model is left unchanged. Blank values are left
 * out.
 */
export interface RecipeMetadata {
  title?: string;
  description?: string;
  /** BCP 47 language tag, as written. */
  language?: string;
  category?: string;
  cuisine?: string;
  /** Gram `list` keys: a single value is a one-item list, never split on commas. */
  author?: string[];
  tags?: string[];
  source?: string[];
  /** Only when the whole value is a positive number: `4`, `1.5`. */
  portions?: number;
  makes?: string;
  /** What the recipe yields, as written: `portions`, then `makes`. */
  yield?: string[];
  /** The `published` key: when the recipe was first published, once checked as ISO 8601. */
  published?: string;
  /** The `updated` key: when the recipe was last changed, same format as `published`. */
  updated?: string;
  /** Authored durations, in minutes, from the `*_time` keys of `DURATION_KEYS`. */
  durations: AuthoredDurations;
  /** Values that were read but not kept, with the reason. */
  issues: MetadataIssue[];
}

/**
 * The frontmatter keys an author writes durations in (`prep_time: 20 min`), the convention
 * astro-gram and the frontmatter writer of `import-core` share, not Gram keys. Cooklang's
 * `prep time` cannot be used: Gram drops a whole frontmatter whose keys hold a space.
 */
export const DURATION_KEYS = { prepTime: 'prep_time', cookTime: 'cook_time', totalTime: 'total_time' } as const;

export type DurationName = keyof typeof DURATION_KEYS;
export type AuthoredDurations = { [K in DurationName]?: number };

/** The first publication date, as an ISO 8601 date or date-time (`published: 2026-12-06T08:30:00Z`). */
export const PUBLISHED_KEY = 'published';

/** The date of the last change, same format as `published` (`updated: 2026-12-07`). */
export const UPDATED_KEY = 'updated';

/**
 * `notANumber`: a `portions` value that is not a positive number (it is still the first
 * `yield`, as written). `notIsoDate`: a `published` or `updated` value that is not an ISO 8601
 * date or date-time; `noTimeZone`: a date-time without `Z` nor an offset, which names no instant;
 * `offsetOutOfRange`: an offset outside `-12:00` to `+14:00` (`dateRefusal`). `list`: several values where one is expected (a text key, which keeps its
 * first, a date, a duration). For a duration, a `parseDuration` failure of
 * `@gram-lang/i18n`, or `range` (a range has no single value), `zero`, `unpaired` (`prep_time`
 * or `cook_time` without the other: Google requires both together, so neither is published).
 */
export type MetadataIssueReason =
  | 'notANumber'
  | 'notIsoDate'
  | 'noTimeZone'
  | 'offsetOutOfRange'
  | 'range'
  | 'zero'
  | 'list'
  | 'unpaired'
  | DurationFailure;

export interface MetadataIssue {
  key: string;
  value: string | string[];
  reason: MetadataIssueReason;
}

const DURATIONS: readonly DurationName[] = ['prepTime', 'cookTime', 'totalTime'];

/** The keys read as one text value (Gram `text` keys): a list keeps its first item. */
const TEXT_KEYS = ['title', 'description', 'language', 'category', 'cuisine', 'portions', 'makes'] as const;

/** Every frontmatter key `recipeMetadata` reads. */
export const READ_KEYS: readonly string[] = [
  ...TEXT_KEYS,
  'author',
  'tags',
  'source',
  PUBLISHED_KEY,
  UPDATED_KEY,
  ...Object.values(DURATION_KEYS),
];

/** Reads the frontmatter of a compiled recipe with the types Gram gives its keys. */
export function recipeMetadata(recipe: Pick<CompilationResult, 'meta'>): RecipeMetadata {
  const meta: Readonly<Record<string, string | string[] | undefined>> = recipe.meta;
  const issues: MetadataIssue[] = [];
  const metadata: RecipeMetadata = { durations: {}, issues };

  // A text key holding a list keeps its first value; the others are reported.
  for (const key of TEXT_KEYS) {
    const value = meta[key];
    if (Array.isArray(value) && list(value.slice(1)) !== undefined) issues.push({ key, value, reason: 'list' });
  }
  set(metadata, 'title', text(meta['title']));
  set(metadata, 'description', text(meta['description']));
  set(metadata, 'language', text(meta['language']));
  set(metadata, 'category', text(meta['category']));
  set(metadata, 'cuisine', text(meta['cuisine']));
  set(metadata, 'author', list(meta['author']));
  set(metadata, 'tags', list(meta['tags']));
  set(metadata, 'source', list(meta['source']));

  const portions = text(meta['portions']);
  if (portions !== undefined) {
    if (/^\d+(\.\d+)?$/.test(portions) && Number(portions) > 0) metadata.portions = Number(portions);
    else issues.push({ key: 'portions', value: portions, reason: 'notANumber' });
  }
  set(metadata, 'makes', text(meta['makes']));
  set(metadata, 'yield', list([portions, metadata.makes]));

  for (const [name, key] of [
    ['published', PUBLISHED_KEY],
    ['updated', UPDATED_KEY],
  ] as const) {
    const value = meta[key];
    if (Array.isArray(value)) issues.push({ key, value, reason: 'list' });
    else {
      const date = text(value);
      if (date === undefined) continue;
      const refusal = dateRefusal(date);
      if (refusal === undefined) metadata[name] = date;
      else issues.push({ key, value: date, reason: refusal });
    }
  }

  for (const name of DURATIONS) {
    const key = DURATION_KEYS[name];
    const value = meta[key];
    if (value === undefined) continue;
    const minutes = durationMinutes(value);
    if (typeof minutes === 'number') metadata.durations[name] = minutes;
    else issues.push({ key, value, reason: minutes.reason });
  }
  const { prepTime, cookTime } = metadata.durations;
  if ((prepTime === undefined) !== (cookTime === undefined)) {
    const key = prepTime === undefined ? DURATION_KEYS.cookTime : DURATION_KEYS.prepTime;
    issues.push({ key, value: meta[key] ?? '', reason: 'unpaired' });
  }
  return metadata;
}

/** Reads one duration with Gram's own parser; anything it cannot read exactly is refused, never guessed. */
function durationMinutes(value: string | string[]): number | { reason: MetadataIssueReason } {
  if (Array.isArray(value)) return { reason: 'list' };
  const parsed = parseDuration(value);
  if (!parsed.ok) return { reason: parsed.reason };
  if (parsed.range) return { reason: 'range' };
  if (Math.round(parsed.minutes * 60) <= 0) return { reason: 'zero' };
  return parsed.minutes;
}

function set<K extends keyof RecipeMetadata>(target: RecipeMetadata, key: K, value: RecipeMetadata[K] | undefined): void {
  if (value !== undefined) target[key] = value;
}

/** The first value, trimmed; `undefined` when blank. */
function text(value: string | readonly string[] | undefined): string | undefined {
  const raw = typeof value === 'string' ? value : value?.[0];
  const trimmed = raw?.trim();
  return trimmed ? trimmed : undefined;
}

function list(value: string | readonly (string | undefined)[] | undefined): string[] | undefined {
  if (value === undefined) return undefined;
  const items: readonly (string | undefined)[] = typeof value === 'string' ? [value] : value;
  const kept = items.map((item) => item?.trim()).filter((item): item is string => !!item);
  return kept.length > 0 ? kept : undefined;
}
