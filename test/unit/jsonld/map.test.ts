import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { languagePack, type SourceMetadata } from '@wordpress-to-gram/import-core';
import { mapJsonLdRecipe, readJsonLd, type JsonLdDraft } from '@wordpress-to-gram/import-jsonld';

const fr = languagePack('fr');

function map(input: unknown, metadata?: SourceMetadata): JsonLdDraft {
  const read = readJsonLd(input);
  if (read.status !== 'read') throw new Error(JSON.stringify(read.diagnostics));
  return mapJsonLdRecipe(read.recipe, { language: fr, ...(metadata ? { metadata } : {}) });
}
const recipe = (extra: Record<string, unknown>) => ({ '@type': 'Recipe', ...extra });
const body = (gram: string) => gram.slice(gram.indexOf('\n---\n') + 5).trim();
const pointer = (p: string) => ({ kind: 'pointer', pointer: p });

describe('mapJsonLdRecipe', () => {
  it('maps a recipe with sections, yields, durations and properties', () => {
    const draft = map(readFileSync('test/fixtures/jsonld/crepes.json', 'utf8'));

    expect(draft.gram).toBe(`---
title: 'Crêpes de la Chandeleur'
category: 'Dessert'
tags: ['crêpes', 'chandeleur']
language: fr
portions: 12
description: 'Des crêpes fines et souples.'
cuisine: 'Française'
author: ['Ana']
prep_time: '10 min'
cook_time: '30 min'
total_time: '1 h 40 min'
---

## Pâte

@sel{1 pincée}

Verser la @farine{250 g} dans un saladier et ajouter les @œufs{4}.

Ajouter le @lait{50 cl} petit à petit en fouettant, puis le @beurre fondu:beurre{30 g}.

Laisser reposer ~_{1 heure}.

## Cuisson

Cuire les crêpes ~_{1-2 minutes} de chaque côté dans une poêle chaude.
`);
    expect(draft.article).toBe('\n');
    expect(draft.losses).toEqual([{ what: 'placement of "1 pincée de sel"', reason: 'noGrouping', location: pointer('/@graph/1/recipeIngredient/3') }]);
    expect(draft.review.additions).toEqual([{ text: 'sel', reason: 'leading step declaring recipeIngredient entries no instruction names' }]);
    expect(draft.review.interpretations).toEqual([{ source: 'crêpes, chandeleur', as: 'tags', reason: 'keywords split at commas' }]);
  });

  it('writes no section heading when the source has none, and an untitled one after a section', () => {
    // The apostrophe before a mention is written plain, as on the HTML path (normalizeTypography).
    expect(body(map(recipe({ recipeIngredient: ['1 œuf'], recipeInstructions: ['Battre l’œuf.', 'Cuire.'] })).gram)).toBe("Battre l'@œuf{1}.\n\nCuire.");
    const mixed = map(recipe({ recipeInstructions: ['Préchauffer.', { '@type': 'HowToSection', name: 'Pâte', itemListElement: ['Pétrir.'] }, 'Cuire.'] }));

    expect(body(mixed.gram)).toBe('Préchauffer.\n\n## Pâte\n\nPétrir.\n\n##\n\nCuire.');
  });

  it('moves a step Gram cannot hold and the tips to the article', () => {
    const draft = map(
      recipe({
        recipeInstructions: ['Voir https://example.com/pate pour la pâte.', 'Cuire.', { '@type': 'HowToTip', text: 'Se garde *deux* jours.' }],
      }),
    );

    expect(body(draft.gram)).toBe('Cuire.');
    expect(body(draft.article)).toBe('Voir https://example.com/pate pour la pâte.\n\nSe garde \\*deux\\* jours.');
    expect(draft.review.movedToArticle).toEqual([{ source: 'Voir https://example.com/pate pour la pâte.', reason: 'links or Gram-reserved characters cannot live in Gram text' }]);
  });

  it('keeps the caller’s metadata and reports the source values it replaces', () => {
    const draft = map(recipe({ name: 'Tarte', url: 'https://example.com/tarte', recipeInstructions: ['Cuire.'] }), { title: 'Tarte aux pommes' });

    expect(draft.metadata).toEqual({ title: 'Tarte aux pommes', sourceUrl: 'https://example.com/tarte' });
    expect(draft.losses).toEqual([{ what: 'name "Tarte"', reason: 'overridden', location: pointer('/name') }]);
  });

  it('reads a day or a zoned date-time, and reports another date', () => {
    expect(map(recipe({ datePublished: '2026-12-06', dateModified: '2026-12-07T08:30:00+01:00', recipeInstructions: ['Cuire.'] })).metadata).toEqual({
      published: { day: '2026-12-06' },
      updated: { day: '2026-12-07', instant: '2026-12-07T07:30:00Z' },
    });
    expect(map(recipe({ datePublished: '2026-12-06T08:30', recipeInstructions: ['Cuire.'] })).losses).toEqual([
      { what: 'datePublished "2026-12-06T08:30"', reason: 'notIsoDate', location: pointer('/datePublished') },
    ]);
  });

  it('writes a whole-number yield as portions, another as makes, and reports what it cannot say', () => {
    expect(map(recipe({ recipeYield: '1 tarte de 24 cm', recipeInstructions: ['Cuire.'] })).yields).toEqual({ makes: '1 tarte de 24 cm' });
    const draft = map(recipe({ recipeYield: ['6', '6 parts', '1 tarte'], prepTime: 'PT0M', cookTime: 'P1W', recipeInstructions: ['Cuire.'] }));

    expect(draft.yields).toEqual({ portions: '6' });
    expect(draft.extras).toEqual({});
    expect(draft.losses).toEqual([
      { what: 'prepTime "PT0M"', reason: 'zero', location: pointer('/prepTime') },
      { what: 'cookTime "P1W"', reason: 'calendarUnit', location: pointer('/cookTime') },
      { what: 'yield "1 tarte"', reason: 'list', location: pointer('/recipeYield/2') },
    ]);
  });

  it('warns when the recipe states another language than the pack’s', () => {
    expect(map(recipe({ inLanguage: 'en-GB', recipeInstructions: ['Cuire.'] })).diagnostics).toEqual([
      expect.objectContaining({ code: 'language-mismatch', severity: 'warning', location: pointer('/inLanguage') }),
    ]);
    expect(map(recipe({ inLanguage: 'fr-FR', recipeInstructions: ['Cuire.'] })).diagnostics).toEqual([]);
  });

  it('keeps an ingredient Gram cannot declare in the article, and reports an unplaced "+" quantity', () => {
    const draft = map(recipe({ recipeIngredient: ['2 c. à s. de sucre {vanillé}', '100 g de beurre + 20 g'], recipeInstructions: ['Fondre le beurre.'] }));

    expect(body(draft.gram)).toBe('Fondre le @beurre{100 g}.');

    expect(body(draft.article)).toBe('- 2 c. à s. de sucre {vanillé}');
    expect(draft.losses).toEqual([
      expect.objectContaining({ reason: 'reservedCharacter', location: pointer('/recipeIngredient/0') }),
      expect.objectContaining({ reason: 'plusQuantity', location: pointer('/recipeIngredient/1') }),
    ]);
  });

  it('reports the name of a section left without a step', () => {
    const draft = map(recipe({ recipeInstructions: [{ '@type': 'HowToSection', name: 'Service', itemListElement: ['Voir https://example.com'] }, 'Cuire.'] }));

    expect(draft.losses).toEqual([{ what: 'section name "Service"', reason: 'noSteps', location: pointer('/recipeInstructions/0/name') }]);
  });
});
