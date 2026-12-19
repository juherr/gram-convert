import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { checkFaithfulness } from '../../../packages/import-text/src/faithfulness.js';
import { markdownLine, REVIEW_METHOD } from '../../../packages/import-text/src/generate.js';
import type { ImageResolver, LinkResolver } from '../../../packages/import-text/src/generate.js';
import type { PostMeta } from '../../../packages/wordpress/src/post-meta.js';
import { runToolchain } from '../../../packages/core/src/toolchain.js';
import type { Line } from '../../../packages/import-html/src/lines.js';
import { fr } from '../../../packages/import-core/src/language/fr/index.js';
import { siteConventions } from '../../../packages/wordpress/src/site/conventions.js';
import { htmlToLines } from '../../../packages/import-html/src/lines.js';
import { wordpressDraft } from '../../../packages/wordpress/src/post-meta.js';

const fixture = (name: string) => readFileSync(new URL(`../../fixtures/html/${name}`, import.meta.url), 'utf8');

const meta = (overrides: Partial<PostMeta> = {}): PostMeta => ({
  id: 4127,
  title: 'Velouté brumeux de panais',
  slug: 'veloute-brumeux-de-panais',
  link: 'https://example.test/veloute-brumeux-de-panais/',
  postDate: '2020-01-17 18:42:09',
  postDateGmt: '2020-01-17 17:42:09',
  modifiedDate: '2021-03-02 09:05:41',
  modifiedDateGmt: '2021-03-02 08:05:41',
  categories: [
    { slug: 'uncategorized', name: 'Sans rubrique du test' },
    { slug: 'soupes-d-hiver', name: "Soupes d'hiver" },
    { slug: 'news', name: 'News' },
  ],
  tags: [{ slug: 'yuzu', name: 'Yuzu' }],
  featuredImage: { url: 'https://example.test/wp-content/uploads/2020/01/a.jpg', alt: 'Bol de velouté au panais', attachmentId: 4130 },
  ...overrides,
});

const noImage: ImageResolver = () => null;
const conventions = siteConventions(fr);
const draft = (html: string, m: PostMeta = meta(), resolveImage: ImageResolver = noImage, c = conventions) =>
  wordpressDraft(htmlToLines(html), m, { conventions: c, resolveImage });

/** The frontmatter block of a Gram document, as `key -> raw value`. */
const frontmatter = (gram: string): [string, string][] => {
  const block = /^---\n([\s\S]*?)\n---\n/.exec(gram)?.[1] ?? '';
  return block.split('\n').map((l) => {
    const at = l.indexOf(':');
    return [l.slice(0, at), l.slice(at + 1).trim()];
  });
};
const valueOf = (gram: string, key: string) => frontmatter(gram).find(([k]) => k === key)?.[1];

const ingredientNames = (gram: string) => Object.keys(runToolchain(gram).compiled?.registry.ingredients ?? {});

describe('recipe-simple fixture', () => {
  it('holds the typography the end-to-end test relies on', () => {
    const html = fixture('recipe-simple.html');
    expect(html).toContain('\u00a0');
    expect(html).toContain(' ');
    expect(html).toContain('’');
  });
});

describe('generateDraft', () => {
  it('produces a Gram document the official toolchain accepts', () => {
    const result = runToolchain(draft(fixture('recipe-simple.html')).gram);
    expect(result.parseError).toBeNull();
    expect(result.compiled).not.toBeNull();
  });

  it('writes the astro-gram frontmatter keys, the source yield and the pack language', () => {
    const { gram } = draft(fixture('recipe-simple.html'));
    const keys = frontmatter(gram).map(([k]) => k);
    expect(keys).toEqual([
      'title',
      'slug',
      'date',
      'published',
      'lastUpdated',
      'updated',
      'category',
      'tags',
      'language',
      'portions',
      'source',
      'image',
      'image_alt',
    ]);
    expect(valueOf(gram, 'slug')).toBe("'veloute-brumeux-de-panais'");
    expect(valueOf(gram, 'date')).toBe('2020-01-17');
    expect(valueOf(gram, 'published')).toBe("'2020-01-17T17:42:09Z'");
    expect(valueOf(gram, 'lastUpdated')).toBe('2021-03-02');
    expect(valueOf(gram, 'updated')).toBe("'2021-03-02T08:05:41Z'");
    expect(valueOf(gram, 'language')).toBe('fr');
    expect(valueOf(gram, 'portions')).toBe('5');
    expect(valueOf(gram, 'source')).toBe("['https://example.test/veloute-brumeux-de-panais/']");
    expect(valueOf(gram, 'tags')).toBe("['Yuzu']");
    expect(valueOf(gram, 'image_alt')).toBe("'Bol de velouté au panais'");
  });

  it('gives the article the same frontmatter without the yield', () => {
    const { gram, article } = draft(fixture('recipe-simple.html'));
    const gramKeys = frontmatter(gram).filter(([k]) => k !== 'portions' && k !== 'makes');
    expect(frontmatter(article)).toEqual(gramKeys);
    expect(article.slice(/^---\n[\s\S]*?\n---\n/.exec(article)?.[0].length)).toContain('[dans ce billet]');
  });

  it('leaves an article without content empty, frontmatter included', () => {
    const { article } = draft('<strong>Ingrédients :</strong>\n- 3 panais\nRâpez les panais.\n', meta({ featuredImage: null }));
    expect(article).toBe('\n');
  });

  it('takes the language code from the conventions', () => {
    const pack = { ...fr, code: 'fr-CA' };
    const { gram } = draft(fixture('recipe-simple.html'), meta(), noImage, siteConventions(pack));
    expect(valueOf(gram, 'language')).toBe('fr-CA');
  });

  it('leaves the ignored categories out of category', () => {
    const { gram } = draft(fixture('recipe-simple.html'));
    expect(valueOf(gram, 'category')).toBe("'Soupes d''hiver'");
  });

  it('applies an ignoredCategories override in place of the default', () => {
    const c = siteConventions(fr, { ignoredCategories: ['news'] });
    const { gram } = draft(fixture('recipe-simple.html'), meta(), noImage, c);
    // The override replaces the default list: uncategorized is no longer filtered.
    expect(valueOf(gram, 'category')).toBe("'Sans rubrique du test'");
  });

  it('writes no category when every category is ignored', () => {
    const { gram } = draft(fixture('recipe-simple.html'), meta({ categories: [{ slug: 'uncategorized', name: 'U' }] }));
    expect(valueOf(gram, 'category')).toBeUndefined();
  });

  it('writes the resolved featured image, else its URL', () => {
    const resolved = draft(fixture('recipe-simple.html'), meta(), (url) => (url.endsWith('/a.jpg') ? 'images/a-resolved-7.jpg' : null));
    expect(valueOf(resolved.gram, 'image')).toBe("'images/a-resolved-7.jpg'");
    const kept = draft(fixture('recipe-simple.html'));
    expect(valueOf(kept.gram, 'image')).toBe("'https://example.test/wp-content/uploads/2020/01/a.jpg'");
    const none = draft(fixture('recipe-simple.html'), meta({ featuredImage: null }));
    expect(valueOf(none.gram, 'image')).toBeUndefined();
  });

  it('records the neutral review method and the post slug', () => {
    const { review } = draft(fixture('recipe-simple.html'));
    expect(REVIEW_METHOD).toBe('deterministic draft');
    expect(review.method).toBe(REVIEW_METHOD);
    expect(review.slug).toBe('veloute-brumeux-de-panais');
  });

  it('gives each rewrite an English reason, quoting the range word from the source', () => {
    const { review } = draft(fixture('recipe-simple.html'));
    expect(review.rewrites).toStrictEqual([
      { from: '23 à 37 minutes', to: '23-37 minutes', reason: "Gram ranges use '-'; 'à' is mis-read" },
      { from: '170°', to: '170°C', reason: 'Gram temperatures need a unit; Celsius assumed' },
    ]);
  });

  it('quotes the alternative word when it is the one replaced', () => {
    const { review } = draft('<strong>Ingrédients :</strong>\n- 3 panais\nRôtissez les panais 40 ou 55 minutes.\n');
    expect(review.rewrites.map((r) => r.reason)).toEqual(["Gram ranges use '-'; 'ou' is mis-read"]);
    for (const r of review.rewrites) expect(Object.keys(r).sort()).toEqual(['from', 'reason', 'to']);
  });

  it('annotates timers through the language pack', () => {
    const { gram } = draft(fixture('recipe-simple.html'));
    expect(gram).toContain('~{4 minutes}');
    expect(gram).toContain('~_{23-37 minutes}');
  });

  it('moves a step holding a link to the article and the review (RF 4)', () => {
    const html = [
      '<strong>Ingrédients :</strong>',
      '- 3 panais',
      'Faites cuire les panais <a href="https://example.test/veloute-tahini/">comme dans ce billet</a>.',
      'Mixez les panais.',
    ].join('\n');
    const { gram, article, review } = draft(html);
    expect(gram).not.toContain('comme dans ce billet');
    expect(article).toContain('[comme dans ce billet](https://example.test/veloute-tahini/)');
    expect(review.movedToArticle).toEqual([
      { source: 'Faites cuire les panais comme dans ce billet.', reason: 'links or Gram-reserved characters cannot live in Gram text' },
    ]);
  });

  it('moves a closing line holding a link to the article as editorial text after the last step', () => {
    const { gram, article, review } = draft(fixture('recipe-simple.html'));
    expect(gram).not.toContain('variante au tahini');
    expect(article).toContain('[dans ce billet](https://example.test/veloute-tahini/)');
    expect(review.movedToArticle).toContainEqual({
      source: 'Une variante au tahini est décrite dans ce billet.',
      reason: 'editorial text after the last step',
    });
  });

  it('writes a moved link through the link resolver, and the check finds it there', () => {
    const html = fixture('recipe-simple.html');
    const resolveLink: LinkResolver = (href) => (href === 'https://example.test/veloute-tahini/' ? '../articles/veloute-tahini.md' : null);
    const result = wordpressDraft(htmlToLines(html), meta(), { conventions, resolveImage: noImage, resolveLink });
    expect(result.article).toContain('[dans ce billet](../articles/veloute-tahini.md)');
    expect(result.article).not.toContain('(https://example.test/veloute-tahini/)');
    const input = { lines: htmlToLines(html), gramSource: result.gram, articleMarkdown: result.article, review: result.review };
    const codesWith = (options: { resolveLink?: LinkResolver }) =>
      checkFaithfulness(input, { pack: fr, resolveImage: noImage, ...options }).errors.map((e) => e.code);
    expect(codesWith({ resolveLink })).not.toContain('link-missing');
    expect(codesWith({})).toContain('link-missing');
  });

  it('writes a relative link through the link resolver, in the article and from an ingredient line, and the check finds it', () => {
    const html = fixture('recipe-simple.html')
      .replace('https://example.test/veloute-tahini/', '/veloute-tahini/')
      .replace('- 1 yuzu', '- 1 <a href="../yuzu-confit/">yuzu</a>');
    const written: Record<string, string> = { '/veloute-tahini/': '../articles/veloute-tahini.md', '../yuzu-confit/': 'https://example.test/yuzu-confit/' };
    const resolveLink: LinkResolver = (href) => written[href] ?? null;
    const result = wordpressDraft(htmlToLines(html), meta(), { conventions, resolveImage: noImage, resolveLink });
    expect(result.article).toContain('[dans ce billet](../articles/veloute-tahini.md)');
    expect(result.article).toContain('[yuzu](https://example.test/yuzu-confit/)');
    const input = { lines: htmlToLines(html), gramSource: result.gram, articleMarkdown: result.article, review: result.review };
    const codes = (articleMarkdown: string, options: { resolveLink?: LinkResolver }) =>
      checkFaithfulness({ ...input, articleMarkdown }, { pack: fr, resolveImage: noImage, ...options }).errors.map((e) => e.code);
    expect(codes(result.article, { resolveLink })).not.toContain('link-missing');
    // A relative link the article loses is flagged; without a resolver, none is ever written or checked.
    expect(codes(result.article.replace('(https://example.test/yuzu-confit/)', ''), { resolveLink })).toContain('link-missing');
    expect(codes(result.article.replace('(../articles/veloute-tahini.md)', ''), { resolveLink })).toContain('link-missing');
    expect(codes(result.article, {})).not.toContain('link-missing');
  });

  it.each([
    ['an @', 'Parsemez de fenugrec, voir @cahier pour la variante.'],
    ['a #', 'Réservez au frais, comme pour la recette #12 du cahier.'],
    ['a ~', 'Servez tiède ~ou froid selon la saison.'],
    ['a brace', 'Ajoutez le sumac {facultatif} au dernier moment.'],
    ['a caret before a brace', 'Chauffez la plaque ^{très fort} sans attendre.'],
  ])('moves a step holding %s to the article and keeps the Gram valid (RF 4)', (_label, step) => {
    const html = `<strong>Ingrédients :</strong>\n- 3 panais\nRôtissez les panais.\n${step}\n`;
    const { gram, article, review } = draft(html);
    expect(review.movedToArticle.map((m) => m.source)).toEqual([step]);
    expect(article).toContain(step.replace(/&/g, '&amp;'));
    expect(gram).not.toContain(step);
    const result = runToolchain(gram);
    expect(result.parseError).toBeNull();
    expect(ingredientNames(gram)).toEqual(['panais']);
  });

  it('keeps a bare caret in the Gram, as the source does', () => {
    const { gram, review } = draft('<strong>Ingrédients :</strong>\n- 3 panais\nRôtissez les panais ^^ sans façon.\n');
    expect(review.movedToArticle).toEqual([]);
    expect(gram).toContain('^^ sans façon');
    expect(runToolchain(gram).parseError).toBeNull();
  });

  it('declares a line without quantity without one and notes it for review (RF 2)', () => {
    const { gram, notes } = draft(fixture('recipe-simple.html'));
    // The source links `sel` to the seasoning verb of the step, still without quantity.
    expect(gram).toContain('@sel:Salez{}');
    expect(notes).toContain('ingredient needs review (no-quantity): sel');
    expect(ingredientNames(gram)).toContain('sel');
  });

  it('declares an unmentioned line without quantity in a leading step, without one (RF 2)', () => {
    const { gram, notes } = draft('<strong>Ingrédients :</strong>\n- 3 panais\n- poivre de Sichuan\nRâpez les panais.\n');
    expect(gram).toContain('@poivre de sichuan:poivre de Sichuan{}');
    expect(notes).toContain('ingredient needs review (no-quantity): poivre de Sichuan');
    expect(runToolchain(gram).parseError).toBeNull();
  });

  it('links the list ingredients into the steps', () => {
    const { gram } = draft(fixture('recipe-simple.html'));
    expect(gram).toContain('@panais{460 g}');
    expect(gram).toContain("l'@huile de noix{3 cl}");
    expect(gram).toContain('@yuzu{1}');
  });

  it('returns a post without ingredients to the article, inventing none (RF 3)', () => {
    const { gram, article, notes } = draft(fixture('no-ingredients.html'));
    expect(runToolchain(gram).parseError).toBeNull();
    expect(ingredientNames(gram)).toEqual([]);
    expect(gram).not.toContain('@');
    expect(article).toContain('Quelques mots sur notre escapade dans une fromagerie de montagne.');
    expect(article).toContain('*Le fenugrec n\'y était pas au rendez-vous.*');
    expect(notes.some((n) => n.startsWith('segmentation: no-ingredient-group'))).toBe(true);
  });

  it('fails a post without ingredients rather than reporting it as a diagnostic', () => {
    const { diagnostics, failures } = draft(fixture('no-ingredients.html'));

    expect(failures).toEqual([{ code: 'no-ingredient-group', detail: 'no ingredient list in the post' }]);
    expect(diagnostics).toEqual([]);
  });

  it('reports a list left in the steps as a diagnostic located without its text, and keeps its note', () => {
    const { diagnostics, failures, notes } = draft(fixture('list-in-steps.html'), meta({ featuredImage: null }));

    expect(diagnostics).toEqual([
      { code: 'list-in-steps', detail: 'list of 2 lines in the steps of ingredient group 1, method lines 3-4 of 5' },
    ]);
    expect(failures).toEqual([]);
    expect(notes.some((n) => n.startsWith('segmentation: list-in-steps') && n.includes('15 g de beurre noisette'))).toBe(true);
  });

  it('persists its diagnostics in the review, open, as the same list as the draft', () => {
    const result = draft(fixture('list-in-steps.html'), meta({ featuredImage: null }));

    expect(result.review.diagnostics).toEqual([
      { code: 'list-in-steps', detail: 'list of 2 lines in the steps of ingredient group 1, method lines 3-4 of 5' },
    ]);
    expect(result.review.diagnostics).toBe(result.diagnostics);
  });

  it('persists an empty diagnostic list in the review of a draft without any', () => {
    const { review, failures } = draft(fixture('no-ingredients.html'));

    expect(failures).not.toEqual([]);
    expect(review.diagnostics).toEqual([]);
  });

  it('reports a list before any heading as a diagnostic located without its text', () => {
    const { diagnostics } = draft(fixture('list-without-heading.html'), meta({ featuredImage: null }));

    expect(diagnostics).toEqual([
      { code: 'list-without-heading', detail: 'list of 2 lines before any heading, read as ingredient group 1' },
    ]);
  });

  it('titles the sections of a two-preparation post and reads the yield of a heading', () => {
    const html = [
      '<strong>Pour la pâte (pour 6 personnes) :</strong>',
      '- 230 g de farine d\'épeautre',
      'Pétrissez la farine d\'épeautre longuement.',
      '',
      '<strong>Pour la garniture aux panais :</strong>',
      '- 3 panais',
      'Râpez les panais.',
    ].join('\n');
    const { gram, review } = draft(html);
    expect(gram).toContain('## pâte');
    expect(gram).toContain('## garniture aux panais');
    expect(valueOf(gram, 'portions')).toBe('6');
    expect(review.interpretations).toContainEqual({
      source: 'Pour la pâte (pour 6 personnes) :',
      as: 'section "pâte" with inline ingredient declarations',
      reason: "Gram declares ingredients inside the steps; the heading's yield goes to portions/makes",
    });
    expect(review.additions).toContainEqual({ text: 'pâte', reason: 'section title derived from heading "Pour la pâte (pour 6 personnes) :"' });
    expect(runToolchain(gram).parseError).toBeNull();
  });
});

describe('generateDraft on a pastry post with editorial text around one preparation', () => {
  const html = fixture('pastry-editorial.html');
  const image = 'https://example.test/wp-content/uploads/2019/11/semoule-yuzu-craquante.jpg';
  const resolveImage: ImageResolver = (url) => (url === image ? 'images/semoule-yuzu-craquante.jpg' : null);
  const result = draft(html, meta({ featuredImage: null }), resolveImage);
  const report = checkFaithfulness(
    { lines: htmlToLines(html), gramSource: result.gram, articleMarkdown: result.article, review: result.review },
    { pack: fr, resolveImage },
  );

  it('passes the faithfulness check without error', () => {
    expect(report.errors).toEqual([]);
    expect(report.images).toEqual([{ src: image, found: true }]);
  });

  // The closing paragraph tells a story in the third person: no action, and no editorial signal
  // either, so it stays where it was, as the last step, and is reported.
  it('leaves the closing narrative paragraph in the Gram and reports it as ambiguous', () => {
    expect(result.gram).toContain('Depuis, la voisine réclame une part');
    expect(result.diagnostics).toEqual([{ code: 'trailing-text-ambiguous', detail: 'method line 4 of 4' }]);
  });

  it('keeps the editorial text before the recipe and its image in the article', () => {
    expect(result.article).toContain('né d\'un pari perdu contre une voisine');
    expect(result.article).toContain('la voisine ricane derrière sa haie de buis.');
    expect(result.article).toContain('images/semoule-yuzu-craquante.jpg');
  });

  it('declares the four list ingredients with their quantities and reads the yield', () => {
    expect(ingredientNames(result.gram).sort()).toEqual(['lait-d-amande', 'miel-de-sarrasin', 'semoule-fine', 'yuzu']);
    expect(result.gram).toContain('@lait d\'amande{67 cl}');
    expect(result.gram).toContain('@miel de sarrasin{2 c. à soupe}');
    expect(valueOf(result.gram, 'makes')).toBe('\'7 parts\'');
  });
});

describe('generateDraft on an ordered list of steps after an unordered ingredient list', () => {
  const cases: [string, string[]][] = [
    ['ol-steps-after-ul.html', ['lait-d-avoine', 'panais']],
    ['ol-steps-after-method-heading.html', ['lait-d-avoine', 'panais']],
    ['nested-lists.html', ['coings', 'jaunes-d-oeufs', 'lait-d-amande', 'sucre-roux', 'yuzu']],
  ];

  it.each(cases)('declares only the list ingredients of %s and passes the toolchain and the faithfulness check', (name, ids) => {
    const html = fixture(name);
    const result = draft(html, meta({ featuredImage: null }));
    const toolchain = runToolchain(result.gram);
    const report = checkFaithfulness(
      { lines: htmlToLines(html), gramSource: result.gram, articleMarkdown: result.article, review: result.review },
      { pack: fr, resolveImage: noImage },
    );

    expect(toolchain.parseError).toBeNull();
    expect(toolchain.formatted).toBe(true);
    expect(ingredientNames(result.gram).sort()).toEqual(ids);
    expect(report.errors).toEqual([]);
  });
});

describe('generateDraft on text after the last step', () => {
  const generated = (name: string) => {
    const html = fixture(name);
    const result = draft(html, meta({ featuredImage: null }));
    const report = checkFaithfulness(
      { lines: htmlToLines(html), gramSource: result.gram, articleMarkdown: result.article, review: result.review },
      { pack: fr, resolveImage: noImage },
    );
    return { result, report, toolchain: runToolchain(result.gram) };
  };
  const outro = [
    'Je le prépare toujours la veille de mes randonnées : réchauffé, il est encore meilleur.',
    'Pour une version plus douce, le cumin remplace très bien le sumac.',
    'Chez moi, ce crumble accompagne très bien une volaille rôtie ou un simple bol de riz.',
  ];

  it('moves the editorial paragraphs to the end of the article, in order, and out of the Gram', () => {
    const { result } = generated('trailing-editorial.html');

    for (const text of outro) expect(result.gram).not.toContain(text);
    expect(result.article).toContain(
      `noté au dos d'une enveloppe un lundi de neige fondue.\n\n${outro[0]}\n\n${outro[1]}\n\n*${outro[2]}*\n`,
    );
    expect(result.gram).toContain('Servez aussitôt.');
  });

  it('declares each moved paragraph in the review and reports nothing ambiguous', () => {
    const { result } = generated('trailing-editorial.html');

    expect(result.review.movedToArticle).toEqual(outro.map((source) => ({ source, reason: 'editorial text after the last step' })));
    expect(result.diagnostics).toEqual([]);
  });

  it.each(['trailing-editorial.html', 'trailing-step.html', 'trailing-ambiguous.html', 'ol-steps-trailing.html'])(
    'passes the toolchain and the faithfulness check on %s',
    (name) => {
      const { report, toolchain } = generated(name);

      expect(toolchain.parseError).toBeNull();
      expect(toolchain.formatted).toBe(true);
      expect(report.errors).toEqual([]);
    },
  );

  it('keeps genuine closing steps in the Gram, with no article and no diagnostic', () => {
    const { result } = generated('trailing-step.html');

    expect(result.gram).toContain('Laisser refroidir avant de démouler.');
    expect(result.gram).toContain('À déguster tiède !');
    expect(result.review.movedToArticle).toEqual([]);
    expect(result.diagnostics).toEqual([]);
  });

  it('keeps an ambiguous closing line in the Gram and reports its place, without its text', () => {
    const { result } = generated('trailing-ambiguous.html');

    expect(result.gram).toContain('Le flan est cuit lorsque la lame d\'un couteau ressort sèche.');
    expect(result.diagnostics).toEqual([{ code: 'trailing-text-ambiguous', detail: 'method line 3 of 3' }]);
  });

  it('keeps a one-line method that is no step in the Gram and reports it, without its text', () => {
    const html = ['<p><strong>Ingrédients :</strong></p>', '<ul><li>3 panais</li></ul>', '<p>Le velouté se garde deux jours au frais.</p>'].join('\n');
    const result = draft(html, meta({ featuredImage: null }));

    expect(result.gram).toContain('Le velouté se garde deux jours au frais.');
    expect(result.diagnostics).toEqual([{ code: 'trailing-text-ambiguous', detail: 'method line 1 of 1' }]);
  });

  it('keeps an emphasised closing step in the Gram when an emphasised variant follows it', () => {
    const html = [
      '<p><strong>Ingrédients :</strong></p>',
      '<ul><li>3 panais</li></ul>',
      '<p>Mixez les panais.</p>',
      '<p><em>Enfournez 30 minutes à 180 °C.</em></p>',
      '<p><em>Variante : remplacez les panais par des carottes.</em></p>',
    ].join('\n');
    const result = draft(html, meta({ featuredImage: null }));

    expect(result.gram).toContain('Enfournez');
    expect(result.article).not.toContain('Enfournez');
    expect(result.article).toContain('Variante : remplacez les panais par des carottes.');
    expect(result.diagnostics).toEqual([{ code: 'trailing-text-ambiguous', detail: 'method line 2 of 2' }]);
  });

  it('reports an ordered list after the ingredients that it keeps as ingredients, without its text', () => {
    const html = [
      '<p><strong>Ingrédients :</strong></p>',
      '<ul><li>3 panais</li></ul>',
      '<ol><li>Sucre.</li><li>Beurre.</li><li>Poivre.</li></ol>',
      '<p>Faites cuire les panais 23 minutes avec le beurre.</p>',
    ].join('\n');
    const result = draft(html, meta({ featuredImage: null }));

    expect(result.diagnostics).toEqual([{ code: 'list-kind-ambiguous', detail: 'ordered list of 3 lines after ingredient group 1' }]);
  });

  it('moves a first-person paragraph after an ordered list of steps to the article', () => {
    const { result } = generated('ol-steps-trailing.html');

    expect(result.gram).not.toContain('Je garde ce flan deux jours');
    expect(result.article).toContain('Je garde ce flan deux jours au frais, sous un torchon.');
  });

  it('writes the outro after the ingredient lines kept for their links, as in the source order', () => {
    const html = [
      '<p><strong>Ingrédients :</strong></p>',
      '<ul><li>3 <a href="https://example.test/panais/">panais</a></li></ul>',
      '<p>Mixez les panais.</p>',
      '<p>Je les choisis toujours biscornus.</p>',
    ].join('\n');
    const result = draft(html, meta({ featuredImage: null }));

    expect(result.article).toMatch(/- 3 \[panais\]\(https:\/\/example\.test\/panais\/\)\n\nJe les choisis toujours biscornus\.\n$/);
  });

  it('moves closing link lines and the editorial line above them to the article, keeps every step and reports nothing', () => {
    const html = [
      '<p><strong>Ingrédients :</strong></p>',
      '<ul><li>3 panais</li></ul>',
      '<p>Mixez les panais.</p>',
      '<p>Servez chaud.</p>',
      '<p>Je le sers souvent avec ces deux-là :</p>',
      '<p><a href="https://example.test/pain-seigle/">Le pain de seigle aux noix</a></p>',
      '<p><a href="https://example.test/salade-mache/">La salade de mâche grillée</a></p>',
    ].join('\n');
    const result = draft(html, meta({ featuredImage: null }));
    const report = checkFaithfulness(
      { lines: htmlToLines(html), gramSource: result.gram, articleMarkdown: result.article, review: result.review },
      { pack: fr, resolveImage: noImage },
    );
    const toolchain = runToolchain(result.gram);

    expect(result.gram).toContain('Mixez les @');
    expect(result.gram).toContain('Servez chaud.');
    expect(result.gram).not.toContain('Je le sers');
    expect(result.article).toMatch(
      /Je le sers souvent avec ces deux-là :\n\n\[Le pain de seigle aux noix\]\(https:\/\/example\.test\/pain-seigle\/\)\n\n\[La salade de mâche grillée\]\(https:\/\/example\.test\/salade-mache\/\)\n$/,
    );
    expect(result.review.movedToArticle.map((m) => m.reason)).toEqual(Array(3).fill('editorial text after the last step'));
    expect(result.diagnostics).toEqual([]);
    expect(toolchain.parseError).toBeNull();
    expect(report.errors).toEqual([]);
  });

  it.each([
    ['a condition of the process', 'Vous pouvez poursuivre la cuisson si la sauce est trop liquide.'],
    ['a listed ingredient and a condition', 'Vous pouvez ajouter un peu de miel si besoin.'],
  ])('keeps a closing possibility phrasing with %s in the Gram', (_, text) => {
    const html = [
      '<p><strong>Ingrédients :</strong></p>',
      '<ul><li>3 panais</li><li>2 cuillères à soupe de miel</li></ul>',
      '<p>Mixez les panais.</p>',
      '<p>Servez chaud.</p>',
      `<p>${text}</p>`,
    ].join('\n');
    const result = draft(html, meta({ featuredImage: null }));

    expect(result.gram).toContain(text.slice(0, 20));
    expect(result.article).not.toContain(text.slice(0, 20));
    expect(result.review.movedToArticle).toEqual([]);
  });

  it('moves a closing variant lead asking for an action to the article, keeps every step and reports nothing', () => {
    const html = [
      '<p><strong>Ingrédients :</strong></p>',
      '<ul><li>3 panais</li><li>25 cl de lait d’avoine</li></ul>',
      '<p>Faites cuire les panais 20 minutes dans le lait d’avoine.</p>',
      '<p>Mixez les panais.</p>',
      '<p>Servez chaud.</p>',
      '<p>Pour une version plus relevée, ajoutez 1 cuillère de harissa en mixant.</p>',
    ].join('\n');
    const result = draft(html, meta({ featuredImage: null }));
    const report = checkFaithfulness(
      { lines: htmlToLines(html), gramSource: result.gram, articleMarkdown: result.article, review: result.review },
      { pack: fr, resolveImage: noImage },
    );
    const toolchain = runToolchain(result.gram);

    expect(result.gram).toContain('Faites cuire les @panais');
    expect(result.gram).toContain('Mixez les panais.');
    expect(result.gram).toContain('Servez chaud.');
    expect(result.gram).not.toContain('harissa');
    expect(result.article).toMatch(/Pour une version plus relevée, ajoutez 1 cuillère de harissa en mixant\.\n$/);
    expect(result.review.movedToArticle).toEqual([
      { source: 'Pour une version plus relevée, ajoutez 1 cuillère de harissa en mixant.', reason: 'editorial text after the last step' },
    ]);
    expect(result.diagnostics).toEqual([]);
    expect(toolchain.parseError).toBeNull();
    expect(report.errors).toEqual([]);
  });

  it('reports no ambiguity on a one-line method it moves to the article for its link', () => {
    const html = [
      '<p><strong>Ingrédients :</strong></p>',
      '<ul><li>3 panais</li></ul>',
      '<p>Faites cuire les panais <a href="https://example.test/veloute-tahini/">comme dans ce billet</a>.</p>',
    ].join('\n');
    const result = draft(html, meta({ featuredImage: null }));
    const report = checkFaithfulness(
      { lines: htmlToLines(html), gramSource: result.gram, articleMarkdown: result.article, review: result.review },
      { pack: fr, resolveImage: noImage },
    );

    expect(result.gram).not.toContain('comme dans ce billet');
    expect(result.article).toContain('[comme dans ce billet](https://example.test/veloute-tahini/)');
    expect(result.diagnostics).toEqual([]);
    expect(runToolchain(result.gram).parseError).toBeNull();
    expect(report.errors).toEqual([]);
  });

  it('notes no list in the steps for an ordered list it read as steps', () => {
    const result = draft(fixture('ol-steps-after-ul.html'), meta({ featuredImage: null }));

    expect(result.notes.filter((n) => n.includes('list-in-steps'))).toEqual([]);
  });

  it('writes the links of the outro through the link resolver, and the check finds them there', () => {
    const html = [
      '<p><strong>Ingrédients :</strong></p>',
      '<ul><li>3 panais</li></ul>',
      '<p>Mixez les panais.</p>',
      '<p>Je les sers avec <a href="https://example.test/veloute-tahini/">ce velouté</a>.</p>',
    ].join('\n');
    const resolveLink: LinkResolver = (href) => (href === 'https://example.test/veloute-tahini/' ? '../articles/veloute-tahini.md' : null);
    const result = wordpressDraft(htmlToLines(html), meta({ featuredImage: null }), { conventions, resolveImage: noImage, resolveLink });

    expect(result.gram).not.toContain('Je les sers');
    expect(result.article).toMatch(/Je les sers avec \[ce velouté\]\(\.\.\/articles\/veloute-tahini\.md\)\.\n$/);
    expect(result.review.movedToArticle).toContainEqual({ source: 'Je les sers avec ce velouté.', reason: 'editorial text after the last step' });
    const report = checkFaithfulness(
      { lines: htmlToLines(html), gramSource: result.gram, articleMarkdown: result.article, review: result.review },
      { pack: fr, resolveImage: noImage, resolveLink },
    );
    expect(report.errors).toEqual([]);
  });
});

describe('markdownLine', () => {
  const line = (overrides: Partial<Line>): Line => ({ text: '', marks: [], links: [], images: [], paragraph: 0, listItem: false, ...overrides });

  it('escapes HTML in the text', () => {
    expect(markdownLine(line({ text: 'un <script>tahini</script> & co' }))).toBe('un &lt;script&gt;tahini&lt;/script&gt; &amp; co');
  });

  it('keeps only http(s) links', () => {
    const text = 'voir ici et là';
    const links = [
      { href: 'javascript:void(42)', text: 'ici' },
      { href: 'https://example.test/la/', text: 'là' },
    ];
    expect(markdownLine(line({ text, links }))).toBe('voir ici et [là](https://example.test/la/)');
  });

  it('passes image sources and their link targets through the resolver', () => {
    const seen: string[] = [];
    const resolve: ImageResolver = (url) => {
      seen.push(url);
      return url.endsWith('a.jpg') ? 'images/a-resolved-7.jpg' : null;
    };
    const images = [{ src: 'https://example.test/wp-content/uploads/2020/01/a.jpg', alt: 'yuzu <rôti>', href: 'https://example.test/full.jpg' }];
    expect(markdownLine(line({ images }), resolve)).toBe('[![yuzu &lt;rôti&gt;](images/a-resolved-7.jpg)](https://example.test/full.jpg)');
    expect(seen).toEqual(['https://example.test/wp-content/uploads/2020/01/a.jpg', 'https://example.test/full.jpg']);
  });

  it('writes the corpus path the link resolver gives, and the source URL when it gives none', () => {
    const resolveLink: LinkResolver = (href) => (href === 'https://blog.example.test/tarte-sumac/' ? '../recipes/tarte-sumac.gram' : null);
    const text = 'voir la tarte et le marché';
    const links = [
      { href: 'https://blog.example.test/tarte-sumac/', text: 'la tarte' },
      { href: 'https://blog.example.test/marche/', text: 'le marché' },
    ];
    expect(markdownLine(line({ text, links }), noImage, resolveLink)).toBe(
      'voir [la tarte](../recipes/tarte-sumac.gram) et [le marché](https://blog.example.test/marche/)',
    );
  });

  it('never asks the link resolver about another scheme than http(s), a bare fragment or an empty target', () => {
    const seen: string[] = [];
    const resolveLink: LinkResolver = (href) => {
      seen.push(href);
      return 'x.md';
    };
    for (const href of ['javascript:void(42)', '#etape-2', ' ']) {
      expect(markdownLine(line({ text: 'ici', links: [{ href, text: 'ici' }] }), noImage, resolveLink)).toBe('ici');
    }
    expect(seen).toEqual([]);
  });

  it('writes a relative link only as the resolver gives it, a corpus path or an absolute URL', () => {
    const written: Record<string, string> = {
      '/tarte-sumac/': '../recipes/tarte-sumac.gram',
      '/inconnue/': 'https://blog.example.test/inconnue/',
      '/a(b)/': 'https://blog.example.test/a(b)/',
    };
    const resolveLink: LinkResolver = (href) => written[href] ?? null;
    const links = Object.keys(written).map((href, i) => ({ href, text: `lien ${i}` }));
    expect(markdownLine(line({ text: 'lien 0, lien 1, lien 2', links }), noImage, resolveLink)).toBe(
      '[lien 0](../recipes/tarte-sumac.gram), [lien 1](https://blog.example.test/inconnue/), lien 2',
    );
    // No resolver, no base to resolve against: the link is not written, as before.
    expect(markdownLine(line({ text: 'lien 0', links: links.slice(0, 1) }))).toBe('lien 0');
  });

  it('resolves a relative link around an image as an upload once the link resolver makes it absolute', () => {
    const upload = 'https://example.test/wp-content/uploads/2020/01/a.jpg';
    const resolveLink: LinkResolver = (href) => (href === '/wp-content/uploads/2020/01/a.jpg' ? upload : null);
    const resolveImage: ImageResolver = (url) => (url === upload ? 'images/a.jpg' : null);
    const images = [{ src: upload, alt: 'tarte', href: '/wp-content/uploads/2020/01/a.jpg' }];
    expect(markdownLine(line({ images }), resolveImage, resolveLink)).toBe('[![tarte](images/a.jpg)](images/a.jpg)');
  });

  it('resolves the link around an image as a post link once the image resolver leaves it', () => {
    const resolveLink: LinkResolver = (href) => (href === 'https://blog.example.test/tarte-sumac/' ? 'tarte-sumac.gram' : null);
    const images = [{ src: 'https://example.test/wp-content/uploads/2020/01/a.jpg', alt: 'tarte', href: 'https://blog.example.test/tarte-sumac/' }];
    expect(markdownLine(line({ images }), noImage, resolveLink)).toBe('[![tarte](https://example.test/wp-content/uploads/2020/01/a.jpg)](tarte-sumac.gram)');
  });

  it('drops an image whose source is not http(s)', () => {
    expect(markdownLine(line({ images: [{ src: 'data:image/png;base64,AAAA', alt: '', href: null }] }))).toBe('');
  });

  it('wraps a fully emphasised line', () => {
    expect(markdownLine(line({ text: 'sous une cloche', marks: ['em'] }))).toBe('*sous une cloche*');
    expect(markdownLine(line({ text: 'sous une cloche', marks: ['strong'] }))).toBe('**sous une cloche**');
  });
});

describe('generateDraft and Gram-reserved characters in a list line note', () => {
  const html = '<strong>Ingrédients :</strong>\n- 3 panais\n- piment doux : une pincée)\nRôtissez les panais.\n';
  const result = draft(html, meta({ featuredImage: null }));
  const toolchain = runToolchain(result.gram);
  const codes = checkFaithfulness(
    { lines: htmlToLines(html), gramSource: result.gram, articleMarkdown: result.article, review: result.review },
    { pack: fr, resolveImage: noImage },
  ).errors.map((e) => e.code);

  it('writes no markup for the line and no brace into the prose', () => {
    expect(result.gram).not.toContain('piment');
    expect(toolchain.parseError).toBeNull();
    expect(toolchain.warnings).toEqual([]);
    expect(ingredientNames(result.gram)).toEqual(['panais']);
  });

  it('keeps the line verbatim in the article, with a note and a recorded loss', () => {
    // Markdown escapes the parenthesis.
    expect(result.article).toContain('- piment doux : une pincée\\)');
    expect(result.notes.some((n) => n.includes('Gram-reserved') && n.includes('piment doux : une pincée)'))).toBe(true);
    expect(result.review.losses.some((l) => l.includes('piment doux : une pincée)'))).toBe(true);
  });

  it('leaves one honest ingredient-missing to the faithfulness check', () => {
    expect(codes).toEqual(['ingredient-missing']);
  });
});

describe('generateDraft and trailing punctuation of a list name', () => {
  it.each([
    ['declared', '<strong>Ingrédients :</strong>\n- 3 panais\n- sel.\nRôtissez les panais.\n', '@sel{}.'],
    ['mentioned', '<strong>Ingrédients :</strong>\n- 3 panais\n- sel.\nRôtissez les panais avec le sel.\n', 'le @sel{}.'],
    // A space before the punctuation stays after the markup, out of the id (a no-break one as
    // a plain space: the list name is read through normalizeTypography).
    ['declared, spaced', '<strong>Ingrédients :</strong>\n- 3 panais\n- sel !\nRôtissez les panais.\n', '@sel{} !'],
    ['declared, no-break spaced', '<strong>Ingrédients :</strong>\n- 3 panais\n- sel\u00a0!\nRôtissez les panais.\n', '@sel{} !'],
    ['mentioned, spaced', '<strong>Ingrédients :</strong>\n- 3 panais\n- sel !\nRôtissez les panais avec le sel !\n', 'le @sel{} !'],
    ['mentioned, no-break spaced', '<strong>Ingrédients :</strong>\n- 3 panais\n- sel\u00a0!\nRôtissez les panais avec le sel\u00a0!\n', 'le @sel{} !'],
  ])('writes the punctuation after the markup of a %s name, and the gate stays clean', (_label, html, markup) => {
    const result = draft(html, meta({ featuredImage: null }));
    expect(result.gram).toContain(markup);
    expect(ingredientNames(result.gram)).toContain('sel');
    expect(runToolchain(result.gram).warnings).toEqual([]);
    const report = checkFaithfulness(
      { lines: htmlToLines(html), gramSource: result.gram, articleMarkdown: result.article, review: result.review },
      { pack: fr, resolveImage: noImage },
    );
    expect(report.errors).toEqual([]);
  });
});

describe('generateDraft and a colon in a list name with a quantity', () => {
  it.each([
    ['2 g de piment : moulu', 'piment : moulu'],
    // The qualifier "bombée" blocks the distributive reading: the name keeps the colon.
    ['1 cuillère à café bombée de chaque épice suivante : cumin, carvi', 'chaque épice suivante : cumin, carvi'],
  ])('writes no markup for %j and leaves one honest ingredient-missing', (line, name) => {
    const html = `<strong>Ingrédients :</strong>\n- 3 panais\n- ${line}\nRôtissez les panais.\n`;
    const result = draft(html, meta({ featuredImage: null }));
    expect(result.gram).not.toContain(name);
    expect(runToolchain(result.gram).parseError).toBeNull();
    expect(ingredientNames(result.gram)).toEqual(['panais']);
    expect(result.article).toContain(`- ${line}`);
    expect(result.notes.some((n) => n.includes('Gram-reserved') && n.includes(line))).toBe(true);
    expect(result.review.losses.some((l) => l.includes(line))).toBe(true);
    const codes = checkFaithfulness(
      { lines: htmlToLines(html), gramSource: result.gram, articleMarkdown: result.article, review: result.review },
      { pack: fr, resolveImage: noImage },
    ).errors.map((e) => e.code);
    expect(codes).toEqual(['ingredient-missing']);
  });
});

describe('generateDraft and a sub-part label written before a colon', () => {
  const html = '<strong>Ingrédients :</strong>\n- 3 panais\n- Pour la sauce : 2 tomates, 1 oignon\nRôtissez les panais.\n';
  const result = draft(html, meta({ featuredImage: null }));

  it('declares no ingredient named after the label', () => {
    expect(ingredientNames(result.gram)).not.toContain('pour la sauce');
    expect(result.gram).not.toContain('@Pour la sauce');
    expect(result.gram).not.toContain('@pour la sauce');
  });

  it('keeps the line verbatim in the article, its colon recorded as a loss rather than misread', () => {
    // The colon is Gram-reserved in a name: the line takes the fallback of such names.
    expect(result.article).toContain('- Pour la sauce : 2 tomates, 1 oignon');
    expect(result.review.losses).toEqual([
      'list line not declared in the Gram, kept in the article (Gram-reserved character): Pour la sauce : 2 tomates, 1 oignon',
    ]);
    expect(result.notes.some((n) => n.includes('colon-note'))).toBe(false);
  });
});
