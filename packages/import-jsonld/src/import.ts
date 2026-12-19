/**
 * The library entry point of JSON-LD sources: a JSON-LD document in, an `ImportResult` out. It
 * reads the recipe (`readJsonLd`), maps it (`mapJsonLdRecipe`), then checks the draft against
 * the structured source (`checkJsonLdFidelity`).
 */
import type { Diagnostic } from '@wordpress-to-gram/core';
import { metadataProblems, type ImportOptions, type ImportResult, type Provenance } from '@wordpress-to-gram/import-core';
import { checkJsonLdFidelity, TOOLCHAIN_CODES, type JsonLdFidelityError } from './fidelity.js';
import { mapJsonLdRecipe } from './map.js';
import { readJsonLd } from './read.js';

/**
 * The two statuses of a checked draft: `validity` from the toolchain codes, `fidelity` from the
 * others. Without a compiled recipe (`gram-parse-error`) nothing was compared, so the fidelity
 * is `unchecked`; a formatting or warning problem leaves the comparisons run.
 */
export function jsonLdVerdict(errors: readonly JsonLdFidelityError[]): { validity: 'valid' | 'invalid'; fidelity: 'faithful' | 'unfaithful' | 'unchecked' } {
  const toolchain = errors.filter((e) => TOOLCHAIN_CODES.has(e.code)).length;
  return {
    validity: toolchain ? 'invalid' : 'valid',
    fidelity: errors.some((e) => e.code === 'gram-parse-error') ? 'unchecked' : errors.length > toolchain ? 'unfaithful' : 'faithful',
  };
}

/** Imports the first Schema.org `Recipe` of a JSON-LD document (a JSON text or a parsed value). */
export function importJsonLd(input: unknown, options: ImportOptions): ImportResult {
  const { language, metadata = {}, resolveImage } = options;
  const problems = metadataProblems(metadata);
  if (problems.length) {
    return {
      status: 'failed',
      diagnostics: problems.map((message): Diagnostic => ({ code: 'invalid-metadata', severity: 'error', message })),
      losses: [],
    };
  }
  const read = readJsonLd(input);
  if (read.status === 'failed') return { status: 'failed', diagnostics: read.diagnostics, losses: [] };
  const { recipe } = read;
  if (!recipe.ingredients.length && !recipe.sections.some((s) => s.steps.length)) {
    return {
      status: 'failed',
      diagnostics: [
        ...read.diagnostics,
        { code: 'empty-recipe', severity: 'error', message: 'the Recipe states no ingredient and no instruction', location: { kind: 'pointer', pointer: recipe.pointer } },
      ],
      losses: recipe.losses,
    };
  }
  const draft = mapJsonLdRecipe(recipe, { language, metadata, ...(resolveImage ? { resolveImage } : {}) });
  const errors = checkJsonLdFidelity({ recipe, gram: draft.gram, article: draft.article, review: draft.review, losses: draft.losses }, { pack: language, ...(resolveImage ? { resolveImage } : {}) });
  const sourceUrl = draft.metadata.sourceUrl;
  const provenance: Provenance = { format: 'jsonld', ...(sourceUrl ? { sourceUrl } : {}) };
  return {
    status: 'converted',
    gram: draft.gram,
    ...(draft.article.trim() !== '' ? { article: draft.article } : {}),
    ...jsonLdVerdict(errors),
    review: draft.review,
    provenance,
    diagnostics: [
      ...read.diagnostics,
      ...draft.diagnostics,
      ...errors.map((e): Diagnostic => ({
        code: e.code,
        severity: 'error',
        message: e.detail,
        ...(e.pointer !== undefined ? { location: { kind: 'pointer' as const, pointer: e.pointer } } : {}),
      })),
    ],
    losses: draft.losses,
  };
}
