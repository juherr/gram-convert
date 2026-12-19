// The parity reference of the exporter: astro-gram's JSON-LD for every fixture entry. Run from an
// astro-gram checkout at 567f1d7 (bun install first), never from this repository:
//   node --experimental-strip-types generate-reference.ts <this folder> astro-gram-567f1d7.json
import { readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { compileGramFile } from './src/compile.ts';
import { recipeToJsonLd } from './src/json-ld.ts';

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
  };
}
writeFileSync(out, JSON.stringify(result, null, 2) + '\n');
console.log(entries.length, 'entries');
