/**
 * The metadata of a WordPress item: `PostMeta` keeps it as the export states it (numeric ids,
 * local and GMT dates, terms, the featured attachment), for the provenance; `sourceMetadataOf`
 * normalises it into the source-independent `SourceMetadata` the generator reads.
 */
import type { Line } from '@wordpress-to-gram/import-html';
import type { SiteConventions } from './site/conventions.js';
import { altTextOf, featuredAttachmentOf } from './wxr/featured-image.js';
import type { PublishableDocument, PublishableItem } from './wxr/privacy.js';
import { documentFrontmatter } from '@wordpress-to-gram/import-core';
import type { Draft } from '@wordpress-to-gram/import-text';
import { generateDraft } from '@wordpress-to-gram/import-text';
import type { ImageResolver, LinkResolver, SourceDate, SourceMetadata } from '@wordpress-to-gram/import-core';

/** Public post metadata of a WordPress item; `postMetaOf` reads it from the publishable view. */
export interface PostMeta {
  id: number;
  title: string;
  slug: string;
  link: string;
  /** Site-local time, as WordPress stores it (`YYYY-MM-DD HH:MM:SS`). */
  postDate: string;
  postDateGmt: string;
  /** Site-local time, as WordPress stores it. */
  modifiedDate: string;
  modifiedDateGmt: string;
  categories: { slug: string; name: string }[];
  tags: { slug: string; name: string }[];
  /**
   * The featured attachment; `alt` is its `_wp_attachment_image_alt`, null when it has none and
   * an empty string when the source left it empty.
   */
  featuredImage: { url: string; alt: string | null; attachmentId: number } | null;
}

/**
 * The featured image of an item: its allow-listed `_thumbnail_id`, resolved to an attachment of
 * the export that has a URL. The alt text is the attachment's `_wp_attachment_image_alt`: null
 * when the attachment has none, kept as written (an empty string included) otherwise.
 */
function featuredImageOf(item: PublishableItem, doc: PublishableDocument): PostMeta['featuredImage'] {
  const attachment = featuredAttachmentOf(item, (id) => doc.items.find((i) => i.type === 'attachment' && i.id === id));
  if (!attachment?.attachmentUrl) return null;
  return { url: attachment.attachmentUrl, alt: altTextOf(attachment), attachmentId: attachment.id };
}

/** The public post metadata a document is generated from, read from the publishable view. */
export function postMetaOf(item: PublishableItem, doc: PublishableDocument): PostMeta {
  return {
    id: item.id,
    title: item.title,
    slug: item.slug,
    link: item.link,
    postDate: item.postDate,
    postDateGmt: item.postDateGmt,
    modifiedDate: item.modifiedDate,
    modifiedDateGmt: item.modifiedDateGmt,
    categories: item.categories.map((c) => ({ slug: c.slug, name: c.name })),
    tags: item.tags.map((t) => ({ slug: t.slug, name: t.name })),
    featuredImage: featuredImageOf(item, doc),
  };
}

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

/** A WordPress local and GMT date pair; absent when neither holds a date (`0000-00-00 …`). */
function sourceDateOf(local: string, gmt: string): SourceDate | undefined {
  const day = dayOf(local);
  const instant = utcOf(gmt);
  if (day === null && instant === null) return undefined;
  return { ...(day !== null ? { day } : {}), ...(instant !== null ? { instant } : {}) };
}

/**
 * The source-independent metadata of a WordPress item: its dates read as days and UTC instants
 * (a zero date is absent), the first category not ignored by the site conventions, its tag
 * names, its featured image. Empty values stay out; ids, term slugs and the attachment id stay
 * in `PostMeta`, for the provenance.
 */
export function sourceMetadataOf(meta: PostMeta, ignoredCategories: readonly string[]): SourceMetadata {
  const published = sourceDateOf(meta.postDate, meta.postDateGmt);
  const updated = sourceDateOf(meta.modifiedDate, meta.modifiedDateGmt);
  const category = meta.categories.find((c) => !ignoredCategories.includes(c.slug));
  const image = meta.featuredImage;
  return {
    ...(meta.title ? { title: meta.title } : {}),
    ...(meta.slug ? { slug: meta.slug } : {}),
    ...(meta.link ? { sourceUrl: meta.link } : {}),
    ...(published ? { published } : {}),
    ...(updated ? { updated } : {}),
    ...(category ? { category: category.name } : {}),
    ...(meta.tags.length ? { tags: meta.tags.map((t) => t.name) } : {}),
    ...(image ? { image: { url: image.url, alt: image.alt } } : {}),
  };
}

/** The frontmatter of a WordPress item: its normalised metadata, in the site's language. */
export function wordpressFrontmatter(
  meta: PostMeta,
  conventions: SiteConventions,
  resolveImage: ImageResolver,
  yields: { portions?: string; makes?: string } = {},
): string {
  return documentFrontmatter(sourceMetadataOf(meta, conventions.ignoredCategories), conventions.language.code, resolveImage, yields);
}

/** The draft of a WordPress post, from its lines and its normalised metadata. */
export function wordpressDraft(
  lines: Line[],
  meta: PostMeta,
  {
    conventions,
    resolveImage,
    resolveLink,
  }: { conventions: SiteConventions; resolveImage: ImageResolver; resolveLink?: LinkResolver },
): Draft {
  return generateDraft(lines, sourceMetadataOf(meta, conventions.ignoredCategories), {
    language: conventions.language,
    resolveImage,
    ...(resolveLink ? { resolveLink } : {}),
  });
}
