/**
 * The corpus plan: from the generated items, the acquired media and the existing state (the
 * previous manifest and the hashes of the files on disk), the files to write, each item's resume
 * status, the new manifest and the URL map. Pure: reading the state and applying the plan are
 * the CLI's adapters.
 *
 * The item is the unit of resume. An item whose recorded files differ on disk (or were deleted)
 * is `kept (manual)` whole and keeps its previous hashes, so it stays detected as manual. A
 * planned path on disk that the manifest does not record for that item is never overwritten: the
 * item is `kept (unrecorded)` and gets no manifest entry of its own. `regenerate` (WordPress ids
 * as strings, or file slugs) overrides both rules for the items it names. Media follow the same
 * rules, path by path; `regenerate` does not name media.
 *
 * Orphaned items (recorded, no longer in the input) are never deleted: their files stay on disk,
 * so they stay recorded in the new manifest, after the items of the input. Orphaned media too.
 */
import type { AcquiredMedia } from '../media/acquire.js';
import type { CorpusItem } from './classify.js';
import { diskHashOf, isManual, sha256 } from './manifest.js';
import type { Manifest, ManifestItem } from './manifest.js';
import type { ItemKind } from './provenance.js';

export interface PlannedFile {
  /** Path relative to the corpus root. */
  path: string;
  content: string | Uint8Array;
}

/**
 * A corpus item with the files generated for it: a recipe's `.gram`, `.md` (when the article
 * has content) and `.review.json`; an article's or a page's `.md`.
 */
export interface GeneratedItem {
  corpus: CorpusItem;
  files: PlannedFile[];
}

export type ItemStatus = 'new' | 'updated' | 'unchanged' | 'kept (manual)' | 'kept (unrecorded)';
export type MediaStatus = ItemStatus | 'missing';

export interface UrlMapEntry {
  wpId: number;
  /** The historical URL. */
  url: string;
  /** The item's main document: its `.gram` for a recipe, its `.md` otherwise. */
  path: string;
}

export interface CorpusPlan {
  /** Files to write, items in export order then media; nothing `unchanged` or kept. */
  writes: PlannedFile[];
  statuses: { wpId: number; kind: ItemKind; fileSlug: string; status: ItemStatus }[];
  /** One per distinct media path, in input order. */
  mediaStatuses: { path: string; url: string; status: MediaStatus }[];
  orphaned: ManifestItem[];
  /** Recorded media paths no longer acquired; still recorded, never deleted. */
  orphanedMedia: string[];
  manifest: Manifest;
  /** Every item of the input, kept ones included, in export order. */
  urlMap: UrlMapEntry[];
}

export interface CorpusPlanInput {
  generated: GeneratedItem[];
  /** As `acquireMedia` returns them: a path may repeat, once per post using the upload. */
  media: AcquiredMedia[];
  previous: Manifest | null;
  /** Disk hash (`null` when absent) of every planned path and every recorded path. */
  diskHashes: ReadonlyMap<string, string | null>;
  regenerate: ReadonlySet<string>;
}

export function planCorpus(input: CorpusPlanInput): CorpusPlan {
  const { generated, previous, diskHashes } = input;
  const previousById = new Map((previous?.items ?? []).map((entry) => [entry.wpId, entry]));
  const writes: PlannedFile[] = [];
  const statuses: CorpusPlan['statuses'] = [];
  const items: ManifestItem[] = [];
  const urlMap: UrlMapEntry[] = [];

  for (const { corpus, files } of generated) {
    const wpId = corpus.item.id;
    const { kind, fileSlug } = corpus;
    const prev = previousById.get(wpId);
    previousById.delete(wpId);
    const hashes = Object.fromEntries(files.map((f) => [f.path, sha256(f.content)]));
    const { named, keptManual, mainPath } = resumeOf({ wpId, fileSlug }, mainDocument(kind, Object.keys(hashes)), prev, input);
    let status: ItemStatus;

    if (keptManual) {
      status = 'kept (manual)';
      items.push(prev!);
    } else if (
      !named &&
      files.some((f) => !(prev !== undefined && Object.hasOwn(prev.files, f.path)) && diskHashOf(diskHashes, f.path) !== null)
    ) {
      status = 'kept (unrecorded)';
      if (prev !== undefined) items.push(prev);
    } else {
      const toWrite = files.filter((f) => diskHashOf(diskHashes, f.path) !== hashes[f.path]);
      if (prev === undefined) status = 'new';
      else status = toWrite.length === 0 && sameHashes(prev.files, hashes) ? 'unchanged' : 'updated';
      writes.push(...toWrite);
      items.push({ wpId, kind, fileSlug, url: corpus.item.link, files: hashes });
    }

    statuses.push({ wpId, kind, fileSlug, status });
    if (mainPath === undefined) throw new Error(`Item ${wpId}: no main document among its files`);
    urlMap.push({ wpId, url: corpus.item.link, path: mainPath });
  }

  const orphaned = [...previousById.values()];
  const { mediaWrites, mediaStatuses, media, orphanedMedia } = planMedia(input);
  return {
    writes: [...writes, ...mediaWrites],
    statuses,
    mediaStatuses,
    orphaned,
    orphanedMedia,
    manifest: { version: 1, items: [...items, ...orphaned], media },
    urlMap,
  };
}

/**
 * What the resume rules decide about an item from the state alone, before it is generated:
 * whether `regenerate` names it, whether it is `kept (manual)`, and the main document the url map
 * records and links point at. A kept (manual) item keeps its recorded main document (of its
 * recorded kind), whatever its file slug, kind or the layout are now; any other item, `kept
 * (unrecorded)` included, has the main document computed for this run (`computedMain`).
 */
export function resumeOf(
  item: { wpId: number; fileSlug: string },
  computedMain: string | undefined,
  prev: ManifestItem | undefined,
  state: Pick<CorpusPlanInput, 'diskHashes' | 'regenerate'>,
): { named: boolean; keptManual: boolean; mainPath: string | undefined } {
  const named = state.regenerate.has(String(item.wpId)) || state.regenerate.has(item.fileSlug);
  const keptManual = !named && prev !== undefined && isManual(prev, state.diskHashes);
  const mainPath = keptManual ? (mainDocument(prev.kind, Object.keys(prev.files)) ?? computedMain) : computedMain;
  return { named, keptManual, mainPath };
}

function planMedia({ media: acquired, previous, diskHashes }: CorpusPlanInput) {
  const recorded = previous?.media ?? {};
  const mediaWrites: PlannedFile[] = [];
  const mediaStatuses: CorpusPlan['mediaStatuses'] = [];
  const media: Record<string, string> = {};
  const seen = new Set<string>();

  for (const { path, url, bytes } of acquired) {
    if (seen.has(path)) continue;
    seen.add(path);
    const prevHash = Object.hasOwn(recorded, path) ? recorded[path] : undefined;
    const disk = diskHashOf(diskHashes, path);
    const hash = bytes === null ? null : sha256(bytes);
    let status: MediaStatus;
    if (prevHash !== undefined) {
      if (disk !== prevHash) status = 'kept (manual)';
      else if (hash === null || hash === prevHash) status = 'unchanged';
      else status = 'updated';
      media[path] = status === 'updated' && hash !== null ? hash : prevHash;
    } else if (disk !== null) {
      status = 'kept (unrecorded)';
    } else if (hash === null) {
      status = 'missing';
    } else {
      status = 'new';
      media[path] = hash;
    }
    if ((status === 'new' || status === 'updated') && bytes !== null) mediaWrites.push({ path, content: bytes });
    mediaStatuses.push({ path, url, status });
  }

  const orphanedMedia = Object.keys(recorded).filter((path) => !seen.has(path));
  for (const path of orphanedMedia) media[path] = recorded[path]!;
  return { mediaWrites, mediaStatuses, media, orphanedMedia };
}

/** The main document among an item's paths: its `.gram` for a recipe, its `.md` otherwise. */
function mainDocument(kind: ItemKind, paths: string[]): string | undefined {
  const extension = kind === 'recipe' ? '.gram' : '.md';
  return paths.find((path) => path.endsWith(extension));
}

function sameHashes(a: Record<string, string>, b: Record<string, string>): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && a[key] === b[key]);
}
