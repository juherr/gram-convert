// Installs the packages of a release into a fresh consumer outside the repository, with an empty
// npm cache, and imports each entry point under plain Node: from the release tarballs before
// publication, or with `--registry` from npm itself after it (no workspace link, no tarball),
// where it also runs `npm audit signatures` (registry signatures and provenance attestations).
// Usage: node scripts/release-consumer.ts <packages dir> [--registry]
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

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
// A version just published can take a moment to reach every registry mirror.
for (let attempt = 1; ; attempt++) {
  try {
    run('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', ...specs]);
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
