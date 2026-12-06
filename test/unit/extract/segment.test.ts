import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { segmentPost } from '../../../src/extract/segment.js';
import { htmlToLines, type Line, type Mark } from '../../../src/html/lines.js';
import { fr } from '../../../src/language/fr/index.js';

const fixture = (name: string) => readFileSync(new URL(`../../fixtures/html/${name}`, import.meta.url), 'utf8');
const segment = (name: string) => segmentPost(htmlToLines(fixture(name)), fr);
const texts = (lines: Line[]) => lines.map((l) => l.text).filter((t) => t !== '');
const line = (text: string, marks: Mark[] = [], listItem = false): Line => ({
  text,
  marks,
  links: [],
  images: [],
  paragraph: 0,
  listItem,
});

describe('segmentPost', () => {
  it('reads the items of an HTML list after an ingredient heading as the ingredient lines', () => {
    const post = segment('ul-ingredients.html');

    expect(texts(post.intro)).toEqual(['Une compote de coings au fenugrec, notée au dos d\'un ticket de bus un jeudi venteux.']);
    expect(post.groups).toHaveLength(1);
    expect(post.groups[0]?.heading?.text).toBe('Ingrédients :');
    expect(texts(post.groups[0]?.ingredients ?? [])).toEqual(['7 coings', '13 cl de sirop d\'érable']);
    expect(texts(post.groups[0]?.body ?? [])).toEqual([
      'Pelez les coings et faites-les compoter 41 minutes dans le sirop d\'érable.',
    ]);
    expect(post.diagnostics).toEqual([]);
  });

  it('reads a list item line without a typed bullet like a bulleted one', () => {
    const post = segmentPost(
      [line('Ingrédients :'), line('2 panais', [], true), line('Râpez les panais.'), line('9 g de sumac', [], true)],
      fr,
    );

    expect(texts(post.groups[0]?.ingredients ?? [])).toEqual(['2 panais']);
    expect(post.diagnostics).toEqual([{ code: 'list-in-steps', lines: ['9 g de sumac'] }]);
  });

  it('keeps the typed-bullet fixtures free of HTML list items', () => {
    for (const name of ['list-in-steps.html', 'two-preparations.html']) {
      expect(htmlToLines(fixture(name)).some((l) => l.listItem)).toBe(false);
    }
  });

  it('splits two preparations into two groups, apart from the intro', () => {
    const post = segment('two-preparations.html');

    expect(texts(post.intro)).toEqual([
      'Une tarte au panais un peu bancale, imaginée un mardi de grêle.',
      'Elle se garde trois jours sous une cloche.',
    ]);
    expect(post.groups.map((g) => g.heading?.text)).toEqual([
      'Pour la pâte au sumac :',
      'Pour la garniture aux panais :',
    ]);
    expect(post.groups.map((g) => texts(g.ingredients))).toEqual([
      ['230 g de farine d\'épeautre', '1 pincée de sumac', '7 cl d\'eau tiède'],
      ['3 panais', '2 c. à soupe de tahini'],
    ]);
    expect(texts(post.groups[1]?.body ?? [])).toEqual([
      'Râpez les panais et liez-les au tahini.',
      'Enfournez 35 minutes.',
    ]);
    expect(post.diagnostics).toEqual([]);
  });

  it('opens a group with the instruction that introduces a measured list', () => {
    const post = segment('intermediate.html');

    expect(texts(post.intro)).toEqual(['Un mélange de graines torréfiées qui parfume tout le plat.']);
    const [mix, bulgur, sauce] = post.groups;
    expect(mix?.heading).toBeNull();
    expect(texts(mix?.body ?? [])).toEqual(['Mélangez :', 'Réservez ce mélange dans un bocal.']);
    expect(texts(mix?.ingredients ?? [])).toEqual(['3 c. à café de fenugrec', '2 c. à café de sumac']);
    expect(bulgur?.heading?.text).toBe('Pour le boulgour au yuzu :');
    // An unmeasured list is a group when its heading carries the emphasis of an earlier heading.
    expect(sauce?.heading?.text).toBe('La sauce lactée :');
    expect(texts(sauce?.ingredients ?? [])).toEqual(['le jus d\'un yuzu', 'un trait de tahini']);
    expect(post.diagnostics).toEqual([]);
  });

  it('splits a heading glued to its first list line, not a step glued to a list', () => {
    const post = segment('glued-heading.html');

    expect(post.groups).toHaveLength(1);
    expect(post.groups[0]?.heading?.text).toBe('Ingrédients du boulgour au sumac pour 5 :');
    expect(texts(post.groups[0]?.ingredients ?? [])).toEqual(['140 g de boulgour', '1 yuzu']);
    expect(texts(post.groups[0]?.body ?? [])).toEqual([
      'Répartissez dans 3 bols :- le premier avec le sumac',
      '- le dernier avec le tahini',
    ]);
  });

  it('reports a list in the steps and keeps it in the body', () => {
    const post = segment('list-in-steps.html');

    expect(post.groups).toHaveLength(1);
    expect(texts(post.groups[0]?.ingredients ?? [])).toEqual(['4 panais', '9 cl de crème d\'avoine']);
    expect(post.diagnostics).toEqual([
      { code: 'list-in-steps', lines: ['- 1 c. à café de fenugrec', '- 15 g de beurre noisette'] },
    ]);
    expect(texts(post.groups[0]?.body ?? [])).toContain('- 15 g de beurre noisette');
  });

  it('reads a list before any heading as the ingredient list, with a diagnostic', () => {
    const post = segment('list-without-heading.html');

    expect(texts(post.intro)).toEqual(['Un bol tiède pour un soir de brouillard.']);
    expect(post.groups).toHaveLength(1);
    expect(post.groups[0]?.heading).toBeNull();
    expect(texts(post.groups[0]?.ingredients ?? [])).toEqual(['4 panais', '11 cl de lait de noisette']);
    expect(post.diagnostics).toEqual([{ code: 'list-without-heading', lines: ['- 4 panais'] }]);
  });

  it('reports a post without an ingredient group and leaves every line in the intro', () => {
    const post = segment('no-ingredients.html');

    expect(post.groups).toEqual([]);
    expect(post.diagnostics).toEqual([{ code: 'no-ingredient-group', lines: [] }]);
    expect(texts(post.intro)).toHaveLength(3);
  });

  it('recognises an ingredients heading written with a narrow no-break space before the colon', () => {
    // The list does not start with a quantity: only the ingredients word makes it a heading.
    const post = segmentPost(
      [line('Ingrédients :'), line('- du sumac'), line('- une poignée de pistaches')],
      fr,
    );

    expect(post.groups).toHaveLength(1);
    expect(post.groups[0]?.heading?.text).toBe('Ingrédients :');
    expect(texts(post.groups[0]?.ingredients ?? [])).toEqual(['du sumac', 'une poignée de pistaches']);
    expect(post.diagnostics).toEqual([]);
  });

  it('splits a glued heading written with a no-break space before the colon', () => {
    const post = segmentPost([line('Ingrédients des galettes de panais pour 3 :- 85 g de tahini', ['strong'])], fr);

    expect(post.groups[0]?.heading?.text).toBe('Ingrédients des galettes de panais pour 3 :');
    expect(texts(post.groups[0]?.ingredients ?? [])).toEqual(['85 g de tahini']);
  });
});
