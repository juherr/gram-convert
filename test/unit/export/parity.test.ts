import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { exportSchemaOrgRecipe, type SchemaOrgOptions } from '@gram-convert/export-schema-org';
import { loadRecipe } from '../../support/gram-files.js';

/**
 * The exporter against astro-gram's own JSON-LD (#110, after ADR-0001 stage 5), generated at
 * astro-gram a15b8b6 (Gram 1.7.1; its JSON-LD code is unchanged since 567f1d7, where the
 * exporter was ported from) by `test/fixtures/schema-org/generate-reference.ts`, for every
 * fixture entry, six option sets and two diagnostics. Equal as JSON values (key order aside);
 * astro-gram's `stepIdPrefix` is the `stepUrl` below, its loader language (`astroGram.lang`) the
 * `locale`. The comparison covers metadata precedence (`site`, `site_empty` over the
 * frontmatter), dates (`dates/`), durations (`durations/`, `computed`), sections, alternatives,
 * quantities (`quantities/`, `alternatives/`, `optional/`), localization (`locale_fr`,
 * `json-ld-locale/`, `language-list/`) and step URLs (`steps`).
 */
const fixtures = 'test/fixtures/schema-org';
const REFERENCE = 'astro-gram-a15b8b6.json';
const reference: Record<string, Record<string, unknown>> = JSON.parse(readFileSync(join(fixtures, REFERENCE), 'utf8'));
const modes: Record<string, SchemaOrgOptions> = {
  default: {},
  locale_fr: { locale: 'fr' },
  computed: { computedDurations: true },
  steps: { url: 'https://example.com/r/', stepUrl: (n) => `https://example.com/r/#r-step-${n}` },
  // The `SITE` and `SITE_EMPTY` options of generate-reference.ts.
  site: {
    url: 'https://example.com/r/?q=1#top',
    description: 'A summary the site writes',
    author: ['Ada', 'Grace'],
    image: ['https://example.com/a.jpg', 'https://example.com/b.jpg'],
    datePublished: new Date('2026-12-06T08:30:00Z'),
    dateModified: '2026-12-07T09:00:00+01:00',
  },
  site_empty: { description: '', author: [], datePublished: '', dateModified: '' },
};

/** The duration keys of the frontmatter (astro-gram's `DURATION_KEYS`). */
const DURATION_KEYS = ['prep_time', 'cook_time', 'total_time'];

/**
 * The differences from astro-gram, each reviewed: `normalize` turns astro-gram's value into the
 * exporter's for exactly that difference, and must change it in every mode it names (all by
 * default; the others compare as they are), so the entry is still compared whole and the
 * difference cannot vanish unnoticed.
 */
const REVIEWED_DIFFERENCES: Record<string, { why: string; normalize: (astroGram: string) => string; modes?: readonly string[] }> = {
  // astro-gram reads a mention's name in the ingredient registry first, so `#Pan` beside
  // `@pan{1}` (same id) reads `pan`, while its own GramSteps, by `tokenKind`, shows `Pan`.
  'differences/cookware-id.gram': {
    why: 'a piece of cookware sharing an id with an ingredient is named from the cookware registry',
    normalize: (json) => json.replace('"Bake pan slices in the pan."', '"Bake pan slices in the Pan."'),
  },
  // astro-gram's isIsoDate accepts a date-time without a zone; the exporter's needs `Z` or an
  // offset (PR #91), so it leaves the date out and reports it as a loss. The site options
  // replace the frontmatter date, so `site` and `site_empty` agree. Not parity: a compatibility
  // decision astro-gram#220 records (docs/schema-org-parity.md).
  'differences/zoneless-date.gram': {
    why: 'a frontmatter date-time without a zone names no instant: left out, as a loss',
    normalize: (json) => json.replace(',"datePublished":"2026-12-06T08:30:00"', ''),
    modes: ['default', 'locale_fr', 'computed', 'steps'],
  },
};

describe(`parity with astro-gram (${REFERENCE})`, () => {
  it('covers every fixture entry', () => {
    expect(Object.keys(reference).length).toBeGreaterThanOrEqual(30);
  });

  it.each(Object.keys(reference))('%s', async (entry) => {
    const [project = '', ...rest] = entry.split('/');
    const recipe = await loadRecipe(join(fixtures, project), rest.join('/'));
    const reviewed = REVIEWED_DIFFERENCES[entry];
    for (const [mode, options] of Object.entries(modes)) {
      const difference = reviewed && (reviewed.modes ?? Object.keys(modes)).includes(mode) ? reviewed : undefined;
      const result = exportSchemaOrgRecipe(recipe, options);
      const astroGram = JSON.stringify(reference[entry]?.[mode]);
      const expected = difference ? difference.normalize(astroGram) : astroGram;
      if (difference) expect(expected, `${entry} (${mode}): ${difference.why}`).not.toBe(astroGram);
      expect(result.status, mode).toBe('exported');
      expect(result.status === 'exported' ? result.value : undefined, `${entry} (${mode})`).toEqual(JSON.parse(expected));
    }
  });

  // astro-gram's `durationIssues` lists the authored durations its JSON-LD leaves out; the
  // exporter reports each as a loss of that frontmatter key.
  it.each(Object.keys(reference))('%s: reports the durations astro-gram leaves out', async (entry) => {
    const [project = '', ...rest] = entry.split('/');
    const result = exportSchemaOrgRecipe(await loadRecipe(join(fixtures, project), rest.join('/')), {});
    const lost = DURATION_KEYS.filter((key) => result.losses.some((loss) => loss.what.startsWith(`frontmatter ${key}:`)));
    expect(lost.sort()).toEqual([...(reference[entry]?.['durationIssues'] as string[])].sort());
  });

  it('covers durations astro-gram leaves out', () => {
    expect(Object.values(reference).filter((r) => (r['durationIssues'] as string[]).length > 0).length).toBeGreaterThanOrEqual(2);
  });

  it('lists only differences of entries the reference holds', () => {
    expect(Object.keys(REVIEWED_DIFFERENCES).filter((entry) => !(entry in reference))).toEqual([]);
  });
});
