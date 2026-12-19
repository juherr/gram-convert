/**
 * Which publishable items become corpus documents, of which kind, under which file name. Only
 * published, unprotected posts and pages whose slug the site does not exclude reach the corpus;
 * everything else left out is counted, never named.
 */
import { segmentPost } from '@wordpress-to-gram/import-text';
import { htmlToLines } from '@wordpress-to-gram/import-html';
import { safeSlug } from '../paths.js';
import type { SiteConventions } from '../site/conventions.js';
import type { PublishableDocument, PublishableItem } from '../wxr/privacy.js';
import type { ItemKind } from './provenance.js';
import type { ReportDiagnostic } from './report.js';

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
   * password-protected ones, published ones whose slug the site excludes, published ones whose
   * slug is not safe as a file name, and any other status (`pending`, `future`, `trash`, …).
   * An item counts once, under the first of these reasons in that order. Attachments, menu
   * items and other post types are not content and are not counted.
   */
  excluded: {
    drafts: number;
    private: number;
    protected: number;
    excludedSlugs: number;
    unsafeSlugs: number;
    other: number;
  };
  /** Items whose file slug was suffixed with their WordPress id to avoid a collision. */
  renamed: { wpId: number; fileSlug: string }[];
  /** One `unsafe-slug` diagnostic per item counted in `excluded.unsafeSlugs`, in export order. */
  diagnostics: ReportDiagnostic[];
}

/** The post types that are content: the others (attachments, menu items…) never reach the corpus. */
export const CONTENT_TYPES: ReadonlySet<string> = new Set(['post', 'page']);
const DRAFT_STATUSES = new Set(['draft', 'auto-draft']);

/** Recipe: a published post that segments into at least one ingredient group. */
function kindOf(item: PublishableItem, conventions: SiteConventions): ItemKind {
  if (item.type === 'page') return 'page';
  return segmentPost(htmlToLines(item.contentHtml), conventions.language).groups.length > 0 ? 'recipe' : 'article';
}

/** The item's slug when it is safe as a file name, null otherwise. */
function fileSlugOf(item: PublishableItem): string | null {
  try {
    return safeSlug(item.slug);
  } catch {
    return null;
  }
}

/**
 * Classifies the items of the publishable view. Two items of one kind with the same file slug:
 * the later one in export order takes `<slug>-<wp id>` (extended again by its id should that
 * name belong to another item of the kind) and is listed in `renamed`. A published item whose
 * slug is not safe as a file name is left out with an `unsafe-slug` diagnostic, its slug never
 * repeated.
 */
export function classifyItems(doc: PublishableDocument, conventions: SiteConventions): Classification {
  const excluded = { drafts: 0, private: 0, protected: 0, excludedSlugs: 0, unsafeSlugs: 0, other: 0 };
  const diagnostics: ReportDiagnostic[] = [];
  const kept: { item: PublishableItem; kind: ItemKind; base: string }[] = [];
  for (const item of doc.items) {
    if (!CONTENT_TYPES.has(item.type)) continue;
    if (DRAFT_STATUSES.has(item.status)) excluded.drafts += 1;
    else if (item.status === 'private') excluded.private += 1;
    else if (item.status !== 'publish') excluded.other += 1;
    else if (item.passwordProtected) excluded.protected += 1;
    else if (conventions.excludedSlugs.includes(item.slug)) excluded.excludedSlugs += 1;
    else {
      const base = fileSlugOf(item);
      if (base === null) {
        excluded.unsafeSlugs += 1;
        diagnostics.push({ wpId: item.id, code: 'unsafe-slug' });
      } else kept.push({ item, kind: kindOf(item, conventions), base });
    }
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

  return { items, excluded, renamed, diagnostics };
}
