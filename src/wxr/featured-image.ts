/** The meta key of an attachment's alt text. */
export const ALT_TEXT_KEY = '_wp_attachment_image_alt';

/** A `_thumbnail_id` value names an attachment only when it is a plain decimal id. */
const PLAIN_ID = /^\d+$/;

/** What featured image resolution reads of an item, raw or publishable. */
export interface FeaturedImageSource {
  id: number;
  type: string;
  attachmentUrl: string | null;
  meta: Record<string, string[]>;
}

/**
 * The featured image attachment of an item: its first `_thumbnail_id`, when a plain id, resolved
 * by `itemById` to an attachment that has a URL; null otherwise.
 */
export function featuredAttachmentOf<T extends FeaturedImageSource>(
  item: FeaturedImageSource,
  itemById: (id: number) => T | undefined,
): T | null {
  const raw = item.meta['_thumbnail_id']?.[0] ?? '';
  if (!PLAIN_ID.test(raw)) return null;
  const attachment = itemById(Number(raw));
  return attachment?.type === 'attachment' && attachment.attachmentUrl ? attachment : null;
}

/** The alt text a featured image carries: its first `ALT_TEXT_KEY` value, null when it has none. */
export const altTextOf = (attachment: FeaturedImageSource): string | null => attachment.meta[ALT_TEXT_KEY]?.[0] ?? null;
