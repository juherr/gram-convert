import { describe, expect, it } from 'vitest';

import { contradictingQualifier, GRAM_NAME_RESERVED, gramQuantity, ingredientMarkup, ingredientSigil, linkIngredient, linkStatedQuantities } from '../../../packages/import-core/src/annotate.js';
import { runToolchain } from '../../../packages/core/src/toolchain.js';
import type { IngredientSpec } from '../../../packages/import-core/src/annotate.js';
import { en } from '../../../packages/import-core/src/language/en/index.js';
import { fr } from '../../../packages/import-core/src/language/fr/index.js';

const spec = (name: string, amount: string | null = null, unit: string | null = null, note: string | null = null): IngredientSpec => ({
  name,
  amount,
  unit,
  note,
});

describe('gramQuantity', () => {
  it('writes amount and unit separated by a space, then the note', () => {
    // The plan expected `{200%g}(tamisée)`; the source writes a space.
    expect(gramQuantity(spec('farine', '200', 'g', 'tamisée'))).toBe('{200 g}(tamisée)');
  });

  it('writes an empty quantity when none is known', () => {
    expect(gramQuantity(spec('fenugrec'))).toBe('{}');
  });

  it('writes a count without unit', () => {
    expect(gramQuantity(spec('panais', '3'))).toBe('{3}');
  });
});

describe('ingredientSigil', () => {
  it('marks an optional ingredient with @?', () => {
    expect(ingredientSigil({ ...spec('sumac'), optional: true })).toBe('@?');
  });

  it('marks a required ingredient with @', () => {
    expect(ingredientSigil(spec('sumac'))).toBe('@');
  });
});

describe('linkIngredient', () => {
  it('annotates the first mention only', () => {
    const lines = ['Tamisez la farine sur le sumac.', 'Remettez de la farine au besoin.'];
    const result = linkIngredient(lines, spec('farine', '200', 'g', 'tamisée'), fr);
    expect(result).toStrictEqual({
      lines: ['Tamisez la @farine{200 g}(tamisée) sur le sumac.', 'Remettez de la farine au besoin.'],
      line: 0,
      at: 11,
      matched: 'farine',
    });
  });

  it('finds the head noun of a longer name', () => {
    const result = linkIngredient(['Faites mousser le beurre en douceur.'], spec('beurre doux', '45', 'g'), fr);
    expect(result.matched).toBe('beurre');
    expect(result.lines).toStrictEqual(['Faites mousser le @beurre doux:beurre{45 g} en douceur.']);
  });

  it('drops a size adjective to find the noun', () => {
    const result = linkIngredient(['Râpez le panais au-dessus du bol.'], spec('gros panais', '1'), fr);
    expect(result.matched).toBe('panais');
  });

  it('finds a powder name written the other way round', () => {
    const result = linkIngredient(["Incorporez la poudre d'amande au yuzu."], spec('amande en poudre', '60', 'g'), fr);
    expect(result.matched).toBe("poudre d'amande");
    expect(result.lines).toStrictEqual(["Incorporez la @amande en poudre:poudre d'amande{60 g} au yuzu."]);
  });

  it('finds a mention written in the other number', () => {
    const result = linkIngredient(['Coupez les figues en quartiers obliques.'], spec('figue', '7'), fr);
    expect(result.matched).toBe('figues');
    expect(result.lines).toStrictEqual(['Coupez les @figue:figues{7} en quartiers obliques.']);
  });

  it('never reduces petits pois to pois', () => {
    const lines = ['Rincez les pois chiches au tahini.', 'Versez les petits pois ensuite.'];
    const result = linkIngredient(lines, spec('petits pois', '150', 'g'), fr);
    expect(result.line).toBe(1);
    expect(result.matched).toBe('petits pois');
    expect(linkIngredient(['Rincez les pois chiches au tahini.'], spec('petits pois'), fr).matched).toBeNull();
  });

  it('avoids a mention in a conditional clause when another mention exists', () => {
    const lines = ['Ajoutez de la farine si la pâte colle.', 'Farinez le plan de travail avec la farine.'];
    const result = linkIngredient(lines, spec('farine'), fr);
    expect(result.line).toBe(1);
  });

  it('reads a comma as the end of the conditional clause, as the source does', () => {
    // The plan expected this mention to be avoided; the source bounds the "si" clause at the comma.
    const lines = ['si la pâte colle, ajoutez de la farine', 'Farinez le plan de travail avec la farine.'];
    const result = linkIngredient(lines, spec('farine'), fr);
    expect(result.line).toBe(0);
  });

  it('keeps a conditional mention when it is the only one', () => {
    const result = linkIngredient(['Ajoutez de la farine si la pâte colle.'], spec('farine'), fr);
    expect(result.line).toBe(0);
  });

  it('avoids a mention following an exclusion word', () => {
    const lines = ['Mélangez tout sauf le beurre de cacao.', 'Faites fondre le beurre de cacao au bain-marie.'];
    const result = linkIngredient(lines, spec('beurre de cacao', '30', 'g'), fr);
    expect(result.line).toBe(1);
  });

  it('links salt to the verb that adds it', () => {
    const result = linkIngredient(['Salez et poivrez la soupe de panais.'], spec('sel'), fr);
    expect(result).toStrictEqual({ lines: ['@sel:Salez{} et poivrez la soupe de panais.'], line: 0, at: 0, matched: 'Salez' });
  });

  it('returns no match and leaves the lines intact without a mention', () => {
    const lines = ['Torréfiez les graines à sec.'];
    const result = linkIngredient(lines, spec('fenugrec', '2', 'c. à c.'), fr);
    expect(result).toStrictEqual({ lines: ['Torréfiez les graines à sec.'], line: -1, at: -1, matched: null });
  });

  it('invents no quantity for an ingredient listed without one', () => {
    const result = linkIngredient(['Parsemez 2 pincées de fenugrec moulu.'], spec('fenugrec'), fr);
    expect(result.lines).toStrictEqual(['Parsemez 2 pincées de @fenugrec{} moulu.']);
  });

  it('matches across typographic apostrophes and no-break spaces on both sides', () => {
    const typographic = linkIngredient(['Incorporez la poudre d’amande au yuzu.'], spec('amande en poudre'), fr);
    expect(typographic.matched).toBe("poudre d'amande");
    expect(typographic.lines).toStrictEqual(["Incorporez la @amande en poudre:poudre d'amande{} au yuzu."]);
    const named = linkIngredient(["Versez l'huile d'argan tiède."], spec('huile d’argan'), fr);
    expect(named.lines).toStrictEqual(["Versez l'@huile d'argan{} tiède."]);
    const spaced = linkIngredient(['Émiettez le kumquat\u00a0givré dessus.'], spec('kumquat givré'), fr);
    expect(spaced.lines).toStrictEqual(['Émiettez le @kumquat givré{} dessus.']);
  });
});

describe('linkIngredient in a language that puts the head noun last', () => {
  it('finds the head noun at the end of a longer name', () => {
    const result = linkIngredient(['Bring the stock to the boil.'], spec('vegetable stock', '1', 'litre'), en);
    expect(result.matched).toBe('stock');
    expect(result.lines).toStrictEqual(['Bring the @vegetable stock:stock{1 litre} to the boil.']);
  });

  it('never takes the first word of a name for its head', () => {
    expect(linkIngredient(['Wait until dark, then serve.'], spec('dark chocolate', '100', 'g'), en).matched).toBeNull();
  });

  it('keeps the head noun first before "of"', () => {
    const lines = ['Squeeze the lemon over the fish.', 'Scatter the zest on top.'];
    const result = linkIngredient(lines, spec('zest of 1 lemon'), en);
    expect(result.line).toBe(1);
    expect(result.matched).toBe('zest');
  });

  it('finds a mention written in the other number', () => {
    const result = linkIngredient(['Halve the berries.'], spec('berry', '200', 'g'), en);
    expect(result.matched).toBe('berries');
  });

  it('drops a size adjective to find the noun', () => {
    expect(linkIngredient(['Grate the parsnip into the bowl.'], spec('large parsnip', '1'), en).matched).toBe('parsnip');
  });

  it.each([
    ['Peel the peas.', 'pears'],
    ['Fry the sausage.', 'sage'],
    ['Halve the olives.', 'olive oil'],
    ['Rinse the rice.', 'rice flour'],
    ['Squeeze the lime.', 'lemon'],
    ['Stir in the creamed corn.', 'cream'],
  ])('never links %j to %s, a different ingredient', (line, name) => {
    expect(linkIngredient([line], spec(name), en).matched).toBeNull();
  });

  it('never takes a phrase another list line also names for an anchor', () => {
    const others = { others: ['rice flour'] };
    expect(linkIngredient(['Sift the flour into a bowl.'], spec('plain flour', '100', 'g'), en, others).matched).toBeNull();
    expect(linkIngredient(['Sift the plain flour into a bowl.'], spec('plain flour', '100', 'g'), en, others).matched).toBe('plain flour');
  });

  it('reads the ingredient after a container word and "of"', () => {
    expect(linkIngredient(['Add the oil.'], spec('bottle of olive oil', '1'), en).matched).toBe('oil');
  });

  it('keeps the head before "of": the juice of lemons is not the lemons', () => {
    expect(linkIngredient(['Squeeze the lemons over.'], spec('juice of 2 lemons'), en).matched).toBeNull();
    expect(linkIngredient(['Add the juice.'], spec('juice of 2 lemons'), en).matched).toBe('juice');
  });
});

describe('linkIngredient and a phrase two list lines share', () => {
  it('never anchors the shared head noun on either line', () => {
    const others = { others: ['farine de riz'] };
    expect(linkIngredient(['Tamisez la farine.'], spec('farine de blé', '100', 'g'), fr, others).matched).toBeNull();
  });
});

describe('linkIngredient and a qualifier after a shortened mention (#54)', () => {
  it.each([
    ['Tamisez le sucre glace.', 'sucre en poudre'],
    ['Ajoutez le sucre glace petit à petit.', 'sucre semoule'],
    ['Faites fondre le chocolat blanc.', 'chocolat noir'],
    ['Ajoutez le beurre demi-sel.', 'beurre doux'],
    ['Versez la crème écrémée.', 'crème entière'],
  ])('never links %j to %s: the qualifier names another kind', (line, name) => {
    expect(linkIngredient([line], spec(name, '70', 'g'), fr).matched).toBeNull();
  });

  it('links a later mention whose qualifier names no other kind', () => {
    const result = linkIngredient(['Tamisez le sucre glace.', 'Ajoutez le sucre petit à petit.'], spec('sucre en poudre', '70', 'g'), fr);
    expect(result.lines).toStrictEqual(['Tamisez le sucre glace.', 'Ajoutez le @sucre en poudre:sucre{70 g} petit à petit.']);
  });

  it.each([
    ['Faites fondre le chocolat avec le beurre.', 'chocolat noir', 'chocolat'],
    ['Faites fondre le chocolat noir.', 'chocolat noir', 'chocolat noir'],
    ['Émincez l’oignon rouge.', 'gros oignon', 'oignon'],
    ['Faites fondre le chocolat fondu.', 'chocolat noir', 'chocolat'],
    ['Versez le beurre liquide.', 'beurre doux', 'beurre'],
    ['Versez la crème liquide.', 'crème entière', 'crème'],
    ['Versez la crème entière.', 'crème liquide', 'crème'],
    ['Versez le lait entier.', 'lait de coco', 'lait'],
    ['Ajoutez le sucre semoule petit à petit.', 'sucre en poudre', 'sucre'],
    ['Ajoutez le sucre blanc.', 'sucre en poudre', 'sucre'],
  ])('keeps linking %j to %s when nothing names another kind', (line, name, matched) => {
    expect(linkIngredient([line], spec(name, '70', 'g'), fr).matched).toBe(matched);
  });

  it('reads the qualifier before the mention in a language that puts the head noun last', () => {
    expect(linkIngredient(['Melt the white chocolate.'], spec('dark chocolate', '100', 'g'), en).matched).toBeNull();
    expect(linkIngredient(['Melt the chocolate.'], spec('dark chocolate', '100', 'g'), en).matched).toBe('chocolate');
    expect(linkIngredient(['Sift the icing sugar.'], spec('caster sugar', '100', 'g'), en).matched).toBeNull();
  });
});

describe('contradictingQualifier', () => {
  it('names the variety word next to a mention that dropped part of the name', () => {
    expect(contradictingQualifier('sucre en poudre', 'sucre', 'Tamisez le ', ' glace.', fr)).toBe('glace');
    expect(contradictingQualifier('dark chocolate', 'chocolate', 'Melt the white ', '.', en)).toBe('white');
  });

  it('is null for the whole name, a word the name holds, a dropped size adjective, or another word', () => {
    expect(contradictingQualifier('sucre glace', 'sucre glace', 'Tamisez le ', '.', fr)).toBeNull();
    expect(contradictingQualifier('chocolat noir ou blanc', 'chocolat', 'Faites fondre le ', ' blanc.', fr)).toBeNull();
    expect(contradictingQualifier('gros oignon', 'oignon', 'Émincez l’', ' rouge.', fr)).toBeNull();
    expect(contradictingQualifier('chocolat noir', 'chocolat', 'Faites fondre le ', ' au bain-marie.', fr)).toBeNull();
    expect(contradictingQualifier('sucre en poudre', 'sucre', 'Ajoutez le ', ', puis la glace.', fr)).toBeNull();
  });

  it('is null for another name of the same kind', () => {
    for (const word of ['semoule', 'blanc', 'cristal']) {
      expect(contradictingQualifier('sucre en poudre', 'sucre', 'Ajoutez le ', ` ${word}.`, fr)).toBeNull();
    }
    expect(contradictingQualifier('sucres en poudre', 'sucres', 'Ajoutez les ', ' blancs.', fr)).toBeNull();
    expect(contradictingQualifier('granulated sugar', 'sugar', 'Add the white ', '.', en)).toBeNull();
    // Only for that ingredient: white chocolate is no powdered chocolate.
    expect(contradictingQualifier('chocolat en poudre', 'chocolat', 'Faites fondre le ', ' blanc.', fr)).toBe('blanc');
    expect(contradictingQualifier('sucre semoule', 'sucre', 'Tamisez le ', ' glace.', fr)).toBe('glace');
  });
});

describe('GRAM_NAME_RESERVED', () => {
  const registered = (gram: string) => Object.values(runToolchain(gram).compiled?.registry.ingredients ?? {}).map((e) => e.name);

  // The set mirrors Gram's `refName` rule: no `syntaxChar`, no `refSigil`, no line break.
  it.each([...GRAM_NAME_RESERVED])('holds %j, which Gram does not keep in a multi-word name', (c) => {
    expect(registered(`Mix @x a${c}b{1 g}.\n`)).not.toContain(`x a${c}b`);
  });

  it.each(['=', '!', '*', '/', "'", '?', '-', '.', '%', '>', '"', '_'])('leaves out %j, which Gram keeps in a name', (c) => {
    expect(GRAM_NAME_RESERVED).not.toContain(c);
    expect(registered(`Mix @x a${c}b{1 g}.\n`)).toContain(`x a${c}b`);
  });
});

describe('linkIngredient and Gram-reserved characters', () => {
  it.each([
    ['a colon', 'piment doux : moulu'],
    ['a brace', 'piment {doux}'],
    ['a sigil', 'piment & sel'],
    ['a bracket', 'piment [doux]'],
  ])('writes no markup for a name holding %s', (_label, name) => {
    const r = linkIngredient([`Ajoutez le ${name} au bouillon.`], spec(name, '1', 'g'), fr);
    expect(r.line).toBe(-1);
    expect(r.lines).toStrictEqual([`Ajoutez le ${name} au bouillon.`]);
  });

  it('writes no markup for a note holding a closing parenthesis', () => {
    const r = linkIngredient(['Ajoutez le piment au bouillon.'], spec('piment', '1', 'g', 'doux) ou fort'), fr);
    expect(r.line).toBe(-1);
  });

  // A writable name only yields mentions of its own letters; a language pack's seasoning verb
  // is the one form taken from elsewhere, so a pack writing it with a reserved character is the
  // way a mention's written form, the alias of the markup, can hold one.
  describe('with a mention whose written form holds a reserved character', () => {
    const pack = { ...fr, vocabulary: { ...fr.vocabulary, seasoningVerb: { sel: 'sal:ez' } } };

    it('skips the mention, leaving the ingredient unlinked when no other mention names it', () => {
      const r = linkIngredient(['Sal:ez la soupe.'], spec('sel', '2', 'g'), pack);
      expect(r.line).toBe(-1);
      expect(r.lines).toStrictEqual(['Sal:ez la soupe.']);
    });

    // In reading order the earliest mention wins over the name's own phrase on a later line.
    it('takes the next mention whose written form is writable', () => {
      const r = linkIngredient(['Sal:ez la soupe.', 'Ajoutez le sel.'], spec('sel', '2', 'g'), pack, { readingOrder: true });
      expect(r.line).toBe(1);
      expect(r.lines).toStrictEqual(['Sal:ez la soupe.', 'Ajoutez le @sel{2 g}.']);
    });
  });
});

describe('linkIngredient and trailing punctuation', () => {
  it('writes the trailing punctuation of a mention after the markup', () => {
    const r = linkIngredient(['Ajoutez le sel.'], spec('sel.'), fr);
    expect(r.lines).toStrictEqual(['Ajoutez le @sel{}.']);
  });

  it('keeps the written form as the alias, without its punctuation', () => {
    const r = linkIngredient(['Salez au Sel!'], spec('sel!', '1', 'g'), fr);
    expect(r.lines).toStrictEqual(['Salez au @sel:Sel{1 g}!']);
  });

  it('writes no markup for a name made only of punctuation, which Gram would register empty', () => {
    expect(linkIngredient(['Ponctuez de ... puis servez.'], spec('...'), fr).line).toBe(-1);
  });
});

describe('ingredientMarkup and a space before trailing punctuation', () => {
  // French typography puts a space, often a no-break one, before "!" and "?".
  it.each([
    ['a plain space', 'sel !', ' !'],
    ['a no-break space', 'sel\u00a0!', '\u00a0!'],
    ['a narrow no-break space', 'sel\u202f?', '\u202f?'],
  ])('declares the name without the space in its id, kept after the markup, for %s', (_label, name, trailing) => {
    expect(ingredientMarkup(spec(name, '1', 'g'), name, name)).toBe(`@sel{1 g}${trailing}`);
  });

  it.each([
    ['a plain space', 'Salez au sel !'],
    ['a no-break space', 'Salez au sel\u00a0!'],
  ])('mentions the name without the space in its id, kept after the markup, for %s', (_label, text) => {
    const name = text.slice('Salez au '.length);
    expect(linkIngredient([text], spec(name, '1', 'g'), fr).lines).toStrictEqual(['Salez au @sel{1 g} !']);
  });

  it('writes no space into the id of a name mentioned without its punctuation', () => {
    expect(linkIngredient(['Salez au sel.'], spec('sel !', '1', 'g'), fr).lines).toStrictEqual(['Salez au @sel{1 g}.']);
  });
});

describe('linkIngredient and a quantity the text contradicts', () => {
  it.each([false, true])('skips a mention whose text states another unit (reading order: %s)', (readingOrder) => {
    const lines = ['Farinez le plan avec une cuillère à soupe de farine.', 'Mélangez la farine et le beurre.'];
    const result = linkIngredient(lines, spec('farine', '200', 'g'), fr, { readingOrder });
    expect(result.lines).toStrictEqual(['Farinez le plan avec une cuillère à soupe de farine.', 'Mélangez la @farine{200 g} et le beurre.']);
    expect(result.line).toBe(1);
  });

  it.each([false, true])('skips a mention whose text states a larger amount (reading order: %s)', (readingOrder) => {
    const lines = ['Pesez 300 g de farine.', 'Tamisez la farine.'];
    const result = linkIngredient(lines, spec('farine', '200', 'g'), fr, { readingOrder });
    expect(result.lines).toStrictEqual(['Pesez 300 g de farine.', 'Tamisez la @farine{200 g}.']);
  });

  it.each([false, true])('keeps a mention whose text states a part of the amount (reading order: %s)', (readingOrder) => {
    const lines = ['Mélangez 50 g de farine et le sucre.', 'Ajoutez le reste de la farine.'];
    const result = linkIngredient(lines, spec('farine', '200', 'g'), fr, { readingOrder });
    expect(result.lines).toStrictEqual(['Mélangez 50 g de @farine{200 g} et le sucre.', 'Ajoutez le reste de la farine.']);
  });

  it.each([false, true])('keeps the first mention when every mention contradicts (reading order: %s)', (readingOrder) => {
    const lines = ['Pesez 300 g de farine.', 'Ajoutez 250 g de farine.'];
    const result = linkIngredient(lines, spec('farine', '200', 'g'), fr, { readingOrder });
    expect(result.lines).toStrictEqual(['Pesez 300 g de @farine{200 g}.', 'Ajoutez 250 g de farine.']);
  });

  it('prefers a later phrase of the name to a contradicted longer one', () => {
    const lines = ['Pesez 300 g de farine de riz.', 'Tamisez la farine.'];
    const result = linkIngredient(lines, spec('farine de riz', '200', 'g'), fr);
    expect(result.lines).toStrictEqual(['Pesez 300 g de farine de riz.', 'Tamisez la @farine de riz:farine{200 g}.']);
  });
});

describe('linkStatedQuantities', () => {
  const quantities = [
    { amount: '100', unit: 'g' },
    { amount: '20', unit: 'g' },
  ];

  it('defines the ingredient at the first stated mention in reading order, the note there only', () => {
    const lines = ['Saupoudrez le moule de 20 g de sucre.', 'Fouettez les œufs avec 100 g de sucre.'];
    const result = linkStatedQuantities(lines, spec('sucre', '100', 'g', 'fin'), quantities, fr);
    expect(result).toStrictEqual({
      lines: ['Saupoudrez le moule de 20 g de @sucre{20 g}(fin).', 'Fouettez les œufs avec 100 g de @&sucre{100 g}.'],
      placed: [true, true],
    });
    const toolchain = runToolchain(`${result.lines.join('\n\n')}\n`);
    expect([toolchain.parseError, toolchain.warnings]).toEqual([null, []]);
  });

  it('places nothing on a mention whose text states no listed quantity', () => {
    const lines = ['Ajoutez le sucre.', 'Fouettez les œufs avec 100 g de sucre.'];
    const result = linkStatedQuantities(lines, spec('sucre', '100', 'g'), quantities, fr);
    expect(result).toStrictEqual({ lines: ['Ajoutez le sucre.', 'Fouettez les œufs avec 100 g de @sucre{100 g}.'], placed: [true, false] });
  });

  it('defines the mention it placed, not an identical reference already on the line', () => {
    const lines = ['Versez 20 g de @&sucre{20 g} au fond, puis 20 g de sucre dessus.'];
    const result = linkStatedQuantities(lines, spec('sucre', '20', 'g'), [{ amount: '20', unit: 'g' }], fr);
    expect(result).toStrictEqual({ lines: ['Versez 20 g de @&sucre{20 g} au fond, puis 20 g de @sucre{20 g} dessus.'], placed: [true] });
  });

  it('defines the first of identical references it writes on one line', () => {
    const lines = ['Versez 20 g de sucre au fond, puis 20 g de sucre dessus.'];
    const twice = [
      { amount: '20', unit: 'g' },
      { amount: '20', unit: 'g' },
    ];
    const result = linkStatedQuantities(lines, spec('sucre', '20', 'g'), twice, fr);
    expect(result).toStrictEqual({ lines: ['Versez 20 g de @sucre{20 g} au fond, puis 20 g de @&sucre{20 g} dessus.'], placed: [true, true] });
  });

  it('defines the earliest mention when a later quantity is placed before an earlier one on the line', () => {
    const lines = ['Versez 20 g de sucre au fond, puis 100 g de sucre dessus.'];
    const result = linkStatedQuantities(lines, spec('sucre', '100', 'g', 'fin'), quantities, fr);
    expect(result).toStrictEqual({ lines: ['Versez 20 g de @sucre{20 g}(fin) au fond, puis 100 g de @&sucre{100 g} dessus.'], placed: [true, true] });
  });
});
