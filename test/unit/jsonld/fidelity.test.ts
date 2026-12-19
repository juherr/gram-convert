import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { languagePack, type ImageResolver, type SourceMetadata } from '@wordpress-to-gram/import-core';
import { checkJsonLdFidelity, mapJsonLdRecipe, readJsonLd, type JsonLdRecipe } from '@wordpress-to-gram/import-jsonld';

const fr = languagePack('fr');

function setup(input: unknown, { metadata, resolveImage }: { metadata?: SourceMetadata; resolveImage?: ImageResolver } = {}) {
  const read = readJsonLd(input);
  if (read.status !== 'read') throw new Error(JSON.stringify(read.diagnostics));
  const draft = mapJsonLdRecipe(read.recipe, { language: fr, ...(metadata ? { metadata } : {}), ...(resolveImage ? { resolveImage } : {}) });
  const check = (edit: (gram: string) => string = (g) => g, article = draft.article, recipe: JsonLdRecipe = read.recipe) =>
    checkJsonLdFidelity(
      { recipe, gram: edit(draft.gram), article, review: draft.review, losses: draft.losses },
      { pack: fr, ...(resolveImage ? { resolveImage } : {}) },
    ).map((e) => e.code);
  return { draft, check };
}
const crepes = () => setup(readFileSync('test/fixtures/jsonld/crepes.json', 'utf8'));
const swap = (from: string, to: string) => (gram: string) => {
  if (!gram.includes(from)) throw new Error(`no ${from}`);
  return gram.replace(from, to);
};

describe('checkJsonLdFidelity', () => {
  it('finds nothing to report on the mapped draft', () => {
    expect(crepes().check()).toEqual([]);
  });

  it('reports an ingredient left out, changed or added', () => {
    const { check } = crepes();

    expect(check(swap('@œufs{4}', 'œufs'))).toEqual(['ingredient-missing']);
    expect(check(swap('@farine{250 g}', '@farine{200 g}'))).toEqual(['ingredient-mismatch']);
    expect(check(swap('@lait{50 cl}', '@lait{50 ml}'))).toEqual(['ingredient-mismatch']);
    expect(check(swap('## Cuisson\n', '## Cuisson\n\nAjouter le @sucre{20 g}.\n'))).toEqual(['ingredient-added', 'text-added']);
  });

  it('checks the amount and the usage of an ingredient a placement loss reports', () => {
    const { draft, check } = crepes();

    expect(draft.losses).toEqual([expect.objectContaining({ reason: 'noGrouping' })]);
    expect(check(swap('@sel{1 pincée}', '@sel{100 pincée}'))).toEqual(['ingredient-mismatch']);
    expect(check(swap('@sel{1 pincée}\n\n', ''))).toEqual(['ingredient-missing']);
  });

  it('waives only the "+" quantity its own loss reports', () => {
    const { draft, check } = setup({ '@type': 'Recipe', recipeIngredient: ['100 g de beurre + 20 g'], recipeInstructions: ['Fondre le beurre.', 'Ajouter le beurre restant.'] });

    expect(draft.losses).toEqual([expect.objectContaining({ reason: 'plusQuantity' })]);
    expect(check()).toEqual([]);
    expect(check(swap('@beurre{100 g}', '@beurre{120 g}'))).toEqual(['ingredient-mismatch']);
    expect(check(swap('@beurre{100 g}', 'beurre'))).toEqual(['ingredient-missing']);
  });

  it('reports a step left out, changed or moved', () => {
    const { check } = crepes();

    expect(check(swap('Laisser reposer ~_{1 heure}.\n\n', ''))).toEqual(['step-missing']);
    expect(check(swap('dans un saladier', 'dans un bol'))).toEqual(['step-changed']);
    expect(check(swap('Laisser reposer ~_{1 heure}.\n\n## Cuisson\n\n', '## Cuisson\n\nLaisser reposer ~_{1 heure}.\n\n'))).toEqual(['step-moved']);
  });

  it('reports a section boundary lost or added', () => {
    const { check } = crepes();

    expect(check(swap('## Cuisson\n\n', ''))).toEqual(['section-lost', 'step-moved']);
    expect(check(swap('## Cuisson', '## Poêle'))).toEqual(['section-lost', 'section-added']);
  });

  it('checks the section headings as an ordered sequence, repeated names included', () => {
    const section = (name: string, ...steps: string[]) => ({ '@type': 'HowToSection', name, itemListElement: steps.map((text) => ({ '@type': 'HowToStep', text })) });
    const { draft, check } = setup({
      '@type': 'Recipe',
      recipeInstructions: [section('Garniture', 'Couper les pommes.'), section('Pâte', 'Étaler la pâte.'), section('Garniture', 'Disposer les pommes.')],
    });

    expect(draft.gram).toContain('## Garniture\n\nCouper les pommes.\n\n## Pâte\n\nÉtaler la pâte.\n\n## Garniture\n\nDisposer les pommes.\n');
    expect(check()).toEqual([]);
    // The second "Garniture" heading removed: its name is still among the titles, not in its place.
    expect(check(swap('\n## Garniture\n\nDisposer', '\nDisposer'))).toEqual(['section-lost', 'step-moved']);
    // A heading repeated where the source has none.
    expect(check(swap('\nÉtaler la pâte.\n', '\nÉtaler la pâte.\n\n## Pâte\n'))).toEqual(['section-added']);
    // Two sections in the other order, each with its steps.
    const reordered = (g: string) =>
      g.replace('## Garniture\n\nCouper les pommes.\n\n## Pâte\n\nÉtaler la pâte.\n', '## Pâte\n\nÉtaler la pâte.\n\n## Garniture\n\nCouper les pommes.\n');
    expect(check(reordered)).toEqual(['section-lost', 'section-added', 'text-added', 'step-moved', 'step-missing']);
  });

  it('reports a yield, a duration or a property the frontmatter lost', () => {
    const { check } = crepes();

    expect(check(swap('portions: 12\n', ''))).toEqual(['yield-missing']);
    expect(check(swap("makes: '12 crêpes'\n", ''))).toEqual(['yield-missing']);
    expect(check(swap("makes: '12 crêpes'\n", "makes: '10 crêpes'\n"))).toEqual(['yield-missing']);
    expect(check(swap("prep_time: '10 min'\n", "prep_time: '15 min'\n"))).toEqual(['duration-missing']);
    expect(check(swap("description: 'Des crêpes fines et souples.'\n", ''))).toEqual(['property-missing']);
    expect(check(swap("tags: ['crêpes', 'chandeleur']\n", "tags: ['crêpes']\n"))).toEqual(['property-missing']);
  });

  it('compares the image and the dates with the values the source states', () => {
    const source = {
      '@type': 'Recipe',
      image: 'https://example.com/tarte.jpg',
      datePublished: '2024-03-01T09:30:00+01:00',
      dateModified: '2024-03-05',
      recipeInstructions: ['Cuire.'],
    };
    const { draft, check } = setup(source, { resolveImage: (url) => (url.endsWith('/tarte.jpg') ? 'images/tarte.jpg' : null) });

    expect(draft.gram).toContain("image: 'images/tarte.jpg'\n");
    expect(draft.gram).toContain("date: 2024-03-01\npublished: '2024-03-01T08:30:00Z'\nlastUpdated: 2024-03-05\nupdated: '2024-03-05'\n");
    expect(check()).toEqual([]);
    // A present but different value is not carried.
    expect(check(swap("image: 'images/tarte.jpg'", "image: 'images/autre.jpg'"))).toEqual(['property-missing']);
    expect(check(swap("image: 'images/tarte.jpg'", "image: 'https://example.com/tarte.jpg'"))).toEqual(['property-missing']);
    expect(check(swap('date: 2024-03-01', 'date: 2024-03-02'))).toEqual(['property-missing']);
    expect(check(swap("published: '2024-03-01T08:30:00Z'", "published: '2024-03-01T09:30:00Z'"))).toEqual(['property-missing']);
    expect(check(swap('lastUpdated: 2024-03-05', 'lastUpdated: 2024-03-06'))).toEqual(['property-missing']);
    expect(check(swap("updated: '2024-03-05'", "updated: '2024-03-06'"))).toEqual(['property-missing']);
    // Without the resolver, the check expects the URL itself.
    const plain = setup(source);
    expect(plain.draft.gram).toContain("image: 'https://example.com/tarte.jpg'\n");
    expect(plain.check()).toEqual([]);
  });

  it('exempts an image or a date only when a loss reports it', () => {
    const source = { '@type': 'Recipe', image: 'https://example.com/tarte.jpg', datePublished: '1er mars 2024', recipeInstructions: ['Cuire.'] };
    const { draft, check } = setup(source, { metadata: { image: { url: 'https://example.com/autre.jpg' } } });

    expect(draft.losses.map((l) => l.reason)).toEqual(['notIsoDate', 'overridden']);
    expect(check()).toEqual([]);
  });

  it('keeps the toolchain verdict apart', () => {
    const { check } = crepes();

    expect(check(swap('## Pâte\n\n', '## Pâte\n\n\n'))).toEqual(['gram-not-formatted']);
    expect(check(() => 'Mélanger @farine{.\n')).toEqual(['gram-parse-error']);
  });

  it('accepts a step the review moved to the article only when the article holds it', () => {
    const { draft, check } = setup({ '@type': 'Recipe', recipeInstructions: ['Voir https://example.com/pate.', 'Cuire.'] });

    expect(check()).toEqual([]);
    expect(check(undefined, draft.article.replace('Voir https://example.com/pate.', ''))).toEqual(['step-missing']);
  });

  it('accepts a section whose every step moved only when the article holds its name', () => {
    const section = (name: string, ...steps: string[]) => ({ '@type': 'HowToSection', name, itemListElement: steps });
    const { draft, check } = setup({
      '@type': 'Recipe',
      recipeInstructions: [section('Pâte', 'Mélanger.'), section('Sauce (option)', 'Voir https://example.com/sauce.'), section('Cuisson', 'Cuire.')],
    });

    expect(check()).toEqual([]);
    expect(check(undefined, draft.article.replace('## Sauce \\(option\\)\n\n', ''))).toEqual(['section-lost']);
  });

  it('finds a moved section heading and each moved step as whole article blocks, once each', () => {
    const section = (name: string, ...steps: string[]) => ({ '@type': 'HowToSection', name, itemListElement: steps });
    const sauce = setup({
      '@type': 'Recipe',
      recipeInstructions: [section('Pâte', 'Mélanger.'), section('Sauce', 'Préparer la Sauce, voir https://example.com/sauce.'), section('Cuisson', 'Cuire.')],
    });
    expect(sauce.check()).toEqual([]);
    // The heading removed, its name still said by the step: the section is lost.
    expect(sauce.check(undefined, sauce.draft.article.replace('## Sauce\n\n', ''))).toEqual(['section-lost']);

    const twice = setup({ '@type': 'Recipe', recipeInstructions: ['Voir https://example.com.', 'Cuire.', 'Voir https://example.com.'] });
    expect(twice.draft.article.split('Voir https://example.com.').length).toBe(3);
    expect(twice.check()).toEqual([]);
    // One paragraph left for two identical moved steps: the second is missing.
    expect(twice.check(undefined, twice.draft.article.replace('Voir https://example.com.\n\n', ''))).toEqual(['step-missing']);
  });

  it('reports moved steps in another order, repeated texts across sections included', () => {
    const section = (name: string, ...steps: string[]) => ({ '@type': 'HowToSection', name, itemListElement: steps });
    const a = 'Voir https://example.com/a.';
    const b = 'Voir https://example.com/b.';
    const { draft, check } = setup({
      '@type': 'Recipe',
      recipeInstructions: [section('Pâte', a, 'Mélanger.'), section('Sauce', b), section('Cuisson', 'Cuire.', a)],
    });
    const body = (article: string) => article.slice(article.indexOf('\n---\n') + 5);
    const head = draft.article.slice(0, draft.article.indexOf('\n---\n') + 5);
    expect(body(draft.article)).toBe(`\n${a}\n\n## Sauce\n\n${b}\n\n${a}\n`);
    expect(check()).toEqual([]);
    const article = (...blocks: string[]) => `${head}\n${blocks.join('\n\n')}\n`;

    // The Sauce section before the first moved step: its heading and step are out of place.
    expect(check(undefined, article('## Sauce', b, a, a))).toEqual(['section-lost', 'step-missing']);
    // The Sauce heading after its step: the step is not under it.
    expect(check(undefined, article(a, b, '## Sauce', a))).toEqual(['step-missing']);
    // The repeated text of the last section moved before the Sauce section: it is not in its place.
    expect(check(undefined, article(a, a, '## Sauce', b))).toEqual(['step-missing']);
  });

  it('accepts what a reported loss locates', () => {
    const { check } = setup({ '@type': 'Recipe', recipeYield: ['6', '1 tarte'], recipeInstructions: ['Cuire.'] });

    expect(check()).toEqual([]);
  });
});
