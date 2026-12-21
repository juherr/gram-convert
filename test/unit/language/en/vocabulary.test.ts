import { describe, expect, it } from 'vitest';

import { en } from '../../../../packages/import-core/src/language/en/index.js';
import type { LanguageVocabulary } from '../../../../packages/import-core/src/language/types.js';

type PatternField = {
  [K in keyof LanguageVocabulary]: LanguageVocabulary[K] extends RegExp ? K : never;
}[keyof LanguageVocabulary];
type SourceField = {
  [K in keyof LanguageVocabulary]: LanguageVocabulary[K] extends string ? K : never;
}[keyof LanguageVocabulary];

const vocabulary = en.vocabulary;

describe('pattern fields', () => {
  const cases: [PatternField, string, string][] = [
    ['passiveTimer', 'leave to rest', 'whisk'],
    ['ovenOff', 'then turn off the oven at once', 'lower the heat'],
    ['continuousAction', 'beat without stopping', 'stir from time to time'],
    ['advicePrefix', 'Tip: yuzu', 'Zest the yuzu'],
    ['alternativeGap', ', or rather ', ' then '],
    ['forASize', ' for a parsnip terrine', ' in the oven'],
    ['bareDurationAside', 'about ', 'depending on the oven'],
    ['durationBackReference', 'during these ', 'take out the '],
    ['timerBackReference', 'after the ', 'during '],
    ['ratePer', ' per kg', ' per tuba'],
    ['wholeList', 'Pound all the ingredients above with the sumac', 'Pour the tahini mixture above'],
    ['unitWord', 'pinches', 'sumac'],
    ['quantifierPrefix', 'a few berries', 'ground sumac'],
    ['shapeWord', 'sticks', 'parsnips'],
    ['ofWord', 'of', 'off'],
    ['sizeAdjective', 'large', 'parsnips'],
    ['sizeCompound', 'little gem', 'little parsnips'],
    ['partWord', 'seeds', 'leaves'],
    ['wholePartWord', 'yolks', 'eggs'],
    ['flavourWord', 'essence', 'extract'],
    ['varietyWord', 'icing', 'melted'],
    ['conditional', 'if needed', 'even if warm'],
    ['exclusion', 'except the parsnip', 'set the parsnip aside'],
    ['servingsInHeading', 'serves about 6', 'for the sauce'],
    ['durationMention', '20 minutes', '20 g'],
    ['instruction', 'When ready, garnish with yuzu', 'You can add some honey'],
    ['instructionModifier', 'do not open', 'nothing'],
    ['instructionObject', 'the flour and the eggs', 'and pepper'],
    ['firstPerson', 'I sometimes add yuzu', 'Add yuzu'],
    ['editorialLead', 'Serving suggestion: with bread', 'For the sumac dough:'],
    ['variantLead', 'For a milder version, replace the sumac', 'For a softer dough, add milk'],
    ['optionalModal', 'If needed, you can add milk', "You can't open the oven"],
    ['processCondition', 'keep cooking if the sauce is too thin', 'if you like, add yuzu'],
  ];

  it.each(cases)('%s matches %j and not %j', (field, matching, other) => {
    const pattern = vocabulary[field];
    expect(pattern.test(matching)).toBe(true);
    expect(pattern.test(other)).toBe(false);
  });

  it('holds no global or sticky pattern, which would keep state between calls', () => {
    const patterns = Object.values(vocabulary).filter((v): v is RegExp => v instanceof RegExp);
    // `elidedOf` matches nothing: it is checked on its own below.
    expect(patterns.length).toBe(cases.length + 1);
    for (const p of patterns) expect(p.flags).not.toMatch(/[gy]/);
  });

  it('never elides "of" onto the next word', () => {
    for (const word of ["o'clock", 'of', "d'yuzu", '']) expect(vocabulary.elidedOf.test(word)).toBe(false);
    expect('of'.replace(vocabulary.elidedOf, '')).toBe('of');
  });

  it('reads a function word opening an instruction object as a whole word, never a noun complement', () => {
    for (const object of ['the water', 'into a tin', 'it', 'them gently', 'this mixture', 'a little']) {
      expect(vocabulary.instructionObject.test(object)).toBe(true);
    }
    // "Salt and pepper", "Butter for the tin", "Oil in a spray", "Salmon with the skin",
    // "Butter without salt", "Sugar of cane", "Flour all-purpose", "Theme".
    for (const complement of ['and pepper', 'for the tin', 'in a spray', 'with the skin', 'without salt', 'of cane', 'all-purpose', 'theme']) {
      expect(vocabulary.instructionObject.test(complement)).toBe(false);
    }
  });

  it('keeps "the" out of the annotation back-reference only', () => {
    expect(vocabulary.timerBackReference.test('after the ')).toBe(true);
    expect(vocabulary.durationBackReference.test('after the ')).toBe(false);
    expect(vocabulary.timerBackReference.test('during these')).toBe(true);
    expect(vocabulary.durationBackReference.test('during these')).toBe(false);
  });

  it('reads the oven off but not a burner off', () => {
    expect(vocabulary.ovenOff.test('leave in the oven, switched off')).toBe(false);
    expect(vocabulary.ovenOff.test('with the oven off, leave for 1 hour')).toBe(true);
    expect(vocabulary.ovenOff.test('turn off the heat')).toBe(false);
  });
});

describe('source fields', () => {
  const cases: [SourceField, string, string][] = [
    ['durationUnit', 'mins', 'days'],
    ['decimalNumber', '1.5', '1,5'],
    ['fractionCharacter', '½', '1/2'],
    ['hourAndMinutes', '1h30', '1h'],
    ['rangeWord', 'to', '-'],
    ['alternativeWord', 'or', 'and'],
  ];

  it.each(cases)('%s matches %j and not %j', (field, matching, other) => {
    const whole = new RegExp(`^(?:${vocabulary[field]})$`, 'iu');
    expect(whole.test(matching)).toBe(true);
    expect(whole.test(other)).toBe(false);
  });
});

describe('word fields', () => {
  it.each([
    ['linkingWords', 'of', 'yuzu'],
    ['quantifierWords', 'few', 'sumac'],
  ] as const)('%s holds %j and not %j', (field, word, other) => {
    expect(vocabulary[field].has(word)).toBe(true);
    expect(vocabulary[field].has(other)).toBe(false);
  });

  it('maps no seasoning to a verb: "salt" and "pepper" are their own', () => {
    expect(vocabulary.seasoningVerb).toEqual({});
  });
});

describe('instruction', () => {
  it.each([
    'Serve at once.',
    'Leave to cool before turning out.',
    'Mix:',
    'Enjoy!',
    'Cool on a wire rack.',
    'Serve it with a lamb’s lettuce salad.',
    'Just before serving, scatter over the yuzu zest.',
    'If you like, add a pinch of sumac.',
    'Stir, then pour into the tin.',
  ])('reads %j as an action', (text) => {
    expect(vocabulary.instruction.test(text)).toBe(true);
  });

  it.each([
    'You can add a little honey if you like.',
    'You can then add a little honey.',
    'Since then, the neighbour asks for a slice every solstice.',
    'I always make it the day before, it is even better.',
    'Your flan is ready.',
    'The flan is cooked when the blade comes out dry.',
    'Brown sugar',
    'Mixed spice',
    'Cream cheese',
  ])('does not read %j as an action', (text) => {
    expect(vocabulary.instruction.test(text)).toBe(false);
  });
});
