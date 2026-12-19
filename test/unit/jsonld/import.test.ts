import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { composeSource } from '../../support/gram-files.js';
import { exportSchemaOrgRecipe } from '@wordpress-to-gram/export-schema-org';
import { languagePack } from '@wordpress-to-gram/import-core';
import { checkJsonLdFidelity, importJsonLd, jsonLdVerdict, mapJsonLdRecipe, MOVED_STEP_REASON, readJsonLd } from '@wordpress-to-gram/import-jsonld';

const fr = languagePack('fr');
const crepes = () => readFileSync('test/fixtures/jsonld/crepes.json', 'utf8');

describe('importJsonLd', () => {
  it('converts a recipe: valid, faithful, with its provenance and losses', () => {
    const result = importJsonLd(crepes(), { language: fr, metadata: { sourceUrl: 'https://example.com/crepes' } });

    expect(result).toMatchObject({
      status: 'converted',
      validity: 'valid',
      fidelity: 'faithful',
      provenance: { format: 'jsonld', sourceUrl: 'https://example.com/crepes' },
      diagnostics: [],
      losses: [expect.objectContaining({ reason: 'noGrouping' })],
    });
    expect(result.status === 'converted' && result.article).toBeUndefined();
  });

  it('moves a step holding a bare "|" to the article, so the draft parses', () => {
    // Gram 1.7 reads "|" only between alternative ingredients: elsewhere the step does not parse.
    expect(importJsonLd({ '@type': 'Recipe', recipeInstructions: ['Mélanger | servir.', 'Cuire.'] }, { language: fr })).toMatchObject({
      status: 'converted',
      validity: 'valid',
      fidelity: 'faithful',
      article: expect.stringContaining('Mélanger | servir.'),
      review: { movedToArticle: [{ source: 'Mélanger | servir.', reason: MOVED_STEP_REASON }] },
    });
  });

  it('leaves the fidelity unchecked when the Gram does not compile, and decides it when only the formatting differs', () => {
    const read = readJsonLd(crepes());
    if (read.status !== 'read') throw new Error('not read');
    const draft = mapJsonLdRecipe(read.recipe, { language: fr });
    const verdict = (gram: string) => jsonLdVerdict(checkJsonLdFidelity({ recipe: read.recipe, gram, article: draft.article, review: draft.review, losses: draft.losses }, { pack: fr }));

    expect(verdict(draft.gram)).toEqual({ validity: 'valid', fidelity: 'faithful' });
    expect(verdict('Mélanger @farine{.\n')).toEqual({ validity: 'invalid', fidelity: 'unchecked' });
    expect(verdict(draft.gram.replace('## Pâte\n\n', '## Pâte\n\n\n'))).toEqual({ validity: 'invalid', fidelity: 'faithful' });
    expect(verdict(draft.gram.replace('@farine{250 g}', '@farine{200 g}'))).toEqual({ validity: 'valid', fidelity: 'unfaithful' });
  });

  it('fails on a document without a recipe, an empty recipe, or malformed metadata', () => {
    expect(importJsonLd('[]', { language: fr })).toMatchObject({ status: 'failed', diagnostics: [{ code: 'no-recipe' }] });
    expect(importJsonLd({ '@type': 'Recipe', name: 'Rien' }, { language: fr })).toMatchObject({ status: 'failed', diagnostics: [{ code: 'empty-recipe' }] });
    expect(importJsonLd(crepes(), { language: fr, metadata: { published: { day: '6/12/2026' } } })).toMatchObject({
      status: 'failed',
      diagnostics: [{ code: 'invalid-metadata' }],
    });
  });

  it('exports back to Schema.org what the source states', async () => {
    const result = importJsonLd(crepes(), { language: fr });
    if (result.status !== 'converted') throw new Error('not converted');
    const composed = await composeSource(result.gram);
    const exported = exportSchemaOrgRecipe(composed);
    if (exported.status !== 'exported') throw new Error('not exported');
    const source = JSON.parse(crepes())['@graph'][1];

    expect(exported.value).toMatchObject({
      name: source.name,
      description: source.description,
      recipeYield: source.recipeYield,
      prepTime: 'PT10M',
      cookTime: 'PT30M',
      totalTime: 'PT1H40M',
      recipeCategory: source.recipeCategory,
      recipeCuisine: source.recipeCuisine,
      keywords: source.keywords,
      author: [{ '@type': 'Person', name: 'Ana' }],
      inLanguage: 'fr',
    });
    // Two differences, each from a step of the chain and not a loss: the declaration line of the
    // ingredient no step names is a step of the Gram, which the exporter publishes as one; and the
    // exporter writes timers as Gram formats them.
    const step = (text: string) => ({ '@type': 'HowToStep', text });
    expect(exported.value.recipeInstructions).toEqual([
      {
        '@type': 'HowToSection',
        name: 'Pâte',
        itemListElement: [
          step('sel'),
          step('Verser la farine dans un saladier et ajouter les œufs.'),
          step('Ajouter le lait petit à petit en fouettant, puis le beurre.'),
          step('Laisser reposer 1 h.'),
        ],
      },
      { '@type': 'HowToSection', name: 'Cuisson', itemListElement: [step('Cuire les crêpes 1-2 min de chaque côté dans une poêle chaude.')] },
    ]);
    // Gram's shopping list: in order of first use, as quantity and registry name.
    expect(exported.value.recipeIngredient).toEqual(['1 pincée sel', '250 g farine', '4 œufs', '50 cl lait', '30 g beurre fondu']);
  });
});
