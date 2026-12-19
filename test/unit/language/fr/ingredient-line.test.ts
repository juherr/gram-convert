import { describe, expect, it } from 'vitest';

import { parseIngredientLine, quantityBefore, statesQuantity } from '../../../../packages/import-core/src/language/fr/ingredient-line.js';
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
    ['200 g de farine', { amount: '200', unit: 'g', name: 'farine' }],
    ['1,5 kg de pommes de terre', { amount: '1,5', unit: 'kg', name: 'pommes de terre' }],
    ["2 cuillères à soupe d'huile d'olive", { amount: '2', unit: 'cuillères à soupe', name: "huile d'olive" }],
    ['2 c. à soupe de sucre', { amount: '2', unit: 'c. à soupe', name: 'sucre' }],
    ['1 c. à café de fenugrec moulu', { amount: '1', unit: 'c. à café', name: 'fenugrec moulu' }],
    ['1/2 sachet de levure',{ amount: '1/2', unit: 'sachet', name: 'levure' }],
    ['3 à 4 œufs', { amount: '3-4', unit: null, name: 'œufs' }],
    ['5 ou 10 g de sel', { amount: '5-10', unit: 'g', name: 'sel' }],
    ['sel', { amount: null, unit: null, name: 'sel', issues: ['no-quantity'] }],
    ['poivre du moulin', { amount: null, unit: null, name: 'poivre du moulin', issues: ['no-quantity'] }],
    [
      'quelques brins de thym',
      { amount: null, unit: 'quelques', name: 'brins de thym', issues: ['no-quantity', 'imprecise-quantity'] },
    ],
    ['un peu de tahini au sumac', { amount: null, unit: 'un peu', name: 'tahini au sumac', issues: ['no-quantity', 'imprecise-quantity'] }],
    ['de la farine', { amount: null, unit: null, name: 'farine', issues: ['no-quantity'] }],
    ['une poignée de noix', { amount: '1', unit: 'poignée', name: 'noix' }],
    ['facultatif : 50 g de noisettes', { amount: '50', unit: 'g', name: 'noisettes', optional: true }],
    ['beurre ou margarine', { amount: null, unit: null, name: 'beurre ou margarine', issues: ['no-quantity', 'alternative'] }],
    ['carottes, navets', { amount: null, unit: null, name: 'carottes, navets', issues: ['no-quantity', 'possible-list'] }],
    // The taste qualifier leaves the name but the comma before it stays, read as a list.
    [
      'sel, selon votre goût',
      { amount: null, unit: null, name: 'sel,', note: 'selon votre goût', issues: ['no-quantity', 'possible-list'] },
    ],
    ['50 g de sucre selon la saison', { amount: '50', unit: 'g', name: 'sucre', note: 'selon la saison' }],
    ['10 g de beurre (mou)', { amount: '10', unit: 'g', name: 'beurre', note: 'mou' }],
    ['7 cuillères à café rases de fenugrec moulu', { amount: '7', unit: 'cuillères à café', name: 'fenugrec moulu', note: 'rases' }],
    [
      '2 g de sachets de thé',
      { amount: '2', unit: 'g', name: 'sachets de thé', issues: ['conflicting-unit-words'] },
    ],
    ['200 g', { amount: '200', unit: 'g', name: '', issues: ['unparsed'] }],
    // A distributive line: each listed item takes the line's quantity.
    [
      '1 cuillère à café de chacune des épices suivantes : cumin, carvi',
      { amount: '1', unit: 'cuillère à café', name: 'cumin, carvi', issues: ['distributive'] },
    ],
    [
      '2 g de chaque épice suivante : cumin, coriandre et carvi',
      { amount: '2', unit: 'g', name: 'cumin, coriandre et carvi', issues: ['distributive'] },
    ],
    ['1 pincée de chacun des aromates suivants : thym, laurier', { amount: '1', unit: 'pincée', name: 'thym, laurier', issues: ['distributive'] }],
    ['3 de chaque légume suivant : navet, panais', { amount: '3', unit: null, name: 'navet, panais', issues: ['distributive'] }],
    // The phrasing list is closed: "de chaque" without "suivant" is not read as distributive.
    ['1 pincée de chaque : thym, laurier', { amount: '1', unit: 'pincée', name: 'chaque : thym, laurier' }],
    // A "name : details" line without a quantity: the details are the note, not a list.
    [
      'panais roses : 1 paquet de grands, quelques petits',
      { amount: null, unit: null, name: 'panais roses', note: '1 paquet de grands, quelques petits', issues: ['no-quantity', 'colon-note'] },
    ],
    ['de la farine : fine', { amount: null, unit: null, name: 'farine', note: 'fine', issues: ['no-quantity', 'colon-note'] }],
    // A sub-part label before the colon is not a name: the line is read as before the colon rule.
    [
      'Pour la sauce : 2 tomates, 1 oignon',
      { amount: null, unit: null, name: 'Pour la sauce : 2 tomates, 1 oignon', issues: ['no-quantity', 'possible-list'] },
    ],
    ['POUR LE DÉCOR : persil', { amount: null, unit: null, name: 'POUR LE DÉCOR : persil', issues: ['no-quantity'] }],
    // One note only: a parenthesised note keeps the colon in the name.
    ['sel : fin (gris)', { amount: null, unit: null, name: 'sel : fin', note: 'gris', issues: ['no-quantity'] }],
    // A later comma item stating its own quantity makes the line a possible list.
    ['1 oignon, 2 échalotes', { amount: '1', unit: null, name: 'oignon, 2 échalotes', issues: ['possible-list'] }],
    ['1 oignon, 2 échalotes, sel', { amount: '1', unit: null, name: 'oignon, 2 échalotes, sel', issues: ['possible-list'] }],
    // A comma item without a quantity is a note or a detail: the line is no list.
    ['200 g de farine, tamisée', { amount: '200', unit: 'g', name: 'farine, tamisée' }],
    ['1 oignon, émincé', { amount: '1', unit: null, name: 'oignon, émincé' }],
    // A decimal comma separates no items: the line is no list.
    ['1 brique de lait de 0,5 L', { amount: '1', unit: null, name: 'brique de lait de 0,5 L' }],
  ])('reads %j', (raw, expected) => {
    const line = parseIngredientLine(raw);
    expect(line).toEqual({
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
    const line = parseIngredientLine('100 g de sucre + 1 cuillère à café de sucre vanillé');
    expect(line.amount).toBe('100');
    expect(line.unit).toBe('g');
    expect(line.name).toBe('sucre');
    expect(line.plus).toEqual([{ amount: '1', unit: 'cuillère à café', name: 'sucre vanillé' }]);
    expect(line.issues).toEqual(['plus-quantity']);
  });

  it.each([
    ['250 g de farine', '250 g de farine'],
    ['250 g de farine', '250 g de farine'],
    ['5 cl d’huile', "5 cl d'huile"],
    ['2 cuillères à soupe d’huile d’olive', "2 cuillères à soupe d'huile d'olive"],
    ['facultatif : 50 g de noisettes', 'facultatif : 50 g de noisettes'],
    ['pommes de terre', 'pommes de terre'],
  ])('reads %j like its ASCII equivalent', (typographic, ascii) => {
    const { raw, ...read } = parseIngredientLine(typographic);
    const { raw: _asciiRaw, ...expected } = parseIngredientLine(ascii);
    expect(raw).toBe(typographic);
    expect(read).toEqual(expected);
  });
});

describe('quantityBefore', () => {
  it('reads a number and a unit before a mention', () => {
    expect(quantityBefore('ajouter 200 g de ')).toEqual({ amount: '200', unit: 'g', text: '200 g de', article: false });
  });

  it('reads a numeric range without a unit before a mention', () => {
    expect(quantityBefore('incorporer 4 à 6 ')).toEqual({ amount: '4-6', unit: null, text: '4 à 6', article: false });
  });

  it('reads "une" with a unit as one', () => {
    expect(quantityBefore("poser une tranche d'")).toEqual({
      amount: '1',
      unit: 'tranche',
      text: "une tranche d'",
      article: true,
    });
  });

  it('reads "quelques" with a unit without an amount', () => {
    expect(quantityBefore("coiffer le panais de quelques branches d'")).toEqual({
      amount: null,
      unit: 'branches',
      text: "quelques branches d'",
      article: false,
    });
  });

  it.each(['ajouter le ', 'quelques ', 'un peu de ', 'une '])('reads nothing in %j', (text) => {
    expect(quantityBefore(text)).toBeNull();
  });

  it('reads typographic spaces and apostrophes like ASCII ones', () => {
    expect(quantityBefore('ajouter 5 cl d’')).toEqual(quantityBefore("ajouter 5 cl d'"));
    expect(quantityBefore("ajouter 5 cl d'")).toEqual({ amount: '5', unit: 'cl', text: "5 cl d'", article: false });
  });
});

describe('statesQuantity', () => {
  it.each([
    ['verser 20 cl de ', '20', 'cl', true],
    ['verser 10 cl de ', '20', 'cl', false],
    ['verser 20 cl de ', null, 'cl', false],
    ['verser 20 g de ', '20', 'cl', false],
    ['ajouter 1,5 kg de ', '1,5', 'kg', true],
    ['ajouter 1/2 sachet de ', '0,5', 'sachets', true],
    ['ajouter les 2 ', '2', null, true],
    ['délayer 3 c. à soupe de ', '3', 'c. à soupe', true],
    ['verser 20 cl de ', '20', 'cl', true],
  ])('statesQuantity(%j, %j, %j) is %s', (text, amount, unit, expected) => {
    expect(statesQuantity(text, amount, unit)).toBe(expected);
  });
});
