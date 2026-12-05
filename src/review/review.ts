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
  };
}
