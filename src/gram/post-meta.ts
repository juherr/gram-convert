import { altTextOf, featuredAttachmentOf } from '../wxr/featured-image.js';
import type { PublishableDocument, PublishableItem } from '../wxr/privacy.js';
import type { PostMeta } from './generate.js';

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
