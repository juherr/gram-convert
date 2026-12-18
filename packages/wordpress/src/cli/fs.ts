/**
 * Filesystem adapters of `migrate`: reading the existing corpus state, the media sources on
 * disk, and applying the plan. Only `src/cli/` touches the filesystem.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';

import { parseManifest, sha256 } from '../corpus/manifest.js';
import type { Manifest } from '../corpus/manifest.js';
import type { PlannedFile } from '../corpus/plan.js';
import type { MediaFiles } from '../media/acquire.js';
import { uploadRelativePath } from '../media/resolve.js';

export const MANIFEST_FILE = 'manifest.json';

/** The absolute path of a corpus-relative path; throws when it would leave the corpus root. */
export function corpusPath(root: string, path: string): string {
  const absolute = resolve(root, path);
  const rel = relative(resolve(root), absolute);
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) throw new Error(`Path outside the corpus: ${path}`);
  return absolute;
}

/** The bytes of a file, or `null` when it does not exist; any other error is thrown. */
export async function readOptional(path: string): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await readFile(path));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

/** A corpus file by corpus-relative path, `null` when absent. */
export function readCorpusFile(root: string, path: string): Promise<Uint8Array | null> {
  return readOptional(corpusPath(root, path));
}

/**
 * The previous manifest (`null` when `manifest.json` is absent) and the SHA-256 of every path
 * it records (items and media) and of every planned path, `null` for a missing file. A
 * `manifest.json` that does not parse or has an invalid shape throws: it is never read as empty.
 */
export async function readState(
  outDir: string,
  plannedPaths: string[],
): Promise<{ previous: Manifest | null; diskHashes: Map<string, string | null> }> {
  const raw = await readOptional(join(outDir, MANIFEST_FILE));
  let previous: Manifest | null = null;
  if (raw !== null) {
    let json: unknown;
    try {
      json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
    } catch (err) {
      throw new Error(`manifest: ${MANIFEST_FILE} does not parse: ${err instanceof Error ? err.message : String(err)}`);
    }
    previous = parseManifest(json);
  }
  const paths = new Set<string>();
  for (const item of previous?.items ?? []) for (const path of Object.keys(item.files)) paths.add(path);
  for (const path of Object.keys(previous?.media ?? {})) paths.add(path);
  for (const path of plannedPaths) paths.add(path);
  const diskHashes = new Map<string, string | null>();
  for (const path of paths) {
    const bytes = await readCorpusFile(outDir, path);
    diskHashes.set(path, bytes === null ? null : sha256(bytes));
  }
  return { previous, diskHashes };
}

/** The corpus as a media source, keyed by planned path. */
export function corpusFiles(root: string): MediaFiles & { hashOf(path: string): Promise<string | null> } {
  return {
    read: (path) => readCorpusFile(root, path),
    hashOf: async (path) => {
      const bytes = await readCorpusFile(root, path);
      return bytes === null ? null : sha256(bytes);
    },
  };
}

/** A copy of `wp-content/uploads`, keyed by upload URL. */
export function uploadFiles(mediaDir: string, baseUrl: string): MediaFiles {
  return {
    read: (url) => readOptional(corpusPath(mediaDir, uploadRelativePath(url, baseUrl))),
  };
}

/** Writes the files below `root`, creating directories as needed. */
export async function writeCorpus(root: string, files: readonly PlannedFile[]): Promise<void> {
  const targets = files.map((file) => ({ target: corpusPath(root, file.path), content: file.content }));
  for (const { target, content } of targets) {
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content);
  }
}
