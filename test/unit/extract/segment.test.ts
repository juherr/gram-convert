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

describe('segmentPost on an ordered list after an unordered ingredient list', () => {
  const steps = [
    'Épluchez les panais et coupez-les en tronçons.',
    'Faites cuire les panais 23 minutes dans le lait d\'avoine.',
    'Mixez le tout et servez tiède.',
  ];
  const ordered = (text: string): Line => ({ ...line(text, [], true), list: 'ordered' });
  const unordered = (text: string): Line => ({ ...line(text, [], true), list: 'unordered' });

  it('ends the ingredient group when an ordered list of steps follows it directly', () => {
    const post = segment('ol-steps-after-ul.html');

    expect(post.groups).toHaveLength(1);
    expect(texts(post.groups[0]?.ingredients ?? [])).toEqual(['3 panais', '25 cl de lait d\'avoine']);
    expect(texts(post.groups[0]?.body ?? [])).toEqual(steps);
    expect(post.diagnostics).toEqual([{ code: 'list-in-steps', lines: steps }]);
  });

  it('keeps an emphasised method heading before an ordered list of steps as a step, not a group', () => {
    const post = segment('ol-steps-after-method-heading.html');

    expect(post.groups).toHaveLength(1);
    expect(post.groups[0]?.heading?.text).toBe('Ingrédients :');
    expect(texts(post.groups[0]?.ingredients ?? [])).toEqual(['3 panais', '25 cl de lait d\'avoine']);
    expect(texts(post.groups[0]?.body ?? [])).toEqual(['Préparation :', ...steps]);
    expect(post.diagnostics).toEqual([{ code: 'list-in-steps', lines: steps }]);
  });

  it('keeps steps written in an unordered list after a method heading in the body, as before', () => {
    const post = segment('ul-steps.html');

    expect(post.groups).toHaveLength(1);
    expect(texts(post.groups[0]?.ingredients ?? [])).toEqual(['5 coings', '11 cl de sirop d\'érable']);
    expect(texts(post.groups[0]?.body ?? [])).toEqual([
      'Préparation',
      'Pelez les coings et coupez-les en quartiers.',
      'Faites-les compoter 37 minutes dans le sirop d\'érable.',
    ]);
  });

  it('keeps a numbered ingredient list followed by prose steps as the ingredient list', () => {
    const post = segment('ol-ingredients.html');

    expect(texts(post.groups[0]?.ingredients ?? [])).toEqual(['5 coings', '11 cl de sirop d\'érable']);
    expect(texts(post.groups[0]?.body ?? [])).toEqual([
      'Pelez les coings et coupez-les en quartiers.',
      'Faites-les compoter 37 minutes dans le sirop d\'érable.',
    ]);
    expect(post.diagnostics).toEqual([]);
  });

  it('keeps a measured numbered sub-list inside an ingredient item and ends the group at the steps', () => {
    const post = segment('nested-lists.html');

    expect(post.groups).toHaveLength(1);
    expect(texts(post.groups[0]?.ingredients ?? [])).toEqual([
      '4 coings',
      '19 cl de lait d\'amande',
      '2 jaunes d\'œufs',
      '12 g de sucre roux',
      '1 yuzu',
    ]);
    expect(texts(post.groups[0]?.body ?? [])).toEqual([
      'Préparez la crème en deux temps.',
      'Fouettez les jaunes d\'œufs et le sucre roux avec le lait d\'amande.',
      'Épaississez la crème 7 minutes à feu doux.',
      'Coupez les coings en lamelles et râpez le zeste du yuzu.',
      'Nappez les coings de crème et servez.',
    ]);
  });

  it('keeps a second unordered list right after the ingredient list in the ingredients, as before', () => {
    const post = segmentPost(
      [line('Ingrédients :'), unordered('3 panais'), unordered('Pelez les panais.'), unordered('Servez tiède.')],
      fr,
    );

    expect(texts(post.groups[0]?.ingredients ?? [])).toEqual(['3 panais', 'Pelez les panais.', 'Servez tiède.']);
  });

  it('keeps sentences inside a numbered ingredient list in the ingredients, as before', () => {
    const post = segmentPost(
      [line('Ingrédients :'), ordered('3 panais'), ordered('Pelez les panais.'), ordered('Servez tiède.')],
      fr,
    );

    expect(texts(post.groups[0]?.ingredients ?? [])).toEqual(['3 panais', 'Pelez les panais.', 'Servez tiède.']);
  });

  it('keeps an ordered list as ingredients when one of its items starts with a quantity', () => {
    const post = segmentPost(
      [line('Ingrédients :'), unordered('3 panais'), ordered('Pelez les panais.'), ordered('2 heures avant, sortez le beurre.')],
      fr,
    );

    expect(texts(post.groups[0]?.ingredients ?? [])).toEqual(['3 panais', 'Pelez les panais.', '2 heures avant, sortez le beurre.']);
    expect(post.groups[0]?.body).toEqual([]);
  });

  it('keeps an ordered list as ingredients when a sub-list nested in it starts with a quantity', () => {
    const post = segmentPost(
      [
        line('Ingrédients :'),
        unordered('3 panais'),
        ordered('Préparez la sauce avec le reste.'),
        unordered('12 g de sumac'),
        ordered('Servez tiède.'),
      ],
      fr,
    );

    expect(texts(post.groups[0]?.ingredients ?? [])).toEqual([
      '3 panais',
      'Préparez la sauce avec le reste.',
      '12 g de sumac',
      'Servez tiède.',
    ]);
  });

  it('keeps an ordered list as ingredients when one of its items reads as a short label', () => {
    const post = segmentPost(
      [line('Ingrédients :'), unordered('3 panais'), ordered('Pelez les panais.'), ordered('sel et poivre')],
      fr,
    );

    expect(texts(post.groups[0]?.ingredients ?? [])).toEqual(['3 panais', 'Pelez les panais.', 'sel et poivre']);
  });

  it('keeps an emphasised heading before an ordered list as a group heading when the list is measured', () => {
    const post = segmentPost(
      [
        line('Ingrédients :', ['strong']),
        unordered('3 panais'),
        line('Pour la sauce :', ['strong']),
        ordered('le jus d\'un yuzu'),
        ordered('12 g de sumac'),
      ],
      fr,
    );

    expect(post.groups.map((g) => g.heading?.text)).toEqual(['Ingrédients :', 'Pour la sauce :']);
    expect(texts(post.groups[1]?.ingredients ?? [])).toEqual(['le jus d\'un yuzu', '12 g de sumac']);
  });
});
