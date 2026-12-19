import { describe, expect, it } from 'vitest';
import { CONVERT_CONTRACT } from '@wordpress-to-gram/core';
import { exportSchemaOrgRecipe, gramConvertAdapter } from '@wordpress-to-gram/export-schema-org';
import { main, type MainIo } from '@wordpress-to-gram/gram-convert';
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
    ['an unknown command', ['import', 'jsonld', 'x.json']],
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
});
