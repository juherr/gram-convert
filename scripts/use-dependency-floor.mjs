// Pins every runtime dependency of the packages to the floor of its caret range (`^1.7.1` ->
// `1.7.1`) through the root `overrides`, so that an install without the lockfile resolves the
// lowest versions the packages declare while their manifests stay as published. CI's
// `dependencies-floor` job runs it on a fresh checkout, then `npm install --no-package-lock`
// and the tests (ADR-0002). Never run it on a working copy you keep.
import { readFileSync, writeFileSync } from 'node:fs';

const root = JSON.parse(readFileSync('package.json', 'utf8'));
const overrides = {};
for (const workspace of root.workspaces) {
  const manifest = JSON.parse(readFileSync(`${workspace}/package.json`, 'utf8'));
  for (const [dep, range] of Object.entries(manifest.dependencies ?? {})) {
    if (!range.startsWith('^')) continue;
    const floor = range.slice(1);
    if (overrides[dep] !== undefined && overrides[dep] !== floor) throw new Error(`${dep}: floors ${overrides[dep]} and ${floor} differ`);
    overrides[dep] = floor;
  }
}
for (const [dep, version] of Object.entries(root.devDependencies ?? {})) {
  if (overrides[dep] !== undefined && overrides[dep] !== version) {
    throw new Error(`${dep}: devDependency ${version} differs from the floor ${overrides[dep]}; align it or drop it from the floor run`);
  }
}
root.overrides = { ...root.overrides, ...overrides };
writeFileSync('package.json', `${JSON.stringify(root, null, 2)}\n`);
for (const [dep, version] of Object.entries(overrides)) console.log(`${dep} ${version}`);
