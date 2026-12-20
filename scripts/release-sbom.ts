// Writes the CycloneDX SBOM of a release: what a consumer installing every tarball of the
// release gets, as npm resolves the packages' ranges now (runtime dependencies only). npm reads
// registry metadata into a lockfile in a scratch directory: nothing is installed and no script
// runs. The release's own packages point to their npm tarball URLs, not to the local files.
// Usage: node scripts/release-sbom.ts <packages dir> <out.cdx.json>
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const [packagesDir = 'dist/packages', out = 'dist/sbom.cdx.json'] = process.argv.slice(2);
const plan = JSON.parse(readFileSync(join(packagesDir, 'tarballs.json'), 'utf8')) as { version: string; tarballs: { name: string; file: string }[] };
const { tarballs } = plan;

const scratch = mkdtempSync(join(tmpdir(), 'gram-convert-sbom-'));
writeFileSync(join(scratch, 'package.json'), `${JSON.stringify({ name: 'gram-convert-release', version: plan.version, private: true })}\n`);
const npm = (args: string[]) => {
  const run = spawnSync('npm', args, { cwd: scratch, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (run.status !== 0) throw new Error(`npm ${args.join(' ')} failed\n${run.stderr}`);
  return run.stdout;
};
npm(['install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund', ...tarballs.map((t) => resolve(packagesDir, t.file))]);
const bom = JSON.parse(npm(['sbom', '--sbom-format', 'cyclonedx', '--omit', 'dev', '--package-lock-only'])) as {
  metadata: { component: Record<string, unknown> };
  components: { name: string; version: string; externalReferences?: { type: string; url: string }[] }[];
};

bom.metadata.component = {
  'bom-ref': `gram-convert@${plan.version}`,
  type: 'application',
  name: 'gram-convert',
  version: plan.version,
  description: `The @gram-convert packages released at ${plan.version}: ${tarballs.map((t) => t.name).join(', ')}`,
};
const ours = new Map(tarballs.map((t) => [t.name, t]));
for (const component of bom.components) {
  if (!ours.has(component.name)) continue;
  const short = component.name.split('/')[1];
  component.externalReferences = [{ type: 'distribution', url: `https://registry.npmjs.org/${component.name}/-/${short}-${component.version}.tgz` }];
}
const leaked = JSON.stringify(bom).match(/file:[^"]*/g);
if (leaked) throw new Error(`the SBOM still names local files: ${leaked.join(', ')}`);
writeFileSync(out, `${JSON.stringify(bom, null, 2)}\n`);
console.log(`${out}: ${bom.components.length} components`);
