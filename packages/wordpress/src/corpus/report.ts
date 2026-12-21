import type { FaithfulnessError, FaithfulnessErrorCode, FaithfulnessReport } from '@gram-convert/import-text';
import { SHARED_METHOD_AMBIGUOUS } from '@gram-convert/import-text';
import type { DraftDiagnostic, DraftFailure } from '@gram-convert/import-text';
import type { ToolchainResult } from '@gram-convert/core';
import type { AcquiredMedia } from '../media/acquire.js';
import { localImageRefs } from '../media/resolve.js';
import type { ConversionReview } from '@gram-convert/import-core';
import type { Classification } from './classify.js';
import type { AMBIGUOUS_INTERNAL_LINK, LINK_FRAGMENT_DROPPED, UNRESOLVED_INTERNAL_LINK } from './links.js';
import type { CorpusPlan, ItemStatus, MediaStatus } from './plan.js';
import type { ItemKind } from './provenance.js';

/**
 * Migration report: what was written, kept or left out, and what the checks found. Built from
 * the corpus items only: an excluded item (draft, private, protected, excluded or unsafe slug)
 * reaches it as a count, never by title, slug or URL; an unsafe slug also as a diagnostic on its
 * WordPress id. A link of a written item to an excluded one is reported on the linking item
 * with the URL its published body shows, never with the excluded item's title or slug.
 */

/**
 * A fact about one item that is neither a faithfulness error nor a loss: an item left out of
 * the corpus for a reason worth naming, or a degraded step of its migration. `code` is a stable
 * kebab-case identifier (e.g. `unsafe-slug`); `detail`, when present, never carries private data
 * (no e-mail address, no person) nor a refused path or slug, except as part of a link URL the
 * published body of the reported item shows (`unresolved-internal-link`).
 */
export interface ReportDiagnostic {
  wpId: number;
  code: ReportDiagnosticCode;
  detail?: string;
}

/** Every diagnostic code: of the classification, of the links, and of the draft generator. */
export type ReportDiagnosticCode =
  | 'unsafe-slug'
  | typeof UNRESOLVED_INTERNAL_LINK
  | typeof AMBIGUOUS_INTERNAL_LINK
  | typeof LINK_FRAGMENT_DROPPED
  | DraftDiagnostic['code'];

/**
 * The review item of a list line whose ingredient a method shared by every list names
 * ambiguously: one per review reading `SHARED_METHOD_AMBIGUOUS`, never blocking.
 */
export const SHARED_METHOD_AMBIGUOUS_ITEM = 'shared-method-ambiguous';

/**
 * Why an item could not be checked as it stands on disk (a missing document, a review file that
 * cannot be read, or a faithfulness check that threw on the files), or why its draft is no
 * recipe (`DraftFailure`).
 */
export type ItemFailureCode = 'file-missing' | 'review-unreadable' | 'check-failed' | DraftFailure['code'];

/** The review item of a recipe the official toolchain rejects; blocking. */
export const TOOLCHAIN_FAILED_ITEM = 'toolchain-failed';

/** The review item of an item error no `ItemFailureCode` names; blocking. */
export const ITEM_ERROR_ITEM = 'item-error';

/** The review item of a Gram warning the item's review accepts (`acceptedWarnings`); not blocking. */
export const WARNING_ACCEPTED_ITEM = 'warning-accepted';

/**
 * What a review item can be about: a faithfulness error, an item failure or a toolchain failure
 * (blocking), a diagnostic, a shared-method ambiguity or an accepted warning of the review (not
 * blocking).
 */
export type ReviewItemCode =
  | FaithfulnessErrorCode
  | ReportDiagnosticCode
  | typeof SHARED_METHOD_AMBIGUOUS_ITEM
  | ItemFailureCode
  | typeof TOOLCHAIN_FAILED_ITEM
  | typeof ITEM_ERROR_ITEM
  | typeof WARNING_ACCEPTED_ITEM;

/** What a reviewer must decide, per code; fixed English sentences. */
export const REVIEW_ITEM_CLARIFY: Readonly<Record<ReviewItemCode, string>> = {
  'gram-parse-error': 'Fix the Gram syntax so that the official parser reads the recipe.',
  'gram-not-formatted': 'Apply the official Gram formatting, or say why the layout must differ.',
  'gram-warning': 'Fix what the Gram warning points at, or accept the warning in the review with a reason.',
  'ingredient-missing': 'Decide where this source ingredient line goes in the Gram recipe, or declare it dropped.',
  'ingredient-mismatch':
    'Decide which quantity, unit or name is right for this ingredient: the source line or the Gram declaration. ' +
    'For a part of a "+" line that the location names, put that part on the mention of the step that uses it.',
  'ingredient-added': 'Decide whether the source names this Gram ingredient; otherwise remove it or declare it as an extra ingredient.',
  'group-split': 'Decide whether this source ingredient group really spans several Gram sections.',
  'groups-merged': 'Decide whether these source ingredient groups must stay in separate Gram sections.',
  'step-moved-undeclared': 'Decide whether this step belongs in the article; if so, declare the move in the review.',
  'line-missing': 'Decide where this source line goes (Gram recipe or article), or declare it dropped.',
  'step-interpreted': 'Check that the interpretation the review declares for this source line is in the Gram recipe.',
  'text-added': 'Decide whether this text, absent from the source, stays; if so, declare it as an addition.',
  'image-missing': 'Decide whether this source image goes in the article, or declare it dropped.',
  'yield-missing': 'State the yield of this heading in the Gram frontmatter, or declare the heading dropped.',
  'link-missing': 'Decide whether this source link goes in the article, or declare it dropped.',
  'note-not-in-source': 'Decide whether the source states this preparation note; otherwise remove it or declare it.',
  'alias-unrelated': 'Decide whether this alias names the same ingredient; otherwise fix the mention.',
  'quantity-contradicts-text': 'Decide which quantity is right: the one in the list or the one the step text states.',
  'mention-contradicts-list':
    'Decide which quantity is right: the one in the list or the one this step text states for an ingredient left as text.',
  'mention-quantity-uncompared':
    'Decide whether this quantity, in another unit than the list line, comes out of the listed quantity or adds to it.',
  'qualifier-contradicts-name': 'Decide which list ingredient this mention names: the word next to it names another kind.',
  'group-without-steps': 'Decide which steps use this ingredient group, and use in one of them each list line the location names.',
  'ingredient-cross-group': "Decide which group's ingredient this step uses: the quantity sits on a mention another group also lists.",
  'timer-back-reference': 'Decide whether this duration repeats an earlier one and must not add to the total time.',
  'timer-rate': 'Decide how to write this rate (per unit of mass or length) without timing it as a duration.',
  'editorial-in-steps': 'Decide whether this editorial text belongs in the article rather than in the steps.',
  'unsafe-slug': 'Give this excluded item a safe slug if it must be migrated.',
  'unresolved-internal-link': 'Decide where this internal link must point in the corpus, or keep its URL.',
  'ambiguous-internal-link': 'Decide which corpus item this internal link points to.',
  'link-fragment-dropped': 'Decide whether the link may lose its fragment, or where in the recipe it must point.',
  'trailing-text-ambiguous': 'Decide whether the text after the last step is a step or editorial text.',
  'list-kind-ambiguous': 'Decide whether this list holds ingredients or steps.',
  'list-in-steps':
    'Decide whether this list left among the steps holds steps, ingredients or editorial text, and move it there if it is not steps.',
  'list-without-heading': 'Decide whether this list before any heading is the ingredient list, and give it a heading if it is.',
  'no-ingredient-group': 'Find the ingredient list of this recipe: none was read, so the post may be an article rather than a recipe.',
  'shared-method-ambiguous': "Decide which group's step uses this ingredient: the method every list shares does not say.",
  'file-missing': 'Restore this file of the item, or regenerate the item.',
  'review-unreadable': 'Fix the review file so that it parses and holds a "review" object, or regenerate the item.',
  'check-failed': 'Fix the files of the item so that the faithfulness check runs on them, or regenerate the item.',
  'toolchain-failed': 'Fix the Gram recipe so that the official toolchain reads it.',
  'item-error': 'Resolve the error reported on this item.',
  'warning-accepted': 'Check that the reason the review gives for accepting this Gram warning holds; otherwise fix what it points at.',
};

/**
 * One thing a reviewer must look at: a faithfulness error (`blocking`), a diagnostic or a
 * shared-method ambiguity (not blocking). `location` is the error's source and detail, the
 * diagnostic's detail, as the report already prints them, or the ambiguous list line;
 * `clarify` is the code's sentence in `REVIEW_ITEM_CLARIFY`.
 */
export interface ReviewItem {
  wpId: number;
  code: ReviewItemCode;
  location: string;
  clarify: string;
  blocking: boolean;
}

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
  /**
   * The causes of `error`, one per failure, each a blocking review item located by its detail;
   * an `error` without any is listed as one `item-error`.
   */
  failures?: { code: ItemFailureCode; detail: string }[];
  /**
   * The open diagnostics of the item's generation, e.g. `trailing-text-ambiguous`, as generated
   * or, for a kept (manual) item, as its retained review records them; listed on its WP id.
   */
  diagnostics?: readonly DraftDiagnostic[];
  /**
   * The diagnostics a kept (manual) item's review resolves, with the reviewer's resolution: listed
   * on the item, never a review item.
   */
  resolvedDiagnostics?: readonly (DraftDiagnostic & { resolution: string })[];
  /**
   * The readings of the item's review (`interpretations`), as generated or, for a kept (manual)
   * item, as retained on disk; each one reading `SHARED_METHOD_AMBIGUOUS` becomes a non-blocking
   * review item located on its list line.
   */
  interpretations?: readonly Pick<ConversionReview['interpretations'][number], 'source' | 'as'>[];
  /**
   * The Gram warnings the item's review accepts, as generated or as retained on disk; each one
   * becomes a non-blocking review item located by its code and reason.
   */
  acceptedWarnings?: readonly ConversionReview['acceptedWarnings'][number][];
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
  /**
   * Diagnostics of the written items found while generating them (e.g.
   * `unresolved-internal-link`), reported with those of the classification.
   */
  diagnostics?: readonly ReportDiagnostic[];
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
  /**
   * The diagnostics of the item's generation, open ones first then resolved ones (with the
   * reviewer's resolution), each in its order; absent when there is none.
   */
  diagnostics?: ItemDiagnostic[];
}

/** A generator diagnostic of an item, open or resolved by the item's review. */
export type ItemDiagnostic =
  | { code: DraftDiagnostic['code']; detail: string; status: 'open' }
  | { code: DraftDiagnostic['code']; detail: string; status: 'resolved'; resolution: string };

export interface MigrationReport {
  totals: Record<string, number>;
  excluded: Classification['excluded'];
  renamed: Classification['renamed'];
  /** Sorted by WP id, then code, then detail (none first); counted in `totals['diagnostic:<code>']`. */
  diagnostics: ReportDiagnostic[];
  items: ReportItem[];
  /** Sorted by WP id, blocking first, then code; errors and diagnostics keep their order within. */
  reviewItems: ReviewItem[];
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

/** An item the Markdown report lists in error; each one has at least one blocking review item. */
export const isInError = (item: ReportItem): boolean =>
  item.toolchain === 'failed' || (item.faithfulness?.errors.length ?? 0) > 0 || item.error !== undefined;

const compareStrings = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const compareDetails = (a: string | undefined, b: string | undefined): number =>
  a === undefined ? (b === undefined ? 0 : -1) : b === undefined ? 1 : compareStrings(a, b);

const sortDiagnostics = (diagnostics: readonly ReportDiagnostic[]): ReportDiagnostic[] =>
  [...diagnostics].sort((a, b) => a.wpId - b.wpId || compareStrings(a.code, b.code) || compareDetails(a.detail, b.detail));

const reviewItem = (wpId: number, code: ReviewItemCode, location: string, blocking: boolean): ReviewItem => ({
  wpId,
  code,
  location,
  clarify: REVIEW_ITEM_CLARIFY[code],
  blocking,
});

/** `source (detail)`, either one alone, or empty. */
const errorLocation = (e: FaithfulnessError): string =>
  e.source !== undefined && e.detail !== undefined ? `${e.source} (${e.detail})` : (e.source ?? e.detail ?? '');

const sharedMethodItemsOf = (inputs: readonly ReportItemInput[]): ReviewItem[] =>
  inputs.flatMap((i) =>
    (i.interpretations ?? [])
      .filter((x) => x.as === SHARED_METHOD_AMBIGUOUS)
      .map((x) => reviewItem(i.wpId, SHARED_METHOD_AMBIGUOUS_ITEM, x.source, false)),
  );

/**
 * The blocking items of an item error and of a toolchain failure, each added even when a
 * faithfulness error (e.g. `gram-parse-error`) covers the same document: they are distinct causes.
 */
const failureItemsOf = (item: ReportItem, input: ReportItemInput | undefined): ReviewItem[] => {
  const found: ReviewItem[] = [];
  if (item.error !== undefined) {
    const failures = input?.failures ?? [];
    if (failures.length === 0) found.push(reviewItem(item.wpId, ITEM_ERROR_ITEM, item.error, true));
    for (const f of failures) found.push(reviewItem(item.wpId, f.code, f.detail, true));
  }
  if (item.toolchain === 'failed') {
    found.push(reviewItem(item.wpId, TOOLCHAIN_FAILED_ITEM, input?.toolchain?.parseError ?? '', true));
  }
  return found;
};

const reviewItemsOf = (
  items: readonly ReportItem[],
  diagnostics: readonly ReportDiagnostic[],
  inputs: readonly ReportItemInput[],
): ReviewItem[] =>
  [
    ...items.flatMap((i) => (i.faithfulness?.errors ?? []).map((e) => reviewItem(i.wpId, e.code, errorLocation(e), true))),
    ...items.flatMap((i) => failureItemsOf(i, inputs.find((x) => x.wpId === i.wpId))),
    ...diagnostics.map((d) => reviewItem(d.wpId, d.code, d.detail ?? '', false)),
    ...sharedMethodItemsOf(inputs),
    ...inputs.flatMap((i) =>
      (i.acceptedWarnings ?? []).map((w) => reviewItem(i.wpId, WARNING_ACCEPTED_ITEM, `${w.code}: ${w.reason}`, false)),
    ),
  ].sort((a, b) => a.wpId - b.wpId || Number(b.blocking) - Number(a.blocking) || compareStrings(a.code, b.code));

/** The generator diagnostics of an item, open ones first. */
const itemDiagnosticsOf = (check: ReportItemInput): ItemDiagnostic[] => [
  ...(check.diagnostics ?? []).map((d): ItemDiagnostic => ({ ...d, status: 'open' })),
  ...(check.resolvedDiagnostics ?? []).map((d): ItemDiagnostic => ({ ...d, status: 'resolved' })),
];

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
    const itemDiagnostics = itemDiagnosticsOf(check);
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
      ...(itemDiagnostics.length === 0 ? {} : { diagnostics: itemDiagnostics }),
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
  const diagnostics = sortDiagnostics([
    ...input.classification.diagnostics,
    ...(input.diagnostics ?? []),
    ...input.items.flatMap((i) => (i.diagnostics ?? []).map((d) => ({ wpId: i.wpId, ...d }))),
  ]);
  for (const [code, n] of Object.entries(sortedCounts(diagnostics.map((d) => d.code)))) totals[`diagnostic:${code}`] = n;

  const byPath = new Map<string, AcquiredMedia>();
  for (const m of input.media) if (!byPath.has(m.path)) byPath.set(m.path, m);
  const acquired = [...byPath.values()];
  const mediaStatuses = Object.fromEntries(MEDIA_STATUSES.map((st) => [st, 0])) as Record<MediaStatus, number>;
  for (const m of input.plan.mediaStatuses) mediaStatuses[m.status] += 1;

  return {
    totals,
    excluded: input.classification.excluded,
    renamed: input.classification.renamed,
    diagnostics,
    items,
    reviewItems: reviewItemsOf(items, diagnostics, input.items),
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
  const itemDiagnostics = report.items.flatMap((i) => (i.diagnostics ?? []).map((d) => ({ wpId: i.wpId, ...d })));
  const resolved = itemDiagnostics.flatMap((d) => (d.status === 'resolved' ? [d] : []));
  const diagnosticParts = [
    report.diagnostics.length === 0
      ? 'None.'
      : [
          table(['Code', 'Count'], Object.entries(sortedCounts(report.diagnostics.map((d) => d.code)))),
          table(['WP id', 'Code', 'Detail'], report.diagnostics.map((d) => [d.wpId, d.code, d.detail ?? ''])),
        ].join('\n\n'),
  ];
  // Only a resolved diagnostic is new to the report: without any, the section stays as it was.
  if (resolved.length > 0) {
    diagnosticParts.push(
      `Item diagnostics: ${itemDiagnostics.length - resolved.length} open, ${resolved.length} resolved.`,
      table(['WP id', 'Code', 'Detail', 'Resolution'], resolved.map((d) => [d.wpId, d.code, d.detail, d.resolution])),
    );
  }
  // An item outside the corpus (an unsafe slug) has no file slug: its row shows a dash.
  const slugs = new Map(report.items.map((i) => [i.wpId, i.fileSlug]));
  const sections = [
    '# Migration report',
    '## Totals',
    table(['Total', 'Count'], Object.entries(report.totals)),
    '## Excluded',
    table(['Reason', 'Count'], Object.entries(report.excluded)),
    '## Diagnostics',
    ...diagnosticParts,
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
    '## Review items',
    tableOrNone(
      ['WP id', 'File slug', 'Code', 'Blocking', 'Where', 'What to clarify'],
      report.reviewItems.map((r) => [r.wpId, slugs.get(r.wpId) ?? '-', r.code, r.blocking ? 'yes' : 'no', r.location, r.clarify]),
    ),
  ];
  return `${sections.join('\n\n')}\n`;
}
