import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { runToolchain } from '../../packages/core/src/toolchain.js';
import { exportSchemaOrgRecipe } from '../../packages/export-schema-org/src/schema-org.js';
import { main as gramConvert } from '../../packages/cli/src/main.js';
import { languagePack } from '../../packages/import-core/src/language/index.js';
import { importHtml } from '../../packages/import-html/src/import.js';
import { importJsonLd } from '../../packages/import-jsonld/src/import.js';
import { htmlToLines } from '../../packages/import-html/src/lines.js';
import { importText } from '../../packages/import-text/src/import.js';
import { main } from '../../packages/wordpress/src/cli/main.js';
import { cleanBuild } from '../support/build.js';
import { loadRecipe } from '../support/gram-files.js';
import { repoRoot, workspacePackages } from '../support/workspaces.js';

/**
 * ADR-0001's install test: each package, packed with its internal closure, installed alone into
 * a fresh project outside the repository with an empty npm cache, then used through its public
 * entry point (or its `bin`) and compared with the same call on the sources. External
 * dependencies come from the registry at their pinned versions.
 *
 * What it guarantees, and what it does not: a package works installed together with the tarballs
 * of the workspace packages it depends on, which the consumer must provide (they are not
 * published). Installing one tarball alone is not guaranteed, and an install from an npm
 * registry will be checked separately when the packages are published.
 */

const SCOPE = '@gram-convert/';
const PACKAGES = workspacePackages();
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

const htmlDir = fileURLToPath(new URL('../fixtures/html/', import.meta.url));
const htmlFixtures = readdirSync(htmlDir).filter((f) => f.endsWith('.html')).sort();
const schemaOrgDir = fileURLToPath(new URL('../fixtures/schema-org/', import.meta.url));
const schemaOrgEntries = Object.keys(JSON.parse(readFileSync(join(schemaOrgDir, 'astro-gram-a15b8b6.json'), 'utf8')) as Record<string, unknown>);
const gramConvertDir = fileURLToPath(new URL('../fixtures/gram-convert/', import.meta.url));
const jsonLdDir = fileURLToPath(new URL('../fixtures/jsonld/', import.meta.url));
const enDir = fileURLToPath(new URL('../fixtures/en/', import.meta.url));
const jsonLdFixtures = readdirSync(jsonLdDir).filter((f) => f.endsWith('.json')).sort();
const wxrFixtures = ['corpus.xml', 'inventory-categories.xml', 'minimal.xml'].map((f) => fileURLToPath(new URL(`../fixtures/wxr/${f}`, import.meta.url)));

interface Manifest {
  dependencies?: Record<string, string>;
}
const manifestOf = (p: string): Manifest => JSON.parse(readFileSync(join(repoRoot, 'packages', p, 'package.json'), 'utf8')) as Manifest;

/** `p` and every workspace package it depends on, transitively, read from the manifests. */
function closureOf(p: string, seen = new Set<string>()): string[] {
  if (seen.has(p)) return [];
  seen.add(p);
  for (const dep of Object.keys(manifestOf(p).dependencies ?? {})) {
    if (dep.startsWith(SCOPE)) closureOf(dep.slice(SCOPE.length), seen);
  }
  return [...seen].sort();
}

/** No `node_modules` above `dir`, so nothing of the repository or the machine can satisfy an import. */
function nodeModulesAbove(dir: string): string[] {
  const found: string[] = [];
  for (let d = dirname(dir); ; d = dirname(d)) {
    if (existsSync(join(d, 'node_modules'))) found.push(join(d, 'node_modules'));
    if (dirname(d) === d) return found;
  }
}

interface LsNode {
  version?: string;
  missing?: boolean;
  extraneous?: boolean;
  invalid?: boolean;
  problems?: string[];
  dependencies?: Record<string, LsNode>;
}

/** Every package name of an `npm ls --all --json` tree, and every problem it reports. */
function walk(tree: LsNode): { names: Set<string>; problems: string[] } {
  const names = new Set<string>();
  const problems = [...(tree.problems ?? [])];
  const visit = (deps: Record<string, LsNode> | undefined) => {
    for (const [name, node] of Object.entries(deps ?? {})) {
      names.add(name);
      if (node.missing || node.extraneous || node.invalid) problems.push(`${name}: missing ${node.missing}, extraneous ${node.extraneous}, invalid ${node.invalid}`);
      visit(node.dependencies);
    }
  };
  visit(tree.dependencies);
  return { names, problems };
}

/** Every file below `dir`, relative path → SHA-256. */
async function snapshot(dir: string): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    files[relative(dir, path)] = createHash('sha256').update(await readFile(path)).digest('hex');
  }
  return files;
}

/** The environment of a user's shell: no `source` condition, no inherited Node or npm options of the repository. */
function plainEnv(cache: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (k === 'NODE_OPTIONS' || k.toLowerCase().startsWith('npm_')) continue;
    env[k] = v;
  }
  env['npm_config_cache'] = cache;
  env['npm_config_audit'] = 'false';
  env['npm_config_fund'] = 'false';
  env['npm_config_update_notifier'] = 'false';
  // The registry is part of what this test checks; give a slow network a fair chance first.
  env['npm_config_fetch_retries'] = '4';
  env['npm_config_fetch_retry_mintimeout'] = '2000';
  env['npm_config_fetch_retry_maxtimeout'] = '30000';
  env['npm_config_fetch_timeout'] = '60000';
  return env;
}

let work: string;
const tarballs = new Map<string, string>();

beforeAll(async () => {
  const build = await cleanBuild();
  expect(build.output).toBe('');
  expect(build.status).toBe(0);
  work = await mkdtemp(join(tmpdir(), 'wp2gram-install-'));
  await mkdir(join(work, 'tarballs'));
  const pack = spawnSync(npm, ['pack', '--json', '--pack-destination', join(work, 'tarballs'), ...PACKAGES.flatMap((p) => ['-w', `${SCOPE}${p}`])], {
    cwd: repoRoot,
    encoding: 'utf8',
    timeout: 120_000,
    env: plainEnv(join(work, 'cache')),
  });
  expect(pack.status, pack.stderr).toBe(0);
  for (const entry of JSON.parse(pack.stdout) as { name: string; filename: string; files: { path: string }[] }[]) {
    // Only the built output, the manifest and the license text (ADR-0002): no source, test or
    // build info is shipped.
    const paths = entry.files.map((f) => f.path);
    expect(paths, entry.name).toEqual(expect.arrayContaining(['package.json', 'LICENSE']));
    expect(paths.filter((f) => f !== 'package.json' && f !== 'LICENSE' && !/^dist\/.+\.(js|d\.ts)$/.test(f)), entry.name).toEqual([]);
    tarballs.set(entry.name.slice(SCOPE.length), join(work, 'tarballs', entry.filename));
  }
  expect([...tarballs.keys()].sort()).toEqual([...PACKAGES].sort());
});

afterAll(async () => {
  if (work) await rm(work, { recursive: true, force: true });
});

/**
 * A fresh consumer project holding `p` and its internal closure, installed from their tarballs
 * with an empty cache. Returns its directory and a runner of Node scripts inside it.
 */
async function install(
  p: string,
  name = p,
  extra: string[] = [],
): Promise<{ dir: string; names: Set<string>; node: (script: string, ...args: string[]) => SpawnSyncReturns<string> }> {
  const dir = join(work, `consumer-${name}`);
  await mkdir(dir);
  await writeFile(join(dir, 'package.json'), `${JSON.stringify({ name: `consumer-${name}`, private: true, type: 'module' }, null, 2)}\n`);
  expect(nodeModulesAbove(dir)).toEqual([]);
  const cache = join(work, `cache-${name}`);
  const env = plainEnv(cache);
  // `extra`: packages installed next to `p` without being its dependencies (the adapters of gram-convert).
  const closure = [...new Set([p, ...extra].flatMap((q) => closureOf(q)))].sort();
  const add = spawnSync(npm, ['install', ...closure.map((q) => tarballs.get(q) ?? q)], { cwd: dir, encoding: 'utf8', env, timeout: 240_000 });
  // Told apart from a failure of the packages' code, which never ran: the cause is the registry,
  // the network, npm, or a manifest (a missing or wrong dependency); stderr tells which.
  expect(add.status, `npm install of ${p} failed before any package code ran (registry, network, npm or a manifest):\n${add.stderr}`).toBe(0);
  const ls = spawnSync(npm, ['ls', '--all', '--json'], { cwd: dir, encoding: 'utf8', env, timeout: 60_000 });
  expect(ls.status, ls.stderr).toBe(0);
  const { names, problems } = walk(JSON.parse(ls.stdout) as LsNode);
  expect(problems).toEqual([]);
  expect([...names].filter((n) => n.startsWith(SCOPE)).sort()).toEqual(closure.map((q) => `${SCOPE}${q}`));
  const node = (script: string, ...args: string[]) =>
    spawnSync(process.execPath, ['--input-type=module', '-e', script, '--', ...args], { cwd: dir, encoding: 'utf8', env, timeout: 120_000, maxBuffer: 64 * 1024 * 1024 });
  return { dir, names, node };
}

/** The compiler options of an external consumer: strict, NodeNext, the published declarations checked too. */
const CONSUMER_TSCONFIG = {
  compilerOptions: {
    target: 'ES2023',
    module: 'NodeNext',
    moduleResolution: 'NodeNext',
    strict: true,
    exactOptionalPropertyTypes: true,
    noUncheckedIndexedAccess: true,
    verbatimModuleSyntax: true,
    skipLibCheck: false,
    noEmit: true,
    types: [],
  },
  include: ['consumer.ts'],
};

/**
 * Type-checks `consumer` (TypeScript lines) in the installed project `dir` against the published
 * declarations, without the `source` condition. Each consumer holds `@ts-expect-error` lines, so
 * declarations read as `any`, or missing, fail it too.
 */
async function typecheck(dir: string, consumer: string[]): Promise<void> {
  await writeFile(join(dir, 'tsconfig.json'), `${JSON.stringify(CONSUMER_TSCONFIG, null, 2)}\n`);
  await writeFile(join(dir, 'consumer.ts'), `${consumer.join('\n')}\n`);
  const tsc = spawnSync(process.execPath, [join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', dir], { cwd: dir, encoding: 'utf8', timeout: 120_000 });
  expect(tsc.stdout + tsc.stderr).toBe('');
  expect(tsc.status).toBe(0);
}

/** Packages a package must never bring along (ADR-0001, *Must not depend on*). */
const forbidden = (names: Set<string>, list: string[]) => list.filter((n) => names.has(n) || [...names].some((m) => m.startsWith(`${n}/`)));

describe('installed alone, outside the repository', () => {
  it('computes each closure from the manifests', () => {
    expect(closureOf('core')).toEqual(['core']);
    expect(closureOf('wordpress')).toEqual(['core', 'import-core', 'import-html', 'import-text', 'wordpress']);
    expect(closureOf('import-jsonld')).toEqual(['core', 'import-core', 'import-jsonld']);
    expect(closureOf('import-html')).toEqual(['core', 'import-core', 'import-html', 'import-text']);
    expect(closureOf('export-schema-org')).toEqual(['core', 'export-schema-org']);
    expect(closureOf('cli')).toEqual(['cli', 'core']);
  });

  it('core compiles through its entry point as on the sources, without any source parser', async () => {
    const { dir, names, node } = await install('core');
    expect(forbidden(names, ['parse5', 'entities', 'fast-xml-parser', '@gram-convert/import-core', '@gram-convert/wordpress'])).toEqual([]);
    const gram = "---\ntitle: 'Toast'\n---\n[Toast] @bread{2} with @butter{10 g}.\n";
    const run = node("import { runToolchain } from '@gram-convert/core'; console.log(JSON.stringify(runToolchain(process.argv[1])));", gram);
    expect(run.status, run.stderr).toBe(0);
    // The output names the Gram that compiled it. The install resolves the newest one the published
    // range accepts, not the one of this repository's tree, so expect the version it got.
    const { version } = JSON.parse(readFileSync(join(dir, 'node_modules/@gram-lang/kitchen/package.json'), 'utf8')) as { version: string };
    const expected = JSON.parse(JSON.stringify(runToolchain(gram))) as { compiled: { generator: string } };
    expected.compiled.generator = `@gram-lang/kitchen@${version}`;
    expect(JSON.parse(run.stdout)).toEqual(expected);
    await typecheck(dir, [
      "import { runToolchain, type Diagnostic, type ToolchainResult } from '@gram-convert/core';",
      "const result: ToolchainResult = runToolchain('Mix @flour{200 g}.\\n');",
      'const errors: Diagnostic[] = [];',
      '// @ts-expect-error the source is a string',
      'runToolchain(42);',
      'export { errors, result };',
    ]);
  });

  it('import-text converts lines through its entry point as on the sources, without HTML or WXR parsers', async () => {
    const { dir, names, node } = await install('import-text');
    expect(forbidden(names, ['parse5', 'entities', 'fast-xml-parser', '@gram-convert/import-html', '@gram-convert/wordpress'])).toEqual([]);
    const inputs = htmlFixtures.map((f) => htmlToLines(readFileSync(join(htmlDir, f), 'utf8')));
    const script = [
      "import { readFileSync } from 'node:fs';",
      "import { languagePack } from '@gram-convert/import-core';",
      "import { importText } from '@gram-convert/import-text';",
      "const inputs = JSON.parse(readFileSync(process.argv[1], 'utf8'));",
      "console.log(JSON.stringify(inputs.map((lines) => importText(lines, { language: languagePack('fr') }))));",
    ].join('\n');
    const file = join(work, 'lines.json');
    await writeFile(file, JSON.stringify(inputs));
    const run = node(script, file);
    expect(run.status, run.stderr).toBe(0);
    const expected = inputs.map((lines) => importText(lines, { language: languagePack('fr') }));
    expect(JSON.parse(run.stdout)).toEqual(JSON.parse(JSON.stringify(expected)));
    await typecheck(dir, [
      "import { languagePack, type ImportResult, type SourceMetadata } from '@gram-convert/import-core';",
      "import { importText, type Line } from '@gram-convert/import-text';",
      'const lines: Line[] = [];',
      "const metadata: SourceMetadata = { title: 'Pain' };",
      "const result: ImportResult = importText(lines, { language: languagePack('fr'), metadata });",
      "const gram: string | null = result.status === 'converted' ? result.gram : null;",
      '// @ts-expect-error the language is required',
      'importText(lines, {});',
      '// @ts-expect-error a status is one of a closed set',
      "const wrong: ImportResult['status'] = 'imported';",
      'export { gram, wrong };',
    ]);
  });

  it('import-html converts HTML through its entry point as on the sources, without WordPress', async () => {
    const { dir, names, node } = await install('import-html');
    expect(forbidden(names, ['fast-xml-parser', '@gram-convert/wordpress'])).toEqual([]);
    const script = [
      "import { readFileSync } from 'node:fs';",
      "import { languagePack } from '@gram-convert/import-core';",
      "import { importHtml } from '@gram-convert/import-html';",
      "const files = process.argv.slice(1);",
      "console.log(JSON.stringify(files.map((f) => importHtml(readFileSync(f, 'utf8'), { language: languagePack('fr') }))));",
    ].join('\n');
    const files = htmlFixtures.map((f) => join(htmlDir, f));
    const run = node(script, ...files);
    expect(run.status, run.stderr).toBe(0);
    const expected = files.map((f) => importHtml(readFileSync(f, 'utf8'), { language: languagePack('fr') }));
    expect(expected.some((r) => r.status === 'converted')).toBe(true);
    expect(JSON.parse(run.stdout)).toEqual(JSON.parse(JSON.stringify(expected)));
    await typecheck(dir, [
      "import { languagePack, type ImportResult } from '@gram-convert/import-core';",
      "import { htmlToLines, importHtml } from '@gram-convert/import-html';",
      "const result: ImportResult = importHtml('<p>Pain</p>', { language: languagePack('fr') });",
      "const texts: string[] = htmlToLines('<p>Pain</p>').map((l) => l.text);",
      '// @ts-expect-error the language is required',
      "importHtml('<p>Pain</p>', {});",
      'export { result, texts };',
    ]);
  });

  it('wordpress runs its wp2gram bin as the sources do: inventory, migrate and exit codes', async () => {
    const { dir, names } = await install('wordpress');
    expect(forbidden(names, ['astro', '@anthropic-ai/sdk', 'openai'])).toEqual([]);
    const bin = join(dir, 'node_modules', '.bin', process.platform === 'win32' ? 'wp2gram.cmd' : 'wp2gram');
    const env = plainEnv(join(work, 'cache-wordpress'));
    const wp2gram = (...argv: string[]) => spawnSync(bin, argv, { cwd: dir, encoding: 'utf8', env, timeout: 120_000, maxBuffer: 64 * 1024 * 1024 });
    const sources = async (...argv: string[]) => {
      let stdout = '';
      let stderr = '';
      const status = await main(argv, { stdout: (s) => void (stdout += s), stderr: (s) => void (stderr += s) });
      return { status, stdout, stderr };
    };
    for (const wxr of wxrFixtures) {
      const inventory = wp2gram('inventory', wxr);
      expect(inventory.status, inventory.stderr).toBe(0);
      expect(inventory.stdout).toBe((await sources('inventory', wxr)).stdout);
      const [installedOut, sourcesOut] = [join(work, 'out-installed', relative(repoRoot, wxr)), join(work, 'out-sources', relative(repoRoot, wxr))];
      const migrate = wp2gram('migrate', wxr, '--out', installedOut);
      expect(migrate.status, migrate.stderr).toBe(0);
      expect((await sources('migrate', wxr, '--out', sourcesOut)).status).toBe(0);
      expect(await snapshot(installedOut)).toEqual(await snapshot(sourcesOut));
    }
    // Errors: the same exit code and the same message as the sources.
    for (const [argv, code] of [[['inventory', join(work, 'missing.xml')], 1], [['transmute'], 2], [[], 2]] as const) {
      const installed = wp2gram(...argv);
      const expected = await sources(...argv);
      expect([installed.status, installed.stdout, installed.stderr], argv.join(' ')).toEqual([code, expected.stdout, expected.stderr]);
    }
    expect(wp2gram('transmute').stderr).toContain('Usage: wp2gram');
  });

  it('import-jsonld imports through its entry point as on the sources, without the text engine or an HTML parser', async () => {
    const { dir, names, node } = await install('import-jsonld');
    expect(
      forbidden(names, [
        'parse5',
        'entities',
        'fast-xml-parser',
        'astro',
        '@anthropic-ai/sdk',
        'openai',
        '@gram-convert/import-text',
        '@gram-convert/import-html',
        '@gram-convert/wordpress',
        '@gram-convert/export-schema-org',
        '@gram-convert/cli',
      ]),
    ).toEqual([]);
    const script = [
      "import { readFileSync } from 'node:fs';",
      "import { join } from 'node:path';",
      "import { languagePack } from '@gram-convert/import-core';",
      "import { importJsonLd } from '@gram-convert/import-jsonld';",
      'const [root, ...files] = process.argv.slice(1);',
      "console.log(JSON.stringify(files.map((f) => importJsonLd(readFileSync(join(root, f), 'utf8'), { language: languagePack('fr') }))));",
    ].join('\n');
    const run = node(script, jsonLdDir, ...jsonLdFixtures);
    expect(run.status, run.stderr).toBe(0);
    const expected = jsonLdFixtures.map((f) => importJsonLd(readFileSync(join(jsonLdDir, f), 'utf8'), { language: languagePack('fr') }));
    expect(expected.every((r) => r.status === 'converted' && r.fidelity === 'faithful')).toBe(true);
    expect(JSON.parse(run.stdout)).toEqual(JSON.parse(JSON.stringify(expected)));
    await typecheck(dir, [
      "import { languagePack, type ImportResult } from '@gram-convert/import-core';",
      "import { importJsonLd, readJsonLd, type JsonLdRecipe } from '@gram-convert/import-jsonld';",
      "const result: ImportResult = importJsonLd({ '@type': 'Recipe', recipeInstructions: ['Cuire.'] }, { language: languagePack('fr') });",
      "const read = readJsonLd('{}');",
      "const recipe: JsonLdRecipe | null = read.status === 'read' ? read.recipe : null;",
      '// @ts-expect-error the language pack is required',
      "importJsonLd('{}', {});",
      'export { recipe, result };',
    ]);
  });

  it('export-schema-org exports composed recipes through its entry point as on the sources, without import packages', async () => {
    const { dir, names, node } = await install('export-schema-org');
    expect(
      forbidden(names, [
        'parse5',
        'entities',
        'fast-xml-parser',
        'astro',
        '@anthropic-ai/sdk',
        'openai',
        '@gram-convert/import-core',
        '@gram-convert/import-text',
        '@gram-convert/import-html',
        '@gram-convert/wordpress',
        '@gram-convert/cli',
      ]),
    ).toEqual([]);
    // A consumer's own host: the fixtures import with relative specifiers only.
    const script = [
      "import { readFileSync } from 'node:fs';",
      "import { dirname, join, resolve } from 'node:path';",
      "import { composeRecipe } from '@gram-convert/core';",
      "import { exportSchemaOrgRecipe } from '@gram-convert/export-schema-org';",
      'const [root, ...entries] = process.argv.slice(1);',
      "const host = { resolve: (specifier, from) => resolve(dirname(from), specifier), read: (uri) => readFileSync(uri, 'utf8') };",
      'const results = [];',
      'for (const entry of entries) {',
      '  const composed = await composeRecipe(join(root, entry), host);',
      "  results.push(composed.status === 'composed' ? exportSchemaOrgRecipe(composed.recipe, { locale: 'fr' }) : composed);",
      '}',
      'console.log(JSON.stringify(results));',
    ].join('\n');
    const run = node(script, schemaOrgDir, ...schemaOrgEntries);
    expect(run.status, run.stderr).toBe(0);
    const expected = [];
    for (const entry of schemaOrgEntries) {
      const [project = '', ...rest] = entry.split('/');
      expected.push(exportSchemaOrgRecipe(await loadRecipe(join(schemaOrgDir, project), rest.join('/')), { locale: 'fr' }));
    }
    expect(expected.every((r) => r.status === 'exported')).toBe(true);
    expect(JSON.parse(run.stdout)).toEqual(JSON.parse(JSON.stringify(expected)));
    await typecheck(dir, [
      "import { composeRecipe, type ExportResult, type ModuleHost } from '@gram-convert/core';",
      "import { exportSchemaOrgRecipe, SchemaOrgOptionError, type SchemaOrgRecipe } from '@gram-convert/export-schema-org';",
      "const host: ModuleHost = { resolve: (s) => s, read: () => 'Mix @flour{200 g}.\\n' };",
      "const composed = await composeRecipe('/r.gram', host);",
      "const result: ExportResult<SchemaOrgRecipe> | null = composed.status === 'composed' ? exportSchemaOrgRecipe(composed.recipe, { stepUrl: (n) => `https://example.com/#s-${n}` }) : null;",
      "const ingredients: string[] | undefined = result?.status === 'exported' ? result.value.recipeIngredient : undefined;",
      "const code: 'invalid-date' | 'invalid-step-url' = new SchemaOrgOptionError('invalid-date', 'x').code;",
      "// @ts-expect-error durations are opted in with a boolean",
      "if (composed.status === 'composed') exportSchemaOrgRecipe(composed.recipe, { computedDurations: 'computed' });",
      'export { code, ingredients };',
    ]);
  });

  it('gram-convert runs export schema-org with the adapter installed next to it, as the sources do', async () => {
    const { dir, names } = await install('cli', 'gram-convert-schema-org', ['export-schema-org']);
    expect(forbidden(names, ['parse5', 'entities', 'fast-xml-parser', 'astro', '@gram-convert/wordpress', '@gram-convert/import-core'])).toEqual([]);
    const bin = join(dir, 'node_modules', '.bin', process.platform === 'win32' ? 'gram-convert.cmd' : 'gram-convert');
    const env = plainEnv(join(work, 'cache-gram-convert-schema-org'));
    const installed = (...argv: string[]) => spawnSync(bin, argv, { cwd: dir, encoding: 'utf8', env, timeout: 120_000 });
    const sources = async (...argv: string[]) => {
      let stdout = '';
      let stderr = '';
      const status = await gramConvert(argv, { stdout: (s) => void (stdout += s), stderr: (s) => void (stderr += s) });
      return [status, stdout, stderr];
    };
    const tarte = join(gramConvertDir, 'tarte.gram');
    for (const [argv, code] of [
      [['export', 'schema-org', tarte, '--json'], 0],
      [['export', 'schema-org', tarte, '--url', 'https://example.com/t/', '--step-url', 'https://example.com/t/#s-{n}'], 0],
      [['export', 'schema-org', join(gramConvertDir, 'broken-use.gram'), '--json'], 1],
      [['export', 'schema-org', tarte, '--date-published', 'hier'], 2],
      [['export', 'pdf', tarte], 2],
    ] as const) {
      const run = installed(...argv);
      expect([run.status, run.stdout, run.stderr], argv.join(' ')).toEqual([code, ...(await sources(...argv)).slice(1)]);
    }
  });

  it('gram-convert runs import jsonld with the adapter installed next to it, as the sources do', async () => {
    const { dir, names } = await install('cli', 'gram-convert-jsonld', ['import-jsonld']);
    expect(forbidden(names, ['parse5', 'entities', 'fast-xml-parser', 'astro', '@gram-convert/wordpress', '@gram-convert/import-text'])).toEqual([]);
    const bin = join(dir, 'node_modules', '.bin', process.platform === 'win32' ? 'gram-convert.cmd' : 'gram-convert');
    const env = plainEnv(join(work, 'cache-gram-convert-jsonld'));
    const installed = (...argv: string[]) => spawnSync(bin, argv, { cwd: dir, encoding: 'utf8', env, timeout: 120_000 });
    const sources = async (...argv: string[]) => {
      let stdout = '';
      let stderr = '';
      const status = await gramConvert(argv, { stdout: (s) => void (stdout += s), stderr: (s) => void (stderr += s) });
      return [status, stdout, stderr];
    };
    for (const [argv, code] of [
      [['import', 'jsonld', join(jsonLdDir, 'crepes.json'), '--language', 'fr'], 0],
      [['import', 'jsonld', join(jsonLdDir, 'tarte.json'), '--language', 'fr', '--json'], 0],
      [['import', 'jsonld', join(gramConvertDir, 'tarte.gram'), '--language', 'fr', '--json'], 1],
      [['import', 'jsonld', join(jsonLdDir, 'crepes.json')], 2],
    ] as const) {
      const run = installed(...argv);
      expect([run.status, run.stdout, run.stderr], argv.join(' ')).toEqual([code, ...(await sources(...argv)).slice(1)]);
    }
  });

  it('gram-convert runs import html with the adapter installed next to it, as the sources do', async () => {
    const { dir, names } = await install('cli', 'gram-convert-html', ['import-html']);
    expect(forbidden(names, ['fast-xml-parser', 'astro', '@gram-convert/wordpress', '@gram-convert/import-jsonld'])).toEqual([]);
    const bin = join(dir, 'node_modules', '.bin', process.platform === 'win32' ? 'gram-convert.cmd' : 'gram-convert');
    const env = plainEnv(join(work, 'cache-gram-convert-html'));
    const installed = (...argv: string[]) => spawnSync(bin, argv, { cwd: dir, encoding: 'utf8', env, timeout: 120_000 });
    const sources = async (...argv: string[]) => {
      let stdout = '';
      let stderr = '';
      const status = await gramConvert(argv, { stdout: (s) => void (stdout += s), stderr: (s) => void (stderr += s) });
      return [status, stdout, stderr];
    };
    for (const [argv, code] of [
      [['import', 'html', join(enDir, 'tart.html'), '--language', 'en'], 0],
      [['import', 'html', join(enDir, 'counter-examples.html'), '--language', 'en', '--json'], 0],
      [['import', 'html', join(htmlDir, 'recipe-simple.html'), '--language', 'fr', '--json'], 0],
      [['import', 'html', join(htmlDir, 'no-ingredients.html'), '--language', 'fr', '--json'], 1],
      [['import', 'html', join(enDir, 'tart.html')], 2],
    ] as const) {
      const run = installed(...argv);
      expect([run.status, run.stdout, run.stderr], argv.join(' ')).toEqual([code, ...(await sources(...argv)).slice(1)]);
    }
    // The sources have every adapter; installed here, import-jsonld is not.
    const missing = installed('import', 'jsonld', join(jsonLdDir, 'crepes.json'), '--language', 'fr');
    expect([missing.status, missing.stdout, missing.stderr]).toEqual([
      3,
      '',
      'gram-convert: the jsonld adapter is not installed: npm install @gram-convert/import-jsonld\n',
    ]);
  });

  it('gram-convert alone reports the missing adapter with exit code 3', async () => {
    const { dir, names } = await install('cli');
    expect(names.has('@gram-convert/export-schema-org')).toBe(false);
    const bin = join(dir, 'node_modules', '.bin', process.platform === 'win32' ? 'gram-convert.cmd' : 'gram-convert');
    const run = spawnSync(bin, ['export', 'schema-org', join(gramConvertDir, 'tarte.gram'), '--json'], {
      cwd: dir,
      encoding: 'utf8',
      env: plainEnv(join(work, 'cache-gram-convert')),
      timeout: 120_000,
    });
    expect(run.status, run.stderr).toBe(3);
    expect(JSON.parse(run.stdout)).toEqual({
      status: 'failed',
      diagnostics: [
        {
          code: 'adapter-missing',
          severity: 'error',
          message: 'the schema-org adapter is not installed: npm install @gram-convert/export-schema-org',
          package: '@gram-convert/export-schema-org',
        },
      ],
      losses: [],
    });
  });
});
