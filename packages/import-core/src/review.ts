/**
 * Per-recipe conversion record, kept next to the migration code. It lists
 * every deviation from the source text a converter (script, LLM or person)
 * made, so the faithfulness check can tell a declared interpretation from a
 * silent change. Nothing in it is guessed by the checker.
 */
export interface ConversionReview {
  slug: string;
  /** How the recipe body was produced, e.g. 'deterministic draft + manual review'. */
  method: string;
  /** Literal substitutions applied to the source text before matching. */
  rewrites: { from: string; to: string; reason: string }[];
  /** Source lines rendered in another form (headings, yields, variants). */
  interpretations: { source: string; as: string; reason: string }[];
  /** Text present in the Gram file that has no source line (section titles...). */
  additions: { text: string; reason: string }[];
  /** Source ingredient line -> Gram ingredient id(s), when not slugify(name). */
  ingredientIds: Record<string, string | string[]>;
  /** Source ingredient line -> quantity as written in Gram, when it differs. */
  ingredientQuantities: Record<string, { amount: string | null; unit: string | null; reason: string }>;
  /** Source ingredient line -> Gram preparation note not found in that line. */
  ingredientNotes: Record<string, { note: string; reason: string }>;
  /**
   * Gram ingredients with no line in the source ingredient list, e.g. named
   * only in the instructions. Never given a quantity.
   */
  extraIngredients: { id: string; reason: string }[];
  /** Instruction lines moved to article.md (links, notes), with the reason. */
  movedToArticle: { source: string; reason: string }[];
  /** Source lines deliberately kept nowhere. */
  dropped: { source: string; reason: string }[];
  /** Gram diagnostic codes accepted for this recipe, with a reason. */
  acceptedWarnings: { code: string; reason: string }[];
  /** Review findings about the source itself (typos, contradictions). */
  sourceIssues: string[];
  /** Losses or limitations specific to this recipe. */
  losses: string[];
  /**
   * The generator's diagnostics of the draft (`DraftDiagnostic`), as the generator found them,
   * each open until a reviewer gives it a non-empty `resolution` (the reason it needs no further
   * action). The generator always writes the list, empty included: a review without it predates
   * the field (see `retainedDiagnostics`).
   */
  diagnostics?: ReviewDiagnostic[];
}

/** Every code of a generator diagnostic, the only codes a review's `diagnostics` may hold. */
export const REVIEW_DIAGNOSTIC_CODES = [
  'trailing-text-ambiguous',
  'list-kind-ambiguous',
  'list-in-steps',
  'list-without-heading',
  'mention-quantity-uncompared',
] as const;

export type ReviewDiagnosticCode = (typeof REVIEW_DIAGNOSTIC_CODES)[number];

/**
 * A diagnostic as a review records it; `detail` never carries recipe text. A review read back from
 * disk is not trusted to match this type: `retainedDiagnostics` checks every entry.
 */
export interface ReviewDiagnostic {
  code: ReviewDiagnosticCode;
  detail: string;
  /** The reviewer's reason for closing it, added by hand; absent or blank while it is open. */
  resolution?: string;
}

/**
 * The diagnostics a retained review records: its list split into open and resolved ones, or
 * `missing` (no review, or a review without the field: written before it existed), or
 * `unreadable` (not a list, or an entry that is not `{ code, detail[, resolution] }` with string
 * values and a generator code). A bad entry makes the whole list unreadable, so no entry is ever
 * dropped silently: a dropped entry could hide an open diagnostic.
 */
export type RetainedDiagnostics =
  | {
      status: 'recorded';
      open: { code: ReviewDiagnosticCode; detail: string }[];
      resolved: { code: ReviewDiagnosticCode; detail: string; resolution: string }[];
    }
  | { status: 'missing' }
  | { status: 'unreadable' };

/**
 * Appended to the detail of a diagnostic recomputed from the source because the retained review
 * records none (`missing`) or an unreadable list: such a diagnostic is reported open, whatever a
 * reviewer may have decided, and the suffix says why.
 */
export const RECOMPUTED_SUFFIX: Readonly<Record<'missing' | 'unreadable', string>> = {
  missing: ' (recomputed: the review file records no diagnostics)',
  unreadable: ' (recomputed: the diagnostics of the review file are unreadable)',
};

const isDiagnosticCode = (code: unknown): code is ReviewDiagnosticCode =>
  (REVIEW_DIAGNOSTIC_CODES as readonly unknown[]).includes(code);

export function retainedDiagnostics(review: object | null): RetainedDiagnostics {
  if (review === null || !Object.hasOwn(review, 'diagnostics')) return { status: 'missing' };
  const entries = (review as Record<string, unknown>)['diagnostics'];
  if (!Array.isArray(entries)) return { status: 'unreadable' };
  const open: { code: ReviewDiagnosticCode; detail: string }[] = [];
  const resolved: { code: ReviewDiagnosticCode; detail: string; resolution: string }[] = [];
  for (const entry of entries as unknown[]) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return { status: 'unreadable' };
    const { code, detail, resolution } = entry as Record<string, unknown>;
    if (!isDiagnosticCode(code) || typeof detail !== 'string') return { status: 'unreadable' };
    if (Object.hasOwn(entry, 'resolution') && typeof resolution !== 'string') return { status: 'unreadable' };
    if (typeof resolution === 'string' && resolution.trim() !== '') resolved.push({ code, detail, resolution });
    else open.push({ code, detail });
  }
  return { status: 'recorded', open, resolved };
}

export function emptyReview(slug: string): ConversionReview {
  return {
    slug,
    method: '',
    rewrites: [],
    interpretations: [],
    additions: [],
    ingredientIds: {},
    ingredientQuantities: {},
    ingredientNotes: {},
    extraIngredients: [],
    movedToArticle: [],
    dropped: [],
    acceptedWarnings: [],
    sourceIssues: [],
    losses: [],
    diagnostics: [],
  };
}
