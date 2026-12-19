import { describe, expect, it } from 'vitest';

import { parseIngredientLine, quantityBefore, statesQuantity } from '../../../../packages/import-core/src/language/en/ingredient-line.js';
import type { IngredientIssue } from '../../../../packages/import-core/src/language/types.js';

interface Expected {
  amount: string | null;
  unit: string | null;
  name: string;
  note?: string | null;
  optional?: boolean;
  issues?: IngredientIssue[];
}

describe('parseIngredientLine', () => {
  it.each<[string, Expected]>([
    ['200 g flour', { amount: '200', unit: 'g', name: 'flour' }],
    ['200g flour', { amount: '200', unit: 'g', name: 'flour' }],
    ['2 cups of flour', { amount: '2', unit: 'cups', name: 'flour' }],
    ['1.5 kg potatoes', { amount: '1.5', unit: 'kg', name: 'potatoes' }],
    ['2 tbsp olive oil', { amount: '2', unit: 'tbsp', name: 'olive oil' }],
    ['1 tsp. ground cumin', { amount: '1', unit: 'tsp.', name: 'ground cumin' }],
    ['3 fl oz cream', { amount: '3', unit: 'fl oz', name: 'cream' }],
    // Mixed numbers and vulgar fractions are kept as written: Gram reads them.
    ['1 1/2 cups sugar', { amount: '1 1/2', unit: 'cups', name: 'sugar' }],
    ['½ tsp salt', { amount: '½', unit: 'tsp', name: 'salt' }],
    ['1½ cups milk', { amount: '1½', unit: 'cups', name: 'milk' }],
    ['1/2 packet yeast', { amount: '1/2', unit: 'packet', name: 'yeast' }],
    ['3 to 4 eggs', { amount: '3-4', unit: null, name: 'eggs' }],
    ['2-3 tbsp honey', { amount: '2-3', unit: 'tbsp', name: 'honey' }],
    ['5 or 10 g salt', { amount: '5-10', unit: 'g', name: 'salt' }],
    ['3 large eggs', { amount: '3', unit: null, name: 'large eggs' }],
    ['2 cloves garlic', { amount: '2', unit: 'cloves', name: 'garlic' }],
    ['3 sheets of gelatine', { amount: '3', unit: 'sheets', name: 'gelatine' }],
    ['salt', { amount: null, unit: null, name: 'salt', issues: ['no-quantity'] }],
    ['freshly ground black pepper', { amount: null, unit: null, name: 'freshly ground black pepper', issues: ['no-quantity'] }],
    ['a few sprigs of thyme', { amount: null, unit: 'a few', name: 'sprigs of thyme', issues: ['no-quantity', 'imprecise-quantity'] }],
    ['a little tahini', { amount: null, unit: 'a little', name: 'tahini', issues: ['no-quantity', 'imprecise-quantity'] }],
    ['some flour', { amount: null, unit: 'some', name: 'flour', issues: ['no-quantity', 'imprecise-quantity'] }],
    // "a pinch" stays imprecise, as French "une pincée": the article is not read as one.
    ['a pinch of salt', { amount: null, unit: null, name: 'a pinch of salt', issues: ['no-quantity', 'imprecise-quantity'] }],
    ['a handful of walnuts', { amount: '1', unit: 'handful', name: 'walnuts' }],
    ['a cup of milk', { amount: '1', unit: 'cup', name: 'milk' }],
    ['optional: 50 g hazelnuts', { amount: '50', unit: 'g', name: 'hazelnuts', optional: true }],
    ['butter or margarine', { amount: null, unit: null, name: 'butter or margarine', issues: ['no-quantity', 'alternative'] }],
    ['carrots, turnips', { amount: null, unit: null, name: 'carrots, turnips', issues: ['no-quantity', 'possible-list'] }],
    // The taste qualifier leaves the name with the comma before it.
    ['salt and pepper, to taste', { amount: null, unit: null, name: 'salt and pepper', note: 'to taste', issues: ['no-quantity'] }],
    ['milk as needed', { amount: null, unit: null, name: 'milk', note: 'as needed', issues: ['no-quantity'] }],
    ['50 g sugar depending on the fruit', { amount: '50', unit: 'g', name: 'sugar', note: 'depending on the fruit' }],
    ['10 g butter (softened)', { amount: '10', unit: 'g', name: 'butter', note: 'softened' }],
    // English writes the preparation after a comma: it is the note, verbatim.
    ['1 onion, finely chopped', { amount: '1', unit: null, name: 'onion', note: 'finely chopped' }],
    ['200 g flour, sifted', { amount: '200', unit: 'g', name: 'flour', note: 'sifted' }],
    ['1 onion, peeled and chopped', { amount: '1', unit: null, name: 'onion', note: 'peeled and chopped' }],
    ['2 carrots, peeled, then grated', { amount: '2', unit: null, name: 'carrots', note: 'peeled, then grated' }],
    ['100 g butter, cut into cubes', { amount: '100', unit: 'g', name: 'butter', note: 'cut into cubes' }],
    ['2 eggs, beaten', { amount: '2', unit: null, name: 'eggs', note: 'beaten' }],
    ['1 aubergine, halved lengthways', { amount: '1', unit: null, name: 'aubergine', note: 'halved lengthways' }],
    ['50 g butter, at room temperature', { amount: '50', unit: 'g', name: 'butter', note: 'at room temperature' }],
    ['10 g butter, plus extra for greasing', { amount: '10', unit: 'g', name: 'butter', note: 'plus extra for greasing' }],
    ['2 tbsp mixed herbs, chopped', { amount: '2', unit: 'tbsp', name: 'mixed herbs', note: 'chopped' }],
    // One note only: a parenthesised note keeps the preparation in the name, unflagged.
    ['1 onion, chopped (red)', { amount: '1', unit: null, name: 'onion, chopped', note: 'red' }],
    // Anything else after a comma may be more ingredients: the line stays whole and is flagged.
    ['1 cup salt, pepper and nutmeg', { amount: '1', unit: 'cup', name: 'salt, pepper and nutmeg', issues: ['possible-list'] }],
    ['2 tbsp parsley, basil and chives', { amount: '2', unit: 'tbsp', name: 'parsley, basil and chives', issues: ['possible-list'] }],
    // A participle followed by a noun names an ingredient, not a preparation.
    ['1 tbsp cumin, smoked paprika', { amount: '1', unit: 'tbsp', name: 'cumin, smoked paprika', issues: ['possible-list'] }],
    ['1 lemon, zest and juice', { amount: '1', unit: null, name: 'lemon, zest and juice', issues: ['possible-list'] }],
    ['1 avocado, ripe', { amount: '1', unit: null, name: 'avocado, ripe', issues: ['possible-list'] }],
    // A package size between the number and the unit is the note.
    ['1 (14 oz) can chopped tomatoes', { amount: '1', unit: 'can', name: 'chopped tomatoes', note: '14 oz' }],
    ['1 heaped teaspoon cinnamon', { amount: '1', unit: 'teaspoon', name: 'cinnamon', note: 'heaped' }],
    ['2 g of tea bags', { amount: '2', unit: 'g', name: 'tea bags' }],
    ['2 g sachets of tea', { amount: '2', unit: 'g', name: 'sachets of tea', issues: ['conflicting-unit-words'] }],
    ['200 g', { amount: '200', unit: 'g', name: '', issues: ['unparsed'] }],
    // A distributive line: each listed item takes the line's quantity.
    ['1 tsp each cumin and coriander', { amount: '1', unit: 'tsp', name: 'cumin and coriander', issues: ['distributive'] }],
    ['2 g of each: cumin, caraway', { amount: '2', unit: 'g', name: 'cumin, caraway', issues: ['distributive'] }],
    [
      '1 pinch each of the following: thyme, bay',
      { amount: '1', unit: 'pinch', name: 'thyme, bay', issues: ['distributive'] },
    ],
    ['3 each: turnip, parsnip', { amount: '3', unit: null, name: 'turnip, parsnip', issues: ['distributive'] }],
    // "each" after a name is no distributive lead.
    ['2 eggs each', { amount: '2', unit: null, name: 'eggs each' }],
    // A "name: details" line without a quantity: the details are the note, not a list.
    [
      'pink radishes: 1 bunch of large ones, a few small',
      { amount: null, unit: null, name: 'pink radishes', note: '1 bunch of large ones, a few small', issues: ['no-quantity', 'colon-note'] },
    ],
    // A sub-part label before the colon is not a name.
    [
      'For the sauce: 2 tomatoes, 1 onion',
      { amount: null, unit: null, name: 'For the sauce: 2 tomatoes, 1 onion', issues: ['no-quantity', 'possible-list'] },
    ],
    // A later comma item stating its own quantity makes the line a possible list.
    ['1 onion, 2 shallots', { amount: '1', unit: null, name: 'onion, 2 shallots', issues: ['possible-list'] }],
    ['ground vanilla.', { amount: null, unit: null, name: 'ground vanilla.', issues: ['no-quantity'] }],
    ['1 tsp ground vanilla.', { amount: '1', unit: 'tsp', name: 'ground vanilla' }],
  ])('reads %j', (raw, expected) => {
    expect(parseIngredientLine(raw)).toEqual({
      raw,
      amount: expected.amount,
      unit: expected.unit,
      name: expected.name,
      note: expected.note ?? null,
      plus: [],
      optional: expected.optional ?? false,
      issues: expected.issues ?? [],
    });
  });

  it('splits a quantity written after "+" off the name and flags it', () => {
    const line = parseIngredientLine('100 g sugar + 1 teaspoon vanilla sugar');
    expect(line.amount).toBe('100');
    expect(line.unit).toBe('g');
    expect(line.name).toBe('sugar');
    expect(line.plus).toEqual([{ amount: '1', unit: 'teaspoon', name: 'vanilla sugar' }]);
    expect(line.issues).toEqual(['plus-quantity']);
  });

  it.each([
    ['250 g flour', '250 g flour'],
    ['1 tsp baker’s yeast', "1 tsp baker's yeast"],
    ['optional: 50 g hazelnuts', 'optional: 50 g hazelnuts'],
  ])('reads %j like its ASCII equivalent', (typographic, ascii) => {
    const { raw, ...read } = parseIngredientLine(typographic);
    const { raw: _asciiRaw, ...expected } = parseIngredientLine(ascii);
    expect(raw).toBe(typographic);
    expect(read).toEqual(expected);
  });
});

describe('quantityBefore', () => {
  it('reads a number and a unit before a mention', () => {
    expect(quantityBefore('add 200 g ')).toEqual({ amount: '200', unit: 'g', text: '200 g', article: false });
    expect(quantityBefore('add 2 cups of ')).toEqual({ amount: '2', unit: 'cups', text: '2 cups of', article: false });
  });

  it('reads a numeric range without a unit before a mention', () => {
    expect(quantityBefore('fold in 4 to 6 ')).toEqual({ amount: '4-6', unit: null, text: '4 to 6', article: false });
  });

  it('reads a mixed number before a mention', () => {
    expect(quantityBefore('stir in 1 1/2 cups of ')?.amount).toBe('1 1/2');
  });

  it('reads "a" with a unit as one', () => {
    expect(quantityBefore('lay a slice of ')).toEqual({ amount: '1', unit: 'slice', text: 'a slice of', article: true });
  });

  it('reads "a few" with a unit without an amount', () => {
    expect(quantityBefore('top with a few sprigs of ')).toEqual({ amount: null, unit: 'sprigs', text: 'a few sprigs of', article: false });
  });

  it.each(['add the ', 'a few ', 'a little ', 'an '])('reads nothing in %j', (text) => {
    expect(quantityBefore(text)).toBeNull();
  });
});

describe('statesQuantity', () => {
  it.each([
    ['pour 20 ml of ', '20', 'ml', true],
    ['pour 10 ml of ', '20', 'ml', false],
    ['pour 20 ml of ', null, 'ml', false],
    ['pour 20 g of ', '20', 'ml', false],
    ['add 1.5 kg ', '1.5', 'kg', true],
    ['add 1/2 packet of ', '0.5', 'packets', true],
    ['add 1 1/2 cups ', '1½', 'cup', true],
    ['add the 2 ', '2', null, true],
    ['add 3 tbsp. ', '3', 'tbsp', true],
  ])('statesQuantity(%j, %j, %j) is %s', (text, amount, unit, expected) => {
    expect(statesQuantity(text, amount, unit)).toBe(expected);
  });
});
