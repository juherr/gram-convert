// Installs the packages of a release into a fresh consumer outside the repository, with an empty
// npm cache, and imports each entry point under plain Node: from the release tarballs before
// publication, or with `--registry` from npm itself after it (no workspace link, no tarball),
// where it also runs `npm audit signatures` (registry signatures and provenance attestations).
// Usage: node scripts/release-consumer.ts <packages dir> [--registry]
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { lookupVersion } from './release-registry.ts';

const [packagesDir = 'dist/packages', mode] = process.argv.slice(2);
const registry = mode === '--registry';
const { version, tarballs } = JSON.parse(readFileSync(join(packagesDir, 'tarballs.json'), 'utf8')) as { version: string; tarballs: { name: string; file: string }[] };

const dir = mkdtempSync(join(tmpdir(), 'gram-convert-consumer-'));
writeFileSync(join(dir, 'package.json'), `${JSON.stringify({ name: 'consumer', version: '0.0.0', private: true, type: 'module' })}\n`);
const env = { ...process.env, npm_config_cache: join(dir, '.npm-cache'), npm_config_userconfig: join(dir, '.npmrc') };
const run = (cmd: string, args: string[]) => {
  const result = spawnSync(cmd, args, { cwd: dir, env, encoding: 'utf8' });
  process.stdout.write(result.stdout);
  if (result.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed\n${result.stderr}`);
};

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
for (let attempt = 1; ; attempt++) {
  try {
    run('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', ...(registry ? ['--prefer-online'] : []), ...specs]);
    break;
  } catch (error) {
    if (!registry || attempt === 5) throw error;
    console.log(`install attempt ${attempt} failed, retrying in ${attempt * 15} s`);
    spawnSync('sleep', [String(attempt * 15)]);
  }
}
run('npm', ['ls', '--all', '--omit', 'dev']);
for (const { name } of tarballs) {
  run(process.execPath, ['--input-type=module', '-e', `const m = await import(${JSON.stringify(name)}); if (Object.keys(m).length === 0) throw new Error('empty entry point'); console.log(${JSON.stringify(name)}, Object.keys(m).length, 'exports')`]);
}
if (registry) run('npm', ['audit', 'signatures']);
console.log(`consumer check passed in ${dir}`);
