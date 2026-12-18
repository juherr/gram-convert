import { describe, expect, it } from 'vitest';

import { checkFaithfulness } from '../../../packages/import-text/src/faithfulness.js';
import type { FaithfulnessErrorCode, FaithfulnessReport } from '../../../packages/import-text/src/faithfulness.js';
import { SHARED_METHOD_AMBIGUOUS } from '../../../packages/import-text/src/generate.js';
import type { Draft } from '../../../packages/import-text/src/generate.js';
import type { PostMeta } from '../../../packages/wordpress/src/post-meta.js';
import { fr } from '../../../packages/import-core/src/language/fr/index.js';
import type { ConversionReview } from '../../../packages/import-core/src/review.js';
import { siteConventions } from '../../../packages/wordpress/src/site/conventions.js';
import { htmlToLines } from '../../../packages/import-html/src/lines.js';
import { wordpressDraft } from '../../../packages/wordpress/src/post-meta.js';

const meta: PostMeta = {
  id: 4128,
  title: 'Essai de listes en tête',
  slug: 'essai-listes-en-tete',
  link: 'https://example.test/essai-listes-en-tete/',
  postDate: '2021-03-15 10:12:41',
  postDateGmt: '2021-03-15 09:12:41',
  modifiedDate: '2021-03-15 10:12:41',
  modifiedDateGmt: '2021-03-15 09:12:41',
  categories: [],
  tags: [],
  featuredImage: null,
};

const conventions = siteConventions(fr);
const resolveImage = () => null;
const draftOf = (html: string): Draft => wordpressDraft(htmlToLines(html), meta, { conventions, resolveImage });

/** The codes about list lines, their usages and their groups. */
const GROUP_CODES: ReadonlySet<FaithfulnessErrorCode> = new Set<FaithfulnessErrorCode>([
  'gram-parse-error',
  'gram-warning',
  'ingredient-missing',
  'ingredient-mismatch',
  'ingredient-added',
  'ingredient-cross-group',
  'alias-unrelated',
  'group-split',
  'groups-merged',
  'group-without-steps',
]);

/** Checks `body` written under the draft's own frontmatter, with the draft's review or `review`. */
const check = (html: string, draft: Draft, body?: string, review: ConversionReview = draft.review): FaithfulnessReport => {
  const gram = body === undefined ? draft.gram : `${draft.gram.slice(0, draft.gram.indexOf('\n## ') + 1)}${body}`;
  return checkFaithfulness({ lines: htmlToLines(html), gramSource: gram, articleMarkdown: draft.article, review }, { pack: fr, resolveImage });
};
const groupErrors = (report: FaithfulnessReport) => report.errors.filter((e) => GROUP_CODES.has(e.code));

const list = (heading: string, items: string[]) => `<p><strong>${heading}</strong></p><ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>`;
const steps = (...lines: string[]) => lines.map((l) => `<p>${l}</p>`).join('');
const dough = (items = ['200 g de farine', '100 g de beurre']) => list('Pour la pâte :', items);
const topping = (items = ['50 g de farine', '30 g de sucre']) => list('Pour le crumble :', items);
/** The detail of a `group-without-steps` error naming the list lines no later method step references. */
const unreferenced = (...lines: string[]) => `no later step references: ${lines.join('; ')}`;
const UNREFERENCED_BUTTER = unreferenced('100 g de beurre');

describe('checkFaithfulness group-without-steps in a method shared by every list', () => {
  const html = dough() + topping() + steps('Mélangez la farine et le beurre.', 'Ajoutez la farine et le sucre.');
  const draft = draftOf(html);
  // Both groups declare the flour: the reference naming the first group's states its quantity.
  const referenced = [
    '## pâte',
    '@farine{200 g}, @beurre{100 g}',
    '## crumble',
    '@farine{50 g}',
    'Mélangez les 200 g de @&farine{} et le @&beurre{}.',
    'Ajoutez la @&farine{} et le @sucre{30 g}.',
  ].join('\n\n');

  it('accepts a declared group whose every ingredient is referenced in a later method step', () => {
    expect(groupErrors(check(html, draft, `${referenced}\n`))).toEqual([]);
  });

  it('still reports a declared group with an ingredient the method neither references nor the review records', () => {
    const body = referenced.replace('le @&beurre{}', 'le beurre');
    expect(body).not.toBe(referenced);

    expect(groupErrors(check(html, draft, `${body}\n`))).toEqual([{ code: 'group-without-steps', source: 'Pour la pâte :', detail: UNREFERENCED_BUTTER }]);
  });

  it('accepts an unreferenced ingredient the review records as ambiguous in the shared method', () => {
    const body = referenced.replace('le @&beurre{}', 'le beurre');
    const review = structuredClone(draft.review);
    review.interpretations.push({ source: '100 g de beurre', as: SHARED_METHOD_AMBIGUOUS, reason: 'synthetic' });

    expect(groupErrors(check(html, draft, `${body}\n`, review))).toEqual([]);
  });

  it('still reports it when the review records that line under another reading', () => {
    const body = referenced.replace('le @&beurre{}', 'le beurre');
    const review = structuredClone(draft.review);
    review.interpretations.push({ source: '100 g de beurre', as: 'some other reading', reason: 'synthetic' });

    expect(groupErrors(check(html, draft, `${body}\n`, review))).toEqual([{ code: 'group-without-steps', source: 'Pour la pâte :', detail: UNREFERENCED_BUTTER }]);
  });

  it('still reports it when no method text left as text names that line', () => {
    const body = referenced.replace(' et le @&beurre{}', '');
    expect(body).not.toBe(referenced);
    const review = structuredClone(draft.review);
    review.interpretations.push({ source: '100 g de beurre', as: SHARED_METHOD_AMBIGUOUS, reason: 'synthetic' });

    expect(groupErrors(check(html, draft, `${body}\n`, review))).toEqual([{ code: 'group-without-steps', source: 'Pour la pâte :', detail: UNREFERENCED_BUTTER }]);
  });

  it('still reports it when the review records another line as ambiguous', () => {
    const body = referenced.replace('le @&beurre{}', 'le beurre');
    const review = structuredClone(draft.review);
    review.interpretations.push({ source: '30 g de sucre', as: SHARED_METHOD_AMBIGUOUS, reason: 'synthetic' });

    expect(groupErrors(check(html, draft, `${body}\n`, review))).toEqual([{ code: 'group-without-steps', source: 'Pour la pâte :', detail: UNREFERENCED_BUTTER }]);
  });

  describe('when two earlier groups hold the same list line', () => {
    const html2 = dough(['200 g de farine', '50 g de beurre']) + list('Pour la garniture :', ['50 g de beurre']) + topping(['30 g de sucre']) + steps('Mélangez la farine et le beurre.', 'Ajoutez le sucre.');
    const draft2 = draftOf(html2);
    const body = ['## pâte', '@farine{200 g}, @beurre{50 g}', '## garniture', '@beurre{50 g}', '## crumble', 'Mélangez la @&farine{} et le beurre.', 'Ajoutez le @sucre{30 g}.'].join('\n\n');
    const recorded = (count: number) => {
      const review = structuredClone(draft2.review);
      review.interpretations = review.interpretations.filter((x) => x.as !== SHARED_METHOD_AMBIGUOUS);
      for (let k = 0; k < count; k++) review.interpretations.push({ source: '50 g de beurre', as: SHARED_METHOD_AMBIGUOUS, reason: 'synthetic' });
      return review;
    };

    it('accepts both when the review records the line once per group', () => {
      expect(groupErrors(check(html2, draft2, `${body}\n`, recorded(2)))).toEqual([]);
    });

    it('still reports one group when the review records the line once', () => {
      expect(groupErrors(check(html2, draft2, `${body}\n`, recorded(1)))).toEqual([
        { code: 'group-without-steps', source: 'Pour la garniture :', detail: unreferenced('50 g de beurre') },
      ]);
    });
  });

  describe('when two earlier groups declare the same ingredient with different quantities', () => {
    const html2 = dough() + list('Pour la garniture :', ['50 g de beurre']) + topping(['30 g de sucre']) + steps('Mélangez la farine et le beurre.', 'Ajoutez le beurre et le sucre.');
    const draft2 = draftOf(html2);
    const declared = ['## pâte', '@farine{200 g}, @beurre{100 g}', '## garniture', '@beurre{50 g}', '## crumble'];
    /** The draft's review without the entries recording an ambiguous mention. */
    const unrecorded = structuredClone(draft2.review);
    unrecorded.interpretations = unrecorded.interpretations.filter((x) => x.as !== SHARED_METHOD_AMBIGUOUS);

    const bothGroups = [
      { code: 'group-without-steps', source: 'Pour la pâte :', detail: UNREFERENCED_BUTTER },
      { code: 'group-without-steps', source: 'Pour la garniture :', detail: unreferenced('50 g de beurre') },
    ];

    it('reports both groups when unqualified references cannot say which declaration each names', () => {
      const body = [...declared, 'Mélangez la @&farine{} et le @&beurre{}.', 'Ajoutez le @&beurre{} et le @sucre{30 g}.'].join('\n\n');

      expect(groupErrors(check(html2, draft2, `${body}\n`, unrecorded))).toEqual(bothGroups);
    });

    it('reports both groups when a single unqualified reference may name either declaration', () => {
      const body = [...declared, 'Mélangez la @&farine{} et le @&beurre{}.', 'Ajoutez le beurre et le @sucre{30 g}.'].join('\n\n');

      expect(groupErrors(check(html2, draft2, `${body}\n`, unrecorded))).toEqual(bothGroups);
    });

    it("accepts both groups when each reference's text states one declaration's quantity", () => {
      const body = [...declared, 'Mélangez la @&farine{} et les 50 g de @&beurre{}.', 'Ajoutez les 100 g de @&beurre{} et le @sucre{30 g}.'].join('\n\n');

      expect(groupErrors(check(html2, draft2, `${body}\n`, unrecorded))).toEqual([]);
    });

    it('credits a reference only to the declaration whose quantity its text states', () => {
      const body = [...declared, 'Mélangez la @&farine{} et les 50 g de @&beurre{}.', 'Ajoutez les 50 g de @&beurre{} et le @sucre{30 g}.'].join('\n\n');

      expect(groupErrors(check(html2, draft2, `${body}\n`, unrecorded))).toEqual([{ code: 'group-without-steps', source: 'Pour la pâte :', detail: UNREFERENCED_BUTTER }]);
    });

    it('reports both groups when the stated quantity is the one both declarations hold', () => {
      const html3 = dough(['200 g de farine', '50 g de beurre']) + list('Pour la garniture :', ['50 g de beurre']) + topping(['30 g de sucre']) + steps('Mélangez la farine et le beurre.', 'Ajoutez le beurre et le sucre.');
      const draft3 = draftOf(html3);
      const review = structuredClone(draft3.review);
      review.interpretations = review.interpretations.filter((x) => x.as !== SHARED_METHOD_AMBIGUOUS);
      const body = ['## pâte', '@farine{200 g}, @beurre{50 g}', '## garniture', '@beurre{50 g}', '## crumble', 'Mélangez la @&farine{} et les 50 g de @&beurre{}.', 'Ajoutez les 50 g de @&beurre{} et le @sucre{30 g}.'].join('\n\n');

      expect(groupErrors(check(html3, draft3, `${body}\n`, review))).toEqual([
        { code: 'group-without-steps', source: 'Pour la pâte :', detail: unreferenced('50 g de beurre') },
        { code: 'group-without-steps', source: 'Pour la garniture :', detail: unreferenced('50 g de beurre') },
      ]);
    });
  });

  it('still reports the last group when its declared ingredient is never referenced', () => {
    const html2 = dough() + topping(['50 g de farine', '30 g de sucre', '1 pincée de sel']) + steps('Mélangez la farine et le beurre.', 'Ajoutez la farine.');
    const body = ['## pâte', '@farine{200 g}, @beurre{100 g}', '## crumble', '@farine{50 g}, @sucre{30 g}, @sel{1 pincée}', 'Mélangez les 200 g de @&farine{} et le @&beurre{}.', 'Ajoutez la @&farine{}.'].join('\n\n');

    expect(groupErrors(check(html2, draftOf(html2), `${body}\n`))).toEqual([
      { code: 'group-without-steps', source: 'Pour le crumble :', detail: unreferenced('50 g de farine', '30 g de sucre', '1 pincée de sel') },
    ]);
  });

  it('names only the line neither referenced nor recorded, not the referenced or recorded ones', () => {
    const html2 = dough(['200 g de farine', '100 g de beurre', '1 pincée de sel']) + topping() + steps('Mélangez la farine et le beurre.', 'Ajoutez la farine et le sucre.');
    const draft2 = draftOf(html2);
    const body = [
      '## pâte',
      '@farine{200 g}, @beurre{100 g}, @sel{1 pincée}',
      '## crumble',
      '@farine{50 g}',
      'Mélangez les 200 g de @&farine{} et le beurre.',
      'Ajoutez la @&farine{} et le @sucre{30 g}.',
    ].join('\n\n');
    const review = structuredClone(draft2.review);
    review.interpretations.push({ source: '100 g de beurre', as: SHARED_METHOD_AMBIGUOUS, reason: 'synthetic' });

    expect(groupErrors(check(html2, draft2, `${body}\n`, review))).toEqual([
      { code: 'group-without-steps', source: 'Pour la pâte :', detail: unreferenced('1 pincée de sel') },
    ]);
  });
});

describe('checkFaithfulness group-without-steps outside a shared method', () => {
  it('still reports a declared group whose steps moved to the next section, references or not', () => {
    const html = dough() + steps('Mélangez la farine et le beurre.') + topping(['30 g de sucre']) + steps('Ajoutez le sucre.');
    const body = ['## pâte', '@farine{200 g}, @beurre{100 g}', '## crumble', 'Mélangez la @&farine{} et le @&beurre{}.', 'Ajoutez le @sucre{30 g}.'].join('\n\n');

    expect(groupErrors(check(html, draftOf(html), `${body}\n`))).toEqual([
      { code: 'group-without-steps', source: 'Pour la pâte :', detail: 'no step uses: 200 g de farine; 100 g de beurre' },
    ]);
  });

  it('accepts a final list no instruction follows', () => {
    const html = dough() + steps('Mélangez la farine et le beurre.') + list('Pour le décor :', ['10 g de sucre glace']);
    const draft = draftOf(html);
    expect(draft.gram).toContain('@sucre glace{10 g}');

    expect(groupErrors(check(html, draft))).toEqual([]);
  });

  it('accepts a declaration line followed by a step naming the whole list above', () => {
    const html = dough() + steps('Mélangez tous les ingrédients ci-dessus.') + topping(['30 g de sucre']) + steps('Ajoutez le sucre.');
    const draft = draftOf(html);
    expect(draft.gram).toContain('@farine{200 g}, @beurre{100 g}\n\nMélangez tous les ingrédients ci-dessus.');

    expect(groupErrors(check(html, draft))).toEqual([]);
  });
});
