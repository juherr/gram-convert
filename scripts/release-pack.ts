// Packs every package of the release plan, in order, from a staging copy holding only its
// published manifest (release-rules.ts `publishedManifest`), its LICENSE and its built dist/, then
// checks each tarball's files and writes SHA256SUMS and tarballs.json (version, dist-tag and,
// in order, each tarball's name, file and integrity) into the out dir. Run after `npm run build`.
// Usage: node scripts/release-pack.ts <plan.json> <out dir>
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';

import { publishedManifest, unexpectedFiles, type Manifest, type ReleasePlan } from './release-rules.ts';

const [planFile = 'dist/release-plan.json', outDir = 'dist/packages'] = process.argv.slice(2);
const plan = JSON.parse(readFileSync(planFile, 'utf8')) as ReleasePlan;
const out = resolve(outDir);
mkdirSync(out, { recursive: true });

const sums: string[] = [];
const tarballs: { name: string; file: string; integrity: string }[] = [];
for (const { dir, name } of plan.packages) {
  if (!existsSync(join(dir, 'dist', 'index.js'))) throw new Error(`${name}: ${dir}/dist/index.js is missing; run npm run build first`);
  const stage = mkdtempSync(join(tmpdir(), 'gram-convert-pack-'));
  const manifest = publishedManifest(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Manifest);
  writeFileSync(join(stage, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  cpSync(join(dir, 'LICENSE'), join(stage, 'LICENSE'));
  cpSync(join(dir, 'dist'), join(stage, 'dist'), { recursive: true, filter: (src) => !src.endsWith('.tsbuildinfo') });
  const pack = spawnSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', out], { cwd: stage, encoding: 'utf8' });
  if (pack.status !== 0) throw new Error(`${name}: npm pack failed\n${pack.stderr}`);
  const [entry] = JSON.parse(pack.stdout) as { name: string; version: string; filename: string; integrity: string; files: { path: string }[] }[];
  if (!entry || entry.name !== name || entry.version !== plan.version) throw new Error(`${name}: npm pack gave ${entry?.name}@${entry?.version}`);
  const paths = entry.files.map((f) => f.path);
  const unexpected = unexpectedFiles(paths);
  if (unexpected.length > 0) throw new Error(`${name}: unexpected files in the tarball: ${unexpected.join(', ')}`);
  for (const required of ['package.json', 'LICENSE', 'dist/index.js', 'dist/index.d.ts']) {
    if (!paths.includes(required)) throw new Error(`${name}: the tarball lacks ${required}`);
  }
  const file = join(out, basename(entry.filename));
  sums.push(`${createHash('sha256').update(readFileSync(file)).digest('hex')}  ${basename(file)}`);
  tarballs.push({ name, file: basename(file), integrity: entry.integrity });
  console.log(`${name}@${plan.version}: ${basename(file)} (${paths.length} files)`);
}
writeFileSync(join(out, 'SHA256SUMS'), `${sums.join('\n')}\n`);
writeFileSync(join(out, 'tarballs.json'), `${JSON.stringify({ version: plan.version, distTag: plan.distTag, tarballs }, null, 2)}\n`);
