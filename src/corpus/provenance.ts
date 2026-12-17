/**
 * WordPress provenance of a corpus item, written to its review file rather than to the
 * frontmatter: ids, the historical URL, GMT dates with time, term slugs and dropped meta keys.
 */
import type { PostMeta } from '../gram/post-meta.js';
import type { PublishableItem } from '../wxr/privacy.js';

export type ItemKind = 'recipe' | 'article' | 'page';

export interface Provenance {
  wpId: number;
  kind: ItemKind;
  /** The historical URL, as the export gives it. */
  url: string;
  /** Path of the historical URL; empty when the export's link is not a URL. */
  permalinkPath: string;
  /** ISO 8601 UTC (`YYYY-MM-DDTHH:MM:SSZ`); empty when the export holds no date. */
  postDateGmt: string;
  modifiedDateGmt: string;
  /** Category slugs, every one of them (ignored categories included). */
  categories: string[];
  /** Tag slugs. */
  tags: string[];
  featuredAttachmentId: number | null;
  /** Meta keys the allow-list removed, as `toPublishable` lists them. */
  droppedMetaKeys: string[];
}

const WP_DATE_TIME = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})$/;

/** WordPress GMT date to ISO 8601 UTC; empty for a missing or zero date, never guessed. */
function isoGmt(wp: string): string {
  const m = WP_DATE_TIME.exec(wp);
  if (!m || m[1] === '0000-00-00') return '';
  return `${m[1]}T${m[2]}Z`;
}

function pathOf(link: string): string {
  try {
    return new URL(link).pathname;
  } catch {
    return '';
  }
}

export function provenanceOf(item: PublishableItem, meta: PostMeta, kind: ItemKind): Provenance {
  return {
    wpId: item.id,
    kind,
    url: item.link,
    permalinkPath: pathOf(item.link),
    postDateGmt: isoGmt(item.postDateGmt),
    modifiedDateGmt: isoGmt(item.modifiedDateGmt),
    categories: item.categories.map((c) => c.slug),
    tags: item.tags.map((t) => t.slug),
    featuredAttachmentId: meta.featuredImage?.attachmentId ?? null,
    droppedMetaKeys: [...item.droppedMetaKeys],
  };
}
