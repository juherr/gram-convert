import { readdirSync, readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { segmentPost, sourceIndex } from '../../../packages/import-text/src/segment.js';
import { htmlToLines, type Line, type Mark } from '../../../packages/import-html/src/lines.js';
import { fr } from '../../../packages/import-core/src/language/fr/index.js';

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
    expect(post.diagnostics).toEqual([{ code: 'list-in-steps', lines: ['9 g de sumac'], detail: 'list of 1 line in the steps of ingredient group 1, method line 2 of 2' }]);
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
      { code: 'list-in-steps', lines: ['- 1 c. à café de fenugrec', '- 15 g de beurre noisette'], detail: 'list of 2 lines in the steps of ingredient group 1, method lines 3-4 of 5' },
    ]);
    expect(texts(post.groups[0]?.body ?? [])).toContain('- 15 g de beurre noisette');
  });

  it('reads a list before any heading as the ingredient list, with a diagnostic', () => {
    const post = segment('list-without-heading.html');

    expect(texts(post.intro)).toEqual(['Un bol tiède pour un soir de brouillard.']);
    expect(post.groups).toHaveLength(1);
    expect(post.groups[0]?.heading).toBeNull();
    expect(texts(post.groups[0]?.ingredients ?? [])).toEqual(['4 panais', '11 cl de lait de noisette']);
    expect(post.diagnostics).toEqual([{ code: 'list-without-heading', lines: ['- 4 panais'], detail: 'list of 2 lines before any heading, read as ingredient group 1' }]);
  });

  it('reports a post without an ingredient group and leaves every line in the intro', () => {
    const post = segment('no-ingredients.html');

    expect(post.groups).toEqual([]);
    expect(post.diagnostics).toEqual([{ code: 'no-ingredient-group', lines: [], detail: 'no ingredient list in the post' }]);
    expect(texts(post.intro)).toHaveLength(3);
  });

  it('places each list left in the steps by its group and method lines', () => {
    const post = segmentPost(
      [
        line('Ingrédients de la pâte :'),
        line('- 85 g de tahini'),
        line('Mélangez.'),
        line('Ingrédients de la garniture :'),
        line('- 3 panais'),
        line('Râpez les panais.'),
        line('- 9 g de sumac'),
        line('Mélangez le tout.'),
        line('- 1 c. à café de fenugrec'),
        line('Servez chaud.'),
      ],
      fr,
    );

    expect(post.diagnostics.map((d) => d.detail)).toEqual([
      'list of 1 line in the steps of ingredient group 2, method line 3 of 6',
      'list of 1 line in the steps of ingredient group 2, method line 5 of 6',
    ]);
  });

  it('reports an ambiguous ordered list once, never as a list left in the steps', () => {
    const ordered = (text: string): Line => ({ ...line(text, [], true), list: 'ordered' });
    const post = segmentPost(
      [
        line('Ingrédients :'),
        { ...line('3 panais', [], true), list: 'unordered' },
        ordered('Sucre.'),
        ordered('Beurre.'),
        ordered('Poivre.'),
        line('Faites cuire les panais 23 minutes avec le beurre.'),
        line('- 9 g de sumac'),
        line('Servez chaud.'),
      ],
      fr,
    );

    expect(post.listKindAmbiguous).toEqual([{ detail: 'ordered list of 3 lines after ingredient group 1' }]);
    expect(post.diagnostics).toEqual([
      { code: 'list-in-steps', lines: ['- 9 g de sumac'], detail: 'list of 1 line in the steps of ingredient group 1, method line 2 of 3' },
    ]);
  });

  it('gives no recipe text in the detail of a segmentation diagnostic', () => {
    const shape =
      /^(?:list of \d+ lines? in the steps of ingredient group \d+(?:, method lines? \d+(?:-\d+)? of \d+)?|list of \d+ lines? before any heading, read as ingredient group 1|no ingredient list in the post)$/;
    const details = readdirSync(new URL('../../fixtures/html/', import.meta.url))
      .filter((name) => name.endsWith('.html'))
      .flatMap((name) => segment(name).diagnostics.map((d) => d.detail));

    expect(details.length).toBeGreaterThan(2);
    for (const detail of details) expect(detail).toMatch(shape);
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
    expect(post.diagnostics).toEqual([]);
  });

  it('still reports a typed-bullet list after an ordered list of steps it read', () => {
    const post = segmentPost(
      [line('Ingrédients :'), unordered('3 panais'), ...steps.map(ordered), line('- Servez avec une salade de mâche.')],
      fr,
    );

    expect(texts(post.groups[0]?.body ?? [])).toEqual([...steps, '- Servez avec une salade de mâche.']);
    expect(post.diagnostics).toEqual([{ code: 'list-in-steps', lines: ['- Servez avec une salade de mâche.'], detail: 'list of 1 line in the steps of ingredient group 1, method line 4 of 4' }]);
  });

  it('keeps an emphasised method heading before an ordered list of steps as a step, not a group', () => {
    const post = segment('ol-steps-after-method-heading.html');

    expect(post.groups).toHaveLength(1);
    expect(post.groups[0]?.heading?.text).toBe('Ingrédients :');
    expect(texts(post.groups[0]?.ingredients ?? [])).toEqual(['3 panais', '25 cl de lait d\'avoine']);
    expect(texts(post.groups[0]?.body ?? [])).toEqual(['Préparation :', ...steps]);
    expect(post.diagnostics).toEqual([]);
  });

  it('still reports an ordered list after a method heading that does not read as steps', () => {
    const mixed = [steps[0] as string, '150 g de crème fraîche', steps[1] as string];
    const post = segmentPost(
      [line('Ingrédients :'), unordered('3 panais'), line('Préparation :'), ...mixed.map(ordered), line('Servez tiède.')],
      fr,
    );

    expect(texts(post.groups[0]?.body ?? [])).toEqual(['Préparation :', ...mixed, 'Servez tiède.']);
    expect(post.diagnostics).toEqual([{ code: 'list-in-steps', lines: mixed, detail: 'list of 3 lines in the steps of ingredient group 1, method lines 2-4 of 5' }]);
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
    expect(post.listKindAmbiguous).toEqual([{ detail: 'ordered list of 2 lines after ingredient group 1' }]);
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
    expect(post.listKindAmbiguous).toEqual([{ detail: 'ordered list of 2 lines after ingredient group 1' }]);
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

  const afterIngredients = (...items: string[]) =>
    segmentPost([line('Ingrédients :'), unordered('3 panais'), unordered('25 cl de lait d\'avoine'), ...items.map(ordered)], fr);
  const ambiguousList = (lines: number) => [{ detail: `ordered list of ${lines} lines after ingredient group 1` }];

  it('reads short unpunctuated instructions as steps when one of them opens with a verb and its object', () => {
    const post = afterIngredients('Mélanger la farine et les œufs', 'Verser dans un moule', 'Enfourner');

    expect(texts(post.groups[0]?.ingredients ?? [])).toEqual(['3 panais', '25 cl de lait d\'avoine']);
    expect(texts(post.groups[0]?.body ?? [])).toEqual(['Mélanger la farine et les œufs', 'Verser dans un moule', 'Enfourner']);
    expect(post.listKindAmbiguous).toEqual([]);
  });

  it('keeps unpunctuated ingredient names that look like infinitives as ingredients, and reports the list', () => {
    const post = afterIngredients('Sucre', 'Beurre fondu');

    expect(texts(post.groups[0]?.ingredients ?? [])).toEqual(['3 panais', '25 cl de lait d\'avoine', 'Sucre', 'Beurre fondu']);
    expect(post.listKindAmbiguous).toEqual(ambiguousList(2));
  });

  it('keeps unpunctuated ingredient names as ingredients without a report when none reads as a step', () => {
    const post = afterIngredients('Farine', 'Sel');

    expect(texts(post.groups[0]?.ingredients ?? [])).toEqual(['3 panais', '25 cl de lait d\'avoine', 'Farine', 'Sel']);
    expect(post.listKindAmbiguous).toEqual([]);
  });

  it.each([
    [['Farine.', 'Sel.', 'Œufs.']],
    [['Sucre.', 'Beurre.', 'Poivre.']],
    [['Farine.', 'Sucre en poudre.', 'Sel.']],
  ])('keeps unmeasured ingredients ending with periods %j as ingredients, and reports the list', (items) => {
    const post = afterIngredients(...items);

    expect(texts(post.groups[0]?.ingredients ?? [])).toEqual(['3 panais', '25 cl de lait d\'avoine', ...items]);
    expect(post.groups[0]?.body).toEqual([]);
    expect(post.listKindAmbiguous).toEqual(ambiguousList(3));
  });

  it('reports a list that stays in the ingredients once, whatever its nested sub-lists', () => {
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

    expect(post.listKindAmbiguous).toEqual(ambiguousList(3));
  });

  it('reports the whole list once when the run after its nested sub-list is read again', () => {
    const post = segmentPost(
      [line('Ingrédients :'), unordered('3 panais'), ordered('Mélanger la sauce'), unordered('12 g de sumac'), ordered('Servir chaud')],
      fr,
    );

    expect(texts(post.groups[0]?.ingredients ?? [])).toEqual(['3 panais', 'Mélanger la sauce', '12 g de sumac', 'Servir chaud']);
    expect(post.listKindAmbiguous).toEqual(ambiguousList(3));
  });

  it.each([
    [['Beurre sans sel', 'Sucre', 'Poivre']],
    [['Farine.', 'Beurre sans sel.', 'Sucre.']],
    [['Cidre sans alcool', 'Beurre']],
  ])('keeps ingredient names whose noun is followed by a preposition %j as ingredients, and reports the list', (items) => {
    const post = afterIngredients(...items);

    expect(texts(post.groups[0]?.ingredients ?? [])).toEqual(['3 panais', '25 cl de lait d\'avoine', ...items]);
    expect(post.groups[0]?.body).toEqual([]);
    expect(post.listKindAmbiguous).toEqual(ambiguousList(items.length));
  });

  it('reports a list whose step-like first item stays in the ingredients when a later run reads as steps', () => {
    const post = segmentPost(
      [
        line('Ingrédients :'),
        unordered('3 panais'),
        ordered('Mélanger la sauce'),
        unordered('12 g de sumac'),
        ordered('Verser dans un moule'),
      ],
      fr,
    );

    expect(texts(post.groups[0]?.ingredients ?? [])).toEqual(['3 panais', 'Mélanger la sauce', '12 g de sumac']);
    expect(texts(post.groups[0]?.body ?? [])).toEqual(['Verser dans un moule']);
    expect(post.listKindAmbiguous).toEqual(ambiguousList(2));
  });

  it('counts the lines of the list that carries the signal, not those of an earlier nested sub-list', () => {
    const post = segmentPost(
      [
        line('Ingrédients :'),
        unordered('3 panais'),
        unordered('25 cl de lait'),
        ordered('2 jaunes'),
        unordered('1 yuzu'),
        ordered('Sucre.'),
        ordered('Beurre.'),
        ordered('Poivre.'),
      ],
      fr,
    );

    expect(post.listKindAmbiguous).toEqual([{ detail: 'ordered list of 3 lines after ingredient group 1' }]);
  });

  it('reports no list when the steps after a nested ordered ingredient sub-list are read as steps', () => {
    expect(segment('nested-lists.html').listKindAmbiguous).toEqual([]);
    expect(segment('ol-steps-after-ul.html').listKindAmbiguous).toEqual([]);
    expect(segment('ol-ingredients.html').listKindAmbiguous).toEqual([]);
  });

  it('does not report a numbered list that does not follow an unordered ingredient list', () => {
    const post = segmentPost(
      [line('Ingrédients :'), ordered('3 panais'), ordered('Pelez les panais.'), ordered('Servez tiède.')],
      fr,
    );

    expect(post.listKindAmbiguous).toEqual([]);
  });
});

describe('segmentPost on text after the last step', () => {
  const head = [line('Ingrédients :'), line('3 panais', [], true), line('25 cl de lait d\'avoine', [], true)];
  const recipe = (...after: Line[]) => segmentPost([...head, ...after], fr);
  const steps = (post: ReturnType<typeof recipe>) => texts(post.groups.at(-1)?.body ?? []);

  it('moves a personal note, a variant and an emphasised serving suggestion to the outro', () => {
    const post = segment('trailing-editorial.html');

    expect(steps(post)).toEqual([
      'Épluchez les panais et coupez-les en dés.',
      'Faites dorer les panais 12 minutes dans le beurre avec le sumac.',
      'Servez aussitôt.',
    ]);
    expect(texts(post.outro)).toEqual([
      'Je le prépare toujours la veille de mes randonnées : réchauffé, il est encore meilleur.',
      'Pour une version plus douce, le cumin remplace très bien le sumac.',
      'Chez moi, ce crumble accompagne très bien une volaille rôtie ou un simple bol de riz.',
    ]);
    expect(post.trailingAmbiguous).toBeNull();
    expect(post.diagnostics).toEqual([]);
  });

  it('keeps genuine closing steps that read like a serving note in the method', () => {
    const post = segment('trailing-step.html');

    expect(steps(post)).toEqual([
      'Faites cuire les panais 23 minutes dans le lait d\'avoine, puis mixez.',
      'Laisser refroidir avant de démouler.',
      'Au moment de servir, parsemez de zestes de yuzu.',
      'À déguster tiède !',
    ]);
    expect(post.outro).toEqual([]);
    expect(post.trailingAmbiguous).toBeNull();
  });

  it('leaves a closing line with neither an action nor an editorial signal in place and reports it', () => {
    const post = segment('trailing-ambiguous.html');

    expect(steps(post).at(-1)).toBe('Le flan est cuit lorsque la lame d\'un couteau ressort sèche.');
    expect(post.outro).toEqual([]);
    expect(post.trailingAmbiguous?.line.text).toBe('Le flan est cuit lorsque la lame d\'un couteau ressort sèche.');
    expect(post.trailingAmbiguous?.detail).toBe('method line 3 of 3');
  });

  it('moves a first-person paragraph after an ordered list of steps to the outro', () => {
    const post = segment('ol-steps-trailing.html');

    expect(steps(post)).toEqual([
      'Épluchez les panais et coupez-les en tronçons.',
      'Faites cuire les panais 23 minutes dans le lait d\'avoine.',
      'Mixez le tout et servez tiède.',
    ]);
    expect(texts(post.outro)).toEqual(['Je garde ce flan deux jours au frais, sous un torchon.']);
  });

  it.each(['Le flan est cuit lorsque la lame ressort sèche.', 'Le four doit être préchauffé à 200 °C.', 'Ce flan se garde deux jours au frais.'])(
    'reports a recipe fact %j after an ordered list of steps, and keeps it',
    (fact) => {
      const item = (text: string, list: 'ordered' | 'unordered'): Line => ({ ...line(text, [], true), list });
      const post = segmentPost(
        [line('Ingrédients :'), item('3 panais', 'unordered'), item('Mixez les panais.', 'ordered'), item('Versez dans un moule.', 'ordered'), line(fact)],
        fr,
      );

      expect(steps(post)).toEqual(['Mixez les panais.', 'Versez dans un moule.', fact]);
      expect(post.outro).toEqual([]);
      expect(post.trailingAmbiguous?.detail).toBe('method line 3 of 3');
    },
  );

  it('reports a paragraph asking for an action after an ordered list of steps, and keeps it', () => {
    const item = (text: string, list: 'ordered' | 'unordered'): Line => ({ ...line(text, [], true), list });
    const post = segmentPost(
      [
        line('Ingrédients :'),
        item('3 panais', 'unordered'),
        item('Mixez les panais.', 'ordered'),
        item('Versez dans un moule.', 'ordered'),
        line('Servez avec une salade de mâche.'),
      ],
      fr,
    );

    expect(steps(post)).toEqual(['Mixez les panais.', 'Versez dans un moule.', 'Servez avec une salade de mâche.']);
    expect(post.outro).toEqual([]);
    expect(post.trailingAmbiguous?.detail).toBe('method line 3 of 3');
  });

  it('keeps the items of an ordered list of steps as steps, whatever they read like', () => {
    const item = (text: string, list: 'ordered' | 'unordered'): Line => ({ ...line(text, [], true), list });
    const post = segmentPost(
      [line('Ingrédients :'), item('3 panais', 'unordered'), item('Mixez les panais.', 'ordered'), item('Je les aime tièdes.', 'ordered')],
      fr,
    );

    expect(steps(post)).toEqual(['Mixez les panais.', 'Je les aime tièdes.']);
    expect(post.outro).toEqual([]);
    expect(post.trailingAmbiguous).toBeNull();
  });

  it('moves a bare tips heading with the editorial lines after it', () => {
    const post = recipe(line('Mixez les panais.'), line('Astuces :', ['strong']), line('Le flan se garde deux jours au frais.'));

    expect(steps(post)).toEqual(['Mixez les panais.']);
    expect(texts(post.outro)).toEqual(['Astuces :', 'Le flan se garde deux jours au frais.']);
    expect(post.trailingAmbiguous).toBeNull();
  });

  it('keeps a line asking for an action after a bare tips heading, and reports it', () => {
    const post = recipe(line('Mixez les panais.'), line('Astuces', ['strong']), line('Ajoutez une pincée de sumac au moment de servir.'));

    expect(steps(post)).toEqual(['Mixez les panais.', 'Astuces', 'Ajoutez une pincée de sumac au moment de servir.']);
    expect(post.outro).toEqual([]);
    expect(post.trailingAmbiguous?.line.text).toBe('Ajoutez une pincée de sumac au moment de servir.');
  });

  it.each(['Astuce : préchauffez le four à 180 °C', 'Pour une version sans gluten, utilisez de la maïzena', 'Note : four bien chaud'])(
    'keeps the steps after a tip line %j in the method',
    (tip) => {
      const post = recipe(line('Mixez les panais.'), line(tip), line('Versez dans un moule.'), line('Enfournez 30 minutes.'));

      expect(steps(post)).toEqual(['Mixez les panais.', tip, 'Versez dans un moule.', 'Enfournez 30 minutes.']);
      expect(post.outro).toEqual([]);
      expect(post.trailingAmbiguous).toBeNull();
    },
  );

  it.each([
    ['a temperature', 'Astuce : cuire impérativement à 180 °C pendant 20 minutes.'],
    ['a temperature, without an action', 'Remarque : le four doit chauffer à 180 °C.'],
    ['a duration', 'Notes : la pâte repose 2 heures au frais.'],
    ['a quantity', 'Conseil : 2 cuillères de miel suffisent.'],
    ['an imperative', 'NB : piquez le flan, la lame doit ressortir sèche.'],
    ['an infinitive after the colon', 'Astuce : laisser reposer la pâte une nuit.'],
    ['an infinitive after a negation', 'Attention : ne pas ouvrir le four pendant la cuisson.'],
    ['an infinitive after an adverb', 'Astuce : bien mélanger la pâte.'],
    ['an infinitive after another adverb', 'Astuce : toujours préchauffer le four.'],
  ])('keeps a line opening with an editorial lead that carries %s, and reports it', (_, tip) => {
    const post = recipe(line('Mixez les panais.'), line(tip));

    expect(steps(post)).toEqual(['Mixez les panais.', tip]);
    expect(post.outro).toEqual([]);
    expect(post.trailingAmbiguous).toEqual({ line: line(tip), detail: 'method line 2 of 2' });
  });

  describe('a closing line offering an option rather than a step of this recipe', () => {
    const plain = [line('Mixez les panais.'), line('Servez chaud.')];

    it.each([
      ['an imperative', 'Pour une version plus douce, remplacez le sumac par du cumin.'],
      ['a quantity', 'Pour une variante au miel, ajoutez 2 cuillères de miel au lait.'],
      ['a duration', 'Variante : faites griller les panais 10 minutes avant de les mixer.'],
      ['a colon after "en variante"', 'En variante : un filet de yuzu à la place du sumac.'],
    ])('moves a variant lead carrying %s', (_, text) => {
      const post = recipe(...plain, line(text));

      expect(steps(post)).toEqual(texts(plain));
      expect(texts(post.outro)).toEqual([text]);
      expect(post.trailingAmbiguous).toBeNull();
    });

    it.each([
      'Vous pouvez aussi servir ce velouté froid.',
      'On peut remplacer le lait d’avoine par 25 cl de lait de coco.',
      'Il est possible de congeler le velouté 2 mois.',
      'Si vous le souhaitez, vous pouvez ajouter quelques graines de courge.',
      'Les enfants peuvent le boire tiède, ils peuvent aussi y tremper du pain.',
      'Astuce : vous pouvez ajouter 1 cuillère de miel.',
      'Il est possible d’y ajouter des noix concassées.',
      'Vous pouvez aussi garnir le velouté de lait d’avoine moussé.',
    ])('moves a possibility phrasing %j', (text) => {
      const post = recipe(...plain, line(text));

      expect(steps(post)).toEqual(texts(plain));
      expect(texts(post.outro)).toEqual([text]);
      expect(post.trailingAmbiguous).toBeNull();
    });

    it.each([
      'Vous pouvez poursuivre la cuisson si la sauce est trop liquide.',
      'Vous pouvez ajouter un peu de miel si besoin.',
      'On peut rallonger le velouté au besoin.',
      'S’il épaissit, vous pouvez ajouter un peu de lait d’avoine.',
      'Vous pouvez ajuster le sel selon le goût du bouillon.',
    ])('keeps a possibility phrasing %j that sets a condition of the process, and reports it as before', (text) => {
      const post = recipe(...plain, line(text));

      expect(steps(post)).toEqual([...texts(plain), text]);
      expect(post.outro).toEqual([]);
      expect(post.trailingAmbiguous?.line.text).toBe(text);
    });

    it.each(['NB : 1 tasse = 25 cl.', 'NB : 1 c. à soupe = 15 g', 'Remarque : 1,5 kg = 3 livres ; 1 once = 28 g.'])(
      'moves a note that only gives a unit conversion %j',
      (text) => {
        const post = recipe(...plain, line(text));

        expect(steps(post)).toEqual(texts(plain));
        expect(texts(post.outro)).toEqual([text]);
        expect(post.trailingAmbiguous).toBeNull();
      },
    );

    it.each([
      ['an action after an advice prefix', 'NB : enfournez 5 minutes de plus.'],
      ['an action before a possibility after an advice prefix', 'Astuce : ajoutez 2 cuillères de miel, on peut aussi mettre du sirop.'],
      ['a conversion followed by an action', 'NB : 1 tasse = 25 cl, versez-la en deux fois.'],
    ])('keeps %s, and reports it', (_, text) => {
      const post = recipe(...plain, line(text));

      expect(steps(post)).toEqual([...texts(plain), text]);
      expect(post.outro).toEqual([]);
      expect(post.trailingAmbiguous?.line.text).toBe(text);
    });

    it.each([
      'Si vous le souhaitez, saupoudrez de graines de courge.',
      'Parsemez éventuellement de zestes de yuzu.',
      'Parsemez de yuzu, on peut aussi prendre du citron.',
      'Quand on peut toucher le velouté, versez-le dans des bols.',
    ])('keeps an optional step %j in the method, with nothing to report', (text) => {
      const post = recipe(...plain, line(text));

      expect(steps(post)).toEqual([...texts(plain), text]);
      expect(post.outro).toEqual([]);
      expect(post.trailingAmbiguous).toBeNull();
    });
  });

  it('moves a whole-line aside in parentheses', () => {
    const post = recipe(line('Mixez les panais.'), line('(Une cuillère de tahini ne gâche rien, bien au contraire.)'));

    expect(texts(post.outro)).toEqual(['(Une cuillère de tahini ne gâche rien, bien au contraire.)']);
  });

  it('moves a whole-line aside in square brackets', () => {
    const post = recipe(line('Mixez les panais.'), line('[Photo refaite après coup, la lumière était meilleure.]'));

    expect(steps(post)).toEqual(['Mixez les panais.']);
    expect(texts(post.outro)).toEqual(['[Photo refaite après coup, la lumière était meilleure.]']);
    expect(post.trailingAmbiguous).toBeNull();
  });

  describe('a line that leaves the Gram anyway (a link, a Gram-reserved character)', () => {
    const linked = (text: string): Line => ({ ...line(text), links: [{ href: 'https://example.test/autre/', text }] });

    it('reads it as editorial and keeps reading the lines above it', () => {
      const post = recipe(
        line('Mixez les panais.'),
        line('Je le sers souvent avec ces deux-là :'),
        linked('Le pain de seigle aux noix'),
        linked('La salade de mâche grillée'),
      );

      expect(steps(post)).toEqual(['Mixez les panais.']);
      expect(texts(post.outro)).toEqual(['Je le sers souvent avec ces deux-là :', 'Le pain de seigle aux noix', 'La salade de mâche grillée']);
      expect(post.trailingAmbiguous).toBeNull();
    });

    it('reads a line with a Gram-reserved character as editorial', () => {
      const post = recipe(line('Mixez les panais.'), line('Plus de soupes sur le compte @soupes_brumeuses.'));

      expect(texts(post.outro)).toEqual(['Plus de soupes sur le compte @soupes_brumeuses.']);
      expect(post.trailingAmbiguous).toBeNull();
    });

    it('still reports the ambiguous line above it, and keeps it', () => {
      const post = recipe(line('Mixez les panais.'), line('Le flan se garde deux jours au frais.'), linked('La salade de mâche grillée'));

      expect(steps(post)).toEqual(['Mixez les panais.', 'Le flan se garde deux jours au frais.']);
      expect(texts(post.outro)).toEqual(['La salade de mâche grillée']);
      expect(post.trailingAmbiguous?.line.text).toBe('Le flan se garde deux jours au frais.');
      expect(post.trailingAmbiguous?.detail).toBe('method line 2 of 2');
    });

    it('still reports a colon line no editorial lead marks, and keeps it', () => {
      const post = recipe(line('Mixez les panais.'), line('Idées pour la garniture :'), linked('La salade de mâche grillée'));

      expect(steps(post)).toEqual(['Mixez les panais.', 'Idées pour la garniture :']);
      expect(post.trailingAmbiguous?.line.text).toBe('Idées pour la garniture :');
    });

    it('drops typed-bullet link lines it moves from the list left in the steps', () => {
      const post = recipe(line('Mixez les panais.'), linked('- La salade de mâche grillée'), linked('- Le pain de seigle aux noix'));

      expect(steps(post)).toEqual(['Mixez les panais.']);
      expect(texts(post.outro)).toEqual(['- La salade de mâche grillée', '- Le pain de seigle aux noix']);
      expect(post.diagnostics).toEqual([]);
    });

    it('still reports a typed-bullet list above a step', () => {
      const post = recipe(
        line('Mixez les panais.'),
        line('- 1 c. à café de fenugrec'),
        line('- 15 g de beurre noisette'),
        line('Servez chaud.'),
      );

      expect(steps(post)).toEqual(['Mixez les panais.', '- 1 c. à café de fenugrec', '- 15 g de beurre noisette', 'Servez chaud.']);
      expect(post.diagnostics).toEqual([{ code: 'list-in-steps', lines: ['- 1 c. à café de fenugrec', '- 15 g de beurre noisette'], detail: 'list of 2 lines in the steps of ingredient group 1, method lines 2-3 of 4' }]);
    });

    it('keeps a closing step above it in the method, with nothing to report', () => {
      const post = recipe(line('Mixez les panais.'), line('Servez chaud.'), linked('La salade de mâche grillée'));

      expect(steps(post)).toEqual(['Mixez les panais.', 'Servez chaud.']);
      expect(texts(post.outro)).toEqual(['La salade de mâche grillée']);
      expect(post.trailingAmbiguous).toBeNull();
    });

    it('keeps it as the only line of the method without reporting it', () => {
      const post = recipe(linked('Faites cuire les panais comme dans ce billet.'));

      expect(steps(post)).toEqual(['Faites cuire les panais comme dans ce billet.']);
      expect(post.outro).toEqual([]);
      expect(post.trailingAmbiguous).toBeNull();
    });

    it('keeps it as the first line of the method without reporting it when the lines after it move', () => {
      const post = recipe(linked('Le velouté de la veille'), line('Je le garde quelques jours au frais.'));

      expect(steps(post)).toEqual(['Le velouté de la veille']);
      expect(texts(post.outro)).toEqual(['Je le garde quelques jours au frais.']);
      expect(post.trailingAmbiguous).toBeNull();
    });
  });

  it('reports a personal aside inside a step asking for an action, and keeps it', () => {
    const post = recipe(line('Mixez les panais.'), line('Enfournez 20 minutes, mon four chauffe fort.'));

    expect(post.outro).toEqual([]);
    expect(post.trailingAmbiguous?.line.text).toBe('Enfournez 20 minutes, mon four chauffe fort.');
  });

  it.each([
    ['a quantity', "J'en mets 2 cuillères dans le mien."],
    ['a fraction', "J'en mets ½ cuillère dans le mien."],
    ['a temperature', 'Mon four monte vite à 220 °C.'],
    ['a duration', 'Je le garde 3 jours au frais.'],
  ])('keeps a first-person line that states %s in the method, and reports it', (_, fact) => {
    const post = recipe(line('Mixez les panais.'), line(fact));

    expect(steps(post)).toEqual(['Mixez les panais.', fact]);
    expect(post.outro).toEqual([]);
    expect(post.trailingAmbiguous).toEqual({ line: line(fact), detail: 'method line 2 of 2' });
  });

  it('keeps a first-person line that states a number after a bare tips heading, and reports it', () => {
    const post = recipe(line('Mixez les panais.'), line('Astuces :', ['strong']), line("J'en mets 2 cuillères dans le mien."));

    expect(post.outro).toEqual([]);
    expect(post.trailingAmbiguous?.line.text).toBe("J'en mets 2 cuillères dans le mien.");
  });

  it('moves a first-person line that states no number and asks for no action', () => {
    const post = recipe(line('Mixez les panais.'), line('Je le garde quelques jours au frais.'));

    expect(texts(post.outro)).toEqual(['Je le garde quelques jours au frais.']);
    expect(post.trailingAmbiguous).toBeNull();
  });

  it('keeps emphasised closing steps when the whole method is emphasised', () => {
    const post = recipe(line('Mixez les panais.', ['em']), line('Servez chaud.', ['em']));

    expect(steps(post)).toEqual(['Mixez les panais.', 'Servez chaud.']);
    expect(post.outro).toEqual([]);
    expect(post.trailingAmbiguous).toBeNull();
  });

  it('reports an emphasised closing line without an action after plain steps, and keeps it', () => {
    const post = recipe(line('Mixez les panais.'), line('Le flan est cuit lorsque la lame ressort sèche', ['em']));

    expect(steps(post)).toEqual(['Mixez les panais.', 'Le flan est cuit lorsque la lame ressort sèche']);
    expect(post.outro).toEqual([]);
    expect(post.trailingAmbiguous?.line.text).toBe('Le flan est cuit lorsque la lame ressort sèche');
  });

  it('keeps an emphasised closing step in the method when an emphasised variant follows it', () => {
    const post = recipe(
      line('Mixez les panais.'),
      line('Enfournez 30 minutes à 180 °C.', ['em']),
      line('Variante : remplacez les panais par des carottes.', ['em']),
    );

    expect(steps(post)).toEqual(['Mixez les panais.', 'Enfournez 30 minutes à 180 °C.']);
    expect(texts(post.outro)).toEqual(['Variante : remplacez les panais par des carottes.']);
    expect(post.trailingAmbiguous?.line.text).toBe('Enfournez 30 minutes à 180 °C.');
  });

  describe('an emphasised closing run after plain steps', () => {
    const plain = [line('Mixez les panais.'), line('Versez dans un moule.')];

    it('keeps an emphasised closing step without an editorial line in the run, and reports it', () => {
      const post = recipe(...plain, line('Enfournez 10 minutes.', ['em']));

      expect(steps(post)).toEqual(['Mixez les panais.', 'Versez dans un moule.', 'Enfournez 10 minutes.']);
      expect(post.outro).toEqual([]);
      expect(post.trailingAmbiguous?.line.text).toBe('Enfournez 10 minutes.');
    });

    it('keeps the run when one of its lines cannot be decided, and reports it', () => {
      const run = [
        line('NB : enfournez 5 minutes de plus.', ['em']),
        line("J'utilise un robot pour aller plus vite.", ['em']),
        line('Pour un goût plus sucré, ajoutez du miel.', ['em']),
      ];
      const post = recipe(...plain, ...run);

      expect(steps(post)).toEqual([...texts(plain), ...texts(run)]);
      expect(post.outro).toEqual([]);
      expect(post.trailingAmbiguous?.line.text).toBe('Pour un goût plus sucré, ajoutez du miel.');
    });

    it('never takes the first line of the method into the run', () => {
      const post = recipe(line('Mixez les panais.', ['em']), line('Je le fais toujours ainsi.', ['em']));

      expect(steps(post)).toEqual(['Mixez les panais.']);
      expect(texts(post.outro)).toEqual(['Je le fais toujours ainsi.']);
      expect(post.trailingAmbiguous).toBeNull();
    });
  });

  it('moves an emphasised closing line in the first person after plain steps', () => {
    const post = recipe(line('Mixez les panais.'), line('Un régal, chez moi, par temps de grêle.', ['em']));

    expect(texts(post.outro)).toEqual(['Un régal, chez moi, par temps de grêle.']);
  });

  it('keeps a whole-line aside in parentheses that states a temperature, and reports it', () => {
    const post = recipe(line('Mixez les panais.'), line('(Le four à 200 °C, pas plus.)'));

    expect(post.outro).toEqual([]);
    expect(post.trailingAmbiguous?.line.text).toBe('(Le four à 200 °C, pas plus.)');
  });

  it('stops at the first step from the end: an editorial line between steps stays', () => {
    const post = recipe(line('Mixez les panais.'), line('Je les aime bien cuits.'), line('Servez chaud.'));

    expect(steps(post)).toEqual(['Mixez les panais.', 'Je les aime bien cuits.', 'Servez chaud.']);
    expect(post.outro).toEqual([]);
  });

  it('never empties the method: its first line stays, reported when it reads as editorial', () => {
    const post = recipe(line('Je ne mesure jamais rien.'), line('Je goûte, voilà tout.'));

    expect(steps(post)).toEqual(['Je ne mesure jamais rien.']);
    expect(texts(post.outro)).toEqual(['Je goûte, voilà tout.']);
    expect(post.trailingAmbiguous?.detail).toBe('method line 1 of 1');
  });

  it('reports nothing on a one-line method that reads as a step', () => {
    const post = recipe(line('Mixez les panais.'));

    expect(steps(post)).toEqual(['Mixez les panais.']);
    expect(post.outro).toEqual([]);
    expect(post.trailingAmbiguous).toBeNull();
  });

  it.each([
    ['an editorial', 'Je goûte, voilà tout.'],
    ['a neutral', 'Le flan se garde deux jours au frais.'],
  ])('keeps %s one-line method in place and reports it', (_, text) => {
    const post = recipe(line(text));

    expect(steps(post)).toEqual([text]);
    expect(post.outro).toEqual([]);
    expect(post.trailingAmbiguous).toEqual({ line: line(text), detail: 'method line 1 of 1' });
  });

  it('carries an image between moved lines along with them', () => {
    const image: Line = { ...line(''), images: [{ src: 'https://example.test/a.jpg', alt: 'Le flan', href: null }] };
    const post = recipe(line('Mixez les panais.'), line('Je le sers froid.'), image, line('Je le sers aussi tiède.'));

    expect(post.outro).toHaveLength(3);
    // segmentPost hands out its own copy of each occurrence, located on its input position.
    expect(post.outro[1]).toEqual(image);
    expect(post.outro.map(sourceIndex)).toEqual([4, 5, 6]);
  });

  it('reads only the last group: a group before it keeps its lines', () => {
    const post = segmentPost(
      [line('Pour la pâte :'), line('90 g de semoule', [], true), line('Je la fais la veille.'), ...head, line('Mixez les panais.')],
      fr,
    );

    expect(texts(post.groups[0]?.body ?? [])).toEqual(['Je la fais la veille.']);
    expect(post.outro).toEqual([]);
  });

  it('has no outro when the post has no ingredient group', () => {
    const post = segmentPost([line('Je goûte, voilà tout.')], fr);

    expect(post.outro).toEqual([]);
    expect(post.trailingAmbiguous).toBeNull();
  });
});

describe('segmentPost sharedMethod', () => {
  const list = (heading: string, items: string[]) => `<p><strong>${heading}</strong></p><ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>`;
  const steps = (...lines: string[]) => lines.map((l) => `<p>${l}</p>`).join('');
  const shared = (html: string) => segmentPost(htmlToLines(html), fr).sharedMethod;

  it('is true when every ingredient list comes first and one method follows the last', () => {
    const html =
      list('Pour la pâte :', ['200 g de farine', '100 g de beurre']) +
      list('Pour le crumble :', ['50 g de farine', '30 g de sucre']) +
      steps('Mélangez la farine et le beurre.', 'Sablez la farine avec le sucre.');

    expect(shared(html)).toBe(true);
  });

  it('ignores an umbrella heading that only introduces the groups below it', () => {
    const html =
      '<p><strong>Ingrédients :</strong></p>' +
      list('Pour la pâte :', ['200 g de farine', '100 g de beurre']) +
      list('Pour le crumble :', ['50 g de farine', '30 g de sucre']) +
      steps('Mélangez la farine et le beurre.', 'Sablez la farine avec le sucre.');
    const post = segmentPost(htmlToLines(html), fr);

    expect(post.groups).toHaveLength(3);
    expect(post.groups[0]?.ingredients).toEqual([]);
    expect(post.sharedMethod).toBe(true);
  });

  it('is false when each list is followed by its own steps', () => {
    const html =
      list('Pour la pâte :', ['200 g de farine', '100 g de beurre']) +
      steps('Mélangez la farine et le beurre.') +
      list('Pour le crumble :', ['50 g de farine', '30 g de sucre']) +
      steps('Sablez la farine avec le sucre.');

    expect(shared(html)).toBe(false);
  });

  it('is false with a single group', () => {
    expect(shared(list('Ingrédients :', ['200 g de farine', '100 g de beurre']) + steps('Mélangez la farine et le beurre.'))).toBe(false);
  });

  it('is false when a final list follows groups with their own steps and no instruction follows it', () => {
    const html =
      list('Pour la pâte :', ['200 g de farine', '100 g de beurre']) +
      steps('Mélangez la farine et le beurre.') +
      list('Pour le crumble :', ['50 g de farine', '30 g de sucre']) +
      steps('Sablez la farine avec le sucre.') +
      list('Pour la décoration :', ['20 g de sucre glace']);
    const post = segmentPost(htmlToLines(html), fr);

    expect(post.groups).toHaveLength(3);
    expect(texts(post.groups[2]?.body ?? [])).toEqual([]);
    expect(post.sharedMethod).toBe(false);
  });
});
