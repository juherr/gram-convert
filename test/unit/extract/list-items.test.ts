import { describe, expect, it } from 'vitest';

import { listItems } from '../../../packages/import-core/src/list-items.js';
import { fr } from '../../../packages/import-core/src/language/fr/index.js';

const itemsOf = (line: string) => listItems(fr.parseIngredientLine(line), fr);
const item = (name: string, amount: string | null = null, unit: string | null = null, note: string | null = null, optional = false) => ({
  name,
  amount,
  unit,
  note,
  optional,
});

describe('listItems with the fr pack', () => {
  it.each([
    ['sel, 1 oignon', [item('sel'), item('oignon', '1')]],
    ['sel, poivre, 1 oignon', [item('sel'), item('poivre'), item('oignon', '1')]],
    ['sel, poivre, 2 g de piment', [item('sel'), item('poivre'), item('piment', '2', 'g')]],
    ['1 oignon, 2 échalotes', [item('oignon', '1'), item('échalotes', '2')]],
  ])('parses each item of %j on its own', (line, expected) => {
    expect(itemsOf(line)).toEqual(expected);
  });

  it('splits an unmeasured list into unquantified items', () => {
    expect(itemsOf('sel, poivre')).toEqual([item('sel'), item('poivre')]);
  });

  it('gives a later item stating no quantity none, not the first item quantity', () => {
    const [first, ...later] = itemsOf('un peu de sel, poivre, muscade');
    expect(first).toEqual(item('sel', null, fr.parseIngredientLine('un peu de sel, poivre, muscade').unit));
    expect(first?.unit).not.toBeNull();
    expect(later).toEqual([item('poivre'), item('muscade')]);
  });

  it.each([
    ['1 oignon, 2 échalotes (émincées), 3 carottes', [item('oignon', '1'), item('échalotes', '2', null, 'émincées'), item('carottes', '3')]],
    ['1 oignon (émincé), 2 échalotes', [item('oignon', '1', null, 'émincé'), item('échalotes', '2')]],
    ['1 oignon, facultatif : 2 échalotes', [item('oignon', '1'), item('échalotes', '2', null, null, true)]],
  ])('gives each item of %j the note and optional marker of its own segment only', (line, expected) => {
    expect(itemsOf(line)).toEqual(expected);
  });

  it.each([
    ['1 oignon, 2 échalotes (émincées)', item('oignon, 2 échalotes', '1', null, 'émincées')],
    ['facultatif : 1 oignon, 2 échalotes', item('oignon, 2 échalotes', '1', null, null, true)],
  ])('keeps %j whole: its line-level note or marker may cover every item', (line, expected) => {
    expect(itemsOf(line)).toEqual([expected]);
  });

  it('gives every item of a distributive line the line quantity', () => {
    expect(itemsOf('5 g de chacune des épices suivantes : cumin, paprika')).toEqual([item('cumin', '5', 'g'), item('paprika', '5', 'g')]);
  });

  it.each([
    ['oignons : 1 oignon, 2 échalotes', item('oignons', null, null, '1 oignon, 2 échalotes')],
    ['200 g de farine, tamisée', item('farine, tamisée', '200', 'g')],
    ['1 oignon, émincé', item('oignon, émincé', '1')],
    // One quantified item and one without: splitting would need a guess.
    ['1 oignon, 2 échalotes, sel', item('oignon, 2 échalotes, sel', '1')],
    ['cumin, paprika ou curry', item('cumin, paprika ou curry')],
  ])('keeps %j whole', (line, expected) => {
    expect(itemsOf(line)).toEqual([expected]);
  });
});
