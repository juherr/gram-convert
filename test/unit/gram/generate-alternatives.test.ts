import { describe, expect, it } from 'vitest';

import { ingredientToken, stepsOf } from '../../../packages/core/src/compiled.js';
import { checkFaithfulness } from '../../../packages/import-text/src/faithfulness.js';
import type { FaithfulnessReport } from '../../../packages/import-text/src/faithfulness.js';
import { SHARED_METHOD_AMBIGUOUS } from '../../../packages/import-text/src/generate.js';
import type { Draft } from '../../../packages/import-text/src/generate.js';
import type { PostMeta } from '../../../packages/wordpress/src/post-meta.js';
import type { Compiled } from '../../../packages/core/src/toolchain.js';
import { runToolchain } from '../../../packages/core/src/toolchain.js';
import { fr } from '../../../packages/import-core/src/language/fr/index.js';
import { siteConventions } from '../../../packages/wordpress/src/site/conventions.js';
import { htmlToLines } from '../../../packages/import-html/src/lines.js';
import { wordpressDraft } from '../../../packages/wordpress/src/post-meta.js';

// A list line naming two alternatives ("A ou B") is one ingredient (#52); a step may name
// either alternative, and that mention uses the one ingredient (#57).

const meta: PostMeta = {
  id: 5731,
  title: 'Essai de variantes',
  slug: 'essai-variantes',
  link: 'https://example.test/essai-variantes/',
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
const bodyOf = (draft: Draft) => draft.gram.slice(draft.gram.indexOf('\n---\n') + 5).trim();

const list = (heading: string, items: string[]) => `<p><strong>${heading}</strong></p><ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>`;
const steps = (...lines: string[]) => lines.map((l) => `<p>${l}</p>`).join('');
const ingredients = (items = ['200 g de beurre ou margarine', '100 g de sucre']) => list('Ingrédients :', items);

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
const ambiguousOf = (draft: Draft) => draft.review.interpretations.filter((i) => i.as === SHARED_METHOD_AMBIGUOUS);

const ALT = 'beurre-ou-margarine';

describe('generateDraft for a list line offering two alternatives', () => {
  it('links a step naming the first alternative', () => {
    const html = ingredients() + steps('Faites fondre le beurre.', 'Ajoutez le sucre.');
    const draft = draftOf(html);

    expect(bodyOf(draft)).toBe(['Faites fondre le @beurre ou margarine:beurre{200 g}.', 'Ajoutez le @sucre{100 g}.'].join('\n\n'));
    const compiled = compiledOf(draft);
    expect(usagesOf(compiled)).toEqual([
      { id: ALT, qty: 200, unit: 'g', reference: false },
      { id: 'sucre', qty: 100, unit: 'g', reference: false },
    ]);
    expect(shopping(compiled)).toEqual({ [ALT]: '200 g', sucre: '100 g' });
    expect(check(html, draft).errors).toEqual([]);
  });

  it('links a step naming only the second alternative, without a declaration line', () => {
    const html = ingredients() + steps('Faites fondre la margarine.', 'Ajoutez le sucre.');
    const draft = draftOf(html);

    expect(bodyOf(draft)).toBe(['Faites fondre la @beurre ou margarine:margarine{200 g}.', 'Ajoutez le @sucre{100 g}.'].join('\n\n'));
    const compiled = compiledOf(draft);
    expect(usagesOf(compiled)).toEqual([
      { id: ALT, qty: 200, unit: 'g', reference: false },
      { id: 'sucre', qty: 100, unit: 'g', reference: false },
    ]);
    expect(shopping(compiled)).toEqual({ [ALT]: '200 g', sucre: '100 g' });
    const report = check(html, draft);
    expect(report.errors).toEqual([]);
    expect(report.ingredients.matched).toBe(report.ingredients.source);
  });

  it('places the quantity once, on the first alternative named, and refers to it on the other', () => {
    const html = ingredients() + steps('Faites fondre la margarine.', 'Ajoutez le sucre puis le beurre.');
    const draft = draftOf(html);

    expect(bodyOf(draft)).toBe(
      ['Faites fondre la @beurre ou margarine:margarine{200 g}.', 'Ajoutez le @sucre{100 g} puis le @&beurre ou margarine:beurre{}.'].join('\n\n'),
    );
    const compiled = compiledOf(draft);
    expect(usagesOf(compiled)).toEqual([
      { id: ALT, qty: 200, unit: 'g', reference: false },
      { id: 'sucre', qty: 100, unit: 'g', reference: false },
      { id: ALT, qty: null, unit: null, reference: true },
    ]);
    expect(shopping(compiled)).toEqual({ [ALT]: '200 g', sucre: '100 g' });
    expect(check(html, draft).errors).toEqual([]);
  });

  it('writes no alias holding the alternative word when a step names both alternatives', () => {
    const html = ingredients() + steps('Faites fondre le beurre ou la margarine.', 'Ajoutez le sucre.');
    const draft = draftOf(html);

    expect(bodyOf(draft)).toBe(
      ['Faites fondre le @beurre ou margarine:beurre{200 g} ou la @&beurre ou margarine:margarine{}.', 'Ajoutez le @sucre{100 g}.'].join('\n\n'),
    );
    const compiled = compiledOf(draft);
    expect(shopping(compiled)).toEqual({ [ALT]: '200 g', sucre: '100 g' });
    expect(check(html, draft).errors).toEqual([]);
  });

  it('keeps the quantity on the mention whose text contradicts none', () => {
    const html = ingredients() + steps('Graissez le moule avec 1 cuillère à soupe de beurre.', 'Faites fondre la margarine.', 'Ajoutez le sucre.');
    const draft = draftOf(html);

    expect(bodyOf(draft)).toContain('Faites fondre la @beurre ou margarine:margarine{200 g}.');
    expect(bodyOf(draft)).toContain('Graissez le moule avec 1 cuillère à soupe de beurre.');
    expect(shopping(compiledOf(draft))).toEqual({ [ALT]: '200 g', sucre: '100 g' });
    expect(check(html, draft).errors.filter((e) => e.code === 'quantity-contradicts-text')).toEqual([]);
    // Whether the greasing spoon comes out of the list's 200 g cannot be told: a non-blocking
    // diagnostic, never a blocking error.
    expect(check(html, draft).errors.filter((e) => e.code === 'mention-contradicts-list')).toEqual([]);
    expect(draft.diagnostics).toEqual([
      { code: 'mention-quantity-uncompared', detail: 'method line 1 of 3: a quantity the list line 1 states in another unit' },
    ]);
  });

  it('never anchors an alternative on a phrase another list line names', () => {
    const html = ingredients(['200 g de beurre ou margarine', '50 g de beurre demi-sel']) + steps('Faites fondre le beurre.', 'Ajoutez la margarine.');
    const draft = draftOf(html);

    // "le beurre" may name either line: it stays text, and neither line is linked on it.
    expect(bodyOf(draft)).toBe(['@beurre demi-sel{50 g}', 'Faites fondre le beurre.', 'Ajoutez la @beurre ou margarine:margarine{200 g}.'].join('\n\n'));
    const compiled = compiledOf(draft);
    expect(shopping(compiled)).toEqual({ [ALT]: '200 g', 'beurre-demi-sel': '50 g' });
    expect(check(html, draft).errors).toEqual([]);
  });

  it('names an elided alternative by its completed phrase and leaves a phrase both share as text', () => {
    const html = ingredients(['1 pâte feuilletée ou brisée', '100 g de sucre']) + steps('Étalez la pâte brisée.', 'Faites cuire la pâte.', 'Ajoutez le sucre.');
    const draft = draftOf(html);

    expect(bodyOf(draft)).toBe(
      ['Étalez la @pâte feuilletée ou brisée:pâte brisée{1}.', 'Faites cuire la pâte.', 'Ajoutez le @sucre{100 g}.'].join('\n\n'),
    );
    expect(shopping(compiledOf(draft))).toEqual({ 'pate-feuilletee-ou-brisee': '1 ', sucre: '100 g' });
    expect(check(html, draft).errors).toEqual([]);
  });

  it('still reports a list line whose alternatives no step names', () => {
    const html = ingredients(['200 g de beurre ou margarine', '100 g de sucre']) + steps('Ajoutez le sucre.');
    const draft = draftOf(html);

    expect(bodyOf(draft)).toBe(['@beurre ou margarine{200 g}', 'Ajoutez le @sucre{100 g}.'].join('\n\n'));
  });
});

describe('generateDraft for a later mention of the other alternative stating its own quantity', () => {
  // A reference carries no quantity, so the check cannot compare it with the text: a mention
  // whose text contradicts the list quantity (`contradictingQuantity`) never becomes one, and
  // stays text as a repeated mention of a single-name ingredient does. The check reports it
  // (`mention-contradicts-list`) without guessing which quantity is right.
  it.each([
    {
      label: 'a larger amount of the second alternative in a later step',
      steps: ['Faites fondre le beurre.', 'Ajoutez le sucre puis 300 g de margarine.'],
      body: ['Faites fondre le @beurre ou margarine:beurre{200 g}.', 'Ajoutez le @sucre{100 g} puis 300 g de margarine.'],
      reported: ['margarine', 'method step 2 of 2 says "300 g de", the list says "200 g"'],
    },
    {
      label: 'a larger amount of the first alternative in a later step',
      steps: ['Faites fondre la margarine.', 'Ajoutez le sucre puis 300 g de beurre.'],
      body: ['Faites fondre la @beurre ou margarine:margarine{200 g}.', 'Ajoutez le @sucre{100 g} puis 300 g de beurre.'],
      reported: ['beurre', 'method step 2 of 2 says "300 g de", the list says "200 g"'],
    },
    {
      label: 'a larger amount in the step of the definition',
      steps: ['Faites fondre le beurre puis 300 g de margarine.', 'Ajoutez le sucre.'],
      body: ['Faites fondre le @beurre ou margarine:beurre{200 g} puis 300 g de margarine.', 'Ajoutez le @sucre{100 g}.'],
      reported: ['margarine', 'method step 1 of 2 says "300 g de", the list says "200 g"'],
    },
    {
      label: 'another unit',
      steps: ['Faites fondre le beurre.', 'Ajoutez le sucre puis 2 cuillères à soupe de margarine.'],
      body: ['Faites fondre le @beurre ou margarine:beurre{200 g}.', 'Ajoutez le @sucre{100 g} puis 2 cuillères à soupe de margarine.'],
      reported: null,
    },
  ])('leaves as text, and reports, a mention whose quantity contradicts the list line: $label', ({ steps: lines, body, reported }) => {
    const html = ingredients() + steps(...lines);
    const draft = draftOf(html);

    expect(bodyOf(draft)).toBe(body.join('\n\n'));
    const compiled = compiledOf(draft);
    expect(usagesOf(compiled).filter((u) => u.reference)).toEqual([]);
    expect(shopping(compiled)).toEqual({ [ALT]: '200 g', sucre: '100 g' });
    if (reported === null) {
      // Another unit cannot be compared: a non-blocking diagnostic.
      expect(check(html, draft).errors).toEqual([]);
      expect(draft.diagnostics.map((d) => d.code)).toEqual(['mention-quantity-uncompared']);
      return;
    }
    const [source, said] = reported;
    expect(check(html, draft).errors).toEqual([{ code: 'mention-contradicts-list', source, detail: `${ALT}: ${said}` }]);
    expect(draft.diagnostics).toEqual([]);
  });

  it('refers to the next mention of that alternative whose text contradicts nothing', () => {
    const html = ingredients() + steps('Faites fondre le beurre.', 'Ajoutez 300 g de margarine.', 'Lissez avec la margarine puis ajoutez le sucre.');
    const draft = draftOf(html);

    expect(bodyOf(draft)).toBe(
      [
        'Faites fondre le @beurre ou margarine:beurre{200 g}.',
        'Ajoutez 300 g de margarine.',
        'Lissez avec la @&beurre ou margarine:margarine{} puis ajoutez le @sucre{100 g}.',
      ].join('\n\n'),
    );
    const compiled = compiledOf(draft);
    expect(shopping(compiled)).toEqual({ [ALT]: '200 g', sucre: '100 g' });
    expect(check(html, draft).errors).toEqual([
      { code: 'mention-contradicts-list', source: 'margarine', detail: `${ALT}: method step 2 of 3 says "300 g de", the list says "200 g"` },
    ]);
  });

  it('refers to a mention stating part of the list quantity', () => {
    const html = ingredients() + steps('Faites fondre le beurre.', 'Ajoutez le sucre puis 100 g de margarine.');
    const draft = draftOf(html);

    // Part of the quantity is no contradiction: half the fat now, the rest later.
    expect(bodyOf(draft)).toBe(
      ['Faites fondre le @beurre ou margarine:beurre{200 g}.', 'Ajoutez le @sucre{100 g} puis 100 g de @&beurre ou margarine:margarine{}.'].join('\n\n'),
    );
    const compiled = compiledOf(draft);
    expect(usagesOf(compiled)).toEqual([
      { id: ALT, qty: 200, unit: 'g', reference: false },
      { id: 'sucre', qty: 100, unit: 'g', reference: false },
      { id: ALT, qty: null, unit: null, reference: true },
    ]);
    expect(shopping(compiled)).toEqual({ [ALT]: '200 g', sucre: '100 g' });
    expect(check(html, draft).errors).toEqual([]);
  });
});

describe('generateDraft for two list lines that both offer alternatives', () => {
  // A phrase both lines may name anchors neither: it stays text, and a line no step names
  // otherwise falls back to its declaration line. No quantity lands on the other line's name.
  it.each([
    {
      label: 'an alternative that is a shorter phrase of the other line',
      items: ['100 g de beurre ou margarine', '50 g de beurre demi-sel ou huile'],
      steps: ['Faites fondre le beurre.', 'Ajoutez le beurre demi-sel.', "Versez l'huile et la margarine."],
      body: [
        'Faites fondre le beurre.',
        'Ajoutez le @beurre demi-sel ou huile:beurre demi-sel{50 g}.',
        "Versez l'@&beurre demi-sel ou huile:huile{} et la @beurre ou margarine:margarine{100 g}.",
      ],
      totals: { [ALT]: '100 g', 'beurre-demi-sel-ou-huile': '50 g' },
    },
    {
      label: 'the shorter phrase as the only mention of a line',
      items: ['100 g de beurre ou margarine', '50 g de beurre demi-sel ou huile'],
      steps: ['Faites fondre le beurre.', "Ajoutez l'huile."],
      body: ['@beurre ou margarine{100 g}', 'Faites fondre le beurre.', "Ajoutez l'@beurre demi-sel ou huile:huile{50 g}."],
      totals: { [ALT]: '100 g', 'beurre-demi-sel-ou-huile': '50 g' },
    },
    {
      label: 'an alternative both lines offer',
      items: ['100 g de beurre ou margarine', "50 g d'huile ou margarine"],
      steps: ['Faites fondre la margarine.', "Ajoutez le beurre puis l'huile."],
      body: ['Faites fondre la margarine.', "Ajoutez le @beurre ou margarine:beurre{100 g} puis l'@huile ou margarine:huile{50 g}."],
      totals: { [ALT]: '100 g', 'huile-ou-margarine': '50 g' },
    },
    {
      label: 'an alternative both lines offer as the only mention of a line',
      items: ['100 g de beurre ou margarine', "50 g d'huile ou margarine"],
      steps: ['Faites fondre la margarine.', "Ajoutez l'huile."],
      body: ['@beurre ou margarine{100 g}', 'Faites fondre la margarine.', "Ajoutez l'@huile ou margarine:huile{50 g}."],
      totals: { [ALT]: '100 g', 'huile-ou-margarine': '50 g' },
    },
    {
      label: 'an alternative both lines offer, after the definitions',
      items: ['100 g de beurre ou margarine', '50 g de margarine ou huile'],
      steps: ['Faites fondre le beurre.', "Ajoutez la margarine puis l'huile."],
      body: ['Faites fondre le @beurre ou margarine:beurre{100 g}.', "Ajoutez la margarine puis l'@margarine ou huile:huile{50 g}."],
      totals: { [ALT]: '100 g', 'margarine-ou-huile': '50 g' },
    },
  ])('links no mention to the wrong line: $label', ({ items, steps: lines, body, totals }) => {
    const html = ingredients(items) + steps(...lines);
    const draft = draftOf(html);

    expect(bodyOf(draft)).toBe(body.join('\n\n'));
    expect(shopping(compiledOf(draft))).toEqual(totals);
    expect(check(html, draft).errors).toEqual([]);
  });
});

describe('generateDraft for alternatives in a method every list shares', () => {
  const dough = (items = ['200 g de farine', '100 g de beurre ou margarine']) => list('Pour la pâte :', items);
  const topping = (items = ['50 g de farine', '30 g de sucre']) => list('Pour le crumble :', items);

  it('refers to a declared alternative the method names by its second name', () => {
    const html = dough() + topping() + steps('Mélangez la farine et la margarine.', 'Ajoutez la farine et le sucre.');
    const draft = draftOf(html);

    expect(bodyOf(draft)).toBe(
      [
        '## pâte',
        '@farine{200 g}, @beurre ou margarine{100 g}',
        '## crumble',
        '@farine{50 g}',
        'Mélangez la farine et la @&beurre ou margarine:margarine{}.',
        'Ajoutez la farine et le @sucre{30 g}.',
      ].join('\n\n'),
    );
    const compiled = compiledOf(draft);
    expect(shopping(compiled)).toEqual({ farine: '250 g', [ALT]: '100 g', sucre: '30 g' });
    expect(check(html, draft).errors).toEqual([]);
  });

  it('leaves as text an alternative another group lists too', () => {
    const html = dough() + topping(['50 g de farine', '30 g de beurre']) + steps('Mélangez la farine et le beurre.', 'Ajoutez la farine.');
    const draft = draftOf(html);

    expect(bodyOf(draft)).toContain('Mélangez la farine et le beurre.');
    const compiled = compiledOf(draft);
    expect(usagesOf(compiled).filter((u) => u.reference)).toEqual([]);
    expect(shopping(compiled)).toEqual({ farine: '250 g', [ALT]: '100 g', beurre: '30 g' });
    expect(ambiguousOf(draft).map((a) => a.source)).toEqual(expect.arrayContaining(['100 g de beurre ou margarine', '30 g de beurre']));
    expect(check(html, draft).errors).toEqual([]);
  });

  it('still reports a group whose alternatives the method never names', () => {
    const html = dough(['100 g de beurre ou margarine']) + topping(['30 g de sucre']) + steps('Ajoutez le sucre.');
    const draft = draftOf(html);

    expect(check(html, draft).errors).toEqual([
      {
        code: 'group-without-steps',
        source: 'Pour la pâte :',
        detail: 'no later step references: 100 g de beurre ou margarine',
      },
    ]);
  });
});
