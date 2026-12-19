import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { exportSchemaOrgRecipe, type SchemaOrgOptions } from '@wordpress-to-gram/export-schema-org';
import { loadRecipe } from '../../support/gram-files.js';

/**
 * ADR-0001 stage 5: the exporter against astro-gram's own JSON-LD, generated at 567f1d7 by
 * `test/fixtures/schema-org/generate-reference.ts` for every fixture entry and four option sets.
 * Equal as JSON values (key order aside); astro-gram's `stepIdPrefix` is the `stepUrl` below.
 */
const fixtures = 'test/fixtures/schema-org';
const reference: Record<string, Record<string, unknown>> = JSON.parse(readFileSync(join(fixtures, 'astro-gram-567f1d7.json'), 'utf8'));
const modes: Record<string, SchemaOrgOptions> = {
  default: {},
  locale_fr: { locale: 'fr' },
  computed: { computedDurations: true },
  steps: { url: 'https://example.com/r/', stepUrl: (n) => `https://example.com/r/#r-step-${n}` },
};

/**
 * The differences from astro-gram, each reviewed: the entry, then what astro-gram gives and what
 * the exporter gives instead, in the default mode.
 */
const REVIEWED_DIFFERENCES: Record<string, { why: string; astroGram: unknown; exporter: unknown }> = {
  // astro-gram reads a mention's name in the ingredient registry first, so `#Pan` beside
  // `@pan{1}` (same id) reads `pan`, while its own GramSteps, by `tokenKind`, shows `Pan`.
  'differences/cookware-id.gram': {
    why: 'a piece of cookware sharing an id with an ingredient is named from the cookware registry',
    astroGram: [{ '@type': 'HowToStep', text: 'Bake pan slices in the pan.' }],
    exporter: [{ '@type': 'HowToStep', text: 'Bake pan slices in the Pan.' }],
  },
};

describe('parity with astro-gram 567f1d7', () => {
  it('covers every fixture entry', () => {
    expect(Object.keys(reference).length).toBeGreaterThanOrEqual(30);
  });

  it.each(Object.keys(reference).filter((entry) => !(entry in REVIEWED_DIFFERENCES)))('%s', async (entry) => {
    const [project = '', ...rest] = entry.split('/');
    const recipe = await loadRecipe(join(fixtures, project), rest.join('/'));
    for (const [mode, options] of Object.entries(modes)) {
      const result = exportSchemaOrgRecipe(recipe, options);
      expect(result.status, mode).toBe('exported');
      expect(result.status === 'exported' ? result.value : undefined, `${entry} (${mode})`).toEqual(reference[entry]?.[mode]);
    }
  });

  it.each(Object.entries(REVIEWED_DIFFERENCES))('differs as reviewed on %s', async (entry, { astroGram, exporter }) => {
    const [project = '', ...rest] = entry.split('/');
    const result = exportSchemaOrgRecipe(await loadRecipe(join(fixtures, project), rest.join('/')));
    const astroGramDefault = reference[entry]?.['default'];

    expect(typeof astroGramDefault === 'object' && astroGramDefault !== null && 'recipeInstructions' in astroGramDefault ? astroGramDefault.recipeInstructions : undefined).toEqual(astroGram);
    expect(result.status === 'exported' ? result.value.recipeInstructions : undefined).toEqual(exporter);
  });
});
