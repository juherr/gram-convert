import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { main } from '../../packages/wordpress/src/cli/main.js';
import type { MainIo } from '../../packages/wordpress/src/cli/main.js';
import type { MigrationReport } from '../../packages/wordpress/src/corpus/report.js';
import { countEmailLike, countIpv4, countIpv6 } from '../support/leaks.js';

// Opt-in: runs `migrate` on a real export (WP2GRAM_WXR) and checks the pilot recipes named by
// WP2GRAM_PILOTS (comma-separated file slugs). The corpus holds the export's content, so it is
// written to a temporary directory outside the repository, the CLI output is captured and never
// printed, test names carry pilot indexes only, and every assertion compares counts, codes or
// booleans: a failure never prints a slug, a title or any text of the export.
const exportPath = process.env['WP2GRAM_WXR'];
const pilotsEnv = process.env['WP2GRAM_PILOTS'];
const pilots = (pilotsEnv ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter((s) => s !== '');

const REPORTS_DIR = 'reports';

const silentIo = (): MainIo => ({ stdout: () => {}, stderr: () => {} });

async function listFiles(root: string): Promise<string[]> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  return entries
    .filter((e) => e.isFile())
    .map((e) => relative(root, join(e.parentPath, e.name)).split(sep).join('/'))
    .sort();
}

async function hashes(root: string): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  for (const path of await listFiles(root)) {
    if (path.startsWith(`${REPORTS_DIR}/`)) continue;
    result.set(path, createHash('sha256').update(await readFile(join(root, path))).digest('hex'));
  }
  return result;
}

async function readReport(root: string): Promise<MigrationReport> {
  return JSON.parse(await readFile(join(root, REPORTS_DIR, 'migration.json'), 'utf8')) as MigrationReport;
}

describe.skipIf(!exportPath || pilots.length === 0)('pilot recipes of a real export', () => {
  let out = '';
  let firstExit = -1;
  let first: MigrationReport | null = null;
  let firstHashes = new Map<string, string>();

  beforeAll(async () => {
    out = await mkdtemp(join(tmpdir(), 'wp2gram-pilots-'));
    firstExit = await main(['migrate', exportPath ?? '', '--out', out], silentIo());
    if (firstExit === 0) {
      first = await readReport(out);
      firstHashes = await hashes(out);
    }
  });

  afterAll(async () => {
    if (out !== '') await rm(out, { recursive: true, force: true });
  });

  it('completes the first run', () => {
    expect(firstExit, 'exit code').toBe(0);
  });

  pilots.forEach((slug, index) => {
    it(`pilot ${index + 1} is a valid and faithful recipe`, () => {
      const item = first?.items.find((i) => i.fileSlug === slug);
      expect(item !== undefined, 'found in the report').toBe(true);
      expect(item?.kind === 'recipe', 'kind is recipe').toBe(true);
      expect(item?.toolchain === 'ok', 'toolchain ok').toBe(true);
      expect(item?.faithfulness !== null && item?.faithfulness !== undefined, 'faithfulness checked').toBe(true);
      expect({ ...item?.faithfulness?.codes }, 'faithfulness error codes').toEqual({});
      expect(item?.error === undefined, 'no item error').toBe(true);
    });
  });

  it('writes no e-mail-like string nor IP address to the corpus', async () => {
    let emails = 0;
    let ipv4 = 0;
    let ipv6 = 0;
    for (const path of await listFiles(out)) {
      const text = await readFile(join(out, path), 'utf8');
      emails += countEmailLike(text);
      ipv4 += countIpv4(text);
      ipv6 += countIpv6(text);
    }
    expect(emails, 'e-mail-like strings').toBe(0);
    expect(ipv4, 'IPv4 addresses').toBe(0);
    expect(ipv6, 'IPv6 addresses').toBe(0);
  });

  it('finds everything unchanged on a second run', async () => {
    const secondExit = await main(['migrate', exportPath ?? '', '--out', out], silentIo());
    expect(secondExit, 'exit code').toBe(0);
    const second = await readReport(out);
    expect(second.items.length, 'items').toBe(first?.items.length ?? -1);
    expect(second.items.filter((i) => i.status !== 'unchanged').length, 'items not unchanged').toBe(0);

    const secondHashes = await hashes(out);
    expect(secondHashes.size, 'non-report files').toBe(firstHashes.size);
    const differing = [...firstHashes].filter(([path, hash]) => secondHashes.get(path) !== hash).length;
    expect(differing, 'non-report files that differ').toBe(0);
  });
});
