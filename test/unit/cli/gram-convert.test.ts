import { describe, expect, it } from 'vitest';
import { CONVERT_CONTRACT } from '@wordpress-to-gram/core';
import { exportSchemaOrgRecipe, gramConvertAdapter } from '@wordpress-to-gram/export-schema-org';
import { main, type MainIo } from '@wordpress-to-gram/gram-convert';
import { languagePack } from '@wordpress-to-gram/import-core';
import { gramConvertAdapter as htmlAdapter, importHtml } from '@wordpress-to-gram/import-html';
import { gramConvertAdapter as jsonLdAdapter, importJsonLd } from '@wordpress-to-gram/import-jsonld';
import { readFileSync } from 'node:fs';
import { loadRecipe } from '../../support/gram-files.js';

const dir = 'test/fixtures/gram-convert';
const tarte = `${dir}/tarte.gram`;
const PKG = '@wordpress-to-gram/export-schema-org';

/** Runs `gram-convert` in-process; `load` replaces `import()` of the adapter package. */
async function run(argv: string[], load?: MainIo['load']) {
  let stdout = '';
  let stderr = '';
  const io: MainIo = { stdout: (s) => (stdout += s), stderr: (s) => (stderr += s) };
  if (load) io.load = load;
  const code = await main(argv, io);
  return { code, stdout, stderr };
}

/** The error Node gives when `import()` finds no package of that name. */
function notFound(pkg: string): Error {
  return Object.assign(new Error(`Cannot find package '${pkg}' imported from /x/main.js`), { code: 'ERR_MODULE_NOT_FOUND' });
}

describe('gram-convert export schema-org', () => {
  it('prints the exported value, equal to the library result on the composed recipe', async () => {
    const { code, stdout, stderr } = await run(['export', 'schema-org', tarte]);
    const library = exportSchemaOrgRecipe(await loadRecipe(dir, 'tarte.gram'));

    expect(code).toBe(0);
    expect(library.status).toBe('exported');
    expect(JSON.parse(stdout)).toEqual(library.status === 'exported' ? library.value : null);
    expect(stderr).toBe('gram-convert: loss: frontmatter prep_time: "20 min" (unpaired)\n');
  });

  it('prints the whole ExportResult with --json', async () => {
    const { code, stdout } = await run(['export', 'schema-org', tarte, '--json']);

    expect(code).toBe(0);
    expect(JSON.parse(stdout)).toEqual(exportSchemaOrgRecipe(await loadRecipe(dir, 'tarte.gram')));
  });

  it('passes the adapter options, a step url template included', async () => {
    const { code, stdout } = await run([
      'export',
      'schema-org',
      tarte,
      '--url',
      'https://example.com/tarte/',
      '--step-url',
      'https://example.com/tarte/#step-{n}',
      '--author',
      'Ana',
      '--author',
      'Ben',
      '--date-published',
      '2026-12-06',
      '--image',
      'https://example.com/tarte.jpg',
      '--locale',
      'en',
      '--description',
      'Une tarte.',
      '--computed-durations',
    ]);
    const value = JSON.parse(stdout);

    expect(code).toBe(0);
    expect(value).toMatchObject({
      url: 'https://example.com/tarte/',
      author: [
        { '@type': 'Person', name: 'Ana' },
        { '@type': 'Person', name: 'Ben' },
      ],
      datePublished: '2026-12-06',
      image: ['https://example.com/tarte.jpg'],
      description: 'Une tarte.',
      totalTime: expect.stringMatching(/^PT/),
    });
    const urls = value.recipeInstructions.flatMap((section: { itemListElement: { url: string }[] }) => section.itemListElement.map((step) => step.url));
    expect(urls).toEqual(['https://example.com/tarte/#step-1', 'https://example.com/tarte/#step-2', 'https://example.com/tarte/#step-3']);
  });

  it('fails with exit code 1 on an unresolved @use, located in the importing file', async () => {
    const { code, stdout, stderr } = await run(['export', 'schema-org', `${dir}/broken-use.gram`]);
    const json = await run(['export', 'schema-org', `${dir}/broken-use.gram`, '--json']);

    expect(code).toBe(1);
    expect(stdout).toBe('');
    expect(stderr).toMatch(/^gram-convert: error MODULE_NOT_FOUND: .*\(broken-use\.gram:4:1\)\n$/);
    expect(json.code).toBe(1);
    expect(JSON.parse(json.stdout)).toMatchObject({
      status: 'failed',
      diagnostics: [{ code: 'MODULE_NOT_FOUND', location: { kind: 'gram', uri: 'broken-use.gram', line: 4, column: 1 } }],
      losses: [],
    });
  });

  it('fails with exit code 1 on a missing file', async () => {
    const { code, stderr } = await run(['export', 'schema-org', `${dir}/none.gram`]);

    expect(code).toBe(1);
    expect(stderr).toMatch(/MODULE_NOT_FOUND/);
  });

  it.each([
    ['no command', []],
    ['an unknown command', ['convert', 'jsonld', 'x.json']],
    ['an unknown import format', ['import', 'schema-org', tarte]],
    ['no format', ['export']],
    ['an unknown format', ['export', 'pdf', tarte]],
    ['a format named like an Object.prototype property', ['export', 'toString', tarte]],
    ['no file', ['export', 'schema-org']],
    ['two files', ['export', 'schema-org', tarte, tarte]],
    ['an unknown option', ['export', 'schema-org', tarte, '--nope']],
    ['an option without its value', ['export', 'schema-org', tarte, '--url']],
    ['an invalid date', ['export', 'schema-org', tarte, '--date-published', 'hier']],
    ['a step url template without {n}', ['export', 'schema-org', tarte, '--step-url', 'https://example.com/#s']],
    ['a step url that is not absolute', ['export', 'schema-org', tarte, '--step-url', '/tarte/#s-{n}']],
  ])('refuses %s with exit code 2 and the usage', async (_, argv) => {
    const { code, stdout, stderr } = await run(argv);

    expect(code).toBe(2);
    expect(stdout).toBe('');
    expect(stderr).toMatch(/^gram-convert: .+\nUsage: gram-convert export <format> <file\.gram>/s);
  });

  it('exits with 3 and adapter-missing when the adapter package is not installed', async () => {
    const missing = () => Promise.reject(notFound(PKG));
    const plain = await run(['export', 'schema-org', tarte], missing);
    const json = await run(['export', 'schema-org', tarte, '--json'], missing);

    expect(plain.code).toBe(3);
    expect(plain.stderr).toBe(`gram-convert: the schema-org adapter is not installed: npm install ${PKG}\n`);
    expect(json.code).toBe(3);
    expect(JSON.parse(json.stdout)).toEqual({
      status: 'failed',
      diagnostics: [
        { code: 'adapter-missing', severity: 'error', message: `the schema-org adapter is not installed: npm install ${PKG}`, package: PKG },
      ],
      losses: [],
    });
  });

  it.each([
    ['a dependency of the adapter is missing', () => Promise.reject(notFound('@gram-lang/renderer'))],
    ['the adapter throws while loading', () => Promise.reject(new SyntaxError('Unexpected token'))],
    ['the package exports no adapter', () => Promise.resolve({})],
    ['the adapter speaks another contract', () => Promise.resolve({ gramConvertAdapter: { ...gramConvertAdapter, contract: CONVERT_CONTRACT + 1 } })],
    ['the adapter is for another format', () => Promise.resolve({ gramConvertAdapter: { ...gramConvertAdapter, format: 'jsonld' } })],
  ])('exits with 4 and adapter-broken when %s', async (_, load) => {
    const { code, stdout } = await run(['export', 'schema-org', tarte, '--json'], load);

    expect(code).toBe(4);
    expect(JSON.parse(stdout)).toMatchObject({ status: 'failed', diagnostics: [{ code: 'adapter-broken', package: PKG }] });
  });

  it('loads the adapter by its package name', async () => {
    const asked: string[] = [];
    const { code } = await run(['export', 'schema-org', tarte], (specifier) => {
      asked.push(specifier);
      return Promise.resolve({ gramConvertAdapter });
    });

    expect(code).toBe(0);
    expect(asked).toEqual([PKG]);
  });

  it('fails with exit code 1 and no value on a recipe Gram compiles with an error', async () => {
    const plain = await run(['export', 'schema-org', `${dir}/undefined-reference.gram`]);
    const json = await run(['export', 'schema-org', `${dir}/undefined-reference.gram`, '--json']);

    expect(plain.code).toBe(1);
    expect(plain.stdout).toBe('');
    expect(plain.stderr).toMatch(/^gram-convert: error UNDEFINED_REFERENCE: /);
    expect(json.code).toBe(1);
    expect(JSON.parse(json.stdout)).toEqual({
      status: 'failed',
      diagnostics: [expect.objectContaining({ code: 'UNDEFINED_REFERENCE', severity: 'error' })],
      losses: [],
    });
  });
});

describe('gram-convert usage, before the adapter is loaded', () => {
  const missing = (asked: string[]) => (specifier: string) => {
    asked.push(specifier);
    return Promise.reject(notFound(PKG));
  };

  it.each([
    ['no file', ['export', 'schema-org']],
    ['an option where the file goes', ['export', 'schema-org', '--url', 'https://example.com/']],
    ['a short option', ['export', 'schema-org', tarte, '-x']],
    ['a value given to --json', ['export', 'schema-org', tarte, '--json=1']],
  ])('refuses %s with exit code 2 even when the adapter is missing, without loading it', async (_, argv) => {
    const asked: string[] = [];
    const { code, stderr } = await run(argv, missing(asked));

    expect(code).toBe(2);
    expect(asked).toEqual([]);
    expect(stderr).toMatch(/Usage: gram-convert/);
  });

  it('lets a missing adapter win over an option only the adapter knows (exit code 3)', async () => {
    const asked: string[] = [];
    const { code } = await run(['export', 'schema-org', tarte, '--unknown'], missing(asked));

    expect(code).toBe(3);
    expect(asked).toEqual([PKG]);
  });
});

describe('gram-convert --json, whatever the outcome', () => {
  const envelope = (code: string) => ({
    status: 'failed',
    diagnostics: [{ code, severity: 'error', message: expect.any(String) }],
    losses: [],
  });

  it.each([
    ['an invalid date', ['export', 'schema-org', tarte, '--json', '--date-published', 'hier']],
    ['a missing file argument', ['export', 'schema-org', '--json']],
    ['an option without its value', ['export', 'schema-org', tarte, '--json', '--url']],
    ['an unknown option', ['export', 'schema-org', tarte, '--json', '--nope']],
    ['an unknown format', ['export', 'pdf', tarte, '--json']],
  ])('prints the usage envelope for %s, exit code 2', async (_, argv) => {
    const { code, stdout, stderr } = await run(argv);

    expect(code).toBe(2);
    expect(JSON.parse(stdout)).toEqual(envelope('usage'));
    expect(stderr).toMatch(/Usage: gram-convert/);
  });

  it('prints the internal-error envelope when the adapter throws unexpectedly, exit code 1', async () => {
    const throwing = { ...gramConvertAdapter, export: () => { throw new TypeError('boom'); } };
    const { code, stdout } = await run(['export', 'schema-org', tarte, '--json'], () => Promise.resolve({ gramConvertAdapter: throwing }));

    expect(code).toBe(1);
    expect(JSON.parse(stdout)).toEqual({ ...envelope('internal-error'), diagnostics: [{ code: 'internal-error', severity: 'error', message: 'boom' }] });
  });

  it('reads --json as a flag only: an option value or an argument after -- is not one', async () => {
    const value = await run(['export', 'schema-org', tarte, '--description=--json']);
    const after = await run(['export', 'schema-org', tarte, '--', '--json']);

    expect(value.code).toBe(0);
    expect(JSON.parse(value.stdout)).toMatchObject({ '@type': 'Recipe', description: '--json' });
    expect(after.code).toBe(2);
    expect(after.stdout).toBe('');
  });
});


describe('gram-convert project configuration', () => {
  const projects = 'test/fixtures/gram-convert-projects';

  it('resolves @use aliases from the paths: of .gram/config.yaml, from a subfolder too', async () => {
    const tarte = await run(['export', 'schema-org', `${projects}/aliases/tarte.gram`]);
    const tartelette = await run(['export', 'schema-org', `${projects}/aliases/sub/tartelette.gram`]);

    expect(tarte.code, tarte.stderr).toBe(0);
    expect(JSON.parse(tarte.stdout).recipeIngredient).toEqual(['250 g farine', '125 g beurre', '4 pommes']);
    expect(tartelette.code, tartelette.stderr).toBe(0);
    expect(JSON.parse(tartelette.stdout).recipeIngredient).toEqual(['250 g farine', '125 g beurre']);
  });

  it('refuses an alias that is not declared, Object.prototype names included (exit code 1)', async () => {
    const { code, stderr } = await run(['export', 'schema-org', `${projects}/aliases/prototype.gram`]);

    expect(code).toBe(1);
    expect(stderr).toMatch(/MODULE_SPECIFIER_INVALID: .*"@toString\/" is not declared/);
  });

  it.each([
    ['not valid YAML', 'bad-yaml', { kind: 'gram', uri: '.gram/config.yaml', line: 3, column: 1 }],
    ['a paths: entry that is not a path', 'bad-paths', { kind: 'gram', uri: '.gram/config.yaml' }],
  ])('fails with exit code 1 on a configuration %s, located in it', async (_, project, location) => {
    const { code, stdout } = await run(['export', 'schema-org', `${projects}/${project}/pain.gram`, '--json']);

    expect(code).toBe(1);
    expect(JSON.parse(stdout)).toEqual({
      status: 'failed',
      diagnostics: [{ code: 'config-invalid', severity: 'error', message: expect.stringMatching(/^\.gram\/config\.yaml: /), location }],
      losses: [],
    });
  });
});

describe('gram-convert import jsonld', () => {
  const crepes = 'test/fixtures/jsonld/crepes.json';
  const JSONLD = '@wordpress-to-gram/import-jsonld';
  const library = () => importJsonLd(readFileSync(crepes, 'utf8'), { language: languagePack('fr') });

  it('prints the Gram, equal to the library result, with its statuses and losses on stderr', async () => {
    const { code, stdout, stderr } = await run(['import', 'jsonld', crepes, '--language', 'fr']);
    const result = library();

    expect(code).toBe(0);
    expect(stdout).toBe(result.status === 'converted' ? result.gram : null);
    expect(stderr).toBe('gram-convert: converted, valid, faithful\ngram-convert: loss: placement of "1 pincée de sel" (noGrouping) at /@graph/1/recipeIngredient/3\n');
  });

  it('prints the whole result with --json, and passes --source-url', async () => {
    const plain = await run(['import', 'jsonld', crepes, '--language', 'fr', '--json']);
    const sourced = await run(['import', 'jsonld', crepes, '--language', 'fr', '--json', '--source-url', 'https://example.com/crepes']);

    expect(JSON.parse(plain.stdout)).toEqual(library());
    expect(JSON.parse(sourced.stdout)).toMatchObject({ provenance: { format: 'jsonld', sourceUrl: 'https://example.com/crepes' } });
  });

  it.each([
    ['no --language', ['import', 'jsonld', crepes]],
    ['an unknown language', ['import', 'jsonld', crepes, '--language', 'xx']],
    ['no file', ['import', 'jsonld']],
  ])('refuses %s with exit code 2 and the usage', async (_, argv) => {
    const { code, stdout, stderr } = await run([...argv, '--json']);

    expect(code).toBe(2);
    expect(JSON.parse(stdout)).toMatchObject({ status: 'failed', diagnostics: [{ code: 'usage' }] });
    expect(stderr).toMatch(/Usage: gram-convert export/);
  });

  it('fails with exit code 1 on a file it cannot read or that holds no recipe', async () => {
    const missing = await run(['import', 'jsonld', `${dir}/none.json`, '--language', 'fr', '--json']);
    const none = await run(['import', 'jsonld', tarte, '--language', 'fr', '--json']);

    expect(missing.code).toBe(1);
    expect(JSON.parse(missing.stdout)).toMatchObject({ status: 'failed', diagnostics: [{ code: 'input-unreadable' }] });
    expect(none.code).toBe(1);
    expect(JSON.parse(none.stdout)).toMatchObject({ status: 'failed', diagnostics: [{ code: 'jsonld-unreadable' }] });
  });

  it('exits with 3 when the adapter is missing, 4 when the package holds an adapter of the other direction', async () => {
    const missing = await run(['import', 'jsonld', crepes, '--language', 'fr'], () => Promise.reject(notFound(JSONLD)));
    const other = await run(['import', 'jsonld', crepes, '--json'], () => Promise.resolve({ gramConvertAdapter: { ...gramConvertAdapter, format: 'jsonld' } }));
    const loaded: string[] = [];
    await run(['import', 'jsonld', crepes, '--language', 'fr'], (specifier) => {
      loaded.push(specifier);
      return Promise.resolve({ gramConvertAdapter: jsonLdAdapter });
    });

    expect(missing.code).toBe(3);
    expect(missing.stderr).toBe(`gram-convert: the jsonld adapter is not installed: npm install ${JSONLD}\n`);
    expect(other.code).toBe(4);
    expect(JSON.parse(other.stdout)).toMatchObject({ diagnostics: [{ code: 'adapter-broken', package: JSONLD }] });
    expect(loaded).toEqual([JSONLD]);
  });
});

describe('gram-convert import html', () => {
  const tart = 'test/fixtures/en/tart.html';
  const counter = 'test/fixtures/en/counter-examples.html';
  const HTML = '@wordpress-to-gram/import-html';
  const library = (file: string, language: string) => importHtml(readFileSync(file, 'utf8'), { language: languagePack(language) });

  it('prints the Gram, equal to the library result, with its statuses and diagnostics on stderr', async () => {
    const { code, stdout, stderr } = await run(['import', 'html', counter, '--language', 'en']);
    const result = library(counter, 'en');

    expect(code).toBe(0);
    expect(stdout).toBe(result.status === 'converted' ? result.gram : null);
    expect(stderr).toBe(
      [
        'gram-convert: converted, valid, faithful',
        'gram-convert: the recipe has an article, printed with --json only',
        'gram-convert: info ingredient-possible-list: ingredient line needs review (possible-list): 2 tbsp parsley, basil and chives (text line 3)',
        'gram-convert: info ingredient-no-quantity: ingredient line needs review (no-quantity): juice of 2 lemons (text line 7)',
        '',
      ].join('\n'),
    );
  });

  it('prints the whole result with --json, the article included, and passes --source-url', async () => {
    const plain = await run(['import', 'html', tart, '--language', 'en', '--json']);
    const sourced = await run(['import', 'html', tart, '--language', 'en', '--json', '--source-url', 'https://example.com/tart']);

    expect(JSON.parse(plain.stdout)).toEqual(library(tart, 'en'));
    expect(JSON.parse(plain.stdout)).toMatchObject({ article: expect.stringContaining('crème fraîche') });
    expect(JSON.parse(sourced.stdout)).toMatchObject({ provenance: { format: 'html', sourceUrl: 'https://example.com/tart' } });
  });

  it('reads French with --language fr', async () => {
    const recipe = 'test/fixtures/html/recipe-simple.html';
    const { code, stdout } = await run(['import', 'html', recipe, '--language', 'fr', '--json']);

    expect(code).toBe(0);
    expect(JSON.parse(stdout)).toEqual(library(recipe, 'fr'));
  });

  it.each([
    ['no --language', ['import', 'html', tart]],
    ['an unknown language', ['import', 'html', tart, '--language', 'xx']],
    ['no file', ['import', 'html']],
  ])('refuses %s with exit code 2 and the usage', async (_, argv) => {
    const { code, stdout, stderr } = await run([...argv, '--json']);

    expect(code).toBe(2);
    expect(JSON.parse(stdout)).toMatchObject({ status: 'failed', diagnostics: [{ code: 'usage' }] });
    expect(stderr).toMatch(/Usage: gram-convert export/);
  });

  it('fails with exit code 1 on a file it cannot read or that holds no recipe', async () => {
    const missing = await run(['import', 'html', `${dir}/none.html`, '--language', 'en', '--json']);
    const none = await run(['import', 'html', 'test/fixtures/html/no-ingredients.html', '--language', 'fr', '--json']);

    expect(missing.code).toBe(1);
    expect(JSON.parse(missing.stdout)).toMatchObject({ status: 'failed', diagnostics: [{ code: 'input-unreadable' }] });
    expect(none.code).toBe(1);
    expect(JSON.parse(none.stdout)).toMatchObject({ status: 'failed', diagnostics: [{ code: 'no-ingredient-group' }] });
  });

  it('exits with 3 when the adapter is missing, 4 when the package holds an adapter of another format', async () => {
    const missing = await run(['import', 'html', tart, '--language', 'en'], () => Promise.reject(notFound(HTML)));
    const other = await run(['import', 'html', tart, '--json'], () => Promise.resolve({ gramConvertAdapter: jsonLdAdapter }));
    const loaded: string[] = [];
    await run(['import', 'html', tart, '--language', 'en'], (specifier) => {
      loaded.push(specifier);
      return Promise.resolve({ gramConvertAdapter: htmlAdapter });
    });

    expect(missing.code).toBe(3);
    expect(missing.stderr).toBe(`gram-convert: the html adapter is not installed: npm install ${HTML}\n`);
    expect(other.code).toBe(4);
    expect(JSON.parse(other.stdout)).toMatchObject({ diagnostics: [{ code: 'adapter-broken', package: HTML }] });
    expect(loaded).toEqual([HTML]);
  });
});
