import { describe, expect, it } from 'vitest';

import { checkFaithfulness } from '../../../packages/import-text/src/faithfulness.js';
import type { FaithfulnessReport } from '../../../packages/import-text/src/faithfulness.js';
import type { Draft } from '../../../packages/import-text/src/generate.js';
import type { PostMeta } from '../../../packages/wordpress/src/post-meta.js';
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
const check = (html: string, draft: Draft, gram = draft.gram): FaithfulnessReport =>
  checkFaithfulness({ lines: htmlToLines(html), gramSource: gram, articleMarkdown: draft.article, review: draft.review }, { pack: fr, resolveImage });
const crossGroup = (report: FaithfulnessReport) => report.errors.filter((e) => e.code === 'ingredient-cross-group');

const list = (heading: string, items: string[]) => `<p><strong>${heading}</strong></p><ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>`;
const steps = (...lines: string[]) => lines.map((l) => `<p>${l}</p>`).join('');
const dough = (items = ['200 g de farine', '100 g de beurre']) => list('Pour la pâte :', items);
const topping = (items = ['50 g de farine', '30 g de sucre']) => list('Pour le crumble :', items);

/** `body`, the Gram after the frontmatter, written under the draft's own frontmatter. */
const withBody = (draft: Draft, body: string) => `${draft.gram.slice(0, draft.gram.indexOf('\n## ') + 1)}${body}`;

describe('checkFaithfulness ingredient-cross-group in a method shared by every list', () => {
  // The Gram the generator wrote for these posts before it referenced the earlier groups'
  // ingredients: the last group's quantity sat on any method mention of its name.
  it("reports the last group's quantity placed on a mention of an earlier group's ingredient", () => {
    const html = dough() + topping() + steps('Mélangez la farine et le beurre pour la pâte.', 'Sablez la farine avec le sucre pour le crumble.');
    const gram = withBody(
      draftOf(html),
      '## pâte\n\n@farine{200 g}, @beurre{100 g}\n\n## crumble\n\nMélangez la @farine{50 g} et le beurre pour la pâte.\n\nSablez la farine avec le @sucre{30 g} pour le crumble.\n',
    );

    expect(crossGroup(check(html, draftOf(html), gram))).toEqual([
      { code: 'ingredient-cross-group', source: '50 g de farine', detail: 'farine: method step 1 of 2' },
    ]);
  });

  it('accepts the generated draft of that post, which declares the quantity no mention states', () => {
    const html = dough() + topping() + steps('Mélangez la farine et le beurre pour la pâte.', 'Sablez la farine avec le sucre pour le crumble.');
    const draft = draftOf(html);
    expect(draft.gram).toContain('## crumble\n\n@farine{50 g}\n\nMélangez la farine et le @&beurre{} pour la pâte.');

    expect(crossGroup(check(html, draft))).toEqual([]);
  });

  it('reports an ingredient whose name shares a shorter phrase with an earlier list line', () => {
    const html =
      dough(['200 g de farine', '100 g de beurre mou']) +
      topping(['30 g de beurre fondu', '30 g de sucre']) +
      steps('Mélangez la farine et le beurre pour la pâte.', 'Arrosez le crumble de beurre puis du sucre.');
    const gram = withBody(
      draftOf(html),
      '## pâte\n\n@farine{200 g}, @beurre mou{100 g}\n\n## crumble\n\nMélangez la farine et le @beurre fondu:beurre{30 g} pour la pâte.\n\nArrosez le crumble de beurre puis du @sucre{30 g}.\n',
    );

    expect(crossGroup(check(html, draftOf(html), gram))).toEqual([
      { code: 'ingredient-cross-group', source: '30 g de beurre fondu', detail: 'beurre-fondu: method step 1 of 2' },
    ]);
  });

  it('accepts the generated draft of that post, which leaves the shared phrase as text', () => {
    const html =
      dough(['200 g de farine', '100 g de beurre mou']) +
      topping(['30 g de beurre fondu', '30 g de sucre']) +
      steps('Mélangez la farine et le beurre pour la pâte.', 'Arrosez le crumble de beurre puis du sucre.');
    const draft = draftOf(html);
    expect(draft.gram).toContain('## crumble\n\n@beurre fondu{30 g}\n\nMélangez la @&farine{} et le beurre pour la pâte.');

    expect(crossGroup(check(html, draft))).toEqual([]);
  });

  it('reports a quantity two method mentions both state', () => {
    const html = dough() + topping() + steps('Mélangez 50 g de farine et le beurre pour la pâte.', 'Sablez 50 g de farine avec le sucre pour le crumble.');
    const gram = withBody(
      draftOf(html),
      '## pâte\n\n@farine{200 g}, @beurre{100 g}\n\n## crumble\n\nMélangez 50 g de @farine{50 g} et le beurre pour la pâte.\n\nSablez 50 g de farine avec le @sucre{30 g} pour le crumble.\n',
    );

    expect(crossGroup(check(html, draftOf(html), gram))).toEqual([
      { code: 'ingredient-cross-group', source: '50 g de farine', detail: 'farine: method step 1 of 2' },
    ]);
  });

  it('accepts the generated draft of a post whose two mentions state the quantity', () => {
    const html = dough() + topping() + steps('Mélangez 50 g de farine et le beurre pour la pâte.', 'Sablez 50 g de farine avec le sucre pour le crumble.');
    const draft = draftOf(html);
    expect(draft.gram).toContain('## crumble\n\n@farine{50 g}\n\nMélangez 50 g de @&farine{} et le @&beurre{} pour la pâte.');

    expect(crossGroup(check(html, draft))).toEqual([]);
  });

  it('reports a quantity placed on a mention other than the only one stating it', () => {
    const html = dough() + topping() + steps('Mélangez la farine et le beurre pour la pâte.', 'Sablez 50 g de farine avec le sucre pour le crumble.');
    const gram = withBody(
      draftOf(html),
      '## pâte\n\n@farine{200 g}, @beurre{100 g}\n\n## crumble\n\nMélangez la @farine{50 g} et le beurre pour la pâte.\n\nSablez 50 g de farine avec le @sucre{30 g} pour le crumble.\n',
    );

    expect(crossGroup(check(html, draftOf(html), gram))).toEqual([
      { code: 'ingredient-cross-group', source: '50 g de farine', detail: 'farine: method step 1 of 2' },
    ]);
  });

  it('accepts the generated draft of that post, which places the quantity on the mention stating it', () => {
    const html = dough() + topping() + steps('Mélangez la farine et le beurre pour la pâte.', 'Sablez 50 g de farine avec le sucre pour le crumble.');
    const draft = draftOf(html);
    expect(draft.gram).toContain('Mélangez la @&farine{} et le @&beurre{} pour la pâte.\n\nSablez 50 g de @farine{50 g} avec');

    expect(crossGroup(check(html, draft))).toEqual([]);
  });

  it('accepts the quantity on the only method mention stating it', () => {
    const html = dough() + topping() + steps('Sablez 50 g de farine avec le sucre pour le crumble.', 'Mélangez la farine et le beurre pour la pâte.');
    const draft = draftOf(html);
    expect(draft.gram).toContain('Sablez 50 g de @farine{50 g} avec');

    expect(crossGroup(check(html, draft))).toEqual([]);
  });

  it('accepts an ingredient only the last group lists', () => {
    const html = dough() + topping(['30 g de sucre']) + steps('Mélangez la farine et le beurre pour la pâte.', 'Sablez la pâte avec le sucre.');
    const draft = draftOf(html);
    expect(draft.gram).toContain('@sucre{30 g}');

    expect(crossGroup(check(html, draft))).toEqual([]);
  });

  it('accepts a shared name when each list is followed by its own steps', () => {
    const html =
      dough() + steps('Mélangez la farine et le beurre pour la pâte.') + topping() + steps('Sablez la farine avec le sucre pour le crumble.');
    const draft = draftOf(html);
    expect(draft.gram).toContain('Sablez la @farine{50 g}');

    expect(crossGroup(check(html, draft))).toEqual([]);
  });

  it('reads a bare reference in the shared method as neither a cross-group usage nor an added ingredient', () => {
    const html = dough() + topping() + steps('Sablez 50 g de farine avec le sucre pour le crumble.', 'Mélangez la farine et le beurre pour la pâte.');
    const draft = draftOf(html);
    expect(draft.gram).toContain('Mélangez la @&farine{} et');

    const report = check(html, draft);
    expect(report.toolchain.parsed).toBe(true);
    expect(crossGroup(report)).toEqual([]);
    expect(report.errors.filter((e) => e.code === 'ingredient-added')).toEqual([]);
  });
});
