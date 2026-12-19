import { describe, expect, it } from 'vitest';

import { en } from '../../../../packages/import-core/src/language/en/index.js';
import { languagePack } from '../../../../packages/import-core/src/language/index.js';

describe('en pack', () => {
  it('is the English pack, registered under its code, and carries the ingredient line functions', () => {
    expect(en.code).toBe('en');
    expect(languagePack('en')).toBe(en);
    expect(en.parseIngredientLine('3 parsnips').amount).toBe('3');
    expect(en.quantityBefore('add 40 g ')?.amount).toBe('40');
    expect(en.statesQuantity('add 40 g ', '40', 'g')).toBe(true);
  });

  it('is named by an unknown code error', () => {
    expect(() => languagePack('de')).toThrow('Unknown language "de"; known: en, fr');
  });
});

describe('sectionTitle', () => {
  it.each([
    ['Ingredients for the dough:', 'dough'],
    ['For the filling', 'filling'],
    // The bare yield goes, then the lead: nothing is left.
    ['Ingredients for 6 people:', ''],
    ['Ingredients for the sumac crumble (serves 4):', 'sumac crumble'],
    ['- For the roast parsnips:', 'roast parsnips'],
    ['Serves 4', ''],
  ])('%s gives %j', (heading, title) => {
    expect(en.sectionTitle(heading)).toBe(title);
  });

  it('reads the typographic apostrophe as a plain one', () => {
    expect(en.sectionTitle('For the cook’s glaze:')).toBe("cook's glaze");
  });
});

describe('yieldOf', () => {
  it.each([
    ['Ingredients (serves 6)', { portions: '6' }],
    ['Ingredients (for 4 people)', { portions: '4' }],
    ['Ingredients (4 servings)', { portions: '4' }],
    ['Makes 12 biscuits:', { makes: '12 biscuits' }],
    ['Makes 4 servings', { portions: '4' }],
    ['Makes 12', { makes: '12' }],
    ['Serves 4-6', { makes: '4-6' }],
    ['Dough:', {}],
    ['Yuzu filling (for 7)', { portions: '7' }],
    ['Parsnip cream (3 jars):', { makes: '3 jars' }],
    ['For the tahini sauce:', {}],
  ])('%s gives %j', (heading, expected) => {
    expect(en.yieldOf(heading)).toEqual(expected);
  });
});

describe('isInstructionLead', () => {
  it.each([
    ['Make the dough:', true],
    ['Mix:', true],
    ['Tip:', false],
    ['For the sauce:', false],
    ['Mix the sumac', false],
    ['Mixed spice:', false],
  ])('%s gives %s', (text, expected) => {
    expect(en.isInstructionLead(text)).toBe(expected);
  });
});

describe('mentionsIngredients', () => {
  it.each([
    ['Ingredients for the icing', true],
    ['Method', false],
  ])('%s gives %s', (text, expected) => {
    expect(en.mentionsIngredients(text)).toBe(expected);
  });
});

describe('contentWords and stem', () => {
  it('keeps accent-free lowercase words without stopwords', () => {
    expect(en.contentWords('the crème fraîche')).toEqual(['creme', 'fraiche']);
    expect(en.contentWords('zest of a lemon')).toEqual(['zest', 'lemon']);
  });

  it.each([
    ['berries', 'berry'],
    ['tomatoes', 'tomato'],
    ['peaches', 'peach'],
    ['eggs', 'egg'],
    ['apples', 'apple'],
    ['olives', 'olive'],
  ])('meets %s and %s on one stem', (a, b) => {
    expect(en.stem(a)).toBe(en.stem(b));
  });

  it.each(['olive', 'sage', 'rice', 'apple', 'lime', 'pea'])('keeps %s whole: only a plural goes', (word) => {
    expect(en.stem(word)).toBe(word);
  });

  it.each([
    ['sage', 'sausage'],
    ['olive', 'oil'],
    ['rice', 'ricotta'],
    ['pea', 'pear'],
    ['lime', 'lemon'],
    ['cream', 'creamed'],
  ])('keeps %s and %s on different stems', (a, b) => {
    expect(en.stem(a)).not.toBe(en.stem(b));
  });
});

describe('headFirst', () => {
  it('puts the head noun last, except before "of"', () => {
    expect(en.headFirst(['dark', 'chocolate'])).toBe(false);
    expect(en.headFirst(['zest', 'of', 'lemon'])).toBe(true);
  });
});

describe('splitList', () => {
  it('splits on commas and the last "and", with or without the serial comma', () => {
    expect(en.splitList('salt, pepper and nutmeg')).toEqual(['salt', 'pepper', 'nutmeg']);
    expect(en.splitList('salt, pepper, and nutmeg')).toEqual(['salt', 'pepper', 'nutmeg']);
  });

  it('keeps a thousands comma inside its item', () => {
    expect(en.splitList('1,000 g flour and sugar')).toEqual(['1,000 g flour', 'sugar']);
  });
});

describe('alternatives', () => {
  it('splits a name offering two alternatives on "or"', () => {
    expect(en.alternatives('butter or margarine')).toEqual([['butter'], ['margarine']]);
  });

  it('splits every item of an alternative written as a list', () => {
    expect(en.alternatives('butter, oil or margarine')).toEqual([['butter'], ['oil'], ['margarine']]);
    expect(en.alternatives('butter, oil, or margarine')).toEqual([['butter'], ['oil'], ['margarine']]);
  });

  it('drops the article leading an alternative', () => {
    expect(en.alternatives('butter or some margarine')).toEqual([['butter'], ['margarine']]);
  });

  it('completes a one-word alternative elided before a longer last one, keeping it as written too', () => {
    expect(en.alternatives('puff or shortcrust pastry')).toEqual([['puff pastry', 'puff'], ['shortcrust pastry']]);
  });

  it('gives no alternative for a name that offers none', () => {
    expect(en.alternatives('salted butter')).toEqual([]);
    expect(en.alternatives('salt, pepper and nutmeg')).toEqual([]);
    expect(en.alternatives('orange')).toEqual([]);
  });

  it('agrees with the "alternative" issue of the line parser', () => {
    for (const line of ['200 g butter or margarine', '1 onion', 'salt or pepper', 'orange', '2 tbsp honey or syrup']) {
      const parsed = en.parseIngredientLine(line);
      expect(en.alternatives(parsed.name).length > 0).toBe(parsed.issues.includes('alternative'));
    }
  });
});

describe('turnedAround', () => {
  it('has no other word order for a name', () => {
    expect(en.turnedAround(['ground', 'almonds'])).toEqual([]);
  });
});

describe('pluralVariant', () => {
  it.each([
    ['berries', 'berry'],
    ['berry', 'berries'],
    ['tomatoes', 'tomato'],
    ['tomato', 'tomatoes'],
    ['peach', 'peaches'],
    ['eggs', 'egg'],
    ['fig', 'figs'],
    ['glass', 'glasses'],
    ['day', 'days'],
  ])('%s gives %s', (word, other) => {
    expect(en.pluralVariant(word)).toBe(other);
  });
});

describe('parseNumber', () => {
  it.each([
    ['1.5', 1.5],
    ['1/2', 0.5],
    ['1 1/2', 1.5],
    ['½', 0.5],
    ['1½', 1.5],
    ['12', 12],
  ])('%s gives %d', (text, value) => {
    expect(en.parseNumber(text)).toBe(value);
  });

  it('gives NaN for a text that is not a number', () => {
    expect(en.parseNumber('sumac')).toBeNaN();
  });
});

describe('sameUnitWord', () => {
  it.each([
    ['cup', 'cups', true],
    ['tbsp.', 'tbsp', true],
    ['pinch', 'pinches', true],
    ['Tsp', 'tsp', true],
    [null, '', true],
    ['g', 'kg', false],
    // An abbreviation is never read as its full word.
    ['tbsp', 'tablespoon', false],
  ])('%s and %s give %s', (a, b, expected) => {
    expect(en.sameUnitWord(a, b)).toBe(expected);
  });
});
