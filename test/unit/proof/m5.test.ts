/**
 * The M5 proof of ADR-0001: one recipe, written by hand in French and in English, as an HTML
 * fragment and as Schema.org JSON-LD, goes through the two independent import adapters and the
 * Schema.org exporter, through the libraries and through `gram-convert`, with the same results.
 * The negative cases (no recipe, an ambiguous ingredient line, a missing or broken adapter) end
 * the same way in both languages. Dependency isolation is `test/package/install.test.ts`.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { exportSchemaOrgRecipe } from '@wordpress-to-gram/export-schema-org';
import { main, type MainIo } from '@wordpress-to-gram/gram-convert';
import { languagePack } from '@wordpress-to-gram/import-core';
import { importHtml } from '@wordpress-to-gram/import-html';
import { importJsonLd } from '@wordpress-to-gram/import-jsonld';
import { loadRecipe } from '../../support/gram-files.js';

const proof = 'test/fixtures/proof';
const work = mkdtempSync(join(tmpdir(), 'wp2gram-m5-'));
afterAll(() => rmSync(work, { recursive: true, force: true }));

async function run(argv: string[], load?: MainIo['load']) {
  let stdout = '';
  let stderr = '';
  const io: MainIo = { stdout: (s) => (stdout += s), stderr: (s) => (stderr += s) };
  if (load) io.load = load;
  const code = await main(argv, io);
  return { code, stdout, stderr };
}

/** The Gram text without its frontmatter: what the two sources share. */
const body = (gram: string) => gram.replace(/^---\n[\s\S]*?\n---\n/, '');

const RECIPES = [
  {
    language: 'fr',
    html: `${proof}/fr/gateau.html`,
    jsonld: `${proof}/fr/gateau.json`,
    ingredients: ['125 g yaourt nature', '150 g sucre', '3 œufs', '250 g farine', '1 sachet levure', '50 ml huile'],
    ambiguous: { line: '1 oignon, 2 échalotes', code: 'ingredient-possible-list' },
  },
  {
    language: 'en',
    html: `${proof}/en/cake.html`,
    jsonld: `${proof}/en/cake.json`,
    ingredients: ['125 g plain yogurt', '150 g sugar', '3 eggs', '250 g flour', '1 sachet baking powder', '50 ml oil'],
    ambiguous: { line: '2 tbsp parsley, basil and chives', code: 'ingredient-possible-list' },
  },
] as const;

describe.each(RECIPES)('M5 proof, $language', (recipe) => {
  const pack = languagePack(recipe.language);
  const fromHtml = importHtml(readFileSync(recipe.html, 'utf8'), { language: pack });
  const fromJsonLd = importJsonLd(readFileSync(recipe.jsonld, 'utf8'), { language: pack });

  /** Writes a converted Gram text to its own folder and exports it, through the library and the CLI. */
  async function exported(name: string, gram: string) {
    const dir = mkdtempSync(join(work, `${recipe.language}-${name}-`));
    writeFileSync(join(dir, 'recipe.gram'), gram);
    const library = exportSchemaOrgRecipe(await loadRecipe(dir, 'recipe.gram'));
    const cli = await run(['export', 'schema-org', join(dir, 'recipe.gram'), '--json']);
    return { library, cli };
  }

  it('imports the HTML fragment through the library and the CLI alike: converted, valid, faithful', async () => {
    const cli = await run(['import', 'html', recipe.html, '--language', recipe.language, '--json']);

    expect(cli.code).toBe(0);
    expect(JSON.parse(cli.stdout)).toEqual(fromHtml);
    expect(fromHtml).toMatchObject({ status: 'converted', validity: 'valid', fidelity: 'faithful', losses: [] });
  });

  it('imports the JSON-LD through the library and the CLI alike: converted, valid, faithful', async () => {
    const cli = await run(['import', 'jsonld', recipe.jsonld, '--language', recipe.language, '--json']);

    expect(cli.code).toBe(0);
    expect(JSON.parse(cli.stdout)).toEqual(fromJsonLd);
    expect(fromJsonLd).toMatchObject({ status: 'converted', validity: 'valid', fidelity: 'faithful', losses: [] });
  });

  it('writes the same steps from both sources; only what JSON-LD states besides goes to the frontmatter', () => {
    if (fromHtml.status !== 'converted' || fromJsonLd.status !== 'converted') throw new Error('not converted');

    expect(body(fromJsonLd.gram)).toBe(body(fromHtml.gram));
    expect(fromJsonLd.gram).toMatch(/\nprep_time: '10 min'\ncook_time: '35 min'\n/);
    expect(fromHtml.gram).not.toMatch(/prep_time|cook_time|title/);
  });

  it.each(['html', 'jsonld'] as const)('exports the recipe imported from %s, through the library and the CLI alike', async (source) => {
    const imported = source === 'html' ? fromHtml : fromJsonLd;
    if (imported.status !== 'converted') throw new Error('not converted');
    const { library, cli } = await exported(source, imported.gram);

    expect(cli.code).toBe(0);
    expect(JSON.parse(cli.stdout)).toEqual(library);
    expect(library).toMatchObject({ status: 'exported', diagnostics: [], losses: [] });
    if (library.status !== 'exported') throw new Error('not exported');
    expect(library.value).toMatchObject({ inLanguage: recipe.language, recipeYield: ['6'], recipeIngredient: recipe.ingredients });
  });

  it('gives back the JSON-LD source ingredients, steps and yield after import then export', async () => {
    if (fromJsonLd.status !== 'converted') throw new Error('not converted');
    const { library } = await exported('round-trip', fromJsonLd.gram);
    if (library.status !== 'exported') throw new Error('not exported');
    const source = JSON.parse(readFileSync(recipe.jsonld, 'utf8')) as {
      name: string;
      description: string;
      prepTime: string;
      cookTime: string;
      recipeInstructions: { text: string }[];
    };
    const value = library.value as { recipeInstructions: { text: string }[] };

    expect(library.value).toMatchObject({ name: source.name, description: source.description, prepTime: source.prepTime, cookTime: source.cookTime });
    // Gram writes its own spelling of temperatures, durations and apostrophes, nothing else.
    const spelled = (text: string) => text.replace(/(\d)\s?°C/g, '$1 °C').replace(/ minutes\./g, ' min.').replace(/’/g, "'");
    expect(value.recipeInstructions.map((s) => s.text)).toEqual(source.recipeInstructions.map((s) => spelled(s.text)));
  });

  describe('negative cases', () => {
    it('fails with exit code 1 on an HTML fragment that holds no recipe, and on JSON-LD with no Recipe', async () => {
      const article = join(work, `${recipe.language}-article.html`);
      writeFileSync(article, '<p>A few words about the garden.</p>\n<p>Nothing to cook today.</p>\n');
      const notRecipe = join(work, `${recipe.language}-article.json`);
      writeFileSync(notRecipe, JSON.stringify({ '@context': 'https://schema.org', '@type': 'Article', headline: 'Garden' }));

      const html = await run(['import', 'html', article, '--language', recipe.language, '--json']);
      const jsonld = await run(['import', 'jsonld', notRecipe, '--language', recipe.language, '--json']);

      expect([html.code, jsonld.code]).toEqual([1, 1]);
      expect(JSON.parse(html.stdout)).toEqual(importHtml(readFileSync(article, 'utf8'), { language: pack }));
      expect(JSON.parse(html.stdout)).toMatchObject({ status: 'failed', diagnostics: [{ code: 'no-ingredient-group', severity: 'error' }] });
      expect(JSON.parse(jsonld.stdout)).toEqual(importJsonLd(readFileSync(notRecipe, 'utf8'), { language: pack }));
      expect(JSON.parse(jsonld.stdout)).toMatchObject({ status: 'failed' });
    });

    it('converts an ambiguous ingredient line as written and reports it for review, statuses unchanged', async () => {
      const file = join(work, `${recipe.language}-ambiguous.html`);
      const source = readFileSync(recipe.html, 'utf8').replace('</ul>', `<li>${recipe.ambiguous.line}</li>\n</ul>`);
      writeFileSync(file, source);
      const cli = await run(['import', 'html', file, '--language', recipe.language, '--json']);
      const result = JSON.parse(cli.stdout) as ReturnType<typeof importHtml>;

      expect(cli.code).toBe(0);
      expect(result).toEqual(importHtml(source, { language: pack }));
      expect(result.diagnostics.filter((d) => d.severity === 'info')).toEqual([
        expect.objectContaining({ code: recipe.ambiguous.code, message: expect.stringContaining(recipe.ambiguous.line) }),
      ]);
      expect(result).toMatchObject({ status: 'converted', validity: 'valid' });
    });

    it.each([
      ['html', '@wordpress-to-gram/import-html'],
      ['jsonld', '@wordpress-to-gram/import-jsonld'],
      ['schema-org', '@wordpress-to-gram/export-schema-org'],
    ] as const)('exits with 3 when the %s adapter is not installed, and with 4 when it is broken', async (format, pkg) => {
      const argv =
        format === 'schema-org'
          ? ['export', format, 'test/fixtures/gram-convert/tarte.gram', '--json']
          : ['import', format, format === 'html' ? recipe.html : recipe.jsonld, '--language', recipe.language, '--json'];
      const missing = await run(argv, () =>
        Promise.reject(Object.assign(new Error(`Cannot find package '${pkg}' imported from /x/main.js`), { code: 'ERR_MODULE_NOT_FOUND' })),
      );
      const broken = await run(argv, () => Promise.resolve({}));

      expect([missing.code, broken.code]).toEqual([3, 4]);
      expect(JSON.parse(missing.stdout)).toMatchObject({ status: 'failed', diagnostics: [{ code: 'adapter-missing', package: pkg }] });
      expect(JSON.parse(broken.stdout)).toMatchObject({ status: 'failed', diagnostics: [{ code: 'adapter-broken', package: pkg }] });
    });
  });
});
