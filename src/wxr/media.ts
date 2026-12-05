import type { WxrDocument, WxrItem } from './types.js';

export interface MediaRef {
  attachmentId: number;
  url: string;
  /** Path relative to `wp-content/uploads/`, from `_wp_attached_file`. */
  uploadPath: string | null;
  title: string;
}

const firstMeta = (item: WxrItem, key: string): string | null => item.meta[key]?.[0] ?? null;

function toMediaRef(att: WxrItem): MediaRef {
  return {
    attachmentId: att.id,
    url: att.attachmentUrl ?? '',
    uploadPath: firstMeta(att, '_wp_attached_file'),
    title: att.title,
  };
}

/** Index attachments by id so posts can resolve `_thumbnail_id` and children. */
export function indexAttachments(doc: WxrDocument): Map<number, WxrItem> {
  return new Map(doc.items.filter((i) => i.type === 'attachment').map((i) => [i.id, i]));
}

export function featuredImage(post: WxrItem, attachments: Map<number, WxrItem>): MediaRef | null {
  const id = Number.parseInt(firstMeta(post, '_thumbnail_id') ?? '', 10);
  const att = attachments.get(id);
  return att ? toMediaRef(att) : null;
}

export function attachedMedia(post: WxrItem, attachments: Map<number, WxrItem>): MediaRef[] {
  return [...attachments.values()]
    .filter((a) => a.parentId === post.id)
    .sort((a, b) => a.id - b.id)
    .map(toMediaRef);
}
