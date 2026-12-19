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
 * The differences from astro-gram, each reviewed: `normalize` turns astro-gram's value into the
 * exporter's for exactly that difference, and must change it in every mode, so the entry is still
 * compared whole and the difference cannot vanish unnoticed.
 */
const REVIEWED_DIFFERENCES: Record<string, { why: string; normalize: (astroGram: string) => string }> = {
  // astro-gram reads a mention's name in the ingredient registry first, so `#Pan` beside
  // `@pan{1}` (same id) reads `pan`, while its own GramSteps, by `tokenKind`, shows `Pan`.
  'differences/cookware-id.gram': {
    why: 'a piece of cookware sharing an id with an ingredient is named from the cookware registry',
    normalize: (json) => json.replace('"Bake pan slices in the pan."', '"Bake pan slices in the Pan."'),
  },
};

describe('parity with astro-gram 567f1d7', () => {
  it('covers every fixture entry', () => {
    expect(Object.keys(reference).length).toBeGreaterThanOrEqual(30);
  });

  it.each(Object.keys(reference))('%s', async (entry) => {
    const [project = '', ...rest] = entry.split('/');
    const recipe = await loadRecipe(join(fixtures, project), rest.join('/'));
    const difference = REVIEWED_DIFFERENCES[entry];
    for (const [mode, options] of Object.entries(modes)) {
      const result = exportSchemaOrgRecipe(recipe, options);
      const astroGram = JSON.stringify(reference[entry]?.[mode]);
      const expected = difference ? difference.normalize(astroGram) : astroGram;
      if (difference) expect(expected, `${entry} (${mode}): ${difference.why}`).not.toBe(astroGram);
      expect(result.status, mode).toBe('exported');
      expect(result.status === 'exported' ? result.value : undefined, `${entry} (${mode})`).toEqual(JSON.parse(expected));
    }
  });

  it('lists only differences of entries the reference holds', () => {
    expect(Object.keys(REVIEWED_DIFFERENCES).filter((entry) => !(entry in reference))).toEqual([]);
  });
});
