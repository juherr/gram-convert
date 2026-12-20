// The pure rules of the release workflow (.github/workflows/release.yml, #111): which packages a
// tag publishes and in which order, the manifest they are published with, and what a rerun does
// with a version already on npm. No I/O: release-plan.ts, release-pack.ts and the workflow's
// shell steps apply them. Erasable TypeScript only: Node runs this file as it is.

/** The fields of a workspace manifest the release reads. */
export interface Manifest {
  name: string;
  version: string;
  private?: boolean;
  dependencies?: Record<string, string>;
  exports?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface PlannedPackage {
  /** The workspace directory, `packages/<name>`. */
  dir: string;
  name: string;
  version: string;
}

export interface ReleasePlan {
  version: string;
  /** `next` for a pre-release (`0.1.0-next.0`), `latest` otherwise. */
  distTag: 'latest' | 'next';
  /** Publishable packages, each after the internal packages it depends on. */
  packages: PlannedPackage[];
}

export const SCOPE = '@gram-convert/';

/**
 * The packages a release publishes: every workspace package that is not `private` (they are made
 * public in phases, #112 then #115), ordered so that each comes after the internal packages it
 * depends on. Throws when the tag is not `v<version>`, the versions differ (one shared version,
 * ADR-0002), or a published package depends on an internal package the release does not publish
 * (`published` lists those already on npm at this version, which a consumer can still install).
 */
export function releasePlan(
  workspaces: readonly { dir: string; manifest: Manifest }[],
  tag: string | undefined,
  published: readonly string[] = [],
): ReleasePlan {
  if (workspaces.length === 0) throw new Error('no workspace package');
  const versions = new Set(workspaces.map((w) => w.manifest.version));
  if (versions.size !== 1) throw new Error(`the packages do not share one version: ${[...versions].sort().join(', ')}`);
  const [version] = [...versions] as [string];
  if (tag !== undefined && tag !== `v${version}`) throw new Error(`tag ${tag} does not match the packages' version ${version} (expected v${version})`);

  const publishable = workspaces.filter((w) => w.manifest.private !== true);
  if (publishable.length === 0) throw new Error('every package is private: nothing to publish');
  const names = new Set(publishable.map((w) => w.manifest.name));
  for (const { manifest } of publishable) {
    for (const [dep, range] of Object.entries(manifest.dependencies ?? {})) {
      if (!dep.startsWith(SCOPE)) continue;
      if (range !== version) throw new Error(`${manifest.name} depends on ${dep}@${range}, not on the shared version ${version}`);
      if (!names.has(dep) && !published.includes(dep)) throw new Error(`${manifest.name} depends on ${dep}, which is private and not on npm at ${version}`);
    }
  }

  const ordered: PlannedPackage[] = [];
  const done = new Set<string>();
  const visit = (w: { dir: string; manifest: Manifest }, path: readonly string[]) => {
    if (done.has(w.manifest.name)) return;
    if (path.includes(w.manifest.name)) throw new Error(`dependency cycle: ${[...path, w.manifest.name].join(' -> ')}`);
    for (const dep of Object.keys(w.manifest.dependencies ?? {}).sort()) {
      const next = publishable.find((p) => p.manifest.name === dep);
      if (next) visit(next, [...path, w.manifest.name]);
    }
    done.add(w.manifest.name);
    ordered.push({ dir: w.dir, name: w.manifest.name, version });
  };
  for (const w of publishable) visit(w, []);
  return { version, distTag: version.includes('-') ? 'next' : 'latest', packages: ordered };
}

/**
 * The manifest a package is published with: the workspace manifest without the `source` export
 * condition, which points to `src/`, a directory the tarball does not hold, so that a consumer
 * resolving `source` (some bundlers do) gets `dist/`. Throws when an export has nothing left.
 */
export function publishedManifest(manifest: Manifest): Manifest {
  const strip = (value: unknown, where: string): unknown => {
    if (typeof value !== 'object' || value === null) return value;
    const entries = Object.entries(value as Record<string, unknown>).filter(([key]) => key !== 'source');
    if (entries.length === 0) throw new Error(`${manifest.name}: export ${where} has only a source condition`);
    return Object.fromEntries(entries.map(([key, v]) => [key, strip(v, `${where}.${key}`)]));
  };
  const out: Manifest = { ...manifest };
  if (manifest.exports !== undefined) out.exports = strip(manifest.exports, '.') as Record<string, unknown>;
  return out;
}

/** What a tarball may hold: its manifest, its license text and the built JavaScript and declarations. */
export function unexpectedFiles(paths: readonly string[]): string[] {
  return paths.filter((p) => p !== 'package.json' && p !== 'LICENSE' && !/^dist\/.+\.(js|d\.ts)$/.test(p));
}

/**
 * What to do with one package of the plan, given the integrity of the tarball built and the one
 * npm holds for that version (`undefined`: not published). A rerun after a partial publication
 * skips what npm already has from this build and publishes the rest; npm never accepts a version
 * twice, so another tarball at the same version is a conflict to resolve by hand.
 */
export function publishDecision(built: string, registry: string | undefined): 'publish' | 'skip' | 'conflict' {
  if (registry === undefined || registry === '') return 'publish';
  return registry === built ? 'skip' : 'conflict';
}

/**
 * The release notes of `version` from a Changesets CHANGELOG.md: the body of its `## <version>`
 * section. Throws when the section is missing or empty, so that a release never goes out without
 * notes.
 */
export function releaseNotes(changelog: string, version: string): string {
  const lines = changelog.split(/\r?\n/);
  const start = lines.findIndex((l) => l.trim() === `## ${version}`);
  if (start === -1) throw new Error(`CHANGELOG.md has no "## ${version}" section`);
  const end = lines.findIndex((l, i) => i > start && /^## /.test(l));
  const body = lines.slice(start + 1, end === -1 ? undefined : end).join('\n').trim();
  if (body === '') throw new Error(`the "## ${version}" section of CHANGELOG.md is empty`);
  return `${body}\n`;
}
