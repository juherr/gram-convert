/**
 * The frontmatter of every generated document: the keys Gram knows, plus the few astro-gram
 * hides from the rendered byline (`slug`, `image`, `image_alt`), and the `published` and
 * `updated` dates astro-gram reads for its JSON-LD. The source's native identifiers go to its
 * provenance, never here.
 */
import type { ImageResolver, SourceMetadata } from './metadata.js';

/**
 * Line breaks and control characters, with the spaces around them: in a frontmatter value they
 * could close the quoted scalar or the block, so each run becomes one space.
 */
const CONTROL_RUN = /[ \p{Cc}\p{Zl}\p{Zp}]*[\p{Cc}\p{Zl}\p{Zp}][ \p{Cc}\p{Zl}\p{Zp}]*/gu;
export const oneLine = (v: string) => v.replace(CONTROL_RUN, ' ');
const q = (v: string) => `'${oneLine(v).replace(/'/g, "''")}'`;
const list = (vs: string[]) => `[${vs.map(q).join(', ')}]`;

/**
 * A `---` block with, in this order and only when the metadata has the value: `title`, `slug`,
 * `date`, `published`, `lastUpdated`, `updated`, `category`, `tags`, `language`, `portions`,
 * `makes`, `source`, `image`, `image_alt`. `date` and `lastUpdated` are the days of publication
 * and modification; `published` and `updated` are their UTC instants as quoted date-times, or the
 * day when the source gives no instant. `image` is the image as the resolver maps it, else its
 * URL; `image_alt` is written only when the source has an alt text, an empty one included (it
 * marks a decorative image). `language` is the code of the language pack of the import.
 */
export function documentFrontmatter(
  meta: SourceMetadata,
  language: string,
  resolveImage: ImageResolver,
  yields: { portions?: string; makes?: string } = {},
): string {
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
    ...(meta.category ? [`category: ${q(meta.category)}`] : []),
    ...(meta.tags?.length ? [`tags: ${list(meta.tags)}`] : []),
    `language: ${language}`,
    ...(yields.portions ? [`portions: ${yields.portions}`] : []),
    ...(yields.makes ? [`makes: ${q(yields.makes)}`] : []),
    ...(meta.sourceUrl ? [`source: [${q(meta.sourceUrl)}]`] : []),
    ...(image ? [`image: ${q(resolveImage(image.url) ?? image.url)}`] : []),
    ...(image && image.alt !== null && image.alt !== undefined ? [`image_alt: ${q(image.alt)}`] : []),
  ];
  return `---\n${lines.join('\n')}\n---\n`;
}
