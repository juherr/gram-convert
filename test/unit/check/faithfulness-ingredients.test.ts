import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';
import { isUsage } from '@gram-lang/kitchen';

import { compiledAmount, ingredientToken, stepsOf } from '../../../packages/core/src/compiled.js';
import { aliasRelated, checkFaithfulness, markdownToText } from '../../../packages/import-text/src/faithfulness.js';
import type { FaithfulnessErrorCode, FaithfulnessReport } from '../../../packages/import-text/src/faithfulness.js';
import { DAY_OVERFLOW_REASON } from '../../../packages/import-text/src/generate.js';
import { runToolchain } from '../../../packages/core/src/toolchain.js';
import type { Draft, ImageResolver } from '../../../packages/import-text/src/generate.js';
import type { PostMeta } from '../../../packages/wordpress/src/post-meta.js';
import { fr } from '../../../packages/import-core/src/language/fr/index.js';
import type { ConversionReview } from '../../../packages/import-core/src/review.js';
import { siteConventions } from '../../../packages/wordpress/src/site/conventions.js';
import { htmlToLines } from '../../../packages/import-html/src/lines.js';
import { wordpressDraft } from '../../../packages/wordpress/src/post-meta.js';

const fixture = (name: string) => readFileSync(new URL(`../../fixtures/html/${name}`, import.meta.url), 'utf8');

const meta: PostMeta = {
  id: 8813,
  title: 'Essai de fidélité au panais',
  slug: 'essai-fidelite-panais',
  link: 'https://example.test/essai-fidelite-panais/',
  postDate: '2019-11-23 07:14:52',
  postDateGmt: '2019-11-23 06:14:52',
  modifiedDate: '2020-02-09 22:03:17',
  modifiedDateGmt: '2020-02-09 21:03:17',
  categories: [],
  tags: [],
  featuredImage: null,
};

const resolveImage: ImageResolver = (url) => (url.endsWith('/a.jpg') ? 'images/a-resolved-7.jpg' : null);
const conventions = siteConventions(fr);

/** The checks this task implements; the line, timer, yield, image and link checks come later. */
const INGREDIENT_CODES: ReadonlySet<FaithfulnessErrorCode> = new Set<FaithfulnessErrorCode>([
  'gram-parse-error',
  'gram-not-formatted',
  'gram-warning',
  'ingredient-missing',
  'ingredient-mismatch',
  'note-not-in-source',
  'ingredient-added',
  'alias-unrelated',
  'group-split',
  'groups-merged',
  'group-without-steps',
  'quantity-contradicts-text',
  'mention-contradicts-list',
  'qualifier-contradicts-name',
]);

const draftOf = (html: string): Draft => wordpressDraft(htmlToLines(html), meta, { conventions, resolveImage });

const check = (html: string, draft: Draft, overrides: { gram?: string; review?: ConversionReview } = {}) =>
  checkFaithfulness(
    {
      lines: htmlToLines(html),
      gramSource: overrides.gram ?? draft.gram,
      articleMarkdown: draft.article,
      review: overrides.review ?? draft.review,
    },
    { pack: fr, resolveImage },
  );

const ingredientErrors = (report: FaithfulnessReport) => report.errors.filter((e) => INGREDIENT_CODES.has(e.code));
const codes = (report: FaithfulnessReport) => ingredientErrors(report).map((e) => e.code);

/** Replaces exactly one occurrence, so a mutation never silently misses its target. */
const replaceOnce = (text: string, from: string, to: string) => {
  expect(text.split(from)).toHaveLength(2);
  return text.replace(from, to);
};

describe('checkFaithfulness on the faithful draft of recipe-simple', () => {
  const html = fixture('recipe-simple.html');
  const draft = draftOf(html);

  it('reports no ingredient error, typographic spaces and apostrophes included', () => {
    expect(html).toContain('\u00a0');
    expect(html).toContain('\u202f');
    expect(html).toContain('’');
    const report = check(html, draft);
    expect(ingredientErrors(report)).toEqual([]);
    expect(report.toolchain).toEqual({ parsed: true, formatted: true, warnings: [] });
    expect(report.ingredients).toEqual({ source: 4, matched: 4, reinterpreted: 0 });
  });

  it('reports gram-parse-error for a Gram document that does not parse', () => {
    const report = check(html, draft, { gram: replaceOnce(draft.gram, '@yuzu{1}', '@yuzu{1') });
    expect(codes(report)).toContain('gram-parse-error');
    expect(report.toolchain.parsed).toBe(false);
    const parseError = report.errors.find((e) => e.code === 'gram-parse-error');
    expect(parseError?.detail).toMatch(/Syntax Error/);
  });

  it('reports gram-not-formatted for a document the official formatter would change', () => {
    const report = check(html, draft, { gram: replaceOnce(draft.gram, '\n\nCouvrez', '\n\n\n\nCouvrez') });
    expect(codes(report)).toEqual(['gram-not-formatted']);
  });

  it('reports gram-warning for a diagnostic the review does not accept, and none once accepted', () => {
    const gram = replaceOnce(draft.gram, '~{9 minutes}', '~{9 zorglubs}');
    const report = check(html, draft, { gram });
    expect(codes(report)).toEqual(['gram-warning']);
    expect(report.errors[0]?.detail).toMatch(/^INVALID_UNIT: /);
    const review = { ...draft.review, acceptedWarnings: [{ code: 'INVALID_UNIT', reason: 'test' }] };
    expect(codes(check(html, draft, { gram, review }))).toEqual([]);
  });

  it('raises no gram-warning for a long rest (DAY_OVERFLOW), which the draft review accepts with its reason', () => {
    const rest = replaceOnce(html, 'laissez mijoter 23 à 37 minutes', 'laissez reposer 30 heures');
    const restDraft = draftOf(rest);
    expect(runToolchain(restDraft.gram).warnings.map((w) => w.code)).toEqual(['DAY_OVERFLOW']);
    expect(restDraft.review.acceptedWarnings).toEqual([{ code: 'DAY_OVERFLOW', reason: DAY_OVERFLOW_REASON }]);
    expect(check(rest, restDraft).errors.filter((e) => e.code === 'gram-warning')).toEqual([]);
  });

  it('accepts no Gram warning in a draft without a long rest', () => {
    expect(draft.review.acceptedWarnings).toEqual([]);
  });

  it('still reports gram-warning for ALIAS_AFTER_BLANK next to an accepted DAY_OVERFLOW', () => {
    const gram = replaceOnce(draft.gram, '@yuzu{1}', '@yuzu: vert{1}');
    const review = { ...draft.review, acceptedWarnings: [{ code: 'DAY_OVERFLOW', reason: DAY_OVERFLOW_REASON }] };
    const warnings = check(html, draft, { gram, review }).errors.filter((e) => e.code === 'gram-warning');
    expect(warnings.map((e) => e.detail?.split(':')[0])).toEqual(['ALIAS_AFTER_BLANK']);
  });

  it('reports ingredient-missing for a list line no mention carries', () => {
    const report = check(html, draft, { gram: replaceOnce(draft.gram, '@yuzu{1}', 'yuzu') });
    expect(ingredientErrors(report)).toEqual([{ code: 'ingredient-missing', source: '1 yuzu', detail: 'yuzu' }]);
  });

  it('reports ingredient-mismatch for a changed quantity', () => {
    const report = check(html, draft, { gram: replaceOnce(draft.gram, '@panais{460 g}', '@panais{445 g}') });
    expect(codes(report)).toEqual(['ingredient-mismatch']);
    // htmlToLines already turns the source's U+00A0 into a space.
    expect(report.errors[0]?.source).toBe('460 g de panais');
  });

  it('reports note-not-in-source for a preparation note the line does not hold', () => {
    const report = check(html, draft, { gram: replaceOnce(draft.gram, '@yuzu{1}', '@yuzu{1}(confit)') });
    expect(ingredientErrors(report)).toEqual([{ code: 'note-not-in-source', source: '1 yuzu', detail: 'confit' }]);
  });

  it('reports ingredient-added for a mention no list line accounts for', () => {
    const report = check(html, draft, { gram: replaceOnce(draft.gram, 'zeste du @yuzu{1}', 'zeste du @yuzu{1} et @sumac{2 g}') });
    expect(ingredientErrors(report)).toEqual([{ code: 'ingredient-added', detail: 'sumac' }]);
  });

  it('reports alias-unrelated for an alias sharing no word with its ingredient', () => {
    const report = check(html, draft, { gram: replaceOnce(draft.gram, '@sel:Salez{}', '@sel:Poivrez{}') });
    expect(ingredientErrors(report)).toEqual([{ code: 'alias-unrelated', source: 'Poivrez', detail: 'sel' }]);
  });

  it('reports quantity-contradicts-text when the step text states a larger amount', () => {
    const gram = replaceOnce(draft.gram, 'Épluchez les @panais{460 g}', 'Épluchez 515 g de @panais{460 g}');
    const report = check(html, draft, { gram });
    expect(codes(report)).toEqual(['quantity-contradicts-text']);
    expect(report.errors[0]?.source).toBe('panais');
  });
});

describe('checkFaithfulness on a note written with typographic characters', () => {
  it('compares the note with its source line after normalising both sides', () => {
    const html = [
      '<strong>Ingrédients :</strong>',
      '- 2\u00a0g de sumac (d’Iran, moulu\u202fgros)',
      '- 83 g de panais',
      'Râpez les panais puis saupoudrez-les de sumac.',
    ].join('\n');
    const draft = draftOf(html);
    expect(draft.gram).toContain("(d'Iran, moulu gros)");
    expect(ingredientErrors(check(html, draft))).toEqual([]);
  });
});

describe('checkFaithfulness on a distributive list line', () => {
  it.each([
    '- 1 cuillère à café de chacune des épices suivantes : cumin, carvi',
    '- 1 cuillère à café de chaque épice suivante : cumin et carvi',
  ])('declares each listed item with the line quantity: %s', (line) => {
    const html = ['<strong>Ingrédients :</strong>', line, '- 3 panais', 'Rôtissez les panais avec le cumin et le carvi.'].join('\n');
    const draft = draftOf(html);
    expect(draft.gram).toMatch(/@cumin\{1%?\s?cuillère à café\}/);
    expect(draft.gram).toMatch(/@carvi\{1%?\s?cuillère à café\}/);
    expect(draft.review.ingredientIds[line.slice(2)]).toEqual(['cumin', 'carvi']);
    expect(ingredientErrors(check(html, draft))).toEqual([]);
  });

  it('still reports a listed item whose quantity the Gram changed', () => {
    const html = [
      '<strong>Ingrédients :</strong>',
      '- 1 cuillère à café de chaque épice suivante : cumin, carvi',
      'Mélangez le cumin et le carvi.',
    ].join('\n');
    const draft = draftOf(html);
    const gram = draft.gram.replace(/@carvi\{1/, '@carvi{2');
    expect(gram).not.toBe(draft.gram);
    expect(codes(check(html, draft, { gram }))).toContain('ingredient-mismatch');
  });
});

describe('checkFaithfulness on a distributive list line holding an alternative', () => {
  const compiledIds = (gram: string) => Object.keys(runToolchain(gram).compiled?.registry.ingredients ?? {});
  const htmlOf = (line: string) =>
    ['<strong>Ingrédients :</strong>', `- ${line}`, '- 3 panais', 'Rôtissez les panais avec les épices.'].join('\n');

  it('splits no item of a three-item alternative into a mandatory ingredient', () => {
    const line = '5 g de chacune des épices suivantes : cumin, paprika ou curry';
    const draft = draftOf(htmlOf(line));
    const ids = compiledIds(draft.gram);
    expect(ids).not.toContain('cumin');
    expect(ids).toContain('cumin-paprika-ou-curry');
    expect(draft.review.ingredientIds[line]).toBeUndefined();
  });

  // The line is declared as written, so the check finds it whole; the alternative is left to
  // the reviewer through the line's note, not through a faithfulness error.
  it.each(['5 g de chacune des épices suivantes : cumin, paprika ou curry', '5 g de chacune des épices suivantes : cumin ou paprika'])(
    'flags the line for review and leaves the faithfulness check clean: %s',
    (line) => {
      const html = htmlOf(line);
      const draft = draftOf(html);
      expect(draft.notes).toContain(`ingredient needs review (distributive, alternative): ${line}`);
      expect(ingredientErrors(check(html, draft))).toEqual([]);
    },
  );

  // Regression guard: splitList already keeps a two-item alternative as one name.
  it('keeps a two-item alternative as one ingredient', () => {
    const line = '5 g de chacune des épices suivantes : cumin ou paprika';
    const draft = draftOf(htmlOf(line));
    const ids = compiledIds(draft.gram);
    expect(ids).toContain('cumin-ou-paprika');
    expect(ids).not.toContain('cumin');
    expect(draft.review.ingredientIds[line]).toBeUndefined();
  });

  it('still splits a distributive line with no alternative, one id per item at the line quantity', () => {
    const line = '5 g de chacune des épices suivantes : cumin, paprika, curry';
    const html = htmlOf(line);
    const draft = draftOf(html);
    expect(compiledIds(draft.gram)).toEqual(expect.arrayContaining(['cumin', 'paprika', 'curry']));
    for (const id of ['cumin', 'paprika', 'curry']) expect(draft.gram).toContain(`@${id}{5 g}`);
    expect(draft.review.ingredientIds[line]).toEqual(['cumin', 'paprika', 'curry']);
    expect(ingredientErrors(check(html, draft))).toEqual([]);
  });
});

describe('checkFaithfulness on an unmeasured list line holding an alternative', () => {
  const compiledIds = (gram: string) => Object.keys(runToolchain(gram).compiled?.registry.ingredients ?? {});
  const htmlOf = (line: string) =>
    ['<strong>Ingrédients :</strong>', `- ${line}`, '- 200 g de riz', 'Faites revenir le riz avec les épices.'].join('\n');

  // Splitting would make the items before the alternative mandatory: the line stays one name,
  // with its empty quantity, and its note leaves the choice to the reviewer.
  it.each([
    ['cumin, paprika ou curry', 'cumin-paprika-ou-curry', ['cumin', 'paprika', 'curry', 'paprika-ou-curry']],
    ['sel ou poivre, piment', 'sel-ou-poivre-piment', ['sel', 'piment', 'sel-ou-poivre']],
  ])('keeps %s as one ingredient, flagged for review, with a clean check', (line, id, splitIds) => {
    const html = htmlOf(line);
    const draft = draftOf(html);
    const ids = compiledIds(draft.gram);
    expect(ids).toContain(id);
    for (const split of splitIds) expect(ids).not.toContain(split);
    expect(draft.gram).toContain(`@${line}{}`);
    expect(draft.review.ingredientIds[line]).toBeUndefined();
    expect(draft.notes).toContain(`ingredient needs review (no-quantity, possible-list, alternative): ${line}`);
    expect(ingredientErrors(check(html, draft))).toEqual([]);
  });

  it('still splits an unmeasured list line with no alternative, one id per item', () => {
    const line = 'sel, poivre';
    const html = htmlOf(line);
    const draft = draftOf(html);
    expect(compiledIds(draft.gram)).toEqual(expect.arrayContaining(['sel', 'poivre']));
    expect(draft.gram).toContain('@sel{}');
    expect(draft.gram).toContain('@poivre{}');
    expect(draft.review.ingredientIds[line]).toEqual(['sel', 'poivre']);
    expect(ingredientErrors(check(html, draft))).toEqual([]);
  });
});

describe('checkFaithfulness on a list line whose items state their own quantities', () => {
  const htmlOf = (line: string) =>
    ['<strong>Ingrédients :</strong>', `- ${line}`, '- 200 g de riz', 'Faites revenir le riz.'].join('\n');
  /** Every compiled usage of the draft, as id, amount and unit. */
  const usagesOf = (gram: string) => {
    const compiled = runToolchain(gram).compiled;
    return (compiled?.sections ?? []).flatMap((s) =>
      stepsOf(s).flatMap((step) =>
        step.content.flatMap((t) => {
          const u = ingredientToken(t, s);
          return u ? [{ id: u.id, amount: compiledAmount(u.qty), unit: u.unit }] : [];
        }),
      ),
    );
  };
  const one = (n: number) => ({ min: n, max: n });
  const noLeadingDigit = (gram: string) => {
    const ids = Object.keys(runToolchain(gram).compiled?.registry.ingredients ?? {});
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) expect(id).not.toMatch(/^\d/);
  };

  it.each([
    [
      'sel, 1 oignon',
      ['@sel{}', '@oignon{1}'],
      [
        { id: 'sel', amount: null, unit: null },
        { id: 'oignon', amount: one(1), unit: null },
      ],
    ],
    [
      'sel, poivre, 2 g de piment',
      ['@sel{}', '@poivre{}', '@piment{2 g}'],
      [
        { id: 'sel', amount: null, unit: null },
        { id: 'poivre', amount: null, unit: null },
        { id: 'piment', amount: one(2), unit: 'g' },
      ],
    ],
    [
      '1 oignon, 2 échalotes',
      ['@oignon{1}', '@échalotes{2}'],
      [
        { id: 'oignon', amount: one(1), unit: null },
        { id: 'echalotes', amount: one(2), unit: null },
      ],
    ],
  ])('gives each item of %j its own quantity, with a clean check', (line, markup, usages) => {
    const html = htmlOf(line);
    const draft = draftOf(html);
    for (const m of markup) expect(draft.gram).toContain(m);
    expect(usagesOf(draft.gram)).toEqual([...usages, { id: 'riz', amount: one(200), unit: 'g' }]);
    expect(draft.review.ingredientIds[line]).toEqual(usages.map((u) => u.id));
    noLeadingDigit(draft.gram);
    expect(ingredientErrors(check(html, draft))).toEqual([]);
  });

  it('reports a stated quantity left in a split name', () => {
    const line = 'sel, 1 oignon';
    const html = htmlOf(line);
    const draft = draftOf(html);
    // The draft 153b004 wrote: the quantity sits in the name, the id carries it.
    const gram = replaceOnce(draft.gram, '@oignon{1}', '@1 oignon{}');
    const review = { ...draft.review, ingredientIds: { ...draft.review.ingredientIds, [line]: ['sel', '1-oignon'] } };
    const errors = ingredientErrors(check(html, draft, { gram, review }));
    expect(errors).toContainEqual(expect.objectContaining({ code: 'ingredient-mismatch', source: line }));
    expect(errors.find((e) => e.code === 'ingredient-mismatch')?.detail).toContain('1-oignon');
  });

  it.each([
    ['oignons : 1 oignon, 2 échalotes', '@oignons{}(1 oignon, 2 échalotes)'],
    ['200 g de farine, tamisée', '@farine, tamisée{200 g}'],
    ['5 g de chacune des épices suivantes : cumin, paprika', '@cumin{5 g}, @paprika{5 g}'],
    ['sel, poivre', '@sel{}, @poivre{}'],
  ])('keeps %j as before, with a clean check', (line, markup) => {
    const html = htmlOf(line);
    const draft = draftOf(html);
    expect(draft.gram).toContain(markup);
    noLeadingDigit(draft.gram);
    expect(ingredientErrors(check(html, draft))).toEqual([]);
  });

  it('keeps a line mixing quantified and unquantified items whole, flagged for review', () => {
    const line = '1 oignon, 2 échalotes, sel';
    const html = htmlOf(line);
    const draft = draftOf(html);
    expect(draft.review.ingredientIds[line]).toBeUndefined();
    expect(draft.notes).toContain(`ingredient needs review (possible-list): ${line}`);
    expect(ingredientErrors(check(html, draft))).toEqual([]);
  });

  /** Every compiled usage of the draft, as id, preparation note and optional marker. */
  const metadataOf = (gram: string) => {
    const compiled = runToolchain(gram).compiled;
    return (compiled?.sections ?? []).flatMap((s) =>
      stepsOf(s).flatMap((step) =>
        step.content.flatMap((t) => {
          const u = ingredientToken(t, s);
          const optional = (isUsage(t) && t.modifiers?.includes('optional')) ?? false;
          return u ? [{ id: u.id, note: u.note, optional }] : [];
        }),
      ),
    );
  };
  const rice = { id: 'riz', note: null, optional: false };

  it.each([
    [
      'a note inside a middle item',
      '1 oignon, 2 échalotes (émincées), 3 carottes',
      [
        { id: 'oignon', note: null, optional: false },
        { id: 'echalotes', note: 'émincées', optional: false },
        { id: 'carottes', note: null, optional: false },
      ],
    ],
    [
      'a note inside the first item',
      '1 oignon (émincé), 2 échalotes',
      [
        { id: 'oignon', note: 'émincé', optional: false },
        { id: 'echalotes', note: null, optional: false },
      ],
    ],
    [
      'an optional marker on a later item',
      '1 oignon, facultatif : 2 échalotes',
      [
        { id: 'oignon', note: null, optional: false },
        { id: 'echalotes', note: null, optional: true },
      ],
    ],
  ])('gives %s to that item alone, with a clean check', (_, line, usages) => {
    const html = htmlOf(line);
    const draft = draftOf(html);
    expect(metadataOf(draft.gram)).toEqual([...usages, rice]);
    expect(ingredientErrors(check(html, draft))).toEqual([]);
  });

  it.each([
    ['a note after the last item', '1 oignon, 2 échalotes (émincées)'],
    ['a leading optional marker', 'facultatif : 1 oignon, 2 échalotes'],
  ])('keeps a line whose metadata may cover every item (%s) whole, flagged for review', (_, line) => {
    const html = htmlOf(line);
    const draft = draftOf(html);
    expect(draft.review.ingredientIds[line]).toBeUndefined();
    expect(draft.notes.some((n) => n.startsWith('ingredient needs review (') && n.includes('possible-list') && n.endsWith(`: ${line}`))).toBe(true);
    expect(metadataOf(draft.gram).map((u) => u.id)).not.toContain('echalotes');
    expect(ingredientErrors(check(html, draft))).toEqual([]);
  });
});

describe('checkFaithfulness on a "name : details" list line', () => {
  const html = [
    '<strong>Ingrédients :</strong>',
    '- panais roses : 1 paquet de grands, quelques petits',
    '- 2 g de sel',
    'Pelez les panais roses, puis salez.',
  ].join('\n');
  const draft = draftOf(html);

  it('declares the name with the details as its note, not as a list', () => {
    expect(draft.gram).toContain('@panais roses{}(1 paquet de grands, quelques petits)');
    expect(draft.review.ingredientIds['panais roses : 1 paquet de grands, quelques petits']).toBeUndefined();
  });

  it('leaves the faithfulness check clean', () => {
    expect(ingredientErrors(check(html, draft))).toEqual([]);
  });
});

describe('checkFaithfulness on two ingredient groups', () => {
  const html = [
    '<strong>Pour la crème au fenugrec :</strong>',
    '- 170 g de tahini',
    '- 3 g de fenugrec',
    'Fouettez le tahini avec le fenugrec.',
    '<strong>Pour le crumble au sumac :</strong>',
    '- 55 g de noisettes',
    '- 2 g de sumac',
    'Concassez les noisettes, puis ajoutez le sumac.',
  ].join('\n');
  const draft = draftOf(html);

  it('keeps each group in its own section with its own steps', () => {
    expect(draft.gram).toContain('## crème au fenugrec');
    expect(draft.gram).toContain('## crumble au sumac');
    expect(ingredientErrors(check(html, draft))).toEqual([]);
  });

  it('reports group-split when a group ingredient is used in another section', () => {
    let gram = replaceOnce(draft.gram, 'avec le @fenugrec{3 g}', 'avec le fenugrec');
    gram = replaceOnce(gram, 'ajoutez le @sumac{2 g}', 'ajoutez le @sumac{2 g} et le @fenugrec{3 g}');
    const report = check(html, draft, { gram });
    expect(codes(report)).toEqual(['group-split']);
    expect(report.errors[0]?.source).toBe('Pour la crème au fenugrec :');
  });

  it('reports groups-merged when two groups share one section', () => {
    const report = check(html, draft, { gram: replaceOnce(draft.gram, '## crumble au sumac\n\n', '') });
    expect(codes(report)).toEqual(['groups-merged']);
  });

  it('reports group-without-steps when a group only sits on a declaration line', () => {
    let gram = replaceOnce(draft.gram, 'Fouettez le @tahini{170 g} avec le @fenugrec{3 g}.', 'Fouettez le tahini avec le fenugrec.');
    gram = replaceOnce(gram, '## crème au fenugrec\n\n', '## crème au fenugrec\n\n@tahini{170 g}, @fenugrec{3 g}\n\n');
    const report = check(html, draft, { gram });
    expect(ingredientErrors(report)).toEqual([
      { code: 'group-without-steps', source: 'Pour la crème au fenugrec :', detail: 'no step uses: 170 g de tahini; 3 g de fenugrec' },
    ]);
  });
});

describe('aliasRelated', () => {
  it('accepts an alias made of words of the ingredient name', () => {
    expect(aliasRelated('beurre', 'beurre doux', fr)).toBe(true);
    expect(aliasRelated('Salez', 'sel', fr)).toBe(true);
  });

  it('rejects an alias adding a word the name does not hold, as the source rule does', () => {
    // Every alias word must be a word of the name: "doux" is not a word of "beurre".
    expect(aliasRelated('beurre doux', 'beurre', fr)).toBe(false);
  });

  it('rejects an alias naming another ingredient', () => {
    expect(aliasRelated('sucre', 'farine', fr)).toBe(false);
  });
});

describe('markdownToText', () => {
  it('strips images, links and emphasis', () => {
    expect(markdownToText('![Un bol fumant](images/bol.jpg) Voir *vite* [ce grimoire](https://example.test/x/) **ici**')).toBe(
      ' Voir vite ce grimoire ici',
    );
  });

  it('unescapes the Markdown characters and HTML entities the generator escapes', () => {
    expect(markdownToText('Tamis \\[n°3\\] \\*fin\\* \\_large\\_ \\(ou\\) \\`x\\` \\! \\\\ &lt;b&gt; &amp;')).toBe(
      'Tamis [n°3] *fin* _large_ (ou) `x` ! \\ <b> &',
    );
  });
});

describe('checkFaithfulness on a mention whose text contradicts the list quantity', () => {
  it('places the quantity on a later mention, and leaves the earlier one in another unit to the reviewer', () => {
    const html = [
      '<strong>Ingrédients :</strong>',
      '- 200 g de farine',
      '- 50 g de beurre',
      'Farinez le plan avec une cuillère à soupe de farine.',
      'Mélangez la farine et le beurre.',
    ].join('\n');
    const draft = draftOf(html);
    expect(draft.gram).toContain('Farinez le plan avec une cuillère à soupe de farine.');
    expect(draft.gram).toContain('Mélangez la @farine{200 g} et le @beurre{50 g}.');
    // The spoonful is another unit than the list's 200 g: whether it comes out of them is the
    // reviewer's call, never guessed, so a non-blocking diagnostic and no blocking error.
    expect(ingredientErrors(check(html, draft))).toEqual([]);
    expect(draft.diagnostics).toEqual([
      { code: 'mention-quantity-uncompared', detail: 'method line 1 of 2: a quantity the list line 1 states in another unit' },
    ]);
  });

  it('still reports quantity-contradicts-text when every mention contradicts', () => {
    const html = ['<strong>Ingrédients :</strong>', '- 200 g de farine', 'Pesez 300 g de farine.', 'Ajoutez 250 g de farine.'].join('\n');
    const draft = draftOf(html);
    expect(draft.gram).toContain('Pesez 300 g de @farine{200 g}.');
    const report = check(html, draft);
    expect(ingredientErrors(report)).toEqual([
      { code: 'quantity-contradicts-text', source: 'farine', detail: 'farine: text says "300 g de", got [200,"g"]' },
      { code: 'mention-contradicts-list', source: 'farine', detail: 'farine: method step 2 of 2 says "250 g de", the list says "200 g"' },
    ]);
  });
});

describe('checkFaithfulness on a "+" list line of one ingredient', () => {
  const list = ['<strong>Ingrédients :</strong>', '- 100 g de sucre + 1 cuillère à soupe', '- 2 œufs'];

  it('places a quantity only on the mention whose text states it', () => {
    const html = [...list, 'Saupoudrez le moule avec 1 cuillère à soupe de sucre.', 'Fouettez les œufs et ajoutez le sucre.'].join('\n');
    const draft = draftOf(html);
    expect(draft.gram).toMatch(/avec 1 cuillère à soupe de @sucre\{1%?\s?cuillère à soupe\}\./);
    expect(draft.gram).toContain('Fouettez les @œufs{2} et ajoutez le sucre.');
    expect(draft.notes).toContain('quantity of a "+" line not linked (no step text states it; split it by hand): ["100","g"] in: 100 g de sucre + 1 cuillère à soupe');
    // The unplaced quantity stays an error; nothing contradicts the text.
    expect(codes(check(html, draft))).toEqual(['ingredient-mismatch']);
  });

  it('places every stated quantity, the first in reading order as the definition', () => {
    const html = [...list, 'Saupoudrez le moule avec 1 cuillère à soupe de sucre.', 'Fouettez les œufs avec 100 g de sucre.'].join('\n');
    const draft = draftOf(html);
    expect(draft.gram).toMatch(/avec 1 cuillère à soupe de @sucre\{1%?\s?cuillère à soupe\}\./);
    expect(draft.gram).toContain('Fouettez les @œufs{2} avec 100 g de @&sucre{100 g}.');
    expect(draft.notes.some((n) => n.includes('"+"'))).toBe(false);
    expect(ingredientErrors(check(html, draft))).toEqual([]);
  });

  it('keeps the first quantity on the first mention when no text states a quantity', () => {
    const html = [...list, 'Fouettez les œufs et ajoutez le sucre.'].join('\n');
    const draft = draftOf(html);
    expect(draft.gram).toContain('Fouettez les @œufs{2} et ajoutez le @sucre{100 g}.');
    expect(draft.notes).toContain(
      'second quantity after "+" not linked (split it by hand, declare the ids): ["1","cuillère à soupe",""] in: 100 g de sucre + 1 cuillère à soupe',
    );
  });

  describe('in one unit', () => {
    const sameUnit = ['<strong>Ingrédients :</strong>', '- 100 g de sucre + 20 g', '- 2 œufs'];
    const html = [...sameUnit, 'Saupoudrez le moule avec 20 g de sucre.', 'Fouettez les œufs avec 100 g de sucre.'].join('\n');

    it('matches each quantity to the usage stating it, not to their total', () => {
      const draft = draftOf(html);
      expect(draft.gram).toContain('avec 20 g de @sucre{20 g}.');
      expect(draft.gram).toContain('Fouettez les @œufs{2} avec 100 g de @&sucre{100 g}.');
      expect(ingredientErrors(check(html, draft))).toEqual([]);
    });

    it('still reports a quantity no usage states', () => {
      const draft = draftOf(html);
      const gram = replaceOnce(draft.gram, '100 g de @&sucre{100 g}', '90 g de @&sucre{90 g}');
      expect(codes(check(html, draft, { gram }))).toEqual(['ingredient-mismatch']);
    });
  });

  describe('accounted for recipe-wide', () => {
    const sameUnit = ['<strong>Ingrédients :</strong>', '- 100 g de sucre + 20 g', '- 2 œufs'];
    const html = [...sameUnit, 'Saupoudrez le moule avec 20 g de sucre.', 'Fouettez les œufs avec 100 g de sucre.'].join('\n');
    const placed = 'avec 100 g de @&sucre{100 g}.';

    it('reports a surplus reference left after both quantities are matched', () => {
      const draft = draftOf(html);
      const gram = replaceOnce(draft.gram, placed, 'avec 100 g de @&sucre{100 g} puis le @&sucre{50 g}.');
      expect(ingredientErrors(check(html, draft, { gram }))).toEqual([
        { code: 'ingredient-added', detail: 'sucre: [50,"g"] accounted for by no source line' },
      ]);
    });

    it('reports a surplus definition left after both quantities are matched', () => {
      const draft = draftOf(html);
      const gram = replaceOnce(draft.gram, placed, 'avec 100 g de @&sucre{100 g} puis le @sucre{50 g}.');
      expect(codes(check(html, draft, { gram }))).toEqual(['ingredient-added']);
    });

    it('reports surplus definitions and references alike', () => {
      const draft = draftOf(html);
      const gram = replaceOnce(draft.gram, placed, 'avec 100 g de @&sucre{100 g} puis le @sucre{50 g} et le @&sucre{5 g}.');
      expect(codes(check(html, draft, { gram }))).toEqual(['ingredient-added', 'ingredient-added']);
    });

    it('accepts a quantity split over a definition and references', () => {
      const split = [...sameUnit, 'Saupoudrez le moule avec 20 g de sucre.', 'Fouettez les œufs avec 60 g de sucre puis 40 g de sucre.'].join('\n');
      const draft = draftOf(split);
      const gram = replaceOnce(draft.gram, 'avec 60 g de sucre puis 40 g de sucre.', 'avec 60 g de @&sucre{60 g} puis 40 g de @&sucre{40 g}.');
      expect(ingredientErrors(check(split, draft, { gram }))).toEqual([]);
    });

    it('does not let two "+" lines sharing an id take the same usages', () => {
      const twice = [
        '<strong>Ingrédients :</strong>',
        '- 100 g de sucre + 20 g',
        '- 100 g de sucre + 20 g',
        '- 2 œufs',
        'Saupoudrez le moule avec 20 g de sucre.',
        'Fouettez les œufs avec 100 g de sucre.',
      ].join('\n');
      const draft = draftOf(twice);
      // The generator declares the second line's first quantity in a trailing step: 220 g of 240 g.
      expect(codes(check(twice, draft))).toEqual(['ingredient-mismatch']);
      // With the trailing definition bare, the usages cover only one of the two lines.
      const gram = replaceOnce(draft.gram, '@sucre{100 g}', '@sucre');
      expect(codes(check(twice, draft, { gram }))).toEqual(['ingredient-mismatch', 'ingredient-mismatch']);
    });

    it('accepts two "+" lines sharing an id when each is fully covered', () => {
      const twoGroups = [
        '<strong>Pâte :</strong>',
        '- 100 g de sucre + 20 g',
        '- 2 œufs',
        'Fouettez les œufs avec 100 g de sucre puis 20 g de sucre.',
        '<strong>Glaçage :</strong>',
        '- 100 g de sucre + 20 g',
        'Mélangez 20 g de sucre et 100 g de sucre.',
      ].join('\n');
      expect(ingredientErrors(check(twoGroups, draftOf(twoGroups)))).toEqual([]);
    });

    it('does not let a "+" line take the usages of another group sharing its id', () => {
      const twoGroups = [
        '<strong>Pâte :</strong>',
        '- 100 g de sucre + 20 g',
        '- 2 œufs',
        'Fouettez les œufs avec 100 g de sucre puis 20 g de sucre.',
        '<strong>Glaçage :</strong>',
        '- 100 g de sucre + 20 g',
        'Mélangez 20 g de sucre et 100 g de sucre.',
      ].join('\n');
      const draft = draftOf(twoGroups);
      const gram = replaceOnce(draft.gram, 'Mélangez 20 g de @sucre{20 g} et 100 g de @&sucre{100 g}.', 'Mélangez le @sucre.');
      expect(codes(check(twoGroups, draft, { gram }))).toContain('ingredient-mismatch');
    });

    it('does not let a "+" line reuse the usage an ordinary line took', () => {
      const shared = [
        '<strong>Ingrédients :</strong>',
        '- 20 g de sucre',
        '- 100 g de sucre + 20 g',
        '- 2 œufs',
        'Saupoudrez le moule avec 20 g de sucre.',
        'Fouettez les œufs avec 100 g de sucre.',
        'Ajoutez le sucre.',
      ].join('\n');
      const draft = draftOf(shared);
      expect(ingredientErrors(check(shared, draft))).toEqual([
        { code: 'ingredient-mismatch', source: '100 g de sucre + 20 g', detail: 'sucre: part 2 of 2, "20 g": no usage or total of usages holds ["20","g"]' },
      ]);
    });
  });

  describe('names the part of a "+" line no usage holds', () => {
    it('names the first part when only the second is placed', () => {
      const html = [
        '<strong>Ingrédients :</strong>',
        '- 40 g de sucre + 2 cuillères à soupe',
        '- 2 œufs',
        'Faites un sirop avec 2 cuillères à soupe de sucre.',
        'Fouettez les œufs avec le sucre.',
      ].join('\n');
      expect(ingredientErrors(check(html, draftOf(html)))).toEqual([
        {
          code: 'ingredient-mismatch',
          source: '40 g de sucre + 2 cuillères à soupe',
          detail: 'sucre: part 1 of 2, "40 g sucre": no usage or total of usages holds ["40","g"]',
        },
      ]);
    });

    it('names a second part that counts another ingredient', () => {
      const html = ['<strong>Ingrédients :</strong>', '- 1 oeuf entier + 1 jaune', '- 100 g de farine', "Battez l'oeuf entier avec la farine.", "Dorez au jaune d'oeuf."].join('\n');
      expect(ingredientErrors(check(html, draftOf(html)))).toEqual([
        { code: 'ingredient-mismatch', source: '1 oeuf entier + 1 jaune', detail: 'oeuf-entier: part 2 of 2, "1 jaune": no usage or total of usages holds ["1",null]' },
      ]);
    });
  });

  it('leaves a "+" quantity naming another ingredient to the reviewer', () => {
    const html = ['<strong>Ingrédients :</strong>', '- 100 g de sucre + 1 pincée de sel', 'Ajoutez 1 pincée de sel puis le sucre.'].join('\n');
    const draft = draftOf(html);
    expect(draft.gram).toContain('Ajoutez 1 pincée de sel puis le @sucre{100 g}.');
    expect(draft.notes.some((n) => n.startsWith('second quantity after "+" not linked'))).toBe(true);
  });
});

describe('checkFaithfulness and a qualifier naming another kind (#54)', () => {
  const recipe = (items: string[], ...steps: string[]) => `<strong>Ingrédients :</strong>\n${items.map((i) => `- ${i}`).join('\n')}\n${steps.join('\n')}\n`;

  it.each([
    ['70 g de sucre glace', '70 g'],
    ['50 g de sucre glace', '50 g'],
  ])('never swaps two lines sharing a head noun, with %s', (iced, amount) => {
    const html = recipe(['70 g de sucre en poudre', iced], 'Tamisez le sucre glace.', 'Ajoutez le sucre semoule petit à petit.');
    const draft = draftOf(html);

    expect(draft.gram).toContain(`Tamisez le @sucre glace{${amount}}.`);
    // "sucre" is a phrase of both lines: the shortened mention stays text.
    expect(draft.gram).toContain('Ajoutez le sucre semoule petit à petit.');
    expect(draft.gram).not.toContain('@sucre en poudre:sucre');
    expect(codes(check(html, draft))).toEqual([]);
  });

  it('leaves a mention whose qualifier names another kind unlinked', () => {
    const html = recipe(['70 g de sucre en poudre'], 'Tamisez le sucre glace.');
    const draft = draftOf(html);

    expect(draft.gram).toContain('Tamisez le sucre glace.');
    expect(draft.gram).toContain('@sucre en poudre{70 g}');
    expect(codes(check(html, draft))).toEqual([]);
  });

  it('reports a shortened mention linked next to a qualifier naming another kind', () => {
    const html = recipe(['70 g de sucre en poudre'], 'Tamisez le sucre glace.');
    const draft = draftOf(html);
    const gram = replaceOnce(replaceOnce(draft.gram, '@sucre en poudre{70 g}\n\n', ''), 'le sucre glace', 'le @sucre en poudre:sucre{70 g} glace');

    expect(ingredientErrors(check(html, draft, { gram }))).toEqual([
      { code: 'qualifier-contradicts-name', source: 'sucre', detail: 'sucre-en-poudre: shown as "sucre" next to "glace"' },
    ]);
  });

  it.each(['semoule', 'blanc'])('links a mention qualified by another name of the same kind: sucre %s', (word) => {
    const html = recipe(['200 g de farine', '100 g de sucre en poudre'], `Mélangez la farine et le sucre ${word}.`);
    const draft = draftOf(html);

    expect(draft.gram).toContain(`le @sucre en poudre:sucre{100 g} ${word}.`);
    expect(draft.diagnostics).toEqual([]);
    expect(codes(check(html, draft))).toEqual([]);
  });

  it('accepts a shortened mention next to a word naming no other kind', () => {
    const html = recipe(['100 g de chocolat noir'], 'Faites fondre le chocolat fondu.');
    expect(codes(check(html, draftOf(html)))).toEqual([]);
  });
});

describe('checkFaithfulness and a mention left as text stating another quantity (#76)', () => {
  const recipe = (items: string[], ...steps: string[]) => `<strong>Ingrédients :</strong>\n${items.map((i) => `- ${i}`).join('\n')}\n${steps.join('\n')}\n`;

  it('reports a later mention stating more than its list line', () => {
    const html = recipe(['200 g de beurre', '100 g de farine'], 'Faites fondre le beurre avec la farine.', 'Ajoutez 300 g de beurre.');
    const draft = draftOf(html);

    expect(draft.gram).toContain('Ajoutez 300 g de beurre.');
    expect(ingredientErrors(check(html, draft))).toEqual([
      { code: 'mention-contradicts-list', source: 'beurre', detail: 'beurre: method step 2 of 2 says "300 g de", the list says "200 g"' },
    ]);
  });

  it.each([
    ['part of the list quantity', 'Ajoutez 100 g de beurre.'],
    ['the list quantity', 'Ajoutez 200 g de beurre.'],
    ['no quantity', 'Ajoutez le reste du beurre.'],
  ])('accepts a later mention stating %s', (_, step) => {
    const html = recipe(['200 g de beurre', '100 g de farine'], 'Faites fondre le beurre avec la farine.', step);
    expect(codes(check(html, draftOf(html)))).toEqual([]);
  });

  it('accepts a mention one of two list lines of the ingredient accounts for', () => {
    const html =
      '<strong>Pour la pâte :</strong>\n- 50 g de beurre\n- 100 g de farine\nMélangez la farine et le beurre.\n' +
      '<strong>Pour la garniture :</strong>\n- 300 g de beurre\n- 20 g de sucre\nBattez 300 g de beurre avec le sucre.\nAjoutez 300 g de beurre.\n';
    expect(check(html, draftOf(html)).errors.filter((e) => e.code === 'mention-contradicts-list')).toEqual([]);
  });

  it('never compares a mention whose qualifier names another kind with the list line', () => {
    const html = recipe(['70 g de sucre en poudre', '2 œufs'], 'Battez les œufs avec le sucre.', 'Tamisez 100 g de sucre glace.');
    expect(check(html, draftOf(html)).errors.filter((e) => e.code === 'mention-contradicts-list')).toEqual([]);
  });

  it.each([
    ['sucre', ['250 g de farine', 'quelques cuillères à soupe de sucre', '100 g de sucre en poudre'], 'Mélangez la farine et le sucre en poudre.', 'Saupoudrez de 2 cuillères à soupe de sucre.'],
    ['sucre en poudre', ['250 g de farine', 'quelques cuillères à soupe de sucre', '100 g de sucre en poudre'], 'Mélangez la farine et le sucre en poudre.', 'Saupoudrez de quelques cuillères à soupe de sucre en poudre.'],
    ['lait', ['12 cl de lait tiède', '300 g de farine', 'quelques cuillères à soupe de lait froid'], 'Mélangez le lait tiède et la farine.', 'Badigeonnez avec 2 cuillères à soupe de lait.'],
  ])('compares a mention of %s with every list line holding its head noun, not only the one owning it', (_, items, ...steps) => {
    const html = recipe(items, ...steps);
    const draft = draftOf(html);

    // Another line may account for the spoons: neither a blocking error nor a review item.
    expect(draft.diagnostics).toEqual([]);
    expect(check(html, draft).errors.filter((e) => e.code === 'mention-contradicts-list')).toEqual([]);
  });

  it('compares a mention naming one list line exactly with that line only, not another kind sharing its head noun', () => {
    const html = recipe(['100 g de sucre', '200 g de sucre glace'], 'Battez le beurre avec le sucre.', 'Tamisez le sucre glace.', 'Ajoutez 150 g de sucre.');
    const draft = draftOf(html);

    expect(draft.gram).toContain('Ajoutez 150 g de sucre.');
    // "sucre" is the "100 g de sucre" listed: "sucre glace" states a kind the mention does not.
    expect(check(html, draft).errors.filter((e) => e.code === 'mention-contradicts-list')).toEqual([
      { code: 'mention-contradicts-list', source: 'sucre', detail: 'sucre: method step 3 of 3 says "150 g de", the list says "100 g"' },
    ]);
  });

  it('never reads a longer name holding the ingredient as a mention of it', () => {
    const html = recipe(['50 g de beurre', '100 g de farine'], 'Mélangez la farine et le beurre.', 'Ajoutez 200 g de beurre de cacahuète.');
    expect(check(html, draftOf(html)).errors.filter((e) => e.code === 'mention-contradicts-list')).toEqual([]);
  });
});
