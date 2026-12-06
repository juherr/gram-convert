/**
 * The corpus manifest: per item and per media file, the SHA-256 of the content the tool last
 * generated. A rerun compares it with the files on disk to tell a manual correction from a
 * file left as generated.
 */
import { createHash } from 'node:crypto';

import type { ItemKind } from './provenance.js';

export interface ManifestItem {
  wpId: number;
  kind: ItemKind;
  fileSlug: string;
  /** The historical URL. */
  url: string;
  /** Path relative to the corpus root → SHA-256 hex of the content as generated. */
  files: Record<string, string>;
}

export interface Manifest {
  version: 1;
  /** Items of the export in export order, then orphaned items still recorded. */
  items: ManifestItem[];
  /** Media path relative to the corpus root → SHA-256 hex of the file as written. */
  media: Record<string, string>;
}

/** SHA-256 in hex; a string is hashed as its UTF-8 bytes. */
export function sha256(content: string | Uint8Array): string {
  return createHash('sha256').update(content).digest('hex');
}

const KINDS = new Set<string>(['recipe', 'article', 'page']);

/**
 * The manifest of a parsed JSON value. Any other shape is an error: a broken manifest must stop
 * the run, never be read as an empty one.
 */
export function parseManifest(json: unknown): Manifest {
  const object = recordAt(json, 'manifest');
  if (object['version'] !== 1) throw new Error('manifest: "version" must be 1');
  const items = object['items'];
  if (!Array.isArray(items)) throw new Error('manifest: "items" must be an array');
  return {
    version: 1,
    items: items.map((item, index) => manifestItemAt(item, `items[${index}]`)),
    media: hashesAt(object['media'], 'media'),
  };
}

function manifestItemAt(value: unknown, where: string): ManifestItem {
  const object = recordAt(value, where);
  const wpId = object['wpId'];
  if (typeof wpId !== 'number' || !Number.isInteger(wpId)) {
    throw new Error(`manifest: "${where}.wpId" must be an integer`);
  }
  const kind = object['kind'];
  if (typeof kind !== 'string' || !KINDS.has(kind)) {
    throw new Error(`manifest: "${where}.kind" must be one of recipe, article, page`);
  }
  return {
    wpId,
    kind: kind as ItemKind,
    fileSlug: stringAt(object['fileSlug'], `${where}.fileSlug`),
    url: stringAt(object['url'], `${where}.url`),
    files: hashesAt(object['files'], `${where}.files`),
  };
}

function recordAt(value: unknown, where: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(where === 'manifest' ? 'manifest: must be a JSON object' : `manifest: "${where}" must be an object`);
  }
  return value as Record<string, unknown>;
}

function stringAt(value: unknown, where: string): string {
  if (typeof value !== 'string') throw new Error(`manifest: "${where}" must be a string`);
  return value;
}

function hashesAt(value: unknown, where: string): Record<string, string> {
  const object = recordAt(value, where);
  const hashes: Record<string, string> = {};
  for (const [path, hash] of Object.entries(object)) hashes[path] = stringAt(hash, `${where}.${path}`);
  return hashes;
}

/** The disk hash of `path`; a map that does not cover it is a wiring error, not an absent file. */
export function diskHashOf(diskHashes: ReadonlyMap<string, string | null>, path: string): string | null {
  const hash = diskHashes.get(path);
  if (hash === undefined) throw new Error(`diskHashes has no entry for ${path}`);
  return hash;
}

/**
 * Whether an item was corrected by hand: one of its recorded files differs on disk, or is absent.
 * `diskHashes` must cover every recorded path (`null` for an absent file).
 */
export function isManual(entry: ManifestItem, diskHashes: ReadonlyMap<string, string | null>): boolean {
  return Object.entries(entry.files).some(([path, hash]) => diskHashOf(diskHashes, path) !== hash);
}
