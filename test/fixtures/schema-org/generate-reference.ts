// The parity reference of the exporter: astro-gram's JSON-LD for every fixture entry, with the
// site options of `SITE` and `SITE_EMPTY`, and its diagnostics (`durationIssues`,
// `richResultGaps`). Run from an astro-gram checkout (bun install first), never from this
// repository, and name the output after the commit:
//   node --experimental-strip-types generate-reference.ts <this folder> astro-gram-<commit>.json
import { readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { compileGramFile } from './src/compile.ts';
import { durationIssues, recipeToJsonLd, richResultGaps } from './src/json-ld.ts';

/** Every publication option a site sets, filled. Mirrored by the parity test. */
const SITE = {
  url: 'https://example.com/r/?q=1#top',
  description: 'A summary the site writes',
  author: ['Ada', 'Grace'],
  image: ['https://example.com/a.jpg', 'https://example.com/b.jpg'],
  datePublished: new Date('2026-12-06T08:30:00Z'),
  dateModified: '2026-12-07T09:00:00+01:00',
};
/** Every publication option a site sets, emptied: each leaves its property out. */
const SITE_EMPTY = { description: '', author: [] as string[], datePublished: '', dateModified: '' };

const [fixtures, out] = process.argv.slice(2) as [string, string];
const entries: string[] = [];
const walk = (dir: string) => {
  for (const name of readdirSync(dir).sort()) {
    if (name.startsWith('_') || name.startsWith('.')) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (name.endsWith('.gram')) entries.push(path);
  }
};
walk(fixtures);
const result: Record<string, unknown> = {};
for (const file of entries) {
  const rel = relative(fixtures, file);
  const root = join(fixtures, rel.split('/')[0]!);
  const { recipe, diagnostics } = await compileGramFile(file, { root });
  const errors = diagnostics.filter((d) => d.severity === 'error').map((d) => d.code);
  const run = (f: () => unknown) => { try { return f(); } catch (e) { return { error: (e as Error).message }; } };
  result[rel] = {
    errors,
    default: run(() => recipeToJsonLd(recipe)),
    locale_fr: run(() => recipeToJsonLd({ ...recipe, astroGram: { lang: 'fr' } })),
    computed: run(() => recipeToJsonLd(recipe, { durations: 'computed' })),
    steps: run(() => recipeToJsonLd(recipe, { url: 'https://example.com/r/', stepIdPrefix: 'r' })),
    site: run(() => recipeToJsonLd(recipe, SITE)),
    site_empty: run(() => recipeToJsonLd(recipe, SITE_EMPTY)),
    durationIssues: run(() => durationIssues(recipe).map((issue) => issue.key)),
    richResultGaps: run(() => richResultGaps(recipeToJsonLd(recipe))),
  };
}
writeFileSync(out, JSON.stringify(result, null, 2) + '\n');
console.log(entries.length, 'entries');
