import type { FaithfulnessError, FaithfulnessReport } from '../check/faithfulness.js';
import type { ToolchainResult } from '../gram/toolchain.js';
import type { AcquiredMedia } from '../media/acquire.js';
import { localImageRefs } from '../media/resolve.js';
import type { Classification } from './classify.js';
import type { CorpusPlan, ItemStatus, MediaStatus } from './plan.js';
import type { ItemKind } from './provenance.js';

/**
 * Migration report: what was written, kept or left out, and what the checks found. Built from
 * the corpus items only: an excluded item (draft, private, protected, excluded slug) reaches it
 * as a count, never by title, slug or URL.
 */

/** Per written item: its documents as written or kept on disk, and the checks run on them. */
export interface ReportItemInput {
  wpId: number;
  /** Corpus-root-relative path and content of each document of the item (`.gram`, `.md`). */
  documents: { path: string; content: string }[];
  /** Recipes only; null for articles and pages, or when the toolchain could not run. */
  toolchain: ToolchainResult | null;
  /** Recipes only; null for articles and pages, or when the check could not run. */
  faithfulness: FaithfulnessReport | null;
  /** The losses the item's review declares; empty outside recipes. */
  losses: string[];
  /** A reported error on the item, e.g. a hand-edited `.review.json` that does not parse. */
  error?: string;
}

export interface ReportInput {
  classification: Classification;
  plan: CorpusPlan;
  /** One result per distinct media path, as `acquireMedia` returned them. */
  media: AcquiredMedia[];
  /**
   * Corpus-root-relative paths present after the run: the acquired media and the planned media
   * already on disk (the set the image resolver was built from).
   */
  available: ReadonlySet<string>;
  /** One entry per item of `plan.statuses`. */
  items: ReportItemInput[];
}

export interface ReportItem {
  wpId: number;
  kind: ItemKind;
  fileSlug: string;
  status: ItemStatus;
  /** `failed` when the official toolchain rejects the document; null outside recipes. */
  toolchain: 'ok' | 'failed' | null;
  /** Error codes counted (keys sorted) and the errors in check order; null outside recipes. */
  faithfulness: { codes: Record<string, number>; errors: FaithfulnessError[] } | null;
  losses: string[];
  /** Corpus-root-relative paths referenced by the item's documents and not available. */
  missingImages: string[];
  error?: string;
}

export interface MigrationReport {
  totals: Record<string, number>;
  excluded: Classification['excluded'];
  renamed: Classification['renamed'];
  items: ReportItem[];
  orphaned: { wpId: number; fileSlug: string }[];
  media: {
    copied: number;
    downloaded: number;
    fromCorpus: number;
    missing: { url: string; error?: string }[];
    statuses: Record<MediaStatus, number>;
    orphaned: string[];
  };
  /** Meta keys dropped by the privacy allow-list, keys sorted, counted over written items. */
  droppedMetaKeys: Record<string, number>;
  /** Approved comments of the written items: a count, never their content. */
  comments: number;
}

const KINDS: readonly ItemKind[] = ['recipe', 'article', 'page'];
const ITEM_STATUSES: readonly ItemStatus[] = ['new', 'updated', 'unchanged', 'kept (manual)', 'kept (unrecorded)'];
const MEDIA_STATUSES: readonly MediaStatus[] = [...ITEM_STATUSES, 'missing'];

const sortedCounts = (keys: Iterable<string>): Record<string, number> => {
  const counts = new Map<string, number>();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  return Object.fromEntries([...counts].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
};

const dirOf = (path: string): string => {
  const slash = path.lastIndexOf('/');
  return slash < 0 ? '' : path.slice(0, slash + 1);
};

const missingImagesOf = (documents: ReportItemInput['documents'], available: ReadonlySet<string>): string[] => {
  const missing = new Set<string>();
  for (const { path, content } of documents) {
    for (const ref of localImageRefs(content)) {
      const target = dirOf(path) + ref;
      if (!available.has(target)) missing.add(target);
    }
  }
  return [...missing];
};

const isInError = (item: ReportItem): boolean =>
  item.toolchain === 'failed' || (item.faithfulness?.errors.length ?? 0) > 0 || item.error !== undefined;

const redactionLoss = (n: number): string => `${n} e-mail address${n === 1 ? '' : 'es'} redacted`;

export function buildReport(input: ReportInput): MigrationReport {
  const checks = new Map(input.items.map((i) => [i.wpId, i]));
  const redactions = new Map(input.classification.items.map((c) => [c.item.id, c.item.redactedEmails]));
  const planned = new Set(input.plan.statuses.map((s) => s.wpId));
  for (const check of input.items) {
    if (!planned.has(check.wpId)) throw new Error(`Item ${check.wpId}: not in the plan`);
  }

  const items = input.plan.statuses.map((s): ReportItem => {
    const check = checks.get(s.wpId);
    if (check === undefined) throw new Error(`Item ${s.wpId}: no report input`);
    const recipe = s.kind === 'recipe';
    const toolchain = recipe && check.toolchain !== null ? (check.toolchain.parseError === null ? 'ok' : 'failed') : null;
    const faithfulness =
      recipe && check.faithfulness !== null
        ? { codes: sortedCounts(check.faithfulness.errors.map((e) => e.code)), errors: check.faithfulness.errors }
        : null;
    const redacted = redactions.get(s.wpId) ?? 0;
    return {
      wpId: s.wpId,
      kind: s.kind,
      fileSlug: s.fileSlug,
      status: s.status,
      toolchain,
      faithfulness,
      losses: redacted > 0 ? [...check.losses, redactionLoss(redacted)] : check.losses,
      missingImages: missingImagesOf(check.documents, input.available),
      ...(check.error === undefined ? {} : { error: check.error }),
    };
  });

  const totals: Record<string, number> = { items: items.length };
  for (const kind of KINDS) totals[`kind:${kind}`] = items.filter((i) => i.kind === kind).length;
  for (const status of ITEM_STATUSES) totals[`status:${status}`] = items.filter((i) => i.status === status).length;
  totals['toolchain:failed'] = items.filter((i) => i.toolchain === 'failed').length;
  totals['faithfulness:failed'] = items.filter((i) => (i.faithfulness?.errors.length ?? 0) > 0).length;
  totals['errors'] = items.filter((i) => i.error !== undefined).length;
  totals['orphaned'] = input.plan.orphaned.length;

  const written = input.classification.items.filter((c) => planned.has(c.item.id)).map((c) => c.item);
  totals['emails:redacted'] = written.reduce((n, i) => n + i.redactedEmails, 0);

  const byPath = new Map<string, AcquiredMedia>();
  for (const m of input.media) if (!byPath.has(m.path)) byPath.set(m.path, m);
  const acquired = [...byPath.values()];
  const mediaStatuses = Object.fromEntries(MEDIA_STATUSES.map((st) => [st, 0])) as Record<MediaStatus, number>;
  for (const m of input.plan.mediaStatuses) mediaStatuses[m.status] += 1;

  return {
    totals,
    excluded: input.classification.excluded,
    renamed: input.classification.renamed,
    items,
    orphaned: input.plan.orphaned.map((o) => ({ wpId: o.wpId, fileSlug: o.fileSlug })),
    media: {
      copied: acquired.filter((m) => m.origin === 'local').length,
      downloaded: acquired.filter((m) => m.origin === 'download').length,
      fromCorpus: acquired.filter((m) => m.origin === 'corpus').length,
      missing: acquired
        .filter((m) => m.origin === 'missing' && !input.available.has(m.path))
        .map((m) => (m.error === undefined ? { url: m.url } : { url: m.url, error: m.error })),
      statuses: mediaStatuses,
      orphaned: input.plan.orphanedMedia,
    },
    droppedMetaKeys: sortedCounts(written.flatMap((i) => i.droppedMetaKeys)),
    comments: written.reduce((n, i) => n + i.comments.filter((c) => c.approved).length, 0),
  };
}

/** The JSON report: two-space indentation and a trailing newline. */
export function reportJson(report: MigrationReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}

const cell = (value: string | number): string => String(value).replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|');

const table = (header: string[], rows: (string | number)[][]): string =>
  [
    `| ${header.join(' | ')} |`,
    `|${header.map(() => '---').join('|')}|`,
    ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`),
  ].join('\n');

const tableOrNone = (header: string[], rows: (string | number)[][]): string =>
  rows.length === 0 ? 'None.' : table(header, rows);

const itemSection = (item: ReportItem): string => {
  const facts: string[] = [];
  if (item.error !== undefined) facts.push(`- Error: ${cell(item.error)}`);
  if (item.toolchain !== null) facts.push(`- Toolchain: ${item.toolchain}`);
  if (item.faithfulness !== null && item.faithfulness.errors.length > 0) {
    const codes = Object.entries(item.faithfulness.codes).map(([code, n]) => `${code} ${n}`);
    facts.push(`- Faithfulness: ${codes.join(', ')}`);
  }
  if (item.missingImages.length > 0) facts.push(`- Missing images: ${item.missingImages.join(', ')}`);
  if (item.losses.length > 0) facts.push(`- Losses: ${item.losses.map(cell).join('; ')}`);
  const parts = [`### ${item.fileSlug} (WP id ${item.wpId})`, facts.join('\n')];
  if (item.faithfulness !== null && item.faithfulness.errors.length > 0) {
    parts.push(
      table(
        ['Code', 'Source', 'Detail'],
        item.faithfulness.errors.map((e) => [e.code, e.source ?? '', e.detail ?? '']),
      ),
    );
  }
  return parts.join('\n\n');
};

/** The human-readable report: English headings, a status table, one section per item in error. */
export function reportMarkdown(report: MigrationReport): string {
  const media = report.media;
  const mediaParts = [
    table(
      ['Media', 'Count'],
      [
        ['copied', media.copied],
        ['downloaded', media.downloaded],
        ['fromCorpus', media.fromCorpus],
        ['missing', media.missing.length],
        ['orphaned', media.orphaned.length],
      ],
    ),
  ];
  if (media.missing.length > 0) {
    mediaParts.push(table(['Missing URL', 'Error'], media.missing.map((m) => [m.url, m.error ?? ''])));
  }
  const inError = report.items.filter(isInError);
  const sections = [
    '# Migration report',
    '## Totals',
    table(['Total', 'Count'], Object.entries(report.totals)),
    '## Excluded',
    table(['Reason', 'Count'], Object.entries(report.excluded)),
    '## Items',
    tableOrNone(
      ['WP id', 'Kind', 'File slug', 'Status', 'Toolchain', 'Faithfulness errors', 'Missing images'],
      report.items.map((i) => [
        i.wpId,
        i.kind,
        i.fileSlug,
        i.status,
        i.toolchain ?? '-',
        i.faithfulness === null ? '-' : i.faithfulness.errors.length,
        i.missingImages.length,
      ]),
    ),
    '## Renamed',
    tableOrNone(['WP id', 'File slug'], report.renamed.map((r) => [r.wpId, r.fileSlug])),
    '## Orphaned',
    tableOrNone(['WP id', 'File slug'], report.orphaned.map((o) => [o.wpId, o.fileSlug])),
    '## Media',
    ...mediaParts,
    '## Dropped meta keys',
    tableOrNone(['Key', 'Items'], Object.entries(report.droppedMetaKeys)),
    '## Comments',
    `Approved comments on written items: ${report.comments}`,
    '## Items in error',
    inError.length === 0 ? 'None.' : inError.map(itemSection).join('\n\n'),
  ];
  return `${sections.join('\n\n')}\n`;
}
