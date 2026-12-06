import type { PublishableDocument, PublishableItem } from '../wxr/privacy.js';
import type { PostMeta } from './generate.js';

/** A `_thumbnail_id` value names an attachment only when it is a plain decimal id. */
const PLAIN_ID = /^\d+$/;

/**
 * The featured image of an item: its allow-listed `_thumbnail_id`, resolved to an attachment of
 * the export that has a URL. The alt text is the attachment's `_wp_attachment_image_alt`: null
 * when the attachment has none, kept as written (an empty string included) otherwise.
 */
function featuredImageOf(item: PublishableItem, doc: PublishableDocument): PostMeta['featuredImage'] {
  const raw = item.meta['_thumbnail_id']?.[0] ?? '';
  if (!PLAIN_ID.test(raw)) return null;
  const attachmentId = Number(raw);
  const attachment = doc.items.find((i) => i.type === 'attachment' && i.id === attachmentId);
  if (!attachment?.attachmentUrl) return null;
  return { url: attachment.attachmentUrl, alt: attachment.meta['_wp_attachment_image_alt']?.[0] ?? null, attachmentId };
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
