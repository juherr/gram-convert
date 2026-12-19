/**
 * The library entry point of unstructured sources: lines in, an `ImportResult` out. It drafts
 * with `generateDraft`, then checks the draft against the same lines (`checkFaithfulness`).
 */
import type { Diagnostic, Loss } from '@wordpress-to-gram/core';
import { metadataProblems } from '@wordpress-to-gram/import-core';
import type { ImportOptions, ImportResult, Provenance } from '@wordpress-to-gram/import-core';
import type { FaithfulnessReport } from './faithfulness.js';
import { checkFaithfulness } from './faithfulness.js';
import { generateDraft } from './generate.js';
import type { Line } from './line.js';

/** The codes of the check that come from the official toolchain, not from the source. */
const TOOLCHAIN_CODES: ReadonlySet<string> = new Set(['gram-parse-error', 'gram-not-formatted', 'gram-warning']);

/**
 * Validity and fidelity of a checked draft, each from its own codes. `valid`: the official
 * toolchain accepts the Gram as written (it parses, is formatted and carries no warning the
 * review does not accept). `faithful`: the check finds no difference with the source. A
 * mis-formatted recipe is invalid, never unfaithful. The WordPress report keeps its own reading.
 */
export function statusesOf(report: Pick<FaithfulnessReport, 'errors'>): { validity: 'valid' | 'invalid'; fidelity: 'faithful' | 'unfaithful' | 'unchecked' } {
  const toolchain = report.errors.filter((e) => TOOLCHAIN_CODES.has(e.code));
  return {
    validity: toolchain.length ? 'invalid' : 'valid',
    // Without a compiled recipe nothing was compared: the fidelity is unchecked, not faithful.
    fidelity: report.errors.some((e) => e.code === 'gram-parse-error') ? 'unchecked' : report.errors.length > toolchain.length ? 'unfaithful' : 'faithful',
  };
}

/** Imports a recipe from the lines of an unstructured source. */
export function importText(lines: Line[], options: ImportOptions, format = 'lines'): ImportResult {
  const { language, metadata = {}, resolveImage = () => null, resolveLink } = options;
  const problems = metadataProblems(metadata);
  if (problems.length) {
    return {
      status: 'failed',
      diagnostics: problems.map((message): Diagnostic => ({ code: 'invalid-metadata', severity: 'error', message })),
      losses: [],
    };
  }
  const draft = generateDraft(lines, metadata, { language, resolveImage, ...(resolveLink ? { resolveLink } : {}) });
  if (draft.failures.length) {
    return {
      status: 'failed',
      diagnostics: draft.failures.map((f): Diagnostic => ({ code: f.code, severity: 'error', message: f.detail })),
      losses: [],
    };
  }
  const report = checkFaithfulness(
    { lines, gramSource: draft.gram, articleMarkdown: draft.article, review: draft.review },
    { pack: language, resolveImage, ...(resolveLink ? { resolveLink } : {}) },
  );
  const provenance: Provenance = { format, ...(metadata.sourceUrl ? { sourceUrl: metadata.sourceUrl } : {}) };
  const losses: Loss[] = [
    ...draft.review.dropped.map((d): Loss => ({ what: d.source, reason: d.reason })),
    ...draft.review.losses.map((what): Loss => ({ what })),
  ];
  return {
    status: 'converted',
    gram: draft.gram,
    ...(draft.article.trim() !== '' ? { article: draft.article } : {}),
    ...statusesOf(report),
    review: draft.review,
    provenance,
    diagnostics: [
      ...draft.diagnostics.map((d): Diagnostic => ({ code: d.code, severity: 'warning', message: d.detail })),
      // What the line parser could not read with certainty, one diagnostic per issue: read for
      // review, it changes neither status.
      ...draft.ingredientIssues.flatMap(({ line, text, issues }) =>
        issues.map(
          (issue): Diagnostic => ({
            code: `ingredient-${issue}`,
            severity: 'info',
            message: `ingredient line needs review (${issue}): ${text}`,
            location: { kind: 'line', index: lines.indexOf(line) },
          }),
        ),
      ),
      ...report.errors.map((e): Diagnostic => ({ code: e.code, severity: 'error', message: e.detail ?? e.code })),
    ],
    losses,
  };
}
