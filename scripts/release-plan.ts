// Writes the release plan (release-rules.ts `releasePlan`) to dist/release-plan.json and, in
// GitHub Actions, the `version`, `dist-tag` and `prerelease` outputs. The tag is
// GITHUB_REF_NAME when GITHUB_REF_TYPE is `tag`; a dry run from a branch plans without one.
// Usage: node scripts/release-plan.ts [<out.json>]
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { releasePlan, type Manifest } from './release-rules.ts';

const out = process.argv[2] ?? 'dist/release-plan.json';
const root = JSON.parse(readFileSync('package.json', 'utf8')) as { workspaces: string[] };
const workspaces = root.workspaces.map((dir) => ({ dir, manifest: JSON.parse(readFileSync(`${dir}/package.json`, 'utf8')) as Manifest }));
const tag = process.env['GITHUB_REF_TYPE'] === 'tag' ? process.env['GITHUB_REF_NAME'] : undefined;
const published = (process.env['ALREADY_PUBLISHED'] ?? '').split(',').filter((n) => n !== '');

const plan = releasePlan(workspaces, tag, published);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(plan, null, 2)}\n`);
const output = process.env['GITHUB_OUTPUT'];
if (output) appendFileSync(output, `version=${plan.version}\ndist-tag=${plan.distTag}\nprerelease=${plan.distTag === 'next'}\n`);
console.log(`${plan.version} (${plan.distTag}): ${plan.packages.map((p) => p.name).join(', ')}`);
