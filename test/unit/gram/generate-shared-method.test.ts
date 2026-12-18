import { describe, expect, it } from 'vitest';

import { ingredientToken, stepsOf } from '../../../packages/core/src/compiled.js';
import { checkFaithfulness } from '../../../packages/import-text/src/faithfulness.js';
import type { FaithfulnessReport } from '../../../packages/import-text/src/faithfulness.js';
import { SHARED_METHOD_AMBIGUOUS, SHARED_METHOD_DECLARATION, SHARED_METHOD_GROUPS } from '../../../packages/import-text/src/generate.js';
import type { Draft } from '../../../packages/import-text/src/generate.js';
import type { PostMeta } from '../../../packages/wordpress/src/post-meta.js';
import type { Compiled } from '../../../packages/core/src/toolchain.js';
import { runToolchain } from '../../../packages/core/src/toolchain.js';
import { fr } from '../../../packages/import-core/src/language/fr/index.js';
import { siteConventions } from '../../../packages/wordpress/src/site/conventions.js';
import { htmlToLines } from '../../../packages/import-html/src/lines.js';
import { wordpressDraft } from '../../../packages/wordpress/src/post-meta.js';

const meta: PostMeta = {
  id: 4127,
  title: 'Essai de méthode partagée',
  slug: 'essai-methode-partagee',
  link: 'https://example.test/essai-methode-partagee/',
  postDate: '2021-03-14 09:26:53',
  postDateGmt: '2021-03-14 08:26:53',
  modifiedDate: '2021-03-14 09:26:53',
  modifiedDateGmt: '2021-03-14 08:26:53',
  categories: [],
  tags: [],
  featuredImage: null,
};

const conventions = siteConventions(fr);
const resolveImage = () => null;
const draftOf = (html: string): Draft => wordpressDraft(htmlToLines(html), meta, { conventions, resolveImage });
const check = (html: string, draft: Draft): FaithfulnessReport =>
  checkFaithfulness({ lines: htmlToLines(html), gramSource: draft.gram, articleMarkdown: draft.article, review: draft.review }, { pack: fr, resolveImage });
/** The Gram after its frontmatter. */
const bodyOf = (draft: Draft) => draft.gram.slice(draft.gram.indexOf('\n## ') + 1);

const list = (heading: string, items: string[]) => `<p><strong>${heading}</strong></p><ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>`;
const steps = (...lines: string[]) => lines.map((l) => `<p>${l}</p>`).join('');
const dough = (items = ['200 g de farine', '100 g de beurre']) => list('Pour la pâte :', items);
const topping = (items = ['50 g de farine', '30 g de sucre']) => list('Pour le crumble :', items);

/** Compiles the draft, which must hold no Gram warning. */
const compiledOf = (draft: Draft): Compiled => {
  const tc = runToolchain(draft.gram);
  expect(tc.parseError).toBeNull();
  expect(tc.warnings).toEqual([]);
  expect(tc.formatted).toBe(true);
  return tc.compiled as Compiled;
};
/** Every ingredient usage of the steps, in reading order. */
const usagesOf = (compiled: Compiled) =>
  compiled.sections.flatMap((s) =>
    stepsOf(s).flatMap((step) =>
      step.content.flatMap((t) => {
        const u = ingredientToken(t, s);
        return u ? [{ id: u.id, qty: u.qty ?? null, unit: u.unit, reference: u.reference }] : [];
      }),
    ),
  );
/** The shopping totals: what Gram's shopping list adds up, every section's ingredients by id. */
const shopping = (compiled: Compiled) => {
  const totals = new Map<string, { qty: number; unit: string }>();
  for (const usage of compiled.sections.flatMap((s) => s.ingredients)) {
    const { id, qty, unit } = usage as { id: string; qty?: unknown; unit?: string };
    const known = totals.get(id);
    expect(typeof qty).toBe('number');
    expect(known === undefined || known.unit === unit).toBe(true);
    totals.set(id, { qty: (known?.qty ?? 0) + (qty as number), unit: unit ?? '' });
  }
  return Object.fromEntries([...totals].map(([id, { qty, unit }]) => [id, `${qty} ${unit}`]));
};
const groupsReading = {
  source: 'Pour la pâte : / Pour le crumble :',
  as: SHARED_METHOD_GROUPS,
  reason: 'every ingredient list comes first and one method serves them all',
};
const ambiguousOf = (draft: Draft) => draft.review.interpretations.filter((i) => i.as === SHARED_METHOD_AMBIGUOUS);

describe('generateDraft for a method every list shares', () => {
  it('keeps each group a section and references the ingredients one group declares in the method', () => {
    const html = dough() + topping() + steps('Mélangez la farine et le beurre.', 'Ajoutez la farine et le sucre.');
    const draft = draftOf(html);

    // Both groups declare the flour before the method, whose mentions say neither quantity.
    expect(bodyOf(draft)).toBe(
      [
        '## pâte',
        '@farine{200 g}, @beurre{100 g}',
        '## crumble',
        '@farine{50 g}',
        'Mélangez la farine et le @&beurre{}.',
        'Ajoutez la farine et le @sucre{30 g}.\n',
      ].join('\n\n'),
    );
    const compiled = compiledOf(draft);
    expect(Object.keys(compiled.registry.ingredients).sort()).toEqual(['beurre', 'farine', 'sucre']);
    expect(usagesOf(compiled)).toEqual([
      { id: 'farine', qty: 200, unit: 'g', reference: false },
      { id: 'beurre', qty: 100, unit: 'g', reference: false },
      { id: 'farine', qty: 50, unit: 'g', reference: false },
      { id: 'beurre', qty: null, unit: null, reference: true },
      { id: 'sucre', qty: 30, unit: 'g', reference: false },
    ]);
    expect(shopping(compiled)).toEqual({ farine: '250 g', beurre: '100 g', sucre: '30 g' });
    expect(draft.review.interpretations).toContainEqual(groupsReading);
    expect(ambiguousOf(draft)).toEqual([
      {
        source: '200 g de farine',
        as: SHARED_METHOD_AMBIGUOUS,
        reason: 'mentions left as text: several groups declare it and the method does not say which',
      },
      {
        source: '50 g de farine',
        as: SHARED_METHOD_AMBIGUOUS,
        reason:
          'quantity declared at the start of its section: another group lists it and no single method mention states it; mentions left as text: several groups declare it and the method does not say which',
      },
    ]);
    expect(check(html, draft).errors).toEqual([]);
  });

  it('links an ambiguous quantity on the only method mention stating it', () => {
    const html = dough() + topping() + steps('Mélangez la farine et le beurre.', 'Ajoutez 50 g de farine et le sucre.');
    const draft = draftOf(html);

    expect(bodyOf(draft)).toBe(
      [
        '## pâte',
        '@farine{200 g}, @beurre{100 g}',
        '## crumble',
        'Mélangez la @&farine{} et le @&beurre{}.',
        'Ajoutez 50 g de @farine{50 g} et le @sucre{30 g}.\n',
      ].join('\n\n'),
    );
    expect(shopping(compiledOf(draft))).toEqual({ farine: '250 g', beurre: '100 g', sucre: '30 g' });
    expect(ambiguousOf(draft)).toEqual([]);
    expect(check(html, draft).errors).toEqual([]);
  });

  it('declares an ambiguous quantity two method mentions both state', () => {
    const html = dough() + topping() + steps('Mélangez 50 g de farine et le beurre.', 'Sablez 50 g de farine avec le sucre.');
    const draft = draftOf(html);

    expect(bodyOf(draft)).toContain('## crumble\n\n@farine{50 g}\n\nMélangez 50 g de @&farine{} et le @&beurre{}.');
    expect(ambiguousOf(draft).map((i) => i.source)).toEqual(['50 g de farine']);
    // Both mentions state the last group's quantity: none names the first group's flour.
    expect(check(html, draft).errors).toEqual([
      { code: 'group-without-steps', source: 'Pour la pâte :', detail: 'no later step references: 200 g de farine' },
    ]);
  });

  it('still reports a group ingredient the method never mentions', () => {
    const html =
      dough(['200 g de farine', '100 g de beurre', '1 cuillère à café de cannelle']) + topping() + steps('Mélangez la farine et le beurre.', 'Ajoutez la farine et le sucre.');
    const draft = draftOf(html);

    expect(bodyOf(draft)).toContain('@farine{200 g}, @beurre{100 g}, @cannelle{1 cuillère à café}');
    expect(bodyOf(draft)).not.toContain('@&cannelle');
    expect(ambiguousOf(draft).map((i) => i.source)).toEqual(['200 g de farine', '50 g de farine']);
    expect(check(html, draft).errors.filter((e) => e.code === 'group-without-steps')).toEqual([
      { code: 'group-without-steps', source: 'Pour la pâte :', detail: 'no later step references: 1 cuillère à café de cannelle' },
    ]);
  });

  it('leaves a mention two groups name with different ingredients as text, and records both', () => {
    const html =
      dough(['200 g de farine', '100 g de beurre mou']) +
      topping(['30 g de beurre fondu', '30 g de sucre']) +
      steps('Mélangez la farine et le beurre.', 'Arrosez de beurre puis du sucre.');
    const draft = draftOf(html);

    expect(bodyOf(draft)).toBe(
      [
        '## pâte',
        '@farine{200 g}, @beurre mou{100 g}',
        '## crumble',
        '@beurre fondu{30 g}',
        'Mélangez la @&farine{} et le beurre.',
        'Arrosez de beurre puis du @sucre{30 g}.\n',
      ].join('\n\n'),
    );
    const compiled = compiledOf(draft);
    expect(shopping(compiled)).toEqual({ farine: '200 g', 'beurre-mou': '100 g', 'beurre-fondu': '30 g', sucre: '30 g' });
    expect(ambiguousOf(draft)).toEqual([
      {
        source: '100 g de beurre mou',
        as: SHARED_METHOD_AMBIGUOUS,
        reason: 'mentions left as text: the method does not say which group they name',
      },
      {
        source: '30 g de beurre fondu',
        as: SHARED_METHOD_AMBIGUOUS,
        reason:
          'quantity declared at the start of its section: another group lists it and no single method mention states it; mentions left as text: the method does not say which group they name',
      },
    ]);
    expect(check(html, draft).errors).toEqual([]);
  });

  it('writes every reference after its definition when the last group is prepared first', () => {
    const html = dough() + topping() + steps('Sablez la farine avec le sucre pour le crumble.', 'Mélangez la farine et le beurre pour la pâte.');
    const draft = draftOf(html);

    expect(bodyOf(draft)).toBe(
      [
        '## pâte',
        '@farine{200 g}, @beurre{100 g}',
        '## crumble',
        '@farine{50 g}',
        'Sablez la farine avec le @sucre{30 g} pour le crumble.',
        'Mélangez la farine et le @&beurre{} pour la pâte.\n',
      ].join('\n\n'),
    );
    expect(draft.gram.indexOf('@beurre{')).toBeGreaterThan(-1);
    expect(draft.gram.indexOf('@&beurre{')).toBeGreaterThan(draft.gram.indexOf('@beurre{'));
    compiledOf(draft);
    expect(check(html, draft).errors).toEqual([]);
  });

  it('leaves as text a mention naming only a part of a declared ingredient, and records it', () => {
    const html = dough(['200 g de farine', '2 oeufs']) + topping(['30 g de sucre']) + steps('Mélangez la farine et les oeufs.', "Saupoudrez de sucre et dorez au jaune d'oeuf.");
    const draft = draftOf(html);

    expect(bodyOf(draft)).toContain('Mélangez la @&farine{} et les @&oeufs{}.');
    expect(bodyOf(draft)).toContain("dorez au jaune d'oeuf.");
    compiledOf(draft);
    expect(ambiguousOf(draft)).toEqual([
      { source: '2 oeufs', as: SHARED_METHOD_AMBIGUOUS, reason: 'a mention naming only a part of it left as text' },
    ]);
    expect(check(html, draft).errors).toEqual([]);
  });

  it('references a mention of a part the declared ingredient itself names', () => {
    const html = dough(['200 g de farine', "1 jaune d'oeuf"]) + topping(['30 g de sucre']) + steps('Mélangez la farine.', "Saupoudrez de sucre et dorez au jaune d'oeuf.");
    const draft = draftOf(html);

    expect(bodyOf(draft)).toContain("dorez au @&jaune d'oeuf{}.");
    compiledOf(draft);
    expect(ambiguousOf(draft)).toEqual([]);
  });

  describe('when two earlier groups declare the same ingredient with different quantities', () => {
    const filling = (items = ['50 g de beurre', '2 pommes']) => list('Pour la garniture :', items);
    const lastGroup = list('Pour le crumble :', ['30 g de sucre']);

    const severalGroups = 'mentions left as text: several groups declare it and the method does not say which';
    const ambiguousLine = (source: string) => ({ source, as: SHARED_METHOD_AMBIGUOUS, reason: severalGroups });

    it('leaves two unqualified mentions as text and records each declaration, reading order being no evidence', () => {
      const html = dough() + filling() + lastGroup + steps('Mélangez la farine et le beurre.', 'Faites fondre le beurre avec les pommes.', 'Ajoutez le sucre.');
      const draft = draftOf(html);

      expect(bodyOf(draft)).toBe(
        [
          '## pâte',
          '@farine{200 g}, @beurre{100 g}',
          '## garniture',
          '@beurre{50 g}, @pommes{2}',
          '## crumble',
          'Mélangez la @&farine{} et le beurre.',
          'Faites fondre le beurre avec les @&pommes{}.',
          'Ajoutez le @sucre{30 g}.\n',
        ].join('\n\n'),
      );
      const compiled = compiledOf(draft);
      expect(shopping(compiled)).toEqual({ farine: '200 g', beurre: '150 g', pommes: '2 ', sucre: '30 g' });
      expect(ambiguousOf(draft)).toEqual([ambiguousLine('100 g de beurre'), ambiguousLine('50 g de beurre')]);
      expect(check(html, draft).errors).toEqual([]);
    });

    it('leaves a single unqualified mention as text and records both declarations', () => {
      const html = dough() + filling() + lastGroup + steps('Mélangez la farine, le beurre et les pommes.', 'Ajoutez le sucre.');
      const draft = draftOf(html);

      expect(bodyOf(draft)).toContain('Mélangez la @&farine{}, le beurre et les @&pommes{}.');
      expect(bodyOf(draft)).not.toContain('@&beurre');
      expect(shopping(compiledOf(draft))).toEqual({ farine: '200 g', beurre: '150 g', pommes: '2 ', sucre: '30 g' });
      expect(ambiguousOf(draft)).toEqual([ambiguousLine('100 g de beurre'), ambiguousLine('50 g de beurre')]);
      expect(check(html, draft).errors).toEqual([]);
    });

    it('references the mentions whose text states the quantity of exactly one declaration', () => {
      const html =
        dough() + filling() + lastGroup + steps('Faites fondre les 50 g de beurre avec les pommes.', 'Mélangez la farine et les 100 g de beurre.', 'Ajoutez le sucre.');
      const draft = draftOf(html);

      expect(bodyOf(draft)).toContain('Faites fondre les 50 g de @&beurre{} avec les @&pommes{}.');
      expect(bodyOf(draft)).toContain('Mélangez la @&farine{} et les 100 g de @&beurre{}.');
      expect(shopping(compiledOf(draft))).toEqual({ farine: '200 g', beurre: '150 g', pommes: '2 ', sucre: '30 g' });
      expect(ambiguousOf(draft)).toEqual([]);
      expect(check(html, draft).errors).toEqual([]);
    });

    it('never attributes a mention to a declaration without a quantity', () => {
      const html = dough(['200 g de farine', 'beurre']) + filling() + lastGroup + steps('Mélangez la farine et le beurre.', 'Faites fondre les 50 g de beurre avec les pommes.', 'Ajoutez le sucre.');
      const draft = draftOf(html);

      expect(bodyOf(draft)).toContain('Mélangez la @&farine{} et le beurre.');
      expect(bodyOf(draft)).toContain('Faites fondre les 50 g de @&beurre{} avec les @&pommes{}.');
      compiledOf(draft);
      expect(ambiguousOf(draft)).toEqual([ambiguousLine('beurre'), ambiguousLine('50 g de beurre')]);
      expect(check(html, draft).errors).toEqual([]);
    });

    it('leaves as text a stated quantity two declarations share', () => {
      const html =
        dough(['200 g de farine', '50 g de beurre']) + filling() + lastGroup + steps('Mélangez la farine et les 50 g de beurre.', 'Ajoutez les pommes et le sucre.');
      const draft = draftOf(html);

      expect(bodyOf(draft)).toContain('Mélangez la @&farine{} et les 50 g de beurre.');
      expect(bodyOf(draft)).not.toContain('@&beurre');
      expect(shopping(compiledOf(draft))).toEqual({ farine: '200 g', beurre: '100 g', pommes: '2 ', sucre: '30 g' });
      expect(ambiguousOf(draft)).toEqual([ambiguousLine('50 g de beurre'), ambiguousLine('50 g de beurre')]);
      expect(check(html, draft).errors).toEqual([]);
    });
  });

  describe('when an earlier group and the shared group hold the same list line', () => {
    it("still reports the earlier group the method never names, whatever the shared group's ambiguity", () => {
      const html = dough(['200 g de farine', '30 g de beurre']) + topping(['30 g de beurre', '30 g de sucre']) + steps('Mélangez la farine.', 'Ajoutez le sucre.');
      const draft = draftOf(html);

      expect(ambiguousOf(draft)).toEqual([
        {
          source: '30 g de beurre',
          as: SHARED_METHOD_AMBIGUOUS,
          reason: 'quantity declared at the start of its section: another group lists it and no single method mention states it',
        },
      ]);
      expect(check(html, draft).errors.filter((e) => e.code === 'group-without-steps')).toEqual([
        { code: 'group-without-steps', source: 'Pour la pâte :', detail: 'no later step references: 30 g de beurre' },
      ]);
    });
  });

  it('records a list line two earlier groups hold once per group', () => {
    const html =
      dough(['200 g de farine', '100 g de beurre mou']) +
      list('Pour la garniture :', ['100 g de beurre mou']) +
      topping(['30 g de beurre fondu', '30 g de sucre']) +
      steps('Mélangez la farine et le beurre.', 'Arrosez de beurre puis du sucre.');
    const draft = draftOf(html);

    expect(bodyOf(draft)).toContain('Mélangez la @&farine{} et le beurre.');
    expect(ambiguousOf(draft).map((i) => i.source)).toEqual(['100 g de beurre mou', '100 g de beurre mou', '30 g de beurre fondu']);
    expect(check(html, draft).errors).toEqual([]);
  });

  it("declares an earlier group's quantities as referenced by the shared method", () => {
    const html = dough() + topping() + steps('Mélangez la farine et le beurre.', 'Ajoutez la farine et le sucre.');
    const draft = draftOf(html);

    expect(draft.review.additions).toContainEqual({ text: 'farine, beurre', reason: SHARED_METHOD_DECLARATION });
    expect(draft.review.additions.filter((a) => a.reason.includes('no instruction names'))).toEqual([
      { text: 'farine', reason: 'leading step declaring list ingredients no instruction names' },
    ]);
  });
});

describe('generateDraft outside a shared method', () => {
  it('keeps the declaration reason of an ingredient no instruction names', () => {
    const html = list('Ingrédients :', ['200 g de farine', '1 pincée de cannelle']) + steps('Mélangez la farine.');

    expect(draftOf(html).review.additions).toContainEqual({ text: 'cannelle', reason: 'leading step declaring list ingredients no instruction names' });
    expect(draftOf(html).review.additions.some((a) => a.reason === SHARED_METHOD_DECLARATION)).toBe(false);
  });

  const frontmatter = [
    '---',
    "title: 'Essai de méthode partagée'",
    "slug: 'essai-methode-partagee'",
    'date: 2021-03-14',
    "published: '2021-03-14T08:26:53Z'",
    'lastUpdated: 2021-03-14',
    "updated: '2021-03-14T08:26:53Z'",
    'language: fr',
    "source: ['https://example.test/essai-methode-partagee/']",
    '---\n',
  ].join('\n');

  it('writes the same Gram as before for lists each followed by their steps', () => {
    const html = dough() + steps('Mélangez la farine et le beurre pour la pâte.') + topping() + steps('Sablez la farine avec le sucre pour le crumble.');
    const draft = draftOf(html);

    expect(draft.gram).toBe(
      `${frontmatter}\n## pâte\n\nMélangez la @farine{200 g} et le @beurre{100 g} pour la pâte.\n\n## crumble\n\nSablez la @farine{50 g} avec le @sucre{30 g} pour le crumble.\n`,
    );
    expect(draft.review.interpretations.some((i) => i.as === SHARED_METHOD_GROUPS)).toBe(false);
  });

  it('writes the same Gram as before for a single list', () => {
    const html = list('Ingrédients :', ['200 g de farine', '100 g de beurre', '30 g de sucre']) + steps('Mélangez la farine et le beurre.', 'Ajoutez le sucre.');

    expect(draftOf(html).gram).toBe(`${frontmatter}\nMélangez la @farine{200 g} et le @beurre{100 g}.\n\nAjoutez le @sucre{30 g}.\n`);
  });
});
