import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** The repository root. */
export const repoRoot = fileURLToPath(new URL('../../', import.meta.url));

/**
 * The workspace packages the root `package.json` declares, as directory names under
 * `packages/` (`core`, `import-core`…), in declaration order. The list is explicit: a glob would
 * let a package join the build without its tsconfig reference being checked.
 */
export function workspacePackages(): string[] {
  const manifest = JSON.parse(readFileSync(new URL('package.json', `file://${repoRoot}`), 'utf8')) as { workspaces?: unknown };
  const workspaces = manifest.workspaces;
  if (!Array.isArray(workspaces)) throw new Error('package.json declares no workspaces');
  return workspaces.map((w) => {
    const match = typeof w === 'string' ? /^packages\/([a-z0-9-]+)$/.exec(w) : null;
    if (!match?.[1]) throw new Error(`workspace "${String(w)}" is not an explicit packages/<name> directory`);
    return match[1];
  });
}
