/**
 * `migrate`: from a WXR export to the corpus on disk. Parses and classifies the export, plans
 * and acquires the media, generates and checks every item, plans the corpus against the state
 * on disk, builds the report, then applies the plan (nothing at all in a dry run).
 */
import { readFile } from 'node:fs/promises';
import { posix } from 'node:path';

import { checkFaithfulness } from '@wordpress-to-gram/import-text';
import type { FaithfulnessReport } from '@wordpress-to-gram/import-text';
import { classifyItems, CONTENT_TYPES } from '../corpus/classify.js';
import type { Classification, CorpusItem } from '../corpus/classify.js';
import { linkIndex, linkResolverFor, linkDiagnostics } from '../corpus/links.js';
import type { LinkIndex } from '../corpus/links.js';
import type { Manifest, ManifestItem } from '../corpus/manifest.js';
import { markdownDocument } from '../corpus/markdown.js';
import { planCorpus, resumeOf } from '../corpus/plan.js';
import type { CorpusPlan, GeneratedItem, PlannedFile } from '../corpus/plan.js';
import { provenanceOf } from '../corpus/provenance.js';
import type { ItemKind } from '../corpus/provenance.js';
import { buildReport, reportJson, reportMarkdown } from '../corpus/report.js';
import type { MigrationReport, ReportDiagnostic, ReportItemInput } from '../corpus/report.js';
import type { DraftDiagnostic, ImageResolver, LinkResolver } from '@wordpress-to-gram/import-text';
import { htmlToLines } from '@wordpress-to-gram/import-html';
import type { Line } from '@wordpress-to-gram/import-text';
import { postMetaOf, wordpressDraft } from '../post-meta.js';
import { runToolchain } from '@wordpress-to-gram/core';
import type { ToolchainResult } from '@wordpress-to-gram/core';
import { acquireMedia } from '../media/acquire.js';
import type { MediaFetcher } from '../media/acquire.js';
import { planMedia } from '../media/plan.js';
import type { MediaDownload, MediaPlan } from '../media/plan.js';
import { imageResolverFor } from '../media/resolve.js';
import { RECOMPUTED_SUFFIX, retainedDiagnostics } from '@wordpress-to-gram/import-core';
import type { ConversionReview } from '@wordpress-to-gram/import-core';
import type { SiteConfig } from '../site/config.js';
import type { OutputLayout, SiteConventions } from '../site/conventions.js';
import { parseWxr } from '../wxr/parse.js';
import { toPublishable } from '../wxr/privacy.js';
import type { PublishableDocument, PublishableItem } from '../wxr/privacy.js';
import type { WxrSite } from '../wxr/types.js';
import { corpusFiles, MANIFEST_FILE, readCorpusFile, readState, uploadFiles, writeCorpus } from './fs.js';

export interface MigrateOptions {
  wxrPath: string;
  outDir: string;
  config: SiteConfig;
  /** A copy of `wp-content/uploads`, or null. */
  mediaDir: string | null;
  /** Fetch the media found in no other source; the fetcher is used only then. */
  download: boolean;
  /** Plan and report without writing anything. */
  dryRun: boolean;
  /** WordPress ids or file slugs regenerated over manual corrections. */
  regenerate: string[];
  fetcher: MediaFetcher;
}

/** Timeout of one media download. */
export const DOWNLOAD_TIMEOUT_MS = 30_000;

export const URL_MAP_FILE = 'url-map.json';

const KINDS: readonly ItemKind[] = ['recipe', 'article', 'page'];
const KIND_DIRS: Readonly<Record<ItemKind, keyof OutputLayout>> = { recipe: 'recipes', article: 'articles', page: 'pages' };

/** JSON as the corpus writes it: 2-space indentation and a trailing newline. */
const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;
const text = (bytes: Uint8Array): string => new TextDecoder('utf-8').decode(bytes);
const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/**
 * The hosts the site serves its uploads from: those of the config, or else the host of the
 * export's site URL.
 */
export function siteHostsOf(config: SiteConfig, site: WxrSite): string[] {
  if (config.siteHosts.length > 0) return config.siteHosts;
  let url: URL;
  try {
    url = new URL(site.baseSiteUrl);
  } catch {
    throw new Error(`The export has no valid site URL: "${site.baseSiteUrl}"`);
  }
  return [url.hostname];
}

/** The corpus-relative paths an item may be written to. */
function itemPaths(layout: OutputLayout, kind: ItemKind, fileSlug: string) {
  const dir = layout[KIND_DIRS[kind]];
  return {
    gram: posix.join(dir, `${fileSlug}.gram`),
    md: posix.join(dir, `${fileSlug}.md`),
    review: posix.join(dir, `${fileSlug}.review.json`),
  };
}

/**
 * The internal-link index of the run, built from every corpus item before any document is
 * rendered. Each target is the item's main document as the url map records it (`resumeOf`, shared
 * with `planCorpus`): the recorded one of a kept (manual) item, otherwise its `.gram` for a recipe
 * and its `.md` for anything else.
 */
function linkIndexOf(
  doc: PublishableDocument,
  classification: Classification,
  layout: OutputLayout,
  state: { previous: Manifest | null } & Parameters<typeof resumeOf>[3],
): LinkIndex {
  const inCorpus = new Set(classification.items.map((c) => c.item.id));
  const previousById = new Map((state.previous?.items ?? []).map((entry) => [entry.wpId, entry]));
  return linkIndex({
    channelLink: doc.site.link,
    baseSiteUrl: doc.site.baseSiteUrl,
    itemUrls: doc.items.map((item) => item.link),
    targets: classification.items.map((c) => {
      const paths = itemPaths(layout, c.kind, c.fileSlug);
      const computed = c.kind === 'recipe' ? paths.gram : paths.md;
      const { mainPath } = resumeOf({ wpId: c.item.id, fileSlug: c.fileSlug }, computed, previousById.get(c.item.id), state);
      return { url: c.item.link, path: mainPath ?? computed };
    }),
    excludedUrls: doc.items.filter((item) => CONTENT_TYPES.has(item.type) && !inCorpus.has(item.id)).map((item) => item.link),
  });
}

/** The link targets of a post body: its text links and the links around its images. */
function hrefsOf(html: string): string[] {
  return htmlToLines(html).flatMap((line) => [
    ...line.links.map((link) => link.href),
    ...line.images.flatMap((img) => (img.href === null ? [] : [img.href])),
  ]);
}

export async function migrate(options: MigrateOptions): Promise<{ report: MigrationReport; plan: CorpusPlan }> {
  const { config, outDir } = options;
  const conventions = config.conventions;
  const layout = conventions.outputLayout;
  const doc = toPublishable(parseWxr(await readFile(options.wxrPath, 'utf8')));
  const classification = classifyItems(doc, conventions);
  const mediaOptions = { siteHosts: siteHostsOf(config, doc.site), baseUrl: doc.site.baseSiteUrl };
  const metas = new Map(classification.items.map((c) => [c.item.id, postMetaOf(c.item, doc)]));
  const metaOf = (c: CorpusItem) => metas.get(c.item.id)!;

  // Media are planned once per kind, so a file name belongs to one upload within a directory.
  const mediaPlans = new Map<ItemKind, MediaPlan>();
  for (const kind of KINDS) {
    const sources = classification.items
      .filter((c) => c.kind === kind)
      .map((c) => ({ slug: c.fileSlug, kind, html: c.item.contentHtml, featured: metaOf(c).featuredImage?.url ?? null }));
    const dir = layout[KIND_DIRS[kind]];
    mediaPlans.set(kind, planMedia(sources, { ...mediaOptions, imagePath: (_, file) => posix.join(dir, layout.images, file) }));
  }
  const downloads = distinctByPath([...mediaPlans.values()].flatMap((p) => p.downloads));

  const plannedPaths = classification.items.flatMap((c) => {
    const paths = itemPaths(layout, c.kind, c.fileSlug);
    return c.kind === 'recipe' ? [paths.gram, paths.md, paths.review] : [paths.md];
  });
  const { previous, diskHashes } = await readState(outDir, [...plannedPaths, ...downloads.map((d) => d.path)]);
  const recordedMedia = previous?.media ?? {};

  const media = await acquireMedia(downloads, {
    corpus: corpusFiles(outDir),
    recordedHash: (path) => (Object.hasOwn(recordedMedia, path) ? recordedMedia[path]! : null),
    local: options.mediaDir === null ? null : uploadFiles(options.mediaDir, mediaOptions.baseUrl),
    fetcher: options.download ? options.fetcher : null,
    userAgent: conventions.userAgent,
    timeoutMs: DOWNLOAD_TIMEOUT_MS,
  });
  // A file already on disk stays a local image, even when no source gave its bytes this run.
  const available = new Set([
    ...media.filter((m) => m.origin !== 'missing').map((m) => m.path),
    ...downloads.filter((d) => (diskHashes.get(d.path) ?? null) !== null).map((d) => d.path),
  ]);

  const regenerate = new Set(options.regenerate);
  const links = linkIndexOf(doc, classification, layout, { previous, diskHashes, regenerate });
  const diagnostics: ReportDiagnostic[] = [];
  const generated: GeneratedItem[] = [];
  const checks = new Map<number, ReportItemInput>();
  const resolvers = new Map<number, ImageResolver>();
  for (const c of classification.items) {
    const resolveImage = imageResolverFor(mediaPlans.get(c.kind)!, available, mediaOptions, layout[KIND_DIRS[c.kind]]);
    resolvers.set(c.item.id, resolveImage);
    const { files, check } = generateItem(c, metaOf(c), conventions, resolveImage, links);
    generated.push({ corpus: c, files });
    checks.set(c.item.id, check);
    diagnostics.push(...linkDiagnostics(c.item.id, hrefsOf(c.item.contentHtml), links, c.item.link));
  }

  const plan = planCorpus({ generated, media, previous, diskHashes, regenerate });

  // A kept (manual) item is checked as it stands on disk, not as it would be generated; the
  // generated diagnostics only stand in for those its review fails to record.
  const byId = new Map(classification.items.map((c) => [c.item.id, c]));
  for (const status of plan.statuses) {
    if (status.status !== 'kept (manual)') continue;
    const c = byId.get(status.wpId)!;
    const entry = previousEntry(previous, status.wpId);
    const generatedDiagnostics = checks.get(status.wpId)?.diagnostics ?? [];
    const check = await recheckFromDisk(outDir, c, entry, layout, conventions, resolvers.get(status.wpId)!, links, generatedDiagnostics);
    checks.set(status.wpId, check);
  }

  const report = buildReport({
    classification,
    plan,
    media,
    available,
    items: plan.statuses.map((s) => checks.get(s.wpId)!),
    diagnostics,
  });

  if (!options.dryRun) {
    await writeCorpus(outDir, [
      ...plan.writes,
      { path: MANIFEST_FILE, content: json(plan.manifest) },
      { path: URL_MAP_FILE, content: json(plan.urlMap) },
      { path: posix.join(layout.reports, 'migration.json'), content: reportJson(report) },
      { path: posix.join(layout.reports, 'migration.md'), content: reportMarkdown(report) },
    ]);
  }
  return { report, plan };
}

function distinctByPath(downloads: MediaDownload[]): MediaDownload[] {
  const seen = new Set<string>();
  return downloads.filter((d) => !seen.has(d.path) && seen.add(d.path));
}

function previousEntry(previous: Manifest | null, wpId: number): ManifestItem {
  const entry = previous?.items.find((i) => i.wpId === wpId);
  if (entry === undefined) throw new Error(`Item ${wpId}: kept (manual) without a manifest entry`);
  return entry;
}

/**
 * The files of one item and the checks of what was generated. A recipe whose draft is no recipe
 * (`DraftFailure`, which classification rules out) is an item error, so it is blocking.
 * Exported for its tests.
 */
export function generateItem(
  c: CorpusItem,
  meta: ReturnType<typeof postMetaOf>,
  conventions: SiteConventions,
  resolveImage: ImageResolver,
  links: LinkIndex,
): { files: PlannedFile[]; check: ReportItemInput } {
  const paths = itemPaths(conventions.outputLayout, c.kind, c.fileSlug);
  const wpId = c.item.id;
  // Links are only written to the `.md`, which sits next to the recipe's `.gram`.
  const resolveLink = linkResolverFor(links, paths.md, c.item.link);
  if (c.kind !== 'recipe') {
    const content = markdownDocument(c.item, meta, conventions, resolveImage, resolveLink);
    return {
      files: [{ path: paths.md, content }],
      check: { wpId, documents: [{ path: paths.md, content }], toolchain: null, faithfulness: null, losses: [] },
    };
  }
  // The post is read into lines once, for the draft and for its check.
  const lines = htmlToLines(c.item.contentHtml);
  const draft = wordpressDraft(lines, meta, { conventions, resolveImage, resolveLink });
  const files: PlannedFile[] = [{ path: paths.gram, content: draft.gram }];
  if (draft.article.trim() !== '') files.push({ path: paths.md, content: draft.article });
  files.push({ path: paths.review, content: json({ review: draft.review, provenance: provenanceOf(c.item, meta, c.kind) }) });
  const toolchain = runToolchain(draft.gram);
  const faithfulness = checkRecipe(lines, draft.gram, draft.article, draft.review, conventions, resolveImage, resolveLink);
  return {
    files,
    check: {
      wpId,
      documents: files.filter((f) => f.path !== paths.review).map((f) => ({ path: f.path, content: f.content as string })),
      toolchain,
      faithfulness,
      losses: draft.review.losses,
      // Open, as the review written with them records them; a kept (manual) item reads its own.
      diagnostics: draft.diagnostics,
      interpretations: draft.review.interpretations,
      acceptedWarnings: draft.review.acceptedWarnings,
      ...errorField(draft.failures),
    },
  };
}

function checkRecipe(
  lines: Line[],
  gramSource: string,
  articleMarkdown: string,
  review: ConversionReview,
  conventions: SiteConventions,
  resolveImage: ImageResolver,
  resolveLink: LinkResolver,
): FaithfulnessReport {
  return checkFaithfulness(
    { lines, gramSource, articleMarkdown, review },
    { pack: conventions.language, resolveImage, resolveLink },
  );
}

/**
 * The checks of a kept (manual) item, on its files as they stand on disk: the `.gram`, the `.md`
 * (empty when absent) and the `review` field of the `.review.json`. A missing or unreadable file
 * is a reported error on the item, never a crash.
 *
 * The diagnostics are those the retained review records, open and resolved. A review that records
 * none (written before the field, or not readable at all) or an unreadable list falls back on
 * `generated`, the diagnostics of the item's draft for this run, all open and marked
 * (`RECOMPUTED_SUFFIX`), so an older review never reads as everything resolved.
 */
async function recheckFromDisk(
  outDir: string,
  c: CorpusItem,
  entry: ManifestItem,
  layout: OutputLayout,
  conventions: SiteConventions,
  resolveImage: ImageResolver,
  links: LinkIndex,
  generated: readonly DraftDiagnostic[],
): Promise<ReportItemInput> {
  const recorded = Object.keys(entry.files);
  const defaults = itemPaths(layout, entry.kind, entry.fileSlug);
  const pathOf = (extension: string, fallback: string) => recorded.find((p) => p.endsWith(extension)) ?? fallback;
  const errors: ItemFailure[] = [];
  const documents: ReportItemInput['documents'] = [];
  const readDocument = async (path: string): Promise<string | null> => {
    const bytes = await readCorpusFile(outDir, path);
    if (bytes === null) return null;
    const content = text(bytes);
    documents.push({ path, content });
    return content;
  };

  if (c.kind !== 'recipe') {
    const mdPath = pathOf('.md', defaults.md);
    if ((await readDocument(mdPath)) === null) errors.push({ code: 'file-missing', detail: `${mdPath} is missing` });
    return { wpId: c.item.id, documents, toolchain: null, faithfulness: null, losses: [], ...errorField(errors) };
  }

  const gramPath = pathOf('.gram', defaults.gram);
  const reviewPath = pathOf('.review.json', defaults.review);
  const gram = await readDocument(gramPath);
  const articlePath = pathOf('.md', defaults.md);
  const article = (await readDocument(articlePath)) ?? '';
  if (gram === null) errors.push({ code: 'file-missing', detail: `${gramPath} is missing` });
  const review = await readReview(outDir, reviewPath, errors);

  let toolchain: ToolchainResult | null = null;
  let faithfulness: FaithfulnessReport | null = null;
  if (gram !== null) toolchain = runToolchain(gram);
  if (gram !== null && review !== null) {
    try {
      faithfulness = checkRecipe(htmlToLines(c.item.contentHtml), gram, article, review, conventions, resolveImage, linkResolverFor(links, articlePath, c.item.link));
    } catch (err) {
      errors.push({ code: 'check-failed', detail: `the faithfulness check failed on the files on disk: ${message(err)}` });
    }
  }
  const losses = Array.isArray(review?.losses) ? review.losses.filter((l): l is string => typeof l === 'string') : [];
  const interpretations = retainedEntries(review?.interpretations, 'source', 'as');
  const acceptedWarnings = retainedEntries(review?.acceptedWarnings, 'code', 'reason');
  const retained = retainedDiagnostics(review);
  const diagnostics =
    retained.status === 'recorded'
      ? { diagnostics: retained.open, resolvedDiagnostics: retained.resolved }
      : { diagnostics: generated.map((d) => ({ code: d.code, detail: `${d.detail}${RECOMPUTED_SUFFIX[retained.status]}` })) };
  return {
    wpId: c.item.id,
    documents,
    toolchain,
    faithfulness,
    losses,
    interpretations,
    acceptedWarnings,
    ...diagnostics,
    ...errorField(errors),
  };
}

/**
 * The entries of a retained review list that carry a string under both keys, reduced to them and
 * in their order; an entry of another shape is ignored, as a loss that is not a string is.
 */
function retainedEntries<A extends string, B extends string>(entries: unknown, a: A, b: B): (Record<A, string> & Record<B, string>)[] {
  if (!Array.isArray(entries)) return [];
  return entries.flatMap((x: unknown) => {
    if (typeof x !== 'object' || x === null) return [];
    const fields = x as Record<string, unknown>;
    const first = fields[a];
    const second = fields[b];
    if (typeof first !== 'string' || typeof second !== 'string') return [];
    return [{ [a]: first, [b]: second } as Record<A, string> & Record<B, string>];
  });
}

/** The `review` field of a hand-edited `.review.json`, or null with the reason added to `errors`. */
async function readReview(outDir: string, path: string, errors: ItemFailure[]): Promise<ConversionReview | null> {
  const bytes = await readCorpusFile(outDir, path);
  if (bytes === null) {
    errors.push({ code: 'file-missing', detail: `${path} is missing` });
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text(bytes));
  } catch (err) {
    errors.push({ code: 'review-unreadable', detail: `${path} does not parse: ${message(err)}` });
    return null;
  }
  const review = typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>)['review'] : undefined;
  if (typeof review !== 'object' || review === null || Array.isArray(review)) {
    errors.push({ code: 'review-unreadable', detail: `${path} has no "review" object` });
    return null;
  }
  return review as ConversionReview;
}

type ItemFailure = NonNullable<ReportItemInput['failures']>[number];

/** The item's error (its causes' details joined) and those causes, or nothing. */
function errorField(errors: ItemFailure[]): Pick<ReportItemInput, 'error' | 'failures'> {
  return errors.length === 0 ? {} : { error: errors.map((e) => e.detail).join('; '), failures: errors };
}
