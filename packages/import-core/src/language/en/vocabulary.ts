/**
 * English words and patterns the core algorithms read through `LanguageVocabulary`. Patterns
 * accept the typographic apostrophe besides the ASCII one, and `\s` already matches no-break
 * spaces, so they read unnormalised text too.
 */
import type { LanguageVocabulary } from '../types.js';

/**
 * The imperatives a recipe step opens with. English imperatives have no ending of their own, so
 * a closed list stands in for the French "-ez" and infinitive forms. Words that also open an
 * ingredient line as a noun are left out ("Brown sugar", "Cream cheese", "Mince", "Zest").
 */
export const COOKING_VERBS = [
  'add',
  'allow',
  'arrange',
  'bake',
  'baste',
  'beat',
  'blanch',
  'blend',
  'boil',
  'braise',
  'bring',
  'brush',
  'chill',
  'chop',
  'coat',
  'combine',
  'cook',
  'cool',
  'cover',
  'crush',
  'cut',
  'decorate',
  'dice',
  'discard',
  'dissolve',
  'divide',
  'drain',
  'drizzle',
  'enjoy',
  'fill',
  'flip',
  'fold',
  'form',
  'fry',
  'garnish',
  'grate',
  'grease',
  'grill',
  'heat',
  'keep',
  'knead',
  'layer',
  'leave',
  'let',
  'line',
  'make',
  'marinate',
  'mash',
  'measure',
  'melt',
  'mix',
  'peel',
  'place',
  'poach',
  'pour',
  'preheat',
  'prepare',
  'press',
  'put',
  'reduce',
  'refrigerate',
  'remove',
  'repeat',
  'return',
  'rinse',
  'roast',
  'roll',
  'rub',
  'saute',
  'sauté',
  'scatter',
  'season',
  'serve',
  'set',
  'shape',
  'sift',
  'simmer',
  'slice',
  'soak',
  'spoon',
  'spread',
  'sprinkle',
  'squeeze',
  'steam',
  'stir',
  'store',
  'strain',
  'stuff',
  'taste',
  'toast',
  'top',
  'toss',
  'transfer',
  'trim',
  'turn',
  'use',
  'wash',
  'whip',
  'whisk',
  'wrap',
] as const;

const VERB = COOKING_VERBS.join('|');

export const vocabulary: LanguageVocabulary = {
  durationUnit: String.raw`minutes?|mins?|hours?|hrs?|h`,
  decimalNumber: String.raw`\d+(?:\.\d+)?`,
  fractionCharacter: '[½¼¾]',
  // "1h30" is rare in English, but Gram times it whole wherever it is written.
  hourAndMinutes: String.raw`\d+h\d{2}`,
  // "10 to 12 minutes"; Gram reads only "-".
  rangeWord: 'to',
  // "10 or 12 minutes" between two numbers; between two full durations it is an alternative.
  alternativeWord: 'or',

  /**
   * Whole words: baking, resting, rising, chilling, freezing, marinating, infusing, cooling,
   * simmering, soaking and churning run unattended, and so does cooking, as the French pack
   * reads "cuire". "Drain" is left out: it drains at once.
   */
  passiveTimer:
    /(?<![\p{L}])(?:bak(?:e|es|ed|ing)|cook(?:s|ed|ing)?|roast(?:s|ed|ing)?|rest(?:s|ed|ing)?|rise|rising|prove|proof(?:ing)?|chill(?:s|ed|ing)?|refrigerat\p{L}*|fridge|freez\p{L}*|marinat\p{L}*|infus\p{L}*|cool(?:s|ed|ing)?|simmer(?:s|ed|ing)?|soak(?:s|ed|ing)?|steep(?:s|ed|ing)?|churn\p{L}*|ice cream maker|room temperature|set aside|stand|sit)(?![\p{L}])/iu,
  /** "the oven off", "turn off the oven", "switch the oven off". A burner turned off is not one. */
  ovenOff: /(?<![\p{L}])(?:oven\s+(?:is\s+)?(?:turned\s+|switched\s+)?off|(?:turn|switch)(?:ing)?\s+off\s+the\s+oven)(?![\p{L}])/iu,
  /** "without stopping", "stirring constantly", "whisking for 4 minutes"; "from time to time" is not one. */
  continuousAction:
    /without (?:stopping|a break|interruption)|constantly|continuously|non-?stop|(?<![\p{L}])(?:stirring|whisking|mixing|beating) for(?![\p{L}])/iu,
  /** "Note:", "NB:", "Tip:". */
  advicePrefix: /^\s*(?:note|nb|n\.b\.|tip|hint|warning|caution)\s*:/i,
  /** "8 min, or rather 10 min", "otherwise". */
  alternativeGap: /(?:^|[\s,;])(?:or|otherwise)(?:\s+(?:rather|even|about|so|for))*\s*$/i,
  /** "12 minutes for mini cakes", "25 minutes for a large loaf". */
  forASize: /^\s+for\s+(?:a|an|the|mini|small|large|individual)(?![\p{L}])/iu,
  /** "(8-12 minutes)", "(about 30 min)": nothing but "about" around the duration. */
  bareDurationAside: /^\s*(?:about|around|approximately|approx\.)?\s*$/i,
  /** A demonstrative ("during these 8 minutes"). "the" alone is not one, as French "les". */
  durationBackReference: /(?<![\p{L}])(?:these|this|those|that)\s+$/iu,
  /** Broader than `durationBackReference`: "the" too ("after the 8 minutes"). */
  timerBackReference: /(?<![\p{L}])(?:these|this|those|that|the)\s*$/iu,
  /** "20 minutes per pound", "per 500 g", "per inch of thickness". */
  ratePer:
    /^\s*per\s+(?:\d+(?:\.\d+)?\s*)?(?:pounds?|lbs?|kilos?|kilograms?|kg|grams?|g|inch(?:es)?|in|centimet(?:er|re)s?|cm)(?![\p{L}])/iu,
  /** "all the ingredients above", "the ingredients listed above"; "the mixture above" names a mixture. */
  wholeList: /(?<![\p{L}])(?:all\s+(?:of\s+)?)?the\s+(?:above\s+ingredients|ingredients\s+(?:listed\s+)?above)(?![\p{L}])/iu,

  linkingWords: new Set(['of', 'a', 'an', 'the', 'to', 'in', 'on', 'for', 'with']),
  /** "teaspoon of sumac", "pinch of salt": the phrase names the measure. "cloves" is a spice too. */
  unitWord: /^(?:tablespoons?|teaspoons?|spoons?|tbsp|tsp|pinch(?:es)?|dash(?:es)?|packets?|sachets?)$/i,
  /** "a few berries", "a little butter", "an apple". */
  quantifierPrefix: /^(?:a few\s+|a little\s+|some\s+|an?\s+)/i,
  quantifierWords: new Set(['a', 'an', 'few', 'little', 'some']),
  /** "sticks of cinnamon", "sheets of pastry", "a bottle of olive oil": the container or cut. */
  shapeWord:
    /^(?:slices?|discs?|rolls?|sheets?|handfuls?|leaf|leaves|pieces?|sprigs?|stalks?|sticks?|cubes?|packs?|packages?|cups?|pots?|jars?|bottles?|bags?|box(?:es)?|cartons?|cans?|tins?|ladles?|drops?|bunch(?:es)?)$/i,
  ofWord: /^of$/i,
  /** English never elides "of" onto the next word. */
  elidedOf: /(?!)/,
  /** "large parsnip", "small beetroot": steps write "the parsnip". */
  sizeAdjective: /^(?:large|big|small|little|medium|nice)$/i,
  /** "little gem": "little" belongs to the noun. */
  sizeCompound: /^little\s+gems?$/i,
  /** "seeds of 1 pomegranate", "greens of the beets": steps name the plant. */
  partWord: /^(?:seeds?|greens?)$/i,
  /** "yolks of 3 eggs", "whites of 2 eggs": only a part of the eggs the list holds. */
  wholePartWord: /^(?:yolks?|whites?)$/i,
  /** "essence of almond": steps write the flavour. */
  flavourWord: /^essences?$/i,
  /** "icing sugar", "white chocolate", "salted butter", "wholemeal flour". */
  varietyWord:
    /^(?:dark|white|milk|red|green|yellow|brown|black|icing|caster|castor|powdered|granulated|demerara|muscovado|plain|self-raising|self-rising|wholemeal|wholewheat|salted|unsalted|whole|skimmed|semi-skimmed|single|double|heavy|sour)$/i,
  /** White granulated sugar goes by both. */
  sameVariety: { sugar: /^(?:white|granulated)$/i },
  /** "Salt" and "pepper" are their own verbs, and "season" adds either: no verb stands for one. */
  seasoningVerb: {},
  /** "if the dough sticks", "unless"; "even if" concedes, it sets no condition. */
  conditional: /(?<![\p{L}])(?<!even\s)(?:if|unless)(?![\p{L}])/iu,
  /** "except the butter", "apart from the nuts"; "set aside" sets an ingredient aside. */
  exclusion: /(?<![\p{L}])(?:except|but not|apart from|other than)(?![\p{L}])/iu,

  /** "serves 6", "for about 20". */
  servingsInHeading: /(?:serves|for)\s+(?:about\s+)?\d+/i,
  durationMention: /\d+\s*(?:minutes?|mins?|hours?|hrs?\b|h\b)/i,

  /**
   * A cooking imperative opening the line, a clause after a comma or semicolon, or following
   * "then", "and" or "now" ("When ready, serve", "Stir, then pour"). "you can add" states a
   * possibility, as French "vous pouvez ajouter".
   */
  instruction: new RegExp(String.raw`(?:^\s*|[,;:]\s*|(?<![\p{L}])(?<!you\s+(?:\p{L}+\s+)?)(?:then|and|now)\s+)(?:${VERB})(?![\p{L}'’-])`, 'iu'),
  /** "do not open", "never", "gently fold", "always preheat". */
  instructionModifier: /^\s*(?:(?:do\s+not|don['’]t|never|always|gently|carefully|well|thoroughly|quickly|slowly)\s+)+/iu,
  /**
   * "Mix the flour", "Pour into a tin", "Add it": the articles, demonstratives, pronouns and
   * prepositions that follow a verb but not a noun at the start of an ingredient line. Every
   * word that also follows an ingredient noun is left out: "of", "and", "for", "in", "with",
   * "without", "or", "to" ("Salt and pepper", "Butter for the tin", "Oil in a spray", "Salmon
   * with the skin").
   */
  instructionObject: /^\s*(?:the|a|an|this|that|these|those|it|them|into|onto|everything)(?![\p{L}'’-])/iu,
  /** "I", "I've", "my oven", "me". "we" and "you" also address the reader in steps. */
  firstPerson: /(?<![\p{L}])(?:I(?:['’](?:m|ve|d|ll))?|[Mm][ey]|[Mm]ine)(?![\p{L}])/u,
  /** "Serving suggestion:", "Notes", "Our tips", "Cook's notes". */
  editorialLead: /^\s*\(?\s*(?:serving suggestions?|notes?|(?:our\s+|my\s+)?tips|cook['’]?s notes?)(?![\p{L}])/iu,
  /** "For a milder version, …", "For a honey variation", "Variation:". */
  variantLead: /^\s*\(?\s*(?:for an?\s+(?:\p{L}+\s+)?(?:version|variant|variation)|variations?|variants?)(?![\p{L}])/iu,
  /**
   * "You can also …", "It is possible to …", "If needed, they can …": the modal opens the line
   * or the clause after its first comma. "you cannot", "you can't" forbid: no option.
   */
  optionalModal:
    /^([^,]*,)?\s*(?:it(?:['’]s| is) (?:also\s+)?possible\s+to(?![\p{L}])|(?:you|one|they)\s+(?:can|could|may|might)(?![\p{L}'’])(?!\s+not(?![\p{L}])))/iu,
  /**
   * "if the sauce is too thin", "if needed", "if necessary", "as needed", "to taste". "if you
   * like", "if desired" set the reader's wish, and "even if" concedes: no condition.
   */
  processCondition:
    /(?<![\p{L}])(?:(?<!even\s)(?:if|unless)(?![\p{L}])(?!\s+(?:you\s+)?(?:like|prefer|wish|want|desired?|preferred)(?![\p{L}]))|as\s+needed(?![\p{L}])|to\s+taste(?![\p{L}]))/iu,
};
