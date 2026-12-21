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
  /** The line gives one quantity to each item of the list its name holds. */
  | 'distributive'
  /** A line without a quantity, "name : details": the details are kept verbatim as the note. */
  | 'colon-note'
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

/**
 * Word lists and patterns of the language, used by the core algorithms. A `RegExp` field is a
 * standalone predicate, never global or sticky; a `string` field is a regex source the core
 * composes into a larger pattern.
 */
export interface LanguageVocabulary {
  // Durations: pieces of the duration pattern the core builds.
  /** Alternation of the duration unit words (minutes and hours, with their abbreviations). */
  durationUnit: string;
  /** A written number, with the language's decimal separator. */
  decimalNumber: string;
  /** A single-character vulgar fraction timed as a whole number. */
  fractionCharacter: string;
  /** An hours-and-minutes value written as one token, which Gram times whole. */
  hourAndMinutes: string;
  /** The word joining the two ends of a range; the core accepts `-` besides it. */
  rangeWord: string;
  /** The word offering a second value, read as a range between two numbers. */
  alternativeWord: string;

  // Timers: predicates on a step text or on the text around a duration.
  /** A line holding it makes its timers unattended (resting, baking, chilling…). */
  passiveTimer: RegExp;
  /** A line holding it switches the oven off: what stays inside waits. */
  ovenOff: RegExp;
  /** An action kept up for the whole duration: the timers stay attended. */
  continuousAction: RegExp;
  /** A tip or note lead: its durations are not steps. */
  advicePrefix: RegExp;
  /** Text between two durations that makes the second an alternative to the first. */
  alternativeGap: RegExp;
  /** Text right after a duration that gives it for a size or a mould. */
  forASize: RegExp;
  /** Text of a parenthesis that only restates a duration around it. */
  bareDurationAside: RegExp;
  /** Text right before a duration pointing back to one already timed (annotation rule). */
  durationBackReference: RegExp;
  /** Text right before a timer pointing back to an earlier one, broader (faithfulness rule). */
  timerBackReference: RegExp;
  /** Text right after a duration making it a rate per unit of mass or length. */
  ratePer: RegExp;
  /** A step naming a whole ingredient list at once. */
  wholeList: RegExp;

  // Ingredient mentions: words that shape which phrases a step may use for an ingredient.
  /** Linking words (articles, prepositions) that never end a mention phrase. */
  linkingWords: ReadonlySet<string>;
  /** A measure word: a phrase opening with it names the measure, not the ingredient. */
  unitWord: RegExp;
  /** A leading quantifier phrase of a name, never an anchor on its own. */
  quantifierPrefix: RegExp;
  /** The single words of the quantifier phrases. */
  quantifierWords: ReadonlySet<string>;
  /** A shape or portion word written before the "of" word: it names the cut. */
  shapeWord: RegExp;
  /** The "of" word, written whole. */
  ofWord: RegExp;
  /** The "of" word elided onto the next word, as a prefix to strip. */
  elidedOf: RegExp;
  /** A size adjective before a noun, which steps drop. */
  sizeAdjective: RegExp;
  /** A two-word noun whose first word looks like a size adjective but is not one. */
  sizeCompound: RegExp;
  /** A part word before the "of" word: steps name the whole plant. */
  partWord: RegExp;
  /** A noun before the "of" word naming only a part of the ingredient after it (its yolk). */
  wholePartWord: RegExp;
  /** A flavouring word before a flavour: steps name the flavour. */
  flavourWord: RegExp;
  /**
   * A qualifier naming one kind of an ingredient among others (a colour, a grind, a salting):
   * written next to a shortened mention, it tells which kind the step uses, so a list line
   * naming another kind is not that mention's.
   */
  varietyWord: RegExp;
  /**
   * Variety words naming one same kind of an ingredient, keyed by its head word
   * (lower case, singular): "sucre semoule", "sucre en poudre" and "sucre blanc" are one sugar,
   * so a mention qualified by one may name a list line holding another.
   */
  sameVariety: Readonly<Record<string, RegExp>>;
  /** The imperative that adds an ingredient, keyed by the ingredient's head word. */
  seasoningVerb: Readonly<Record<string, string>>;
  /** A clause holding it is a step done only under a condition. */
  conditional: RegExp;
  /** Text before a mention, in its clause, that leaves the ingredient out. */
  exclusion: RegExp;

  // Inventory: counts over raw post text.
  /** A heading stating a number of servings. */
  servingsInHeading: RegExp;
  /** A text mentioning a duration. */
  durationMention: RegExp;

  // Text after the last step: predicates on a whole line, read by the segmentation.
  /** A sentence that asks for an action: an infinitive lead, or an imperative. */
  instruction: RegExp;
  /**
   * A short run of adverbs or a negation opening a sentence, before the infinitive it modifies:
   * the sentence is read as an instruction without it.
   */
  instructionModifier: RegExp;
  /**
   * A function word opening the object of an instruction, tested on the text after its first
   * word: an article, a pronoun or a preposition that follows a verb ("la farine", "dans un
   * moule") and not a noun at the start of an ingredient line. Together with `instruction`, it
   * tells an ordered list of short steps after the ingredients from a list of ingredient names.
   */
  instructionObject: RegExp;
  /** A first-person marker: the author telling, not the recipe asking. */
  firstPerson: RegExp;
  /** A lead announcing a serving suggestion, tips or notes. */
  editorialLead: RegExp;
  /** A lead announcing a variant of the recipe: what follows is not a step of this one. */
  variantLead: RegExp;
  /**
   * A modal offering an option ("you can also …"), at the start of the line or of the clause
   * after its first comma. Its first capture group holds that leading clause, which the core
   * reads to tell an option from a step that opens with an instruction.
   */
  optionalModal: RegExp;
  /**
   * A condition of the recipe's process ("if needed", "if the sauce is too thin", "to taste"),
   * not of the reader's wishes: an option carrying one is an optional step of the recipe.
   */
  processCondition: RegExp;
}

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
  /**
   * The alternatives a name offers ("A or B"), each as the names a step may use for it, the
   * most complete first (an alternative written elided, French "A x ou y" or English "x or y A",
   * also completed: "A y", "x A"); empty when it offers none. Holds exactly when the line parser
   * reports the `alternative` issue for that name.
   */
  alternatives(text: string): string[][];
  /**
   * Whether a name puts its head noun first, so that the shorter phrases a step may use for it
   * are its prefixes ("chocolat noir", "zest of lemon"), or last, its suffixes ("dark
   * chocolate").
   */
  headFirst(words: string[]): boolean;
  /** The other word orders a name is written in; empty when it has none. */
  turnedAround(words: string[]): string[];
  /** The other grammatical number of a word. */
  pluralVariant(word: string): string;
  /** A written number (decimal separator, fraction) as a number. */
  parseNumber(text: string): number;
  vocabulary: LanguageVocabulary;
}
