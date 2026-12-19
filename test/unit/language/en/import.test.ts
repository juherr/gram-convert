/**
 * The English pack behind the language-neutral import engines: an English post through
 * `importHtml` and an English JSON-LD recipe through `importJsonLd`, converted, valid and
 * faithful, with the head noun found at the end of a name.
 */
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { en } from '../../../../packages/import-core/src/language/en/index.js';
import { importHtml } from '../../../../packages/import-html/src/import.js';
import { importJsonLd } from '../../../../packages/import-jsonld/src/import.js';

const fixture = (name: string) => readFileSync(new URL(`../../../fixtures/en/${name}`, import.meta.url), 'utf8');

describe('an English post through importHtml', () => {
  const result = importHtml(fixture('tart.html'), { language: en });
  if (result.status !== 'converted') throw new Error('not converted');

  it('is converted, valid and faithful', () => {
    expect([result.validity, result.fidelity]).toEqual(['valid', 'faithful']);
    expect(result.diagnostics).toEqual([]);
    expect(result.gram.startsWith('---\nlanguage: en\nportions: 6\n---\n')).toBe(true);
  });

  it('reads the headings as sections and their yield', () => {
    expect(result.gram).toContain('## pastry\n');
    expect(result.gram).toContain('## yuzu filling\n');
  });

  it('names an ingredient by the last word of its name, or the word before "of"', () => {
    expect(result.gram).toContain('Rub the @&cold butter:butter{} into the @&plain flour:flour{} with the @&salt{}');
    expect(result.gram).toContain('the @zest of 1 lemon:zest{}, the @yuzu juice:juice{80 ml}');
    expect(result.gram).toContain('the @double or single cream:cream{150 ml}');
  });

  it('keeps the preparation written after a comma as the note', () => {
    expect(result.gram).toContain('@cold butter{100 g}(diced)');
  });

  it('times the steps, unattended where they bake, rest or cool', () => {
    expect(result.gram).toContain('Chill the dough for ~_{30 minutes}.');
    expect(result.gram).toContain('bake blind for ~_{15-20 minutes}');
    expect(result.review.rewrites).toEqual([{ from: '15 to 20 minutes', to: '15-20 minutes', reason: "Gram ranges use '-'; 'to' is mis-read" }]);
  });

  it('moves the tip and the first-person aside after the last step to the article', () => {
    expect(result.review.movedToArticle.map((m) => m.source)).toEqual([
      'Tip: the tart keeps well in the fridge.',
      'I like it with a spoonful of crème fraîche.',
    ]);
  });

  it('leaves an ingredient two lists share as text, as in French', () => {
    expect(result.review.interpretations.filter((i) => i.as.startsWith('ambiguous')).map((i) => i.source)).toEqual(['1 large egg', '3 eggs']);
  });
});

describe('an English JSON-LD recipe through importJsonLd', () => {
  const result = importJsonLd(JSON.parse(fixture('pancakes.json')), { language: en });
  if (result.status !== 'converted') throw new Error('not converted');

  it('is converted, valid and faithful', () => {
    expect([result.validity, result.fidelity]).toEqual(['valid', 'faithful']);
    expect(result.diagnostics).toEqual([]);
  });

  it('puts each quantity on the step mention, the head noun last', () => {
    expect(result.gram).toContain('Put the @plain flour:flour{250 g} in a bowl and add the @eggs{4}.');
    expect(result.gram).toContain('Whisk in the @whole milk:milk{500 ml} little by little, then the @butter{30 g}(melted).');
  });

  it('declares the ingredient no step names, and reports the placement as a loss', () => {
    expect(result.gram).toContain('## Batter\n\n@salt{1 pinch}\n');
    expect(result.losses).toEqual([
      { what: 'placement of "1 pinch of salt"', reason: 'noGrouping', location: { kind: 'pointer', pointer: '/recipeIngredient/3' } },
    ]);
  });
});
