import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { exportSchemaOrgRecipe } from '@gram-convert/export-schema-org';
import { languagePack } from '@gram-convert/import-core';
import { importJsonLd } from '@gram-convert/import-jsonld';
import { composeSource } from '../../support/gram-files.js';

const fr = languagePack('fr');

/**
 * Google's Recipe metadata across a migration (#100): a hand-written `Recipe` stating every
 * property Google reads (https://developers.google.com/search/docs/appearance/structured-data/recipe),
 * imported to Gram, then exported back to Schema.org by `@gram-convert/export-schema-org`, the
 * exporter astro-gram publishes with. Each value of the source is either published again, equal,
 * or reported as a loss at its exact JSON Pointer, with its reason: nothing is dropped silently,
 * and the export states nothing the source does not. `docs/recipe-metadata-fidelity.md` records
 * the same matrix and who owns each gap.
 */
const source = readFileSync(new URL('../../fixtures/jsonld/google-recipe.json', import.meta.url), 'utf8');
/** The page URL the site gives the exporter: a source step URL is provenance, never this. */
const PAGE = 'https://example.test/gateau-au-yaourt/';

/** Source values published again, as the export states them. */
const CARRIED: Record<string, unknown> = {
  name: 'Gâteau au yaourt',
  description: 'Un gâteau moelleux, mesuré au pot de yaourt.',
  // The same instant, in UTC: Gram's `published` holds an instant, `date` its day.
  datePublished: '2024-03-02T08:15:00Z',
  dateModified: '2024-04-10',
  inLanguage: 'fr-FR',
  recipeCategory: 'Dessert',
  recipeCuisine: 'Française',
  keywords: 'gâteau, yaourt, goûter',
  recipeYield: ['8', '1 gâteau de 22 cm'],
  prepTime: 'PT15M',
  cookTime: 'PT35M',
  totalTime: 'PT50M',
  author: [
    { '@type': 'Person', name: 'Ana' },
    // Gram's `author` is a list of names: the exporter publishes each as a Person, which is why
    // the import reports the Organization's type as a loss (below).
    { '@type': 'Person', name: "Carnet d'essai" },
  ],
};

/** Source values the migration cannot carry, by JSON Pointer, with the loss reason. */
const LOST: Record<string, string> = {
  '/image/0/width': 'unmapped',
  '/image/0/height': 'unmapped',
  '/image/1': 'list',
  '/author/0/url': 'unmapped',
  '/author/0/sameAs': 'unmapped',
  '/author/1/@type': 'type',
  '/recipeCuisine/1': 'list',
  '/aggregateRating': 'unmapped',
  '/nutrition': 'unmapped',
  '/video': 'unmapped',
  // A step name saying more than the start of its text; "Cuire", the start of the second
  // step's text, says nothing more and is no loss.
  '/recipeInstructions/0/name': 'stepName',
  '/recipeInstructions/0/url': 'unmapped',
  '/recipeInstructions/0/image': 'unmapped',
  '/recipeInstructions/1/url': 'unmapped',
  '/recipeInstructions/1/video': 'unmapped',
};

async function migrate() {
  const imported = importJsonLd(source, { language: fr });
  if (imported.status !== 'converted') throw new Error(JSON.stringify(imported.diagnostics));
  const exported = exportSchemaOrgRecipe(await composeSource(imported.gram), { url: PAGE });
  if (exported.status !== 'exported') throw new Error(JSON.stringify(exported.diagnostics));
  return { imported, exported };
}

describe('Google Recipe metadata across a JSON-LD migration (#100)', () => {
  it('imports a valid, faithful draft', async () => {
    const { imported } = await migrate();
    expect([imported.validity, imported.fidelity]).toEqual(['valid', 'faithful']);
    expect(imported.diagnostics).toEqual([]);
  });

  it('publishes each carried value again, equal', async () => {
    const { exported } = await migrate();
    for (const [key, value] of Object.entries(CARRIED)) expect(exported.value[key as keyof typeof exported.value], key).toEqual(value);
  });

  it('reports every other value as a loss at its JSON Pointer, and nothing else', async () => {
    const { imported } = await migrate();
    const located = imported.losses.map((l) => [l.location?.kind === 'pointer' ? l.location.pointer : null, l.reason]);
    expect(Object.fromEntries(located)).toEqual(LOST);
    expect(located).toHaveLength(Object.keys(LOST).length);
  });

  it('leaves no source property unaccounted for', async () => {
    const recipe = JSON.parse(source) as Record<string, unknown>;
    // What the migration rebuilds rather than copies, each checked elsewhere: the ingredients
    // and steps (Gram's shopping list and steps, `import.test.ts`), the image (the site's to
    // publish: astro-gram resolves it) and the page URL (the site's).
    const rebuilt = new Set(['recipeIngredient', 'recipeInstructions', 'image', 'url']);
    const lostTop = new Set(Object.keys(LOST).map((p) => p.split('/')[1]));
    const unaccounted = Object.keys(recipe).filter((k) => !k.startsWith('@') && !(k in CARRIED) && !rebuilt.has(k) && !lostTop.has(k));
    expect(unaccounted).toEqual([]);
  });

  it('publishes nothing the source does not state', async () => {
    const { exported } = await migrate();
    // `isBasedOn` is the source URL (Gram's `source`), `url` the page the site gave.
    const own = new Set(['@context', '@type', 'recipeIngredient', 'recipeInstructions', 'isBasedOn', 'url']);
    expect(Object.keys(exported.value).filter((k) => !own.has(k) && !(k in CARRIED))).toEqual([]);
    expect(exported.value.isBasedOn).toEqual([PAGE]);
    expect(exported.value.url).toBe(PAGE);
    // The rebuilt values: Gram's shopping list and steps (their text is checked in import.test.ts).
    expect(exported.value.recipeIngredient).toEqual(['1 pot de yaourt nature', '3 œufs', '150 g sucre', '200 g farine']);
    expect(exported.value.recipeInstructions).toEqual([
      { '@type': 'HowToStep', text: 'Mélanger le yaourt, les œufs et le sucre, puis ajouter la farine.' },
      { '@type': 'HowToStep', text: 'Cuire 35 min à 180 °C.' },
    ]);
    // A step published by the exporter carries no name, image, video or source URL.
    for (const step of exported.value.recipeInstructions ?? []) expect(Object.keys(step).sort()).toEqual(['@type', 'text']);
  });

  it('keeps the source image as the Gram image, for the site to publish', async () => {
    const { imported, exported } = await migrate();
    expect(imported.gram).toContain("image: 'https://example.test/media/gateau-1x1.jpg'");
    expect(exported.losses).toContainEqual({ what: 'frontmatter image: "https://example.test/media/gateau-1x1.jpg"', reason: 'needsOption' });
  });
});
