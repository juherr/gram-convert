/**
 * Which publishable items become corpus documents, of which kind, under which file name. Only
 * published, unprotected posts and pages whose slug the site does not exclude reach the corpus;
 * everything else left out is counted, never named.
 */
import { segmentPost } from '../extract/segment.js';
import { htmlToLines } from '../html/lines.js';
import { safeSlug } from '../paths.js';
import type { SiteConventions } from '../site/conventions.js';
import type { PublishableDocument, PublishableItem } from '../wxr/privacy.js';
import type { ItemKind } from './provenance.js';

export interface CorpusItem {
  item: PublishableItem;
  kind: ItemKind;
  /** File name stem, unique within the kind. */
  fileSlug: string;
}

export interface Classification {
  /** Corpus items, in export order. */
  items: CorpusItem[];
  /**
   * Posts and pages left out: drafts (`draft`, `auto-draft`), private posts, published
   * password-protected ones, published ones whose slug the site excludes, and any other status
   * (`pending`, `future`, `trash`, …). Attachments, menu items and other post types are not
   * content and are not counted.
   */
  excluded: { drafts: number; private: number; protected: number; excludedSlugs: number; other: number };
  /** Items whose file slug was suffixed with their WordPress id to avoid a collision. */
  renamed: { wpId: number; fileSlug: string }[];
}

const CONTENT_TYPES = new Set(['post', 'page']);
const DRAFT_STATUSES = new Set(['draft', 'auto-draft']);

/** Recipe: a published post that segments into at least one ingredient group. */
function kindOf(item: PublishableItem, conventions: SiteConventions): ItemKind {
  if (item.type === 'page') return 'page';
  return segmentPost(htmlToLines(item.contentHtml), conventions.language).groups.length > 0 ? 'recipe' : 'article';
}

function fileSlugOf(item: PublishableItem): string {
  try {
    return safeSlug(item.slug);
  } catch (error) {
    throw new Error(`Item ${item.id}: ${(error as Error).message}`);
  }
}

/**
 * Classifies the items of the publishable view. Two items of one kind with the same file slug:
 * the later one in export order takes `<slug>-<wp id>` (extended again by its id should that
 * name belong to another item of the kind) and is listed in `renamed`. Throws on a corpus item
 * whose slug is not safe as a file name.
 */
export function classifyItems(doc: PublishableDocument, conventions: SiteConventions): Classification {
  const excluded = { drafts: 0, private: 0, protected: 0, excludedSlugs: 0, other: 0 };
  const kept: { item: PublishableItem; kind: ItemKind; base: string }[] = [];
  for (const item of doc.items) {
    if (!CONTENT_TYPES.has(item.type)) continue;
    if (DRAFT_STATUSES.has(item.status)) excluded.drafts += 1;
    else if (item.status === 'private') excluded.private += 1;
    else if (item.status !== 'publish') excluded.other += 1;
    else if (item.passwordProtected) excluded.protected += 1;
    else if (conventions.excludedSlugs.includes(item.slug)) excluded.excludedSlugs += 1;
    else kept.push({ item, kind: kindOf(item, conventions), base: fileSlugOf(item) });
  }

  // Every base slug is reserved for its first holder before any suffix is handed out, so a
  // suffixed name never takes the slug of an item further down the export.
  const taken = new Map<ItemKind, Set<string>>();
  const firstHolder = new Map<string, number>();
  for (const { item, kind, base } of kept) {
    const key = `${kind}/${base}`;
    if (!firstHolder.has(key)) firstHolder.set(key, item.id);
    (taken.get(kind) ?? taken.set(kind, new Set()).get(kind)!).add(base);
  }

  const renamed: Classification['renamed'] = [];
  const items = kept.map(({ item, kind, base }): CorpusItem => {
    if (firstHolder.get(`${kind}/${base}`) === item.id) return { item, kind, fileSlug: base };
    const names = taken.get(kind)!;
    let fileSlug = `${base}-${item.id}`;
    while (names.has(fileSlug)) fileSlug = `${fileSlug}-${item.id}`;
    names.add(fileSlug);
    renamed.push({ wpId: item.id, fileSlug });
    return { item, kind, fileSlug };
  });

  return { items, excluded, renamed };
}
