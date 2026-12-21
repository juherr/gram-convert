/**
 * The frontmatter of every generated document: the keys Gram knows, plus the few astro-gram
 * hides from the rendered byline (`slug`, `image`, `image_alt`), and the `published` and
 * `updated` dates astro-gram reads for its JSON-LD. The source's native identifiers go to its
 * provenance, never here.
 */
import type { ImageResolver, SourceMetadata } from './metadata.js';
import { metadataProblems } from './metadata.js';

/**
 * Line breaks and control characters, with the spaces around them: in a frontmatter value they
 * could close the quoted scalar or the block, so each run becomes one space.
 */
const CONTROL_RUN = /[ \p{Cc}\p{Zl}\p{Zp}]*[\p{Cc}\p{Zl}\p{Zp}][ \p{Cc}\p{Zl}\p{Zp}]*/gu;
export const oneLine = (v: string) => v.replace(CONTROL_RUN, ' ');
const q = (v: string) => `'${oneLine(v).replace(/'/g, "''")}'`;
const list = (vs: string[]) => `[${vs.map(q).join(', ')}]`;

/** A BCP 47 language tag (`fr`, `en-GB`), the form of a language pack code. */
const LANGUAGE_TAG = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/;

/**
 * Whether a text is a language tag `documentFrontmatter` writes as `language`: of the form of a
 * pack code (`LANGUAGE_TAG`) and structurally valid as a Unicode BCP 47 locale identifier (UTS
 * #35), as ECMA-402's `Intl.getCanonicalLocales` checks it. So an extension singleton needs a
 * subtag of 2 to 8 characters (`fr-u` and `fr-u-x-a` are not tags), the private-use `x` at least
 * one subtag (`fr-x` is not, `fr-x-a` is), and no singleton or variant appears twice
 * (`fr-u-ca-u-nu`). A structural check only: no subtag is looked up in the IANA registry, so
 * `fr-QQ` passes, and the grandfathered tags (`i-klingon`) are refused.
 */
export function isLanguageTag(text: string): boolean {
  if (!LANGUAGE_TAG.test(text)) return false;
  try {
    return Intl.getCanonicalLocales(text).length === 1;
  } catch {
    return false;
  }
}
/** A portion count, as the language packs read it from a yield. */
const PORTIONS = /^\d+$/;

/**
 * Frontmatter values only a structured source states: written after the yield, quoted, in this
 * order. The duration keys are the ones Schema.org export reads (`prep_time: '20 min'`), each a
 * duration `@gram-lang/i18n`'s `parseDuration` reads.
 */
export interface FrontmatterExtras {
  description?: string;
  cuisine?: string;
  author?: string[];
  prep_time?: string;
  cook_time?: string;
  total_time?: string;
}

/**
 * A `---` block with, in this order and only when the metadata has the value: `title`, `slug`,
 * `date`, `published`, `lastUpdated`, `updated`, `category`, `tags`, `language`, `portions`,
 * `makes`, the `extras` (`description`, `cuisine`, `author`, `prep_time`, `cook_time`,
 * `total_time`), `source`, `image`, `image_alt`. `date` and `lastUpdated` are the days of publication
 * and modification; `published` and `updated` are their UTC instants as quoted date-times, or the
 * day when the source gives no instant. `image` is the image as the resolver maps it, else its
 * URL; `image_alt` is written only when the source has an alt text, an empty one included (it
 * marks a decorative image). `language` is the code of the language pack of the import.
 *
 * Values written unquoted are refused with a `RangeError` unless they keep to their grammar: an
 * ISO day or UTC instant (`metadataProblems`), a language tag, a portion count. A caller passing
 * them unchecked is a programming error; `importText` reports malformed metadata as a result.
 */
export function documentFrontmatter(
  meta: SourceMetadata,
  language: string,
  resolveImage: ImageResolver,
  yields: { portions?: string; makes?: string } = {},
  extras: FrontmatterExtras = {},
): string {
  const problems = metadataProblems(meta);
  if (!LANGUAGE_TAG.test(language)) problems.push(`language ${JSON.stringify(language)} is not a language tag`);
  if (yields.portions !== undefined && !PORTIONS.test(yields.portions)) problems.push('portions is not a whole number');
  if (problems.length) throw new RangeError(`frontmatter: ${problems.join('; ')}`);
  const date = meta.published?.day;
  const lastUpdated = meta.updated?.day;
  const published = meta.published?.instant ?? date;
  const updated = meta.updated?.instant ?? lastUpdated;
  const image = meta.image;
  const lines = [
    ...(meta.title ? [`title: ${q(meta.title)}`] : []),
    ...(meta.slug ? [`slug: ${q(meta.slug)}`] : []),
    ...(date ? [`date: ${date}`] : []),
    ...(published ? [`published: ${q(published)}`] : []),
    ...(lastUpdated ? [`lastUpdated: ${lastUpdated}`] : []),
    ...(updated ? [`updated: ${q(updated)}`] : []),
    // An empty category name is written (`category: ''`), as the WordPress path always has.
    ...(meta.category !== undefined ? [`category: ${q(meta.category)}`] : []),
    ...(meta.tags?.length ? [`tags: ${list(meta.tags)}`] : []),
    `language: ${language}`,
    ...(yields.portions ? [`portions: ${yields.portions}`] : []),
    ...(yields.makes ? [`makes: ${q(yields.makes)}`] : []),
    ...(extras.description ? [`description: ${q(extras.description)}`] : []),
    ...(extras.cuisine ? [`cuisine: ${q(extras.cuisine)}`] : []),
    ...(extras.author?.length ? [`author: ${list(extras.author)}`] : []),
    ...(['prep_time', 'cook_time', 'total_time'] as const).flatMap((key) => (extras[key] ? [`${key}: ${q(extras[key])}`] : [])),
    ...(meta.sourceUrl ? [`source: [${q(meta.sourceUrl)}]`] : []),
    ...(image ? [`image: ${q(resolveImage(image.url) ?? image.url)}`] : []),
    ...(image && image.alt !== null && image.alt !== undefined ? [`image_alt: ${q(image.alt)}`] : []),
  ];
  return `---\n${lines.join('\n')}\n---\n`;
}
