import { describe, expect, it } from 'vitest';

import { fr } from '../../../../packages/import-core/src/language/fr/index.js';
import type { LanguageVocabulary } from '../../../../packages/import-core/src/language/types.js';

type PatternField = {
  [K in keyof LanguageVocabulary]: LanguageVocabulary[K] extends RegExp ? K : never;
}[keyof LanguageVocabulary];
type SourceField = {
  [K in keyof LanguageVocabulary]: LanguageVocabulary[K] extends string ? K : never;
}[keyof LanguageVocabulary];

const vocabulary = fr.vocabulary;

describe('pattern fields', () => {
  const cases: [PatternField, string, string][] = [
    ['passiveTimer', 'laisser reposer', 'fouetter'],
    ['ovenOff', 'puis coupez aussitôt le four', 'baissez le feu'],
    ['continuousAction', 'battre sans interruption', 'remuer parfois'],
    ['advicePrefix', 'Astuce : yuzu', 'Zestez le yuzu'],
    ['alternativeGap', ', ou bien ', ' puis '],
    ['forASize', ' pour une terrine de panais', ' au four'],
    ['bareDurationAside', 'environ ', 'selon le four'],
    ['durationBackReference', 'pendant ces ', 'sortez les '],
    ['timerBackReference', 'sortez les ', 'pendant '],
    ['ratePer', ' par kg', ' par tuba'],
    ['wholeList', 'Pilez au mortier les ingrédients ci-dessus avec le sumac', 'Versez la préparation au tahini ci-dessus'],
    ['unitWord', 'pincées', 'sumac'],
    ['quantifierPrefix', 'quelques baies', 'sumac moulu'],
    ['shapeWord', 'bâtons', 'panais'],
    ['ofWord', 'de', 'des'],
    ['elidedOf', "d'yuzu", 'dés'],
    ['sizeAdjective', 'grosses', 'panais'],
    ['sizeCompound', 'petits pois', 'petits panais'],
    ['partWord', 'graines', 'feuilles'],
    ['wholePartWord', 'jaunes', 'oeufs'],
    ['flavourWord', 'arôme', 'aromate'],
    ['varietyWord', 'glace', 'fondu'],
    ['conditional', 'si besoin', 'même si tiède'],
    ['exclusion', 'sauf le panais', 'mettez à part le panais'],
    ['servingsInHeading', 'pour environ 6', 'pour la sauce'],
    ['durationMention', '20 minutes', '20 g'],
    ['instruction', 'Au moment de servir, décorez de yuzu', 'Vous pouvez ajouter du miel'],
    ['instructionModifier', 'ne jamais ouvrir', 'nettoyer'],
    ['instructionObject', 'la farine et les œufs', 'en poudre'],
    ['firstPerson', "J'ajoute parfois du yuzu", 'Ajoutez du yuzu'],
    ['editorialLead', 'Suggestion de service : avec du pain', 'Pour la pâte au sumac :'],
    ['variantLead', 'Pour une version plus douce, remplacez le sumac', 'Pour une pâte plus souple, ajoutez du lait'],
    ['optionalModal', 'Si besoin, on peut ajouter du lait', "Quand on peut toucher la pâte, l'étaler"],
    ['processCondition', 'poursuivez la cuisson si la sauce est trop liquide', 'si vous le souhaitez, ajoutez du yuzu'],
  ];

  it.each(cases)('%s matches %j and not %j', (field, matching, other) => {
    const pattern = vocabulary[field];
    expect(pattern.test(matching)).toBe(true);
    expect(pattern.test(other)).toBe(false);
  });

  it('holds no global or sticky pattern, which would keep state between calls', () => {
    const patterns = Object.values(vocabulary).filter((v): v is RegExp => v instanceof RegExp);
    expect(patterns.length).toBe(cases.length);
    for (const p of patterns) expect(p.flags).not.toMatch(/[gy]/);
  });

  it('reads a function word opening an instruction object as a whole word, never a noun complement', () => {
    for (const object of ["l'eau", 'dans un moule', 'les panais', 'un peu', 'des œufs', 'ce mélange', 'cette pâte']) {
      expect(vocabulary.instructionObject.test(object)).toBe(true);
    }
    for (const complement of ['lait', 'demi-sel', 'de canne', "d'érable", 'du moulin', 'à soupe', 'et sel', 'pour le moule']) {
      expect(vocabulary.instructionObject.test(complement)).toBe(false);
    }
  });

  it('leaves out of an instruction object the words that also follow an ingredient noun', () => {
    // "Beurre sans sel", "Cidre sans alcool", "Saumon avec la peau", "Thon sur lit de salade",
    // "Canard sous vide", "Farine tout usage", "Poivre tous usages", "Herbes toutes fraîches",
    // "Sel puis poivre", "Sucre ensuite".
    const complements = ['sans sel', 'sans alcool', 'avec la peau', 'sur lit de salade', 'sous vide'];
    complements.push('tout usage', 'tous usages', 'toutes fraîches', 'puis poivre', 'ensuite');
    for (const complement of complements) expect(vocabulary.instructionObject.test(complement)).toBe(false);
  });

  it('keeps "les" out of the annotation back-reference only', () => {
    expect(vocabulary.timerBackReference.test('après les ')).toBe(true);
    expect(vocabulary.durationBackReference.test('après les ')).toBe(false);
    // The faithfulness rule also accepts the determiner glued to the timer.
    expect(vocabulary.timerBackReference.test('pendant ces')).toBe(true);
    expect(vocabulary.durationBackReference.test('pendant ces')).toBe(false);
  });
});

describe('source fields', () => {
  const cases: [SourceField, string, string][] = [
    ['durationUnit', 'mn', 'jours'],
    ['decimalNumber', '1,5', '1/2'],
    ['fractionCharacter', '½', '1/2'],
    ['hourAndMinutes', '1h30', '1h'],
    ['rangeWord', 'à', '-'],
    ['alternativeWord', 'ou', 'et'],
  ];

  it.each(cases)('%s matches %j and not %j', (field, matching, other) => {
    const whole = new RegExp(`^(?:${vocabulary[field]})$`, 'iu');
    expect(whole.test(matching)).toBe(true);
    expect(whole.test(other)).toBe(false);
  });
});

describe('word fields', () => {
  it.each([
    ['linkingWords', 'de', 'yuzu'],
    ['quantifierWords', 'quelques', 'sumac'],
  ] as const)('%s holds %j and not %j', (field, word, other) => {
    expect(vocabulary[field].has(word)).toBe(true);
    expect(vocabulary[field].has(other)).toBe(false);
  });

  it('maps a seasoning to the imperative that adds it', () => {
    expect(vocabulary.seasoningVerb['sel']).toBe('salez');
    expect(vocabulary.seasoningVerb['sumac']).toBeUndefined();
  });
});

describe('instruction', () => {
  it.each([
    'Servir aussitôt.',
    'Laisser refroidir avant de démouler.',
    'À déguster tiède !',
    'A déguster froid.',
    'Mélanger :',
    'Dégustez !',
    'Faites refroidir sur une grille.',
    'Servez-le avec une salade de mâche.',
    'Au moment de servir, parsemez de zestes de yuzu.',
    'Si vous le souhaitez, ajoutez une pincée de sumac.',
  ])('reads %j as an action', (text) => {
    expect(vocabulary.instruction.test(text)).toBe(true);
  });

  it.each([
    'Vous pouvez ajouter un peu de miel si vous le souhaitez.',
    'Depuis, la voisine réclame une part à chaque solstice.',
    "Je la prépare toujours la veille, c'est encore meilleur.",
    'Votre flan est prêt.',
    'Hier encore, le panais manquait.',
    'Le flan est cuit lorsque la lame ressort sèche.',
    'Il en reste assez pour le nez du chat.',
  ])('does not read %j as an action', (text) => {
    expect(vocabulary.instruction.test(text)).toBe(false);
  });
});
