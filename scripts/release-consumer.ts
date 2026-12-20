// Installs the packages of a release into a fresh consumer outside the repository, with an empty
// npm cache, and imports each entry point under plain Node: from the release tarballs before
// publication, or with `--registry` from npm itself after it (no workspace link, no tarball),
// where it also runs `npm audit signatures` (registry signatures and provenance attestations).
// When the release holds them, it then runs both executables on the repository's fixtures:
// `gram-convert` with each adapter installed next to it, `gram-convert` installed alone (a missing
// adapter is exit 3), and `wp2gram` from inventory to a migrated corpus (#115).
// Usage: node scripts/release-consumer.ts <packages dir> [--registry]
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { lookupVersion } from './release-registry.ts';

const [packagesDir = 'dist/packages', mode] = process.argv.slice(2);
const registry = mode === '--registry';
const { version, tarballs } = JSON.parse(readFileSync(join(packagesDir, 'tarballs.json'), 'utf8')) as { version: string; tarballs: { name: string; file: string }[] };

const consumer = (label: string) => {
  const dir = mkdtempSync(join(tmpdir(), `gram-convert-${label}-`));
  writeFileSync(join(dir, 'package.json'), `${JSON.stringify({ name: 'consumer', version: '0.0.0', private: true, type: 'module' })}\n`);
  const env = { ...process.env, npm_config_cache: join(dir, '.npm-cache'), npm_config_userconfig: join(dir, '.npmrc') };
  /** Runs a command in the consumer; throws unless it exits with `expected` (0 by default). */
  const run = (cmd: string, args: string[], expected = 0, echo = true) => {
    const result = spawnSync(cmd, args, { cwd: dir, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (echo) process.stdout.write(result.stdout);
    if (result.status !== expected) throw new Error(`${cmd} ${args.join(' ')} exited with ${result.status}, not ${expected}\n${result.stderr}`);
    return result;
  };
  return { dir, run, bin: (name: string) => join(dir, 'node_modules', '.bin', name) };
};
const { dir, run, bin } = consumer('consumer');

const specs = tarballs.map((t) => (registry ? `${t.name}@${version}` : resolve(packagesDir, t.file)));
// npm answers a publication with "being processed and may take a few minutes": the first version
// of a new package took about five minutes to appear (v0.1.0-next.0, #112). Wait, up to
// VISIBLE_TIMEOUT_S (default 20 minutes), until npm's package document lists every version.
if (registry) {
  const deadline = Date.now() + Number(process.env['VISIBLE_TIMEOUT_S'] ?? 1200) * 1000;
  for (const { name } of tarballs) {
    for (;;) {
      const state = await lookupVersion(name, version);
      if (state.kind === 'published') {
        console.log(`${name}@${version} is on npm`);
        break;
      }
      const why = state.kind === 'unknown' ? state.reason : 'not listed yet';
      if (Date.now() > deadline) throw new Error(`${name}@${version} is not visible on npm (${why})`);
      console.log(`${name}@${version}: ${why}, checking again in 30 s`);
      spawnSync('sleep', ['30']);
    }
  }
}
// Even once listed, a version can take a moment to reach every registry mirror.
const install = (into: ReturnType<typeof consumer>, packages: readonly string[]) => {
  for (let attempt = 1; ; attempt++) {
    try {
      into.run('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', ...(registry ? ['--prefer-online'] : []), ...packages]);
      return;
    } catch (error) {
      if (!registry || attempt === 5) throw error;
      console.log(`install attempt ${attempt} failed, retrying in ${attempt * 15} s`);
      spawnSync('sleep', [String(attempt * 15)]);
    }
  }
};
install({ dir, run, bin }, specs);
run('npm', ['ls', '--all', '--omit', 'dev']);
for (const { name } of tarballs) {
  run(process.execPath, ['--input-type=module', '-e', `const m = await import(${JSON.stringify(name)}); if (Object.keys(m).length === 0) throw new Error('empty entry point'); console.log(${JSON.stringify(name)}, Object.keys(m).length, 'exports')`]);
}
if (registry) run('npm', ['audit', 'signatures']);

// The executables, on the repository's fixtures.
const fixtures = (path: string) => fileURLToPath(new URL(`../test/fixtures/${path}`, import.meta.url));
const has = (name: string) => tarballs.some((t) => t.name === name);
if (has('@gram-convert/cli')) {
  const gramConvert = bin('gram-convert');
  if (!run(gramConvert, [], 2, false).stderr.includes('Usage: gram-convert')) throw new Error('gram-convert printed no usage');
  const adapters: [string, string[], string][] = [
    ['@gram-convert/export-schema-org', ['export', 'schema-org', fixtures('gram-convert/tarte.gram'), '--json'], 'exported'],
    ['@gram-convert/import-html', ['import', 'html', fixtures('en/tart.html'), '--language', 'en', '--json'], 'converted'],
    ['@gram-convert/import-jsonld', ['import', 'jsonld', fixtures('jsonld/crepes.json'), '--language', 'fr', '--json'], 'converted'],
  ];
  for (const [adapter, argv, expected] of adapters.filter(([name]) => has(name))) {
    const status = (JSON.parse(run(gramConvert, argv, 0, false).stdout) as { status?: unknown }).status;
    if (status !== expected) throw new Error(`gram-convert ${argv.join(' ')}: status ${String(status)}, not ${expected}`);
    console.log(`gram-convert ${argv.slice(0, 2).join(' ')} (${adapter}): ${status}`);
  }
  // Installed alone, the dispatcher names the adapter to install (exit 3).
  const alone = consumer('cli-alone');
  // From tarballs, the dispatcher needs its internal dependency's tarball too.
  const closure = tarballs.filter((t) => t.name === '@gram-convert/cli' || t.name === '@gram-convert/core');
  install(alone, closure.map((t) => (registry ? `${t.name}@${version}` : resolve(packagesDir, t.file))));
  const missing = alone.run(alone.bin('gram-convert'), ['import', 'jsonld', fixtures('jsonld/crepes.json'), '--language', 'fr', '--json'], 3, false);
  const code = (JSON.parse(missing.stdout) as { diagnostics?: { code?: unknown }[] }).diagnostics?.[0]?.code;
  if (code !== 'adapter-missing') throw new Error(`gram-convert alone: ${String(code)}, not adapter-missing`);
  console.log(`gram-convert alone (no adapter installed): exit 3, ${code}`);
}
if (has('@gram-convert/wordpress')) {
  const wp2gram = bin('wp2gram');
  const wxr = fixtures('wxr/corpus.xml');
  run(wp2gram, ['inventory', wxr], 0, false);
  const out = join(dir, 'corpus');
  run(wp2gram, ['migrate', wxr, '--out', out], 0, false);
  // The manifest, URL map and reports are written even when no item is: count the recipes.
  const recipes = readdirSync(join(out, 'recipes')).filter((f) => f.endsWith('.gram')).length;
  if (recipes === 0) throw new Error('wp2gram migrate wrote no recipe');
  console.log(`wp2gram migrate: ${recipes} recipes in ${out}`);
}
console.log(`consumer check passed in ${dir}`);
