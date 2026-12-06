/**
 * The frontmatter of every generated document: the keys Gram knows, plus the few astro-gram
 * hides from the rendered byline (`slug`, `image`, `image_alt`), and the `published` and
 * `updated` dates astro-gram reads for its JSON-LD. WordPress provenance (ids, term slugs,
 * permalink) goes to the review file, never here.
 */
import type { SiteConventions } from '../site/conventions.js';
import type { ImageResolver, PostMeta } from './generate.js';

/**
 * Line breaks and control characters, with the spaces around them: in a frontmatter value they
 * could close the quoted scalar or the block, so each run becomes one space.
 */
const CONTROL_RUN = /[ \p{Cc}\p{Zl}\p{Zp}]*[\p{Cc}\p{Zl}\p{Zp}][ \p{Cc}\p{Zl}\p{Zp}]*/gu;
export const oneLine = (v: string) => v.replace(CONTROL_RUN, ' ');
const q = (v: string) => `'${oneLine(v).replace(/'/g, "''")}'`;
const list = (vs: string[]) => `[${vs.map(q).join(', ')}]`;

/** WordPress local date (`YYYY-MM-DD HH:MM:SS`) to its day; null when the export holds none. */
const WP_DATE = /^(\d{4})-(\d{2})-(\d{2})(?: \d{2}:\d{2}:\d{2})?$/;
function dayOf(wp: string): string | null {
  const m = WP_DATE.exec(wp);
  if (!m || m.slice(1).some((part) => Number(part) === 0)) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

/** WordPress GMT date (`YYYY-MM-DD HH:MM:SS`) to an ISO 8601 UTC date-time; null when unset. */
const WP_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/;
function utcOf(wpGmt: string): string | null {
  const m = WP_DATE_TIME.exec(wpGmt);
  if (!m || m.slice(1, 4).some((part) => Number(part) === 0)) return null;
  return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`;
}

/**
 * A `---` block with, in this order and only when the source has the value: `title`, `slug`,
 * `date`, `published`, `lastUpdated`, `updated`, `category`, `tags`, `language`, `portions`,
 * `makes`, `source`, `image`, `image_alt`. `date` and `lastUpdated` are the local days of
 * publication and modification; `published` and `updated` are the same instants as quoted UTC
 * date-times from the GMT dates, or the local day when the GMT date is unset. `image` is the
 * featured image as the resolver maps it, else its URL; `image_alt` is written only when the
 * source has an alt text, an empty one included (it marks a decorative image).
 */
export function documentFrontmatter(
  meta: PostMeta,
  conventions: SiteConventions,
  resolveImage: ImageResolver,
  yields: { portions?: string; makes?: string } = {},
): string {
  const category = meta.categories.find((c) => !conventions.ignoredCategories.includes(c.slug));
  const date = dayOf(meta.postDate);
  const lastUpdated = dayOf(meta.modifiedDate);
  const published = utcOf(meta.postDateGmt) ?? date;
  const updated = utcOf(meta.modifiedDateGmt) ?? lastUpdated;
  const image = meta.featuredImage;
  const lines = [
    ...(meta.title ? [`title: ${q(meta.title)}`] : []),
    ...(meta.slug ? [`slug: ${q(meta.slug)}`] : []),
    ...(date ? [`date: ${date}`] : []),
    ...(published ? [`published: ${q(published)}`] : []),
    ...(lastUpdated ? [`lastUpdated: ${lastUpdated}`] : []),
    ...(updated ? [`updated: ${q(updated)}`] : []),
    ...(category ? [`category: ${q(category.name)}`] : []),
    ...(meta.tags.length ? [`tags: ${list(meta.tags.map((t) => t.name))}`] : []),
    `language: ${conventions.language.code}`,
    ...(yields.portions ? [`portions: ${yields.portions}`] : []),
    ...(yields.makes ? [`makes: ${q(yields.makes)}`] : []),
    ...(meta.link ? [`source: [${q(meta.link)}]`] : []),
    ...(image ? [`image: ${q(resolveImage(image.url) ?? image.url)}`] : []),
    ...(image && image.alt !== null ? [`image_alt: ${q(image.alt)}`] : []),
  ];
  return `---\n${lines.join('\n')}\n---\n`;
}
