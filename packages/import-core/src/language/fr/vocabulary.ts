/**
 * French words and patterns the core algorithms read through `LanguageVocabulary`. Patterns
 * accept the typographic apostrophe besides the ASCII one, and `\s` already matches no-break
 * spaces, so they read unnormalised text too.
 */
import type { LanguageVocabulary } from '../types.js';

export const vocabulary: LanguageVocabulary = {
  durationUnit: String.raw`minutes?|min|mn|heures?|h`,
  decimalNumber: String.raw`\d+(?:[,.]\d+)?`,
  fractionCharacter: '[½¼¾]',
  // "1h30": the minutes are never timed alone.
  hourAndMinutes: String.raw`\d+h\d{2}`,
  // "10 à 12 minutes"; Gram reads only "-".
  rangeWord: 'à',
  // "10 ou 12 minutes" between two numbers; between two full durations it is an alternative.
  alternativeWord: 'ou',

  /**
   * Whole verb forms, not stems: "croûte" and "grille" (a cooling rack) do not mean waiting.
   * An ice cream machine churns unattended, and a dish left to simmer, to brown under the
   * grill, to blanch or to drain ("laissez égoutter") cooks unattended. The imperative
   * "égouttez" is not one: it drains at once.
   */
  passiveTimer:
    /enfourn|cui(re|sson|t)|repos|lever|levée|gonfler|refroidir|réfrigér|frigo|au frais|congél|mariner|infuser|tiédir|croûter|croûtez|griller|grillez|gratiner|gratinez|sécher|séchez|température ambiante|turbine|turbiner|turbinez|sorbetière|mijot|blanchir|blanchissez|égoutter/i,
  /**
   * "le four éteint", "éteignez ensuite le four", "coupez le four". A burner put out ("éteignez
   * le feu") is not one: the step often goes on by hand.
   */
  ovenOff: /four\s+(?:est\s+)?éteint|(?:éteign\p{L}*|éteindre|coupe[zr]?)(?:\s+\p{L}+){0,2}\s+four(?![\p{L}])/iu,
  /** "sans cesser de fouetter", "en tournant pendant 4 minutes"; "de temps en temps" is not one. */
  continuousAction:
    /sans (?:cesser|arrêt|arrêter|interruption|s['’]arrêter)|constamment|continuellement|en (?:remuant|mélangeant|tournant|fouettant) pendant/i,
  /** "Attention :", "NB :", "Astuce :". */
  advicePrefix: /^\s*(?:attention|nb|n\.b\.|astuce|conseil|remarque)\s*:/i,
  /** "8 min, ou plutôt 10 min", "sinon". */
  alternativeGap: /(?:^|[\s,;])(?:ou|sinon)(?:\s+(?:bien|alors|plutôt|environ|pendant))*\s*$/i,
  /** "12 minutes pour des moules à mini-cakes". */
  forASize: /^\s+pour\s+(?:des|une?|les|le|la|l['’])(?![\p{L}])/iu,
  /** "(8-12 minutes)", "(environ 30 min)": nothing but "environ" around the duration. */
  bareDurationAside: /^\s*(?:environ\s*)?$/i,
  /**
   * A demonstrative ("pendant ces 8 minutes") or "des" ("au bout des 40 minutes"). "les" alone
   * is not one: it is also a pronoun ("retirez-les 5 minutes avant").
   */
  durationBackReference: /(?<![\p{L}])(?:ces|cette|cet|ce|des)\s+$/iu,
  /**
   * Broader than `durationBackReference`: "les" too ("après les 8 minutes"), and the
   * determiner may touch the timer. "les" as a pronoun only matters when an earlier timer holds
   * the same duration.
   */
  timerBackReference: /(?<![\p{L}])(?:ces|cette|cet|ce|des|les)\s*$/iu,
  /** "12 minutes par livre", "par 250 g", "par cm d'épaisseur". */
  ratePer: /^\s*par\s+(?:\d+(?:[,.]\d+)?\s*)?(?:livres?|kilos?|kilogrammes?|kg|grammes?|g|centimètres?|cm|mètres?|m)(?![\p{L}])/iu,
  /** "tous les ingrédients ci-dessus", "les ingrédients de la liste ci-dessus"; "le mélange ci-dessus" names a mixture. */
  wholeList: /(?<![\p{L}])(?:tous\s+)?les\s+ingrédients\s+(?:de\s+la\s+liste\s+)?ci-dessus(?![\p{L}])/iu,

  linkingWords: new Set(['de', "d'", 'd’', 'à', 'a', 'en', 'au', 'aux', 'du', 'des', 'la', 'le', 'les']),
  /** "cuillère à moka de sumac": the phrase names the spoon. */
  unitWord: /^(cuillères?|pointes?|pincées?|sachets?|gousses?)$/i,
  /** "quelques baies", "un peu de beurre", "une pomme". */
  quantifierPrefix: /^(?:quelques\s+|un peu (?:de\s+|d['’])|une?\s+)/i,
  quantifierWords: new Set(['quelques', 'un', 'une', 'peu']),
  /** "bâtons de cannelle", "rouleaux de pâte", "cubes de potiron". */
  shapeWord:
    /^(tranches?|disques?|rouleaux?|poignées?|feuilles?|morceaux?|brins?|branches?|bâtons?|cubes?|paquets?|tasses?|pots?|boîtes?|louches?|gouttes?)$/i,
  ofWord: /^de$/i,
  elidedOf: /^d['’]/i,
  /** "gros panais", "petite betterave": steps write "le panais". */
  sizeAdjective: /^(?:gros|grosses?|grande?s?|petite?s?|beaux?|belles?)$/i,
  /** "petits pois", "petits suisses": "petit" belongs to the noun. */
  sizeCompound: /^petits?\s+(?:pois|suisses?)$/i,
  /** "verts de blettes", "graines de fenouil": steps write "les blettes", "le fenouil". */
  partWord: /^(?:verts?|graines?)$/i,
  /** "jaune d'oeuf", "blancs d'oeufs": only a part of the eggs the list holds. */
  wholePartWord: /^(?:jaunes?|blancs?)$/i,
  /** "arôme amande", "arôme d'orange": steps write the flavour. */
  flavourWord: /^arômes?$/i,
  /**
   * "sucre glace", "chocolat blanc", "beurre demi-sel", "farine complète". Never a state a
   * preparation gives ("liquide", "fondu"): melted butter is still the unsalted butter listed.
   */
  varietyWord:
    /^(?:noire?s?|blanc(?:he)?s?|rouges?|verte?s?|jaunes?|brune?s?|roux|rousses?|blonde?s?|glace|semoule|poudre|cristal|cassonade|complète?s?|semi-complète?s?|doux|douces?|demi-sel|salée?s?|non-salée?s?|entière?s?|écrémée?s?|demi-écrémée?s?)$/i,
  /** White granulated sugar goes by all of these. */
  sameVariety: { sucre: /^(?:semoule|poudre|cristal|blancs?)$/i },
  seasoningVerb: { sel: 'salez', poivre: 'poivrez' },
  /** "si la pâte colle", "s'il en reste"; "même si" concedes, it sets no condition. */
  conditional: /(?<![\p{L}])(?<!même\s)(?:si|s['’]ils?)(?![\p{L}])/iu,
  /** "sauf le beurre", "excepté les noix"; "mettez à part" sets an ingredient aside. */
  exclusion: /(?<![\p{L}])(?:exceptée?s?|sauf|hormis|à l['’]exception)(?![\p{L}])/iu,

  /** "pour 6", "pour environ 20". */
  servingsInHeading: /pour\s+(?:environ\s+)?\d+/i,
  durationMention: /\d+\s*(min|minutes|h\b|heures?)/i,

  /**
   * "Servir aussitôt", "À déguster tiède", "Mélanger :" (an infinitive lead), or an imperative
   * anywhere ("Au moment de servir, décorez", "faites"). A "-ez" form after "vous" states a
   * possibility ("vous pouvez ajouter", "si vous le souhaitez"); "assez", "chez" and "nez" are no
   * verbs, and the lead words listed are no infinitives.
   */
  instruction:
    /^\s*(?:[àa]\s+)?(?!(?:votre|notre|entre|contre|autre|quatre|hier|cher|fier|hiver|premier|dernier)(?![\p{L}]))\p{L}+(?:er|ir|re)(?![\p{L}])|(?<![\p{L}])(?<!vous\s+(?:\p{L}+['’]?\s*){0,2})(?!(?:assez|chez|nez|rez)(?![\p{L}]))(?:\p{L}{2,}ez|(?:re)?faites)(?![\p{L}])/iu,
  /**
   * "ne pas ouvrir", "ne jamais", "bien mélanger", "toujours préchauffer": a negation or an
   * adverb in front of an infinitive, as a tip writes it after its lead.
   */
  instructionModifier: /^\s*(?:(?:ne\s+(?:pas|jamais)|bien|toujours|surtout|doucement|délicatement)\s+)+/iu,
  /**
   * "Mélanger la farine", "Verser dans un moule", "Versez l'eau", "Ajouter ce mélange": the
   * articles, demonstratives and the one preposition that follow a verb but not a noun at the
   * start of an ingredient line. Every word that also follows an ingredient noun is left out:
   * "de", "d'", "du", "en", "à", "au", "aux", "et", "pour", "par" ("Sucre de canne", "Poivre du
   * moulin", "Sucre en poudre", "Poivre et sel", "Beurre pour le moule"), "sans", "avec",
   * "sur", "sous" ("Beurre sans sel", "Cidre sans alcool", "Saumon avec la peau", "Canard sous
   * vide"), "tout", "tous", "toutes" ("Farine tout usage") and "puis", "ensuite" ("Sel puis
   * poivre"). "des" stays although it contracts "de les" after a noun ("Herbes des
   * montagnes"): such a line is rare at the start of a list item, and an instruction
   * ("Ajouter des œufs") needs it more.
   */
  instructionObject: /^\s*(?:(?:le|la|les|un|une|des|ce|cet|cette|ces|dans)(?![\p{L}'’-])|l['’](?=\p{L}))/iu,
  /** "je", "j'ai", "mon four", "m'a"; "nous" and "vous" also address the reader in steps. */
  firstPerson: /(?<![\p{L}])(?:(?:je|moi|mon|ma|mes|me)(?![\p{L}])|[jm]['’](?=\p{L}))/iu,
  /** "Suggestion de service :", "Notes", "Nos astuces". */
  editorialLead: /^\s*\(?\s*(?:suggestions? de (?:service|présentation)|notes?|(?:nos )?astuces|conseils|remarques)(?![\p{L}])/iu,
  /** "Pour une version plus douce, …", "Pour une variante au miel", "Variante :", "En variante". */
  variantLead: /^\s*\(?\s*(?:pour une (?:version|variante)|variantes?|en variante)(?![\p{L}])/iu,
  /**
   * "Vous pouvez aussi …", "On peut …", "Il est possible de …", "Si besoin, ils peuvent …": the
   * modal opens the line or the clause after its first comma. "Quand on peut toucher la pâte"
   * sets a moment, and "vous ne pouvez pas" forbids: neither offers an option.
   */
  optionalModal:
    /^([^,]*,)?\s*(?:il est (?:aussi\s+|également\s+)?possible\s+(?:de(?![\p{L}])|d['’])|(?:vous|on|ils|elles)\s+(?:pouvez|peut|peuvent|pourrez|pourra|pourront)(?![\p{L}]))/iu,
  /**
   * "si la sauce est trop liquide", "s'il épaissit", "si besoin", "si nécessaire", "au besoin",
   * "selon le goût". Broader than `conditional`, which reads ingredient mentions. "si vous le
   * souhaitez", "si vous préférez" set the reader's wish, and "même si" concedes: no condition.
   */
  processCondition:
    /(?<![\p{L}])(?:(?<!même\s)(?:si|s['’]ils?)(?![\p{L}])(?!\s+vous\s+(?:le\s+|l['’]\s*)?(?:souhaitez|voulez|préférez|aimez|désirez)(?![\p{L}]))|au\s+besoin(?![\p{L}])|selon(?![\p{L}]))/iu,
};
