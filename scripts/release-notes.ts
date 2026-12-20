// Writes the GitHub release notes of the planned version: its section of
// packages/core/CHANGELOG.md, which Changesets writes for every package of the fixed group
// (ADR-0002), followed by the packages released and the assets attached. Fails when the section
// is missing or empty. Usage: node scripts/release-notes.ts <out.md>
import { readFileSync, writeFileSync } from 'node:fs';

import { releaseNotes, type ReleasePlan } from './release-rules.ts';

const out = process.argv[2] ?? 'dist/release/notes.md';
const plan = JSON.parse(readFileSync('dist/release-plan.json', 'utf8')) as ReleasePlan;
const notes = releaseNotes(readFileSync('packages/core/CHANGELOG.md', 'utf8'), plan.version);
const packages = plan.packages.map((p) => `- [\`${p.name}@${p.version}\`](https://www.npmjs.com/package/${p.name}/v/${p.version})`).join('\n');
writeFileSync(
  out,
  `${notes}\n## Packages\n\nPublished on npm with provenance, under the \`${plan.distTag}\` tag:\n\n${packages}\n\nAttached: the exact tarballs npm received, their \`SHA256SUMS\` and the CycloneDX SBOM of the release.\n`,
);
console.log(`${out}: notes of ${plan.version}`);
