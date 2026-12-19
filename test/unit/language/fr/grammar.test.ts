import { describe, expect, it } from 'vitest';

import { fr } from '../../../../packages/import-core/src/language/fr/index.js';

describe('fr pack', () => {
  it('is the French pack and carries the ingredient line functions', () => {
    expect(fr.code).toBe('fr');
    expect(fr.parseIngredientLine('3 panais').amount).toBe('3');
    expect(fr.quantityBefore('ajoutez 40 g de ')?.amount).toBe('40');
    expect(fr.statesQuantity('ajoutez 40 g de ', '40', 'g')).toBe(true);
  });
});

describe('sectionTitle', () => {
  it.each([
    ['Ingrédients de la pâte :', 'pâte'],
    ['Pour la garniture', 'garniture'],
    // The source drops the bare yield, then the lead: nothing is left.
    ['Ingrédients pour 6 personnes :', ''],
    ['Ingrédients du crumble au sumac (pour 4) :', 'crumble au sumac'],
    ['- Pour les panais rôtis :', 'panais rôtis'],
  ])('%s gives %j', (heading, title) => {
    expect(fr.sectionTitle(heading)).toBe(title);
  });

  it('reads the typographic apostrophe as a plain one', () => {
    expect(fr.sectionTitle('Pour la crème d’yuzu :')).toBe("crème d'yuzu");
  });
});

describe('yieldOf', () => {
  it.each([
    ['Ingrédients (pour 6 personnes)', { portions: '6' }],
    ['Pour 12 biscuits :', { makes: '12 biscuits' }],
    ['Pâte :', {}],
    ['Garniture au yuzu (pour 7)', { portions: '7' }],
    ['Crème de panais (3 bocaux) :', { makes: '3 bocaux' }],
    ['Pour la sauce au tahini :', {}],
  ])('%s gives %j', (heading, expected) => {
    expect(fr.yieldOf(heading)).toEqual(expected);
  });

  it('reads a no-break space inside the yield as a plain space', () => {
    expect(fr.yieldOf('Pour 9 galettes de panais :')).toEqual({ makes: '9 galettes de panais' });
  });
});

describe('isInstructionLead', () => {
  it.each([
    ['Préparer la pâte :', true],
    ['Mélangez :', true],
    ['Astuce :', false],
    ['Mélangez le sumac', false],
  ])('%s gives %s', (text, expected) => {
    expect(fr.isInstructionLead(text)).toBe(expected);
  });
});

describe('mentionsIngredients', () => {
  it.each([
    ['Ingredients du glaçage', true],
    ['Préparation', false],
  ])('%s gives %s', (text, expected) => {
    expect(fr.mentionsIngredients(text)).toBe(expected);
  });
});

describe('contentWords and stem', () => {
  it('keeps accent-free lowercase words without stopwords', () => {
    expect(fr.contentWords('la crème fraîche')).toEqual(['creme', 'fraiche']);
  });

  it('spells out the ligatures', () => {
    expect(fr.contentWords('Œufs de caille et cœur')).toEqual(['oeufs', 'caille', 'coeur']);
  });

  it('meets the plural and the singular on one stem', () => {
    const [plural, singular] = [fr.contentWords('crèmes'), fr.contentWords('crème')];
    expect(plural.map(fr.stem)).toEqual(singular.map(fr.stem));
  });

  it('meets the feminine and the masculine on one stem', () => {
    expect(fr.stem('fermiere')).toBe(fr.stem('fermier'));
  });
});

describe('splitList', () => {
  it('splits on commas and the last "et"', () => {
    expect(fr.splitList('sel, poivre et muscade')).toEqual(['sel', 'poivre', 'muscade']);
  });

  it('keeps a decimal comma inside its item', () => {
    expect(fr.splitList('lait 0,5 L, sucre et 1,5 kg de farine')).toEqual(['lait 0,5 L', 'sucre', '1,5 kg de farine']);
  });

  it('reads the typographic apostrophe as a plain one', () => {
    expect(fr.splitList('huile d’argan, sumac et fenugrec')).toEqual(["huile d'argan", 'sumac', 'fenugrec']);
  });
});

describe('alternatives', () => {
  it('splits a name offering two alternatives on "ou"', () => {
    expect(fr.alternatives('beurre ou margarine')).toEqual([['beurre'], ['margarine']]);
  });

  it('splits every item of an alternative written as a list', () => {
    expect(fr.alternatives('beurre, huile ou margarine')).toEqual([['beurre'], ['huile'], ['margarine']]);
  });

  it('drops the article or "of" word leading an alternative', () => {
    expect(fr.alternatives('beurre ou de la margarine')).toEqual([['beurre'], ['margarine']]);
    expect(fr.alternatives('lait ou de l’huile')).toEqual([['lait'], ['huile']]);
  });

  it('completes a one-word alternative elided after a longer first one, keeping it as written too', () => {
    expect(fr.alternatives('pâte feuilletée ou brisée')).toEqual([['pâte feuilletée'], ['pâte brisée', 'brisée']]);
    expect(fr.alternatives('crème fraîche ou yaourt')).toEqual([['crème fraîche'], ['crème yaourt', 'yaourt']]);
  });

  it('gives no alternative for a name that offers none', () => {
    expect(fr.alternatives('beurre demi-sel')).toEqual([]);
    expect(fr.alternatives('sel, poivre et muscade')).toEqual([]);
    expect(fr.alternatives('ourson')).toEqual([]);
  });

  it('agrees with the "alternative" issue of the line parser', () => {
    for (const line of ['200 g de beurre ou margarine', '1 oignon', 'sel ou poivre', 'roux', '2 c. à soupe de miel ou sirop']) {
      const parsed = fr.parseIngredientLine(line);
      expect(fr.alternatives(parsed.name).length > 0).toBe(parsed.issues.includes('alternative'));
    }
  });
});

describe('turnedAround', () => {
  it('turns "poudre de X" into "X en poudre", in both numbers', () => {
    expect(fr.turnedAround(['poudre', "d'amande"])).toEqual(['amande en poudre', 'amandes en poudre']);
  });

  it('turns "X en poudre" into "poudre de X", eliding before a vowel', () => {
    expect(fr.turnedAround(['amande', 'en', 'poudre'])).toEqual(["poudre d'amande", "poudre d'amandes"]);
    expect(fr.turnedAround(['sumac', 'en', 'poudre'])).toEqual(['poudre de sumac', 'poudre de sumacs']);
  });

  it('reads the typographic apostrophe', () => {
    expect(fr.turnedAround(['poudre', 'd’yuzu'])).toEqual(['yuzu en poudre', 'yuzus en poudre']);
  });

  it('has nothing for another name', () => {
    expect(fr.turnedAround(['graines', 'de', 'fenugrec'])).toEqual([]);
  });
});

describe('pluralVariant', () => {
  it.each([
    ['panais', 'panai'],
    ['noix', 'noi'],
    ['figue', 'figues'],
    ['poireaux', 'poireau'],
  ])('%s gives %s', (word, other) => {
    expect(fr.pluralVariant(word)).toBe(other);
  });
});

describe('parseNumber', () => {
  it.each([
    ['1,5', 1.5],
    ['1/2', 0.5],
    ['12', 12],
  ])('%s gives %d', (text, value) => {
    expect(fr.parseNumber(text)).toBe(value);
  });

  it('gives NaN for a text that is not a number', () => {
    expect(fr.parseNumber('sumac')).toBeNaN();
  });
});

describe('sameUnitWord', () => {
  it.each([
    ['cuillère', 'cuillères', true],
    ['cuillères à soupe', 'cuillere a soupe', true],
    [null, '', true],
    ['g', 'kg', false],
    // Only a plural "s" is dropped, as in the source.
    ['bocal', 'bocaux', false],
  ])('%s and %s give %s', (a, b, expected) => {
    expect(fr.sameUnitWord(a, b)).toBe(expected);
  });
});
