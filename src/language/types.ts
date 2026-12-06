/**
 * The language port: everything that depends on the language a blog is written in. The core
 * receives a `LanguagePack` as an explicit argument and stays language-neutral; `fr/` is the
 * French implementation.
 */

/** What an ingredient line parser could not read with certainty, for human review. */
export type IngredientIssue =
  | 'no-quantity'
  | 'possible-list'
  | 'imprecise-quantity'
  | 'alternative'
  | 'conflicting-unit-words'
  | 'plus-quantity'
  | 'unparsed';

/** A second quantity written after "+" in an ingredient line. */
export interface PlusQuantity {
  amount: string;
  unit: string | null;
  /** What the quantity counts, when written; empty for the same ingredient. */
  name: string;
}

/**
 * An ingredient line split into what is written: no unit conversion, no resolved range, no
 * filled-in quantity. Anything not read with certainty is listed in `issues`.
 */
export interface IngredientLine {
  raw: string;
  /** Quantity as written, normalised only for ranges ("5-10"). */
  amount: string | null;
  /** Unit as written, or null for counted items. */
  unit: string | null;
  name: string;
  note: string | null;
  /**
   * Quantities written after "+" in the name, split off and flagged `plus-quantity`: the
   * parser never decides which ingredient they belong to.
   */
  plus: PlusQuantity[];
  /** The line is marked optional by a leading marker; quantity and name follow it. */
  optional: boolean;
  issues: IngredientIssue[];
}

/** The quantity written in a text right before an ingredient mention. */
export interface QuantityBefore {
  amount: string | null;
  unit: string | null;
  /** The matched quantity text, trimmed. */
  text: string;
  /** The quantity is an indefinite article read as one. */
  article: boolean;
}

/** Word lists and patterns of the language, used by the core algorithms. */
// TODO(M2 task 2): declare the vocabulary fields.
export interface LanguageVocabulary {}

export interface LanguagePack {
  /** BCP 47 tag written to the frontmatter. */
  code: string;
  parseIngredientLine(raw: string): IngredientLine;
  /** The quantity written just before a mention, or null. */
  quantityBefore(text: string): QuantityBefore | null;
  /** Whether the text before a mention states exactly that quantity. */
  statesQuantity(text: string, amount: string | null, unit: string | null): boolean;
  /** A heading without its "ingredients of" lead, its yield and its colon. */
  sectionTitle(heading: string): string;
  /** The yield a heading states: a number of people, or what the recipe makes. */
  yieldOf(heading: string): { portions?: string; makes?: string };
  /** A line ending with a colon that opens instructions, never a list heading. */
  isInstructionLead(text: string): boolean;
  /** A heading names an ingredient list. */
  mentionsIngredients(text: string): boolean;
  /** Normalised words of a name, without stopwords. */
  contentWords(text: string): string[];
  /** Crude stem used for alias matching. */
  stem(word: string): string;
  /** Two unit words are the same unit. */
  sameUnitWord(a: string | null, b: string | null): boolean;
  /** A written list split into its items. */
  splitList(text: string): string[];
  /** The other word orders a name is written in; empty when it has none. */
  turnedAround(words: string[]): string[];
  /** The other grammatical number of a word. */
  pluralVariant(word: string): string;
  /** A written number (decimal separator, fraction) as a number. */
  parseNumber(text: string): number;
  vocabulary: LanguageVocabulary;
}
