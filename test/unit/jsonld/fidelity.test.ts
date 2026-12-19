import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { languagePack } from '@wordpress-to-gram/import-core';
import { checkJsonLdFidelity, mapJsonLdRecipe, readJsonLd, type JsonLdRecipe } from '@wordpress-to-gram/import-jsonld';

const fr = languagePack('fr');

function setup(input: unknown) {
  const read = readJsonLd(input);
  if (read.status !== 'read') throw new Error(JSON.stringify(read.diagnostics));
  const draft = mapJsonLdRecipe(read.recipe, { language: fr });
  const check = (edit: (gram: string) => string = (g) => g, article = draft.article, recipe: JsonLdRecipe = read.recipe) =>
    checkJsonLdFidelity({ recipe, gram: edit(draft.gram), article, review: draft.review, losses: draft.losses }, { pack: fr }).map((e) => e.code);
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

  it('reports a yield, a duration or a property the frontmatter lost', () => {
    const { check } = crepes();

    expect(check(swap('portions: 12\n', ''))).toEqual(['yield-missing', 'yield-missing']);
    expect(check(swap("prep_time: '10 min'\n", "prep_time: '15 min'\n"))).toEqual(['duration-missing']);
    expect(check(swap("description: 'Des crêpes fines et souples.'\n", ''))).toEqual(['property-missing']);
    expect(check(swap("tags: ['crêpes', 'chandeleur']\n", "tags: ['crêpes']\n"))).toEqual(['property-missing']);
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

  it('accepts what a reported loss locates', () => {
    const { check } = setup({ '@type': 'Recipe', recipeYield: ['6', '1 tarte'], recipeInstructions: ['Cuire.'] });

    expect(check()).toEqual([]);
  });
});
