/**
 * The library entry point of unstructured sources: lines in, an `ImportResult` out. It drafts
 * with `generateDraft`, then checks the draft against the same lines (`checkFaithfulness`).
 */
import type { Diagnostic, Loss } from '../../core/result.js';
import { runToolchain } from '../../core/toolchain.js';
import type { ImportOptions, ImportResult, Provenance } from '../core/result.js';
import { checkFaithfulness } from './faithfulness.js';
import { generateDraft } from './generate.js';
import type { Line } from './line.js';

/** Imports a recipe from the lines of an unstructured source. */
export function importText(lines: Line[], options: ImportOptions, format = 'lines'): ImportResult {
  const { language, metadata = {}, resolveImage = () => null, resolveLink } = options;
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
    validity: runToolchain(draft.gram).parseError === null ? 'valid' : 'invalid',
    fidelity: report.errors.length ? 'unfaithful' : 'faithful',
    review: draft.review,
    provenance,
    diagnostics: [
      ...draft.diagnostics.map((d): Diagnostic => ({ code: d.code, severity: 'warning', message: d.detail })),
      ...report.errors.map((e): Diagnostic => ({ code: e.code, severity: 'error', message: e.detail ?? e.code })),
    ],
    losses,
  };
}
