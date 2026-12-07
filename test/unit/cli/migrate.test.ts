import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, posix, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { httpFetcher } from '../../../src/cli/fetch.js';
import { readState } from '../../../src/cli/fs.js';
import { generateItem, migrate } from '../../../src/cli/migrate.js';
import type { MigrateOptions } from '../../../src/cli/migrate.js';
import { classifyItems } from '../../../src/corpus/classify.js';
import type { LinkIndex } from '../../../src/corpus/links.js';
import { isInError, REVIEW_ITEM_CLARIFY } from '../../../src/corpus/report.js';
import type { MigrationReport } from '../../../src/corpus/report.js';
import { DAY_OVERFLOW_REASON } from '../../../src/gram/generate.js';
import { postMetaOf } from '../../../src/gram/post-meta.js';
import type { MediaFetcher } from '../../../src/media/acquire.js';
import { RECOMPUTED_SUFFIX } from '../../../src/review/review.js';
import { siteConfigFrom } from '../../../src/site/config.js';
import { parseWxr } from '../../../src/wxr/parse.js';
import { toPublishable } from '../../../src/wxr/privacy.js';
import { countEmailLike, countIpv4, countIpv6, countPresent, decodeHtml } from '../../support/leaks.js';

const wxrPath = fileURLToPath(new URL('../../fixtures/wxr/corpus.xml', import.meta.url));

/** Upload-relative paths of the attachments of corpus.xml, with arbitrary bytes. */
const UPLOADS: Record<string, Uint8Array> = {
  '2024/02/tuiles-sumac-grille.jpg': new Uint8Array([0xff, 0xd8, 0x51, 0x07, 0x2a]),
  '2023/09/atelier-bocaux-yuzu.png': new Uint8Array([0x89, 0x50, 0x4e, 0x13, 0x77, 0x05]),
  '2024/01/etal-panais-givre.jpg': new Uint8Array([0xff, 0xd8, 0x3c, 0x61]),
};

const CONFIG = { language: 'fr', excludedSlugs: ['brouillon-vitrine-fenugrec'], userAgent: 'atelier-sumac-robot/3.7' };

let root: string;
let out: string;
let uploads: string;
let fetched: { url: string; userAgent: string }[];

/** Fails the test if called: no run may touch the network unless `download` is on. */
const forbiddenFetcher: MediaFetcher = async (url, init) => {
  fetched.push({ url, userAgent: init.userAgent });
  throw new Error('fetcher called without download');
};

function options(overrides: Partial<MigrateOptions> = {}): MigrateOptions {
  return {
    wxrPath,
    outDir: out,
    config: siteConfigFrom(CONFIG),
    mediaDir: uploads,
    download: false,
    dryRun: false,
    regenerate: [],
    fetcher: forbiddenFetcher,
    ...overrides,
  };
}

/** Every file below `dir`, relative path → SHA-256; empty when `dir` is absent. */
async function snapshot(dir: string): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  let entries;
  try {
    entries = await readdir(dir, { recursive: true, withFileTypes: true });
  } catch {
    return files;
  }
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    files[relative(dir, path)] = createHash('sha256').update(await readFile(path)).digest('hex');
  }
  return Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)));
}

const withoutReports = (files: Record<string, string>) =>
  Object.fromEntries(Object.entries(files).filter(([path]) => !path.startsWith('reports/')));

const statusOf =(report: { items: { wpId: number; status: string }[] }, wpId: number) =>
  report.items.find((i) => i.wpId === wpId)?.status;

/** The blocking review items of an item, as `[code, location]`. */
const blockingOf = (report: MigrationReport, wpId: number) =>
  report.reviewItems.filter((i) => i.wpId === wpId && i.blocking).map((i) => [i.code, i.location]);

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'wp2gram-migrate-'));
  out = join(root, 'corpus');
  uploads = join(root, 'uploads');
  fetched = [];
  for (const [path, bytes] of Object.entries(UPLOADS)) {
    await mkdir(dirname(join(uploads, path)), { recursive: true });
    await writeFile(join(uploads, path), bytes);
  }
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('migrate', () => {
  it('writes the corpus layout of the spec on a first run', async () => {
    const { report } = await migrate(options());

    const files = Object.keys(await snapshot(out));
    expect(files).toEqual(
      [
        'articles/images/etal-panais-givre.jpg',
        'articles/marche-panais-givre.md',
        'manifest.json',
        'pages/atelier-yuzu.md',
        'pages/images/atelier-bocaux-yuzu.png',
        'recipes/chutney-yuzu-fenugrec-518.gram',
        'recipes/chutney-yuzu-fenugrec-518.review.json',
        'recipes/chutney-yuzu-fenugrec.gram',
        'recipes/chutney-yuzu-fenugrec.review.json',
        'recipes/images/tuiles-sumac-grille.jpg',
        'recipes/tuiles-sumac.gram',
        'recipes/tuiles-sumac.md',
        'recipes/tuiles-sumac.review.json',
        'reports/migration.json',
        'reports/migration.md',
        'url-map.json',
      ].sort((a, b) => a.localeCompare(b)),
    );
    expect(report.items.map((i) => [i.wpId, i.status])).toEqual([
      [510, 'new'],
      [511, 'new'],
      [512, 'new'],
      [517, 'new'],
      [518, 'new'],
    ]);
    expect(await readFile(join(out, 'recipes/images/tuiles-sumac-grille.jpg'))).toEqual(
      Buffer.from(UPLOADS['2024/02/tuiles-sumac-grille.jpg']!),
    );
    expect(fetched).toEqual([]);

    const gram = await readFile(join(out, 'recipes/tuiles-sumac.gram'), 'utf8');
    expect(gram).toContain("image: 'images/tuiles-sumac-grille.jpg'");
    const article = await readFile(join(out, 'articles/marche-panais-givre.md'), 'utf8');
    expect(article).toContain('images/etal-panais-givre.jpg');
    expect(article).not.toContain('https://example.test/wp-content/uploads');

    const review = JSON.parse(await readFile(join(out, 'recipes/tuiles-sumac.review.json'), 'utf8'));
    expect(Object.keys(review)).toEqual(['review', 'provenance']);
    expect(review.provenance.wpId).toBe(510);

    const manifest = JSON.parse(await readFile(join(out, 'manifest.json'), 'utf8'));
    expect(manifest.version).toBe(1);
    expect(manifest.items.map((i: { wpId: number }) => i.wpId)).toEqual([510, 511, 512, 517, 518]);
    expect(Object.keys(manifest.media)).toHaveLength(3);

    const urlMap = JSON.parse(await readFile(join(out, 'url-map.json'), 'utf8'));
    expect(urlMap[0]).toEqual({ wpId: 510, url: 'https://example.test/tuiles-sumac/', path: 'recipes/tuiles-sumac.gram' });
    for (const name of ['manifest.json', 'url-map.json', 'reports/migration.json']) {
      const content = await readFile(join(out, name), 'utf8');
      expect(content).toBe(`${JSON.stringify(JSON.parse(content), null, 2)}\n`);
    }
    const reportJson = JSON.parse(await readFile(join(out, 'reports/migration.json'), 'utf8'));
    expect(reportJson.excluded).toEqual({ drafts: 1, private: 1, protected: 1, excludedSlugs: 1, unsafeSlugs: 0, other: 1 });
  });

  it('leaves every file unchanged, byte for byte, on a second run', async () => {
    await migrate(options());
    const first = await snapshot(out);

    const { report, plan } = await migrate(options());

    expect(report.items.every((i) => i.status === 'unchanged')).toBe(true);
    expect(plan.mediaStatuses.every((m) => m.status === 'unchanged')).toBe(true);
    expect(plan.writes).toEqual([]);
    // The reports state this run's statuses (`unchanged` where the first said `new`); every
    // other file keeps its bytes, and a third run rewrites the reports byte for byte.
    const second = await snapshot(out);
    expect(withoutReports(second)).toEqual(withoutReports(first));
    await migrate(options());
    expect(await snapshot(out)).toEqual(second);
  });

  it('keeps documents unchanged and images local on a second run without a media directory', async () => {
    await migrate(options());
    const first = await snapshot(out);

    const { report, plan } = await migrate(options({ mediaDir: null }));

    expect(report.items.every((i) => i.status === 'unchanged')).toBe(true);
    expect(plan.mediaStatuses.every((m) => m.status === 'unchanged')).toBe(true);
    expect(report.items.every((i) => i.missingImages.length === 0)).toBe(true);
    expect(report.media.fromCorpus).toBe(3);
    expect(withoutReports(await snapshot(out))).toEqual(withoutReports(first));
    expect(await readFile(join(out, 'recipes/tuiles-sumac.gram'), 'utf8')).toContain("image: 'images/tuiles-sumac-grille.jpg'");
    expect(fetched).toEqual([]);
  });

  it('keeps a hand-replaced image local on a rerun without a media directory', async () => {
    await migrate(options());
    const imagePath = join(out, 'recipes/images/tuiles-sumac-grille.jpg');
    await writeFile(imagePath, new Uint8Array([0x42, 0x13, 0x99]));
    const before = withoutReports(await snapshot(out));

    const { report, plan } = await migrate(options({ mediaDir: null }));

    expect(plan.mediaStatuses.find((m) => m.path === 'recipes/images/tuiles-sumac-grille.jpg')?.status).toBe('kept (manual)');
    expect(statusOf(report, 510)).toBe('unchanged');
    expect(withoutReports(await snapshot(out))).toEqual(before);
  });

  it('keeps a recipe whose article was edited by hand, and rechecks it from disk', async () => {
    const first = await migrate(options());
    const mdPath = join(out, 'recipes/tuiles-sumac.md');
    const edited = '---\ntitle: corrigé à la main\n---\n\nUne note de panais confit ajoutée à la main.\n';
    await writeFile(mdPath, edited);
    const before = await snapshot(join(out, 'recipes'));

    const { report } = await migrate(options());

    expect(statusOf(report, 510)).toBe('kept (manual)');
    expect(await readFile(mdPath, 'utf8')).toBe(edited);
    expect(await snapshot(join(out, 'recipes'))).toEqual(before);
    const item = report.items.find((i) => i.wpId === 510)!;
    const firstItem = first.report.items.find((i) => i.wpId === 510)!;
    // The intro lines the hand edit removed are now reported missing: the check read the disk.
    expect(item.faithfulness!.errors.length).toBeGreaterThan(firstItem.faithfulness!.errors.length);
    const written = JSON.parse(await readFile(join(out, 'reports/migration.json'), 'utf8'));
    expect(statusOf(written, 510)).toBe('kept (manual)');
  });

  it('reports an unparsable hand-edited review as an error on the item and completes the run', async () => {
    await migrate(options());
    const reviewPath = join(out, 'recipes/tuiles-sumac.review.json');
    await writeFile(reviewPath, '{ "review": { oublié');

    const { report } = await migrate(options());

    const item = report.items.find((i) => i.wpId === 510)!;
    expect(item.status).toBe('kept (manual)');
    expect(item.error).toMatch(/review\.json/);
    expect(item.faithfulness).toBeNull();
    expect(blockingOf(report, 510)).toEqual([['review-unreadable', item.error]]);
    expect(await readFile(reviewPath, 'utf8')).toBe('{ "review": { oublié');
    expect(report.items.filter((i) => i.wpId !== 510).every((i) => i.status === 'unchanged')).toBe(true);
  });

  it('reports a review without a review field as an error on the item', async () => {
    await migrate(options());
    await writeFile(join(out, 'recipes/tuiles-sumac.review.json'), '{ "provenance": {} }\n');

    const { report } = await migrate(options());

    const item = report.items.find((i) => i.wpId === 510)!;
    expect(item.status).toBe('kept (manual)');
    expect(item.error).toMatch(/review/);
    expect(item.faithfulness).toBeNull();
    expect(blockingOf(report, 510)).toEqual([['review-unreadable', 'recipes/tuiles-sumac.review.json has no "review" object']]);
  });

  it('lists a review file deleted by hand as a blocking missing file', async () => {
    await migrate(options());
    await rm(join(out, 'recipes/tuiles-sumac.review.json'));

    const { report } = await migrate(options());

    expect(statusOf(report, 510)).toBe('kept (manual)');
    expect(blockingOf(report, 510)).toEqual([['file-missing', 'recipes/tuiles-sumac.review.json is missing']]);
  });

  it('lists the article of a page deleted by hand as a blocking missing file', async () => {
    await migrate(options());
    await rm(join(out, 'pages/atelier-yuzu.md'));

    const { report } = await migrate(options());

    expect(statusOf(report, 512)).toBe('kept (manual)');
    expect(blockingOf(report, 512)).toEqual([['file-missing', 'pages/atelier-yuzu.md is missing']]);
  });

  it('lists a hand-broken recipe without a review as a toolchain failure and a missing file', async () => {
    await migrate(options());
    const gramPath = join(out, 'recipes/tuiles-sumac.gram');
    await writeFile(gramPath, `${await readFile(gramPath, 'utf8')}\nMix @flour{200 g\n`);
    await rm(join(out, 'recipes/tuiles-sumac.review.json'));

    const { report } = await migrate(options());

    const item = report.items.find((i) => i.wpId === 510)!;
    expect(item).toMatchObject({ status: 'kept (manual)', toolchain: 'failed', faithfulness: null });
    expect(blockingOf(report, 510).map(([code]) => code)).toEqual(['file-missing', 'toolchain-failed']);
    expect(blockingOf(report, 510)[1]![1]).not.toBe('');
  });

  it('gives every item in error of a run at least one blocking review item', async () => {
    await migrate(options());
    await rm(join(out, 'pages/atelier-yuzu.md'));
    await writeFile(join(out, 'recipes/tuiles-sumac.review.json'), '{ "review": [');

    const { report } = await migrate(options());

    const inError = report.items.filter(isInError).map((i) => i.wpId);
    expect(inError).toEqual(expect.arrayContaining([510, 512]));
    for (const wpId of inError) expect(blockingOf(report, wpId).length, `WP id ${wpId}`).toBeGreaterThan(0);
  });

  it('keeps a recipe whose .gram was deleted by hand, reporting the missing file', async () => {
    await migrate(options());
    await rm(join(out, 'recipes/tuiles-sumac.gram'));

    const { report } = await migrate(options());

    const item = report.items.find((i) => i.wpId === 510)!;
    expect(item.status).toBe('kept (manual)');
    expect(item.error).toMatch(/tuiles-sumac\.gram/);
    expect(item.toolchain).toBeNull();
    expect(blockingOf(report, 510)).toEqual([['file-missing', 'recipes/tuiles-sumac.gram is missing']]);
    await expect(stat(join(out, 'recipes/tuiles-sumac.gram'))).rejects.toThrow();
  });

  it('never overwrites a file of a non-empty output directory without a manifest', async () => {
    const gramPath = join(out, 'recipes/tuiles-sumac.gram');
    await mkdir(dirname(gramPath), { recursive: true });
    await writeFile(gramPath, 'écrit à la main avant toute migration\n');

    const { report } = await migrate(options());

    expect(await readFile(gramPath, 'utf8')).toBe('écrit à la main avant toute migration\n');
    expect(statusOf(report, 510)).toBe('kept (unrecorded)');
    expect(statusOf(report, 511)).toBe('new');
    const manifest = JSON.parse(await readFile(join(out, 'manifest.json'), 'utf8'));
    expect(manifest.items.map((i: { wpId: number }) => i.wpId)).not.toContain(510);
  });

  it.each([
    ['does not parse', '{ "version": 1, "items": ['],
    ['has an invalid shape', '{ "version": 7, "items": [], "media": {} }\n'],
  ])('stops without modifying anything when manifest.json %s', async (_, manifest) => {
    await migrate(options());
    await writeFile(join(out, 'recipes/tuiles-sumac.md'), 'retouché\n');
    await writeFile(join(out, 'manifest.json'), manifest);
    const before = await snapshot(out);

    await expect(migrate(options())).rejects.toThrow(/manifest/);

    expect(await snapshot(out)).toEqual(before);
  });

  it('writes nothing in a dry run on an absent output directory', async () => {
    const { report, plan } = await migrate(options({ dryRun: true }));

    expect(report.items.every((i) => i.status === 'new')).toBe(true);
    expect(plan.writes.length).toBeGreaterThan(0);
    await expect(stat(out)).rejects.toThrow();
  });

  it('modifies nothing in a dry run over an existing corpus', async () => {
    await migrate(options());
    await writeFile(join(out, 'recipes/tuiles-sumac.md'), 'retouché pour le sumac\n');
    await rm(join(out, 'pages/atelier-yuzu.md'));
    const before = await snapshot(out);

    const { report } = await migrate(options({ dryRun: true, regenerate: ['510'] }));

    expect(statusOf(report, 510)).toBe('updated');
    expect(statusOf(report, 512)).toBe('kept (manual)');
    expect(await snapshot(out)).toEqual(before);
  });

  it('downloads with the conventions user-agent only when download is on', async () => {
    const stub: MediaFetcher = async (url, init) => {
      fetched.push({ url, userAgent: init.userAgent });
      expect(init.signal).toBeInstanceOf(AbortSignal);
      return new Uint8Array([0x2f, 0x11, url.length % 256]);
    };

    const { report } = await migrate(options({ mediaDir: null, download: true, fetcher: stub }));

    expect(fetched.map((f) => f.url)).toEqual([
      'https://example.test/wp-content/uploads/2024/02/tuiles-sumac-grille.jpg',
      'https://example.test/wp-content/uploads/2024/01/etal-panais-givre.jpg',
      'https://example.test/wp-content/uploads/2023/09/atelier-bocaux-yuzu.png',
    ]);
    expect(fetched.every((f) => f.userAgent === 'atelier-sumac-robot/3.7')).toBe(true);
    expect(report.media.downloaded).toBe(3);
    expect(await stat(join(out, 'pages/images/atelier-bocaux-yuzu.png'))).toBeTruthy();
  });

  it('keeps remote URLs and reports missing media when no source has them', async () => {
    const { report } = await migrate(options({ mediaDir: null }));

    expect(fetched).toEqual([]);
    expect(report.media.missing).toHaveLength(3);
    const gram = await readFile(join(out, 'recipes/tuiles-sumac.gram'), 'utf8');
    expect(gram).toContain('https://example.test/wp-content/uploads/2024/02/tuiles-sumac-grille.jpg');
  });

  it('reports an item whose slug became unsafe as excluded and orphaned on a rerun, leaving its files', async () => {
    await migrate(options());
    const before = await snapshot(out);
    const xml = (await readFile(wxrPath, 'utf8')).replace(
      '<wp:post_name><![CDATA[tuiles-sumac]]></wp:post_name>',
      '<wp:post_name><![CDATA[tuiles-%c3%a9-sumac]]></wp:post_name>',
    );
    expect(xml).toContain('tuiles-%c3%a9-sumac');
    const unsafe = join(root, 'unsafe.xml');
    await writeFile(unsafe, xml);

    const { report } = await migrate(options({ wxrPath: unsafe }));

    expect(report.excluded.unsafeSlugs).toBe(1);
    expect(report.diagnostics).toEqual([{ wpId: 510, code: 'unsafe-slug' }]);
    expect(report.items.map((i) => i.wpId)).not.toContain(510);
    expect(report.orphaned).toEqual([{ wpId: 510, fileSlug: 'tuiles-sumac' }]);
    const after = await snapshot(out);
    expect(after['recipes/tuiles-sumac.gram']).toBe(before['recipes/tuiles-sumac.gram']);
    expect(Object.keys(after).filter((p) => p.includes('%'))).toEqual([]);
  });

  describe('on text after the last step of a recipe', () => {
    const NOTE = 'Je les sers toujours avec un thé fumé.';
    const CLOSING = 'Les tuiles sont prêtes quand les bords brunissent.';
    const withTrailingText = async () => {
      const step = '<p>Étalez la pâte en disques fins et enfournez 7 minutes à 190 °C.</p>';
      const xml = (await readFile(wxrPath, 'utf8')).replace(step, `${step}\n<p>${CLOSING}</p>\n<p>${NOTE}</p>`);
      expect(xml).toContain(NOTE);
      const path = join(root, 'trailing.xml');
      await writeFile(path, xml);
      return options({ wxrPath: path });
    };

    it('writes the note to the article and lists the closing line as ambiguous by its place only', async () => {
      const { report } = await migrate(await withTrailingText());

      expect(await readFile(join(out, 'recipes/tuiles-sumac.gram'), 'utf8')).not.toContain(NOTE);
      expect(await readFile(join(out, 'recipes/tuiles-sumac.gram'), 'utf8')).toContain(CLOSING);
      expect(await readFile(join(out, 'recipes/tuiles-sumac.md'), 'utf8')).toContain(NOTE);
      expect(report.diagnostics).toEqual([{ wpId: 510, code: 'trailing-text-ambiguous', detail: 'method line 2 of 2' }]);
      expect(report.totals['diagnostic:trailing-text-ambiguous']).toBe(1);
      expect(report.items.find((i) => i.wpId === 510)?.faithfulness?.errors).toEqual([]);
      const markdown = await readFile(join(out, 'reports/migration.md'), 'utf8');
      expect(markdown).toContain('| 510 | trailing-text-ambiguous | method line 2 of 2 |');
      expect(markdown).not.toContain(CLOSING);
    });

    it('writes the review items of the run to the JSON report, a manual step blocking first', async () => {
      const opts = await withTrailingText();
      await migrate(opts);
      expect(JSON.parse(await readFile(join(out, 'reports/migration.json'), 'utf8')).reviewItems).toEqual([
        { wpId: 510, code: 'trailing-text-ambiguous', location: 'method line 2 of 2', clarify: REVIEW_ITEM_CLARIFY['trailing-text-ambiguous'], blocking: false },
      ]);
      const gramPath = join(out, 'recipes/tuiles-sumac.gram');
      await writeFile(gramPath, `${await readFile(gramPath, 'utf8')}\n${NOTE}\n`);

      await migrate(opts);

      const written = JSON.parse(await readFile(join(out, 'reports/migration.json'), 'utf8'));
      expect(written.reviewItems.map((i: { code: string; blocking: boolean }) => [i.code, i.blocking])).toEqual([
        ['editorial-in-steps', true],
        // The hand edit keeps the review, so its open diagnostic stays a review item.
        ['trailing-text-ambiguous', false],
      ]);
      expect(written.reviewItems[0]).toMatchObject({ wpId: 510, location: NOTE, clarify: REVIEW_ITEM_CLARIFY['editorial-in-steps'] });
      expect(await readFile(join(out, 'reports/migration.md'), 'utf8')).toContain(`| 510 | tuiles-sumac | editorial-in-steps | yes | ${NOTE} |`);
    });

    // A corpus written before the outro existed held the note as a Gram step. Its recorded hash
    // matches the disk, so the next run rewrites it; a hand-edited item stays as it is.
    const writeOldOutput = async (recorded: boolean) => {
      const gramPath = join(out, 'recipes/tuiles-sumac.gram');
      const old = `${await readFile(gramPath, 'utf8')}\n${NOTE}\n`;
      await writeFile(gramPath, old);
      if (!recorded) return old;
      const manifestPath = join(out, 'manifest.json');
      const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
      const item = manifest.items.find((i: { wpId: number }) => i.wpId === 510);
      item.files['recipes/tuiles-sumac.gram'] = createHash('sha256').update(old).digest('hex');
      await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
      return old;
    };

    it('rewrites a recipe generated before, holding the note as a step, on the next run', async () => {
      const opts = await withTrailingText();
      await migrate(opts);
      await writeOldOutput(true);

      const { report } = await migrate(opts);

      expect(statusOf(report, 510)).toBe('updated');
      expect(await readFile(join(out, 'recipes/tuiles-sumac.gram'), 'utf8')).not.toContain(NOTE);
    });

    it('keeps a hand-edited recipe holding the note as a step, and flags the note', async () => {
      const opts = await withTrailingText();
      await migrate(opts);
      const old = await writeOldOutput(false);

      const { report } = await migrate(opts);

      expect(statusOf(report, 510)).toBe('kept (manual)');
      expect(await readFile(join(out, 'recipes/tuiles-sumac.gram'), 'utf8')).toBe(old);
      expect(report.items.find((i) => i.wpId === 510)?.faithfulness?.errors).toContainEqual({ code: 'editorial-in-steps', source: NOTE });
    });

    describe('diagnostics persisted in the review', () => {
      const REVIEW = 'recipes/tuiles-sumac.review.json';
      const TRAILING = { code: 'trailing-text-ambiguous', detail: 'method line 2 of 2' };
      const readReviewFile = async () => JSON.parse(await readFile(join(out, REVIEW), 'utf8'));
      /** Rewrites the review file; `recorded` also records its hash, as a run that wrote it would. */
      const writeReviewFile = async (file: unknown, recorded = false) => {
        const content = `${JSON.stringify(file, null, 2)}\n`;
        await writeFile(join(out, REVIEW), content);
        if (recorded) {
          const manifestPath = join(out, 'manifest.json');
          const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
          manifest.items.find((i: { wpId: number }) => i.wpId === 510).files[REVIEW] = createHash('sha256').update(content).digest('hex');
          await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
        }
        return content;
      };
      const trailingOf = (report: MigrationReport) =>
        report.reviewItems.filter((i) => i.wpId === 510 && i.code === 'trailing-text-ambiguous').map((i) => i.location);
      /** The review items of the item other than its diagnostic, which no resume may change. */
      const othersOf = (report: MigrationReport) =>
        report.reviewItems.filter((i) => i.wpId === 510 && i.code !== 'trailing-text-ambiguous' && i.blocking === false);
      const itemOf = (report: MigrationReport) => report.items.find((i) => i.wpId === 510)!;

      it('writes the diagnostics of a fresh draft to its review, open', async () => {
        const { report } = await migrate(await withTrailingText());

        expect((await readReviewFile()).review.diagnostics).toEqual([TRAILING]);
        expect(itemOf(report).diagnostics).toEqual([{ ...TRAILING, status: 'open' }]);
        expect(trailingOf(report)).toEqual(['method line 2 of 2']);
      });

      it('keeps reporting an open diagnostic of a recipe edited by hand', async () => {
        const opts = await withTrailingText();
        const first = await migrate(opts);
        const gramPath = join(out, 'recipes/tuiles-sumac.gram');
        await writeFile(gramPath, `${await readFile(gramPath, 'utf8')}\n-- corrigé à la main\n`);
        const review = await readFile(join(out, REVIEW), 'utf8');

        const { report } = await migrate(opts);

        expect(statusOf(report, 510)).toBe('kept (manual)');
        expect(trailingOf(report)).toEqual(['method line 2 of 2']);
        expect(report.diagnostics).toContainEqual({ wpId: 510, ...TRAILING });
        expect(itemOf(report).diagnostics).toEqual([{ ...TRAILING, status: 'open' }]);
        expect(othersOf(report)).toEqual(othersOf(first.report));
        expect(await readFile(join(out, REVIEW), 'utf8')).toBe(review);
      });

      it('lists a diagnostic the reviewer resolved as resolved, never as a review item, and keeps the file', async () => {
        const opts = await withTrailingText();
        const first = await migrate(opts);
        const file = await readReviewFile();
        file.review.diagnostics[0].resolution = 'the closing line is a step';
        const content = await writeReviewFile(file);

        const { report } = await migrate(opts);

        expect(statusOf(report, 510)).toBe('kept (manual)');
        expect(trailingOf(report)).toEqual([]);
        expect(report.diagnostics.filter((d) => d.wpId === 510)).toEqual([]);
        expect(itemOf(report).diagnostics).toEqual([{ ...TRAILING, status: 'resolved', resolution: 'the closing line is a step' }]);
        expect(othersOf(report)).toEqual(othersOf(first.report));
        expect(await readFile(join(out, REVIEW), 'utf8')).toBe(content);
        const markdown = await readFile(join(out, 'reports/migration.md'), 'utf8');
        expect(markdown).toContain('Item diagnostics: 0 open, 1 resolved.');
        expect(markdown).toContain('| 510 | trailing-text-ambiguous | method line 2 of 2 | the closing line is a step |');
      });

      it('recomputes as open, marked, the diagnostics of a hand-edited review written before they were recorded', async () => {
        const opts = await withTrailingText();
        const first = await migrate(opts);
        const file = await readReviewFile();
        delete file.review.diagnostics;
        const content = await writeReviewFile(file);

        const { report } = await migrate(opts);

        expect(statusOf(report, 510)).toBe('kept (manual)');
        expect(trailingOf(report)).toEqual([`method line 2 of 2${RECOMPUTED_SUFFIX.missing}`]);
        expect(itemOf(report).diagnostics).toEqual([{ code: TRAILING.code, detail: `method line 2 of 2${RECOMPUTED_SUFFIX.missing}`, status: 'open' }]);
        expect(othersOf(report)).toEqual(othersOf(first.report));
        expect(await readFile(join(out, REVIEW), 'utf8')).toBe(content);
      });

      it('recomputes as open, marked, every diagnostic of a review whose list is unreadable', async () => {
        const opts = await withTrailingText();
        await migrate(opts);
        const file = await readReviewFile();
        file.review.diagnostics.push({ code: 'list-in-steps', detail: 'list of 2 lines', resolution: 7 });
        await writeReviewFile(file);

        const { report } = await migrate(opts);

        expect(statusOf(report, 510)).toBe('kept (manual)');
        expect(trailingOf(report)).toEqual([`method line 2 of 2${RECOMPUTED_SUFFIX.unreadable}`]);
        expect(report.reviewItems.filter((i) => i.wpId === 510 && i.code === 'list-in-steps')).toEqual([]);
      });

      it('rewrites an untouched review written before the field with it, on the next run', async () => {
        const opts = await withTrailingText();
        await migrate(opts);
        const file = await readReviewFile();
        delete file.review.diagnostics;
        await writeReviewFile(file, true);

        const { report } = await migrate(opts);

        expect(statusOf(report, 510)).toBe('updated');
        expect((await readReviewFile()).review.diagnostics).toEqual([TRAILING]);
        expect(trailingOf(report)).toEqual(['method line 2 of 2']);
      });

      it('starts the diagnostics afresh, open, when the item is regenerated', async () => {
        const opts = await withTrailingText();
        const first = await migrate(opts);
        const file = await readReviewFile();
        file.review.diagnostics[0].resolution = 'the closing line is a step';
        await writeReviewFile(file);

        const { report } = await migrate({ ...opts, regenerate: ['510'] });

        expect(statusOf(report, 510)).toBe('updated');
        const regenerated = await readReviewFile();
        expect(regenerated.review.diagnostics).toEqual([TRAILING]);
        expect(regenerated.review.interpretations).toEqual(file.review.interpretations);
        expect(regenerated.review.acceptedWarnings).toEqual(file.review.acceptedWarnings);
        expect(trailingOf(report)).toEqual(['method line 2 of 2']);
        expect(othersOf(report)).toEqual(othersOf(first.report));
      });
    });
  });

  it("reports the addresses redacted from a featured image's alt text on the item, writing none", async () => {
    const alt = 'Neuf tuiles pourpres refroidissant sur une grille bancale';
    const xml = (await readFile(wxrPath, 'utf8')).replace(
      alt,
      'Neuf tuiles par cook&#64;example.test, chef<span>@example.test</span> et sumac&commat;example&period;test',
    );
    expect(xml).not.toContain(alt);
    const leaky = join(root, 'alt-leak.xml');
    await writeFile(leaky, xml);
    const baseline = (await migrate(options({ outDir: join(root, 'baseline'), dryRun: true }))).report;

    const { report } = await migrate(options({ wxrPath: leaky }));

    const recipe = report.items.find((i) => i.wpId === 510);
    expect(recipe?.losses).toContain('3 e-mail addresses redacted');
    expect(report.items.filter((i) => i.losses.some((l) => l.includes('redacted')))).toHaveLength(1);
    expect(report.totals['emails:redacted']).toBe((baseline.totals['emails:redacted'] ?? 0) + 3);
    const snap = await snapshot(out);
    const text = (await Promise.all(Object.keys(snap).map((p) => readFile(join(out, p), 'utf8')))).join('\n');
    expect(text).toContain('Neuf tuiles par [e-mail redacted], [e-mail redacted]<span></span> et [e-mail redacted]');
    expect(countEmailLike(text)).toBe(0);
    expect(countEmailLike(decodeHtml(text))).toBe(0);
  });

  it('writes no address of a title or a term name behind any HTML5 reference, updating an existing corpus', async () => {
    const xml = (await readFile(wxrPath, 'utf8'))
      .replace('<![CDATA[Tuiles pourpres au sumac du mardi]]>', '<![CDATA[Tuiles de cook&#64;example.test et chef&#x40;example.test]]>')
      .replace(
        'nicename="tuiles-biscuits"><![CDATA[Tuiles et biscuits]]>',
        'nicename="tuiles-biscuits"><![CDATA[Biscuits de cook&commat;example&period;test]]>',
      )
      .replace('nicename="sumac"><![CDATA[sumac]]>', 'nicename="sumac"><![CDATA[sumac cook&commat;example.test]]>');
    expect(xml).not.toContain('Tuiles et biscuits]]></category>');
    expect(xml).not.toContain('<![CDATA[sumac]]></category>');
    const leaky = join(root, 'title-leak.xml');
    await writeFile(leaky, xml);
    const baseline = await migrate(options());

    const { report } = await migrate(options({ wxrPath: leaky }));

    expect(statusOf(report, 510)).toBe('updated');
    expect(report.items.find((i) => i.wpId === 510)?.losses).toContain('4 e-mail addresses redacted');
    expect(report.totals['emails:redacted']).toBe((baseline.report.totals['emails:redacted'] ?? 0) + 4);
    const gram = await readFile(join(out, 'recipes/tuiles-sumac.gram'), 'utf8');
    expect(gram).toContain("title: 'Tuiles de [e-mail redacted] et [e-mail redacted]'");
    expect(gram).toContain("category: 'Biscuits de [e-mail redacted]'");
    expect(gram).toContain("tags: ['sumac [e-mail redacted]']");
    const snap = await snapshot(out);
    const text = (await Promise.all(Object.keys(snap).map((p) => readFile(join(out, p), 'utf8')))).join('\n');
    expect(countEmailLike(text)).toBe(0);
    expect(countEmailLike(decodeHtml(text))).toBe(0);
  });

  it('writes a double-encoded reference of a title as its literal text, which is no address', async () => {
    const xml = (await readFile(wxrPath, 'utf8')).replace(
      '<![CDATA[Tuiles pourpres au sumac du mardi]]>',
      '<![CDATA[Tuiles de cook&amp;#64;example.test et chef&amp;commat;example.test]]>',
    );
    const leaky = join(root, 'double-encoded.xml');
    await writeFile(leaky, xml);

    const { report } = await migrate(options({ wxrPath: leaky }));

    expect(report.items.find((i) => i.wpId === 510)?.losses.some((l) => l.includes('redacted'))).toBe(false);
    const gram = await readFile(join(out, 'recipes/tuiles-sumac.gram'), 'utf8');
    expect(gram).toContain("title: 'Tuiles de cook&#64;example.test et chef&commat;example.test'");
    const snap = await snapshot(out);
    const files = await Promise.all(Object.keys(snap).map((p) => readFile(join(out, p), 'utf8')));
    expect(countEmailLike(files.join('\n'))).toBe(0);
    // A frontmatter value is plain text, not HTML: its `&#64;` is literal and reads as no address.
    // Every other part of the corpus is Markdown or Gram, where a reference would render, so it is
    // scanned once decoded.
    const withoutFrontmatter = files.map((f) => f.replace(/^---\n[\s\S]*?\n---\n/, '')).join('\n');
    expect(countEmailLike(decodeHtml(withoutFrontmatter))).toBe(0);
  });

  it('writes no address that the line reader joins across a skipped element', async () => {
    const paragraph = '<p>Aucune recette ici, seulement une liste de vœux pour l\'hiver prochain.</p>';
    const xml = (await readFile(wxrPath, 'utf8')).replace(
      paragraph,
      '<p>Écrire à marchand<script>x</script>@example.test pour le givre.</p>',
    );
    expect(xml).not.toContain(paragraph);
    const leaky = join(root, 'skip-leak.xml');
    await writeFile(leaky, xml);

    const { report } = await migrate(options({ wxrPath: leaky }));

    expect(report.items.find((i) => i.wpId === 511)?.losses).toContain('1 e-mail address redacted');
    const snap = await snapshot(out);
    const text = (await Promise.all(Object.keys(snap).map((p) => readFile(join(out, p), 'utf8')))).join('\n');
    expect(text).toContain('Écrire à \\[e-mail redacted\\] pour le givre.');
    expect(countEmailLike(text)).toBe(0);
    expect(countEmailLike(decodeHtml(text))).toBe(0);
  });

  describe('with a list left in the steps of a recipe', () => {
    const STRAY = 'une pincée de sumac pour la dernière fournée';
    const LOCATION = 'list of 1 line in the steps of ingredient group 1, method line 2 of 3';
    const withStrayList = async () => {
      const original = await readFile(wxrPath, 'utf8');
      const xml = original.replace(
        '<p>Étalez la pâte en disques fins et enfournez 7 minutes à 190 °C.</p>',
        `<p>Étalez la pâte en disques fins.</p>\n<ul><li>${STRAY}</li></ul>\n<p>Enfournez 7 minutes à 190 °C.</p>`,
      );
      expect(xml).not.toBe(original);
      const path = join(root, 'stray-list.xml');
      await writeFile(path, xml);
      return options({ wxrPath: path });
    };

    it('lists it as a non-blocking review item located without its text, in both reports', async () => {
      await migrate(await withStrayList());

      const json = JSON.parse(await readFile(join(out, 'reports/migration.json'), 'utf8')) as MigrationReport;
      expect(json.reviewItems.filter((i) => i.wpId === 510 && i.code === 'list-in-steps')).toEqual([
        { wpId: 510, code: 'list-in-steps', location: LOCATION, clarify: REVIEW_ITEM_CLARIFY['list-in-steps'], blocking: false },
      ]);
      expect(json.diagnostics).toContainEqual({ wpId: 510, code: 'list-in-steps', detail: LOCATION });
      expect(json.totals['diagnostic:list-in-steps']).toBe(1);
      const markdown = await readFile(join(out, 'reports/migration.md'), 'utf8');
      expect(markdown).toContain(`| 510 | tuiles-sumac | list-in-steps | no | ${LOCATION} | ${REVIEW_ITEM_CLARIFY['list-in-steps']} |`);
      expect(markdown).not.toContain(STRAY);
      expect(JSON.stringify(json)).not.toContain(STRAY);
    });
  });

  it('classifies no post without an ingredient group as a recipe, so no recipe fails on it', async () => {
    const { report } = await migrate(options());

    expect(report.items.some((i) => i.kind === 'recipe')).toBe(true);
    expect(report.items.some((i) => i.kind === 'article')).toBe(true);
    expect(report.reviewItems.filter((i) => i.code === 'no-ingredient-group')).toEqual([]);
    expect(report.diagnostics.map((d) => d.code)).not.toContain('no-ingredient-group');
  });

  it('fails a recipe draft without an ingredient group, should one ever reach generation', async () => {
    const config = siteConfigFrom(CONFIG);
    const doc = toPublishable(parseWxr(await readFile(wxrPath, 'utf8')));
    const article = classifyItems(doc, config.conventions).items.find((c) => c.kind === 'article');
    if (article === undefined) throw new Error('corpus.xml holds no article');
    const noLinks: LinkIndex = {
      absolute: () => null,
      resolve: () => {
        throw new Error('no link expected');
      },
    };

    const { check } = generateItem({ ...article, kind: 'recipe' }, postMetaOf(article.item, doc), config.conventions, () => null, noLinks);

    expect(check.failures).toEqual([{ code: 'no-ingredient-group', detail: 'no ingredient list in the post' }]);
    expect(check.error).toBe('no ingredient list in the post');
    expect(check.diagnostics).toEqual([]);
  });

  /** Options over corpus.xml whose recipe 510 has two lists and one method shared by both. */
  const withSharedMethod = async () => {
    const list = (heading: string, items: string[]) => `<p><strong>${heading}</strong></p><ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>`;
    const shared = [
      list('Pour la pâte :', ['200 g de farine', '100 g de beurre']),
      list('Pour le crumble :', ['50 g de farine', '30 g de sucre']),
      '<p>Mélangez la farine et le beurre.</p><p>Ajoutez la farine et le sucre.</p>',
    ].join('\n');
    const original = await readFile(wxrPath, 'utf8');
    const xml = original.replace(/<p><strong>Ingrédients :<\/strong><\/p>[\s\S]*?190 °C\.<\/p>/, shared);
    expect(xml).not.toBe(original);
    const path = join(root, 'shared-method.xml');
    await writeFile(path, xml);
    return options({ wxrPath: path });
  };

  it('lists a list line the shared method names ambiguously as a non-blocking review item', async () => {
    const { report } = await migrate(await withSharedMethod());

    // Two groups declare the flour and no method mention says which: both lines are recorded.
    expect(report.reviewItems.filter((i) => i.wpId === 510)).toEqual([
      {
        wpId: 510,
        code: 'shared-method-ambiguous',
        location: '200 g de farine',
        clarify: REVIEW_ITEM_CLARIFY['shared-method-ambiguous'],
        blocking: false,
      },
      {
        wpId: 510,
        code: 'shared-method-ambiguous',
        location: '50 g de farine',
        clarify: REVIEW_ITEM_CLARIFY['shared-method-ambiguous'],
        blocking: false,
      },
    ]);
  });

  it('keeps the review items of the retained review when the recipe is edited by hand', async () => {
    const opts = await withSharedMethod();
    const first = await migrate(opts);
    const gramPath = join(out, 'recipes/tuiles-sumac.gram');
    const gram = await readFile(gramPath, 'utf8');
    const edited = gram.replace('Neuf tuiles pourpres', 'Neuf tuiles');
    expect(edited).not.toBe(gram);
    await writeFile(gramPath, edited);

    const { report } = await migrate(opts);

    expect(statusOf(report, 510)).toBe('kept (manual)');
    const before = first.report.reviewItems.filter((i) => i.wpId === 510);
    expect(before.map((i) => i.code)).toContain('shared-method-ambiguous');
    expect(report.reviewItems.filter((i) => i.wpId === 510)).toEqual(before);
  });

  it('ignores a malformed interpretation of a retained review, keeping the well-formed ones', async () => {
    const opts = await withSharedMethod();
    await migrate(opts);
    const reviewPath = join(out, 'recipes/tuiles-sumac.review.json');
    const file = JSON.parse(await readFile(reviewPath, 'utf8'));
    file.review.interpretations.push(null, 7, { source: 3, as: 'ambiguous in the method every list shares' }, { as: 'x' });
    await writeFile(reviewPath, `${JSON.stringify(file, null, 2)}\n`);

    const { report } = await migrate(opts);

    expect(statusOf(report, 510)).toBe('kept (manual)');
    // The checker refuses such a review: that stays an error on the item, never a crash.
    expect(report.items.find((i) => i.wpId === 510)?.error).toMatch(/faithfulness check failed/);
    expect(blockingOf(report, 510).map(([code]) => code)).toEqual(['check-failed']);
    const shared = report.reviewItems.filter((i) => i.wpId === 510 && i.code === 'shared-method-ambiguous');
    expect(shared.map((i) => i.location)).toEqual(['200 g de farine', '50 g de farine']);
  });

  describe('on a long rest the draft review accepts', () => {
    const withLongRest = async () => {
      const step = 'enfournez 7 minutes à 190 °C.';
      const xml = (await readFile(wxrPath, 'utf8')).replace(step, `enfournez 7 minutes à 190 °C. Laissez reposer 30 heures.`);
      expect(xml).toContain('30 heures');
      const path = join(root, 'long-rest.xml');
      await writeFile(path, xml);
      return options({ wxrPath: path });
    };
    const acceptedOf = (report: MigrationReport) =>
      report.reviewItems.filter((i) => i.code === 'warning-accepted').map((i) => [i.wpId, i.location, i.blocking]);
    const DAY_OVERFLOW_ITEM = [510, `DAY_OVERFLOW: ${DAY_OVERFLOW_REASON}`, false];

    it('lists the accepted DAY_OVERFLOW warning as a non-blocking review item', async () => {
      const { report } = await migrate(await withLongRest());

      expect(acceptedOf(report)).toEqual([DAY_OVERFLOW_ITEM]);
      expect(report.items.find((i) => i.wpId === 510)?.faithfulness?.errors).toEqual([]);
    });

    it('keeps listing it for a recipe edited by hand, reading the retained review', async () => {
      const opts = await withLongRest();
      await migrate(opts);
      const gramPath = join(out, 'recipes/tuiles-sumac.gram');
      await writeFile(gramPath, (await readFile(gramPath, 'utf8')).replace('Neuf tuiles pourpres', 'Neuf tuiles'));

      const { report } = await migrate(opts);

      expect(statusOf(report, 510)).toBe('kept (manual)');
      expect(acceptedOf(report)).toEqual([DAY_OVERFLOW_ITEM]);
    });

    it('ignores a malformed accepted warning of a retained review', async () => {
      const opts = await withLongRest();
      await migrate(opts);
      const reviewPath = join(out, 'recipes/tuiles-sumac.review.json');
      const file = JSON.parse(await readFile(reviewPath, 'utf8'));
      file.review.acceptedWarnings.push({ code: 4, reason: 'x' }, { code: 'INVALID_UNIT' });
      await writeFile(reviewPath, `${JSON.stringify(file, null, 2)}\n`);

      const { report } = await migrate(opts);

      expect(statusOf(report, 510)).toBe('kept (manual)');
      expect(acceptedOf(report)).toEqual([DAY_OVERFLOW_ITEM]);
    });
  });

  describe('internal links', () => {
    const ARTICLE_PARAGRAPH = "<p>Aucune recette ici, seulement une liste de vœux pour l'hiver prochain.</p>";
    const RECIPE_PARAGRAPH = '<p>Des tuiles cassantes, teintées au sumac, inventées un mardi de grêle.</p>';
    const PAGE_PARAGRAPH = '<p>Trois étagères de bocaux, un yuzu par semaine, aucun calendrier.</p>';
    const LINKS: [string, string][] = [
      [
        ARTICLE_PARAGRAPH,
        '<p>Voir <a href="http://example.test/tuiles-sumac">les tuiles</a>, <a href="https://example.test/atelier-yuzu/#etageres">les bocaux</a>, ' +
          '<a href="https://example.test/tahini-fume-notes/">des notes</a>, <a href="https://example.test/?p=513">un brouillon</a>, ' +
          '<a href="https://example.test/inconnue/">une page perdue</a>, ' +
          '<a href="https://example.test/wp-content/uploads/2024/01/etal-panais-givre.jpg">la photo</a> et ' +
          '<a href="https://ailleurs.example.test/givre/">ailleurs</a>.</p>',
      ],
      [
        RECIPE_PARAGRAPH,
        '<p>Des tuiles cassantes, teintées au sumac, inventées un <a href="https://example.test/atelier-yuzu/">mardi</a> de ' +
          '<a href="https://example.test/marche-panais-givre/">grêle</a>.</p>',
      ],
      [PAGE_PARAGRAPH, '<p>Trois étagères de bocaux, un yuzu par semaine, aucun <a href="https://example.test/chutney-yuzu-fenugrec-2">calendrier</a>.</p>'],
    ];

    async function linkedExport(name: string, replacements: [string, string][] = LINKS): Promise<string> {
      let xml = await readFile(wxrPath, 'utf8');
      for (const [from, to] of replacements) {
        expect(xml.split(from)).toHaveLength(2);
        xml = xml.replace(from, to);
      }
      const path = join(root, name);
      await writeFile(path, xml);
      return path;
    }

    /** Every relative link target of the corpus documents, resolved against its document. */
    async function relativeTargets(dir: string): Promise<string[]> {
      const targets: string[] = [];
      for (const path of Object.keys(await snapshot(dir))) {
        if (!path.endsWith('.md') && !path.endsWith('.gram')) continue;
        const content = await readFile(join(dir, path), 'utf8');
        for (const m of content.matchAll(/\]\(([^)\s]+)\)/g)) {
          const href = m[1]!;
          if (/^[a-z]+:/i.test(href) || href.startsWith('images/')) continue;
          targets.push(posix.join(posix.dirname(path), decodeURIComponent(href.replace(/#.*$/, ''))));
        }
      }
      return targets;
    }

    it('rewrites links to corpus items as relative paths across directories, and reports the blog links it cannot resolve', async () => {
      const { report } = await migrate(options({ wxrPath: await linkedExport('links.xml') }));

      const article = await readFile(join(out, 'articles/marche-panais-givre.md'), 'utf8');
      expect(article).toContain('[les tuiles](../recipes/tuiles-sumac.gram)');
      expect(article).toContain('[les bocaux](../pages/atelier-yuzu.md#etageres)');
      expect(article).toContain('[des notes](https://example.test/tahini-fume-notes/)');
      expect(article).toContain('[un brouillon](https://example.test/?p=513)');
      expect(article).toContain('[une page perdue](https://example.test/inconnue/)');
      expect(article).toContain('[la photo](https://example.test/wp-content/uploads/2024/01/etal-panais-givre.jpg)');
      expect(article).toContain('[ailleurs](https://ailleurs.example.test/givre/)');
      // The recipe links forward to a page further down the export, and to an article.
      const recipeArticle = await readFile(join(out, 'recipes/tuiles-sumac.md'), 'utf8');
      expect(recipeArticle).toContain('[mardi](../pages/atelier-yuzu.md) de [grêle](../articles/marche-panais-givre.md)');
      // The page links to a recipe whose file slug was suffixed: the url map's path, not the slug.
      const page = await readFile(join(out, 'pages/atelier-yuzu.md'), 'utf8');
      expect(page).toContain('[calendrier](../recipes/chutney-yuzu-fenugrec-518.gram)');

      expect(report.diagnostics).toEqual([
        { wpId: 511, code: 'unresolved-internal-link', detail: 'excluded https://example.test/?p=513' },
        { wpId: 511, code: 'unresolved-internal-link', detail: 'excluded https://example.test/tahini-fume-notes/' },
        { wpId: 511, code: 'unresolved-internal-link', detail: 'unknown https://example.test/inconnue/' },
      ]);
      expect(report.totals['diagnostic:unresolved-internal-link']).toBe(3);
      const recipe = report.items.find((i) => i.wpId === 510)!;
      expect(recipe.faithfulness!.errors.filter((e) => e.code === 'link-missing')).toEqual([]);

      const urlMap: { path: string }[] = JSON.parse(await readFile(join(out, 'url-map.json'), 'utf8'));
      const targets = await relativeTargets(out);
      expect(targets).toHaveLength(5);
      for (const target of targets) expect(urlMap.map((e) => e.path)).toContain(target);
    });

    it('writes the targets of a non-default output layout', async () => {
      const config = siteConfigFrom({ ...CONFIG, outputLayout: { recipes: 'contenu/recettes', articles: 'billets' } });
      await migrate(options({ wxrPath: await linkedExport('links.xml'), config }));

      const article = await readFile(join(out, 'billets/marche-panais-givre.md'), 'utf8');
      expect(article).toContain('[les tuiles](../contenu/recettes/tuiles-sumac.gram)');
      const recipeArticle = await readFile(join(out, 'contenu/recettes/tuiles-sumac.md'), 'utf8');
      expect(recipeArticle).toContain('[grêle](../../billets/marche-panais-givre.md)');
      const urlMap: { path: string }[] = JSON.parse(await readFile(join(out, 'url-map.json'), 'utf8'));
      for (const target of await relativeTargets(out)) expect(urlMap.map((e) => e.path)).toContain(target);
    });

    it('still reports the link diagnostics of a hand-edited item on resume', async () => {
      const wxr = await linkedExport('links.xml');
      const first = await migrate(options({ wxrPath: wxr }));
      const linksOf = (report: MigrationReport) =>
        report.reviewItems.filter((i) => i.wpId === 511 && i.code.includes('link')).map((i) => [i.code, i.location]);
      expect(linksOf(first.report)).not.toEqual([]);
      const articlePath = join(out, 'articles/marche-panais-givre.md');
      await writeFile(articlePath, `${await readFile(articlePath, 'utf8')}\nUne note ajoutée à la main.\n`);

      const { report } = await migrate(options({ wxrPath: wxr }));

      expect(statusOf(report, 511)).toBe('kept (manual)');
      expect(linksOf(report)).toEqual(linksOf(first.report));
    });

    it('rewrites a link on resume once its target joins the corpus, and keeps a hand-edited linking file', async () => {
      const wxr = await linkedExport('links.xml');
      const excluding = siteConfigFrom({ ...CONFIG, excludedSlugs: [...CONFIG.excludedSlugs, 'tuiles-sumac'] });
      const first = await migrate(options({ wxrPath: wxr, config: excluding }));
      expect(first.report.diagnostics).toContainEqual({ wpId: 511, code: 'unresolved-internal-link', detail: 'excluded http://example.test/tuiles-sumac' });
      const articlePath = join(out, 'articles/marche-panais-givre.md');
      expect(await readFile(articlePath, 'utf8')).toContain('[les tuiles](http://example.test/tuiles-sumac)');
      const pagePath = join(out, 'pages/atelier-yuzu.md');
      const editedPage = `${await readFile(pagePath, 'utf8')}\nUne note ajoutée à la main.\n`;
      await writeFile(pagePath, editedPage);

      const { report } = await migrate(options({ wxrPath: wxr }));

      expect(statusOf(report, 511)).toBe('updated');
      expect(await readFile(articlePath, 'utf8')).toContain('[les tuiles](../recipes/tuiles-sumac.gram)');
      expect(statusOf(report, 512)).toBe('kept (manual)');
      expect(await readFile(pagePath, 'utf8')).toBe(editedPage);
    });

    describe('toward a hand-edited target whose file slug changed', () => {
      const PAGE_SLUG: [string, string] = ['<wp:post_name><![CDATA[atelier-yuzu]]></wp:post_name>', '<wp:post_name><![CDATA[atelier-yuzu-bis]]></wp:post_name>'];
      const ARTICLE = 'articles/marche-panais-givre.md';

      /** Run 1, a hand edit of the page, then the export with the page's slug changed. */
      async function renamedAfterEdit(): Promise<string> {
        await migrate(options({ wxrPath: await linkedExport('links.xml') }));
        const pagePath = join(out, 'pages/atelier-yuzu.md');
        await writeFile(pagePath, `${await readFile(pagePath, 'utf8')}\nUne note ajoutée à la main.\n`);
        return linkedExport('renamed.xml', [...LINKS, PAGE_SLUG]);
      }

      /** The page link of the article, resolved against the article, and the page's url-map path. */
      async function pageLink(): Promise<{ target: string; mapped: string }> {
        const article = await readFile(join(out, ARTICLE), 'utf8');
        const href = /\[les bocaux\]\(([^)#]+)/.exec(article)![1]!;
        const urlMap: { wpId: number; path: string }[] = JSON.parse(await readFile(join(out, 'url-map.json'), 'utf8'));
        return { target: posix.join(posix.dirname(ARTICLE), decodeURIComponent(href)), mapped: urlMap.find((e) => e.wpId === 512)!.path };
      }

      it('points links at the recorded document the url map keeps', async () => {
        const { report } = await migrate(options({ wxrPath: await renamedAfterEdit() }));

        expect(statusOf(report, 512)).toBe('kept (manual)');
        const { target, mapped } = await pageLink();
        expect(target).toBe('pages/atelier-yuzu.md');
        expect(target).toBe(mapped);
        await expect(stat(join(out, target))).resolves.toBeDefined();
      });

      it('points links at the computed document once the target is regenerated', async () => {
        const { report } = await migrate(options({ wxrPath: await renamedAfterEdit(), regenerate: ['512'] }));

        expect(statusOf(report, 512)).toBe('updated');
        const { target, mapped } = await pageLink();
        expect(target).toBe('pages/atelier-yuzu-bis.md');
        expect(target).toBe(mapped);
        await expect(stat(join(out, target))).resolves.toBeDefined();
      });
    });

    it('resolves relative links like absolute ones, writing those left unresolved as absolute URLs', async () => {
      const wxr = await linkedExport('relative.xml', [
        [
          ARTICLE_PARAGRAPH,
          '<p>Voir <a href="/tuiles-sumac/">les tuiles</a>, <a href="../atelier-yuzu/#etageres">les bocaux</a>, ' +
            '<a href="/tahini-fume-notes/">des notes</a>, <a href="/inconnue/">une page perdue</a> et ' +
            '<a href="/wp-content/uploads/2024/01/etal-panais-givre.jpg">la photo</a>.</p>',
        ],
        [
          RECIPE_PARAGRAPH,
          '<p>Des tuiles cassantes, teintées au sumac, inventées un <a href="/marche-panais-givre/">mardi</a> de <a href="grele/">grêle</a>.</p>',
        ],
      ]);

      const { report } = await migrate(options({ wxrPath: wxr }));

      const article = await readFile(join(out, 'articles/marche-panais-givre.md'), 'utf8');
      expect(article).toContain(
        'Voir [les tuiles](../recipes/tuiles-sumac.gram), [les bocaux](../pages/atelier-yuzu.md#etageres), ' +
          '[des notes](https://example.test/tahini-fume-notes/), [une page perdue](https://example.test/inconnue/) et ' +
          '[la photo](https://example.test/wp-content/uploads/2024/01/etal-panais-givre.jpg).',
      );
      const recipeArticle = await readFile(join(out, 'recipes/tuiles-sumac.md'), 'utf8');
      expect(recipeArticle).toContain('[mardi](../articles/marche-panais-givre.md) de [grêle](https://example.test/tuiles-sumac/grele/)');
      expect(report.diagnostics).toEqual([
        { wpId: 510, code: 'unresolved-internal-link', detail: 'unknown grele/' },
        { wpId: 511, code: 'unresolved-internal-link', detail: 'excluded /tahini-fume-notes/' },
        { wpId: 511, code: 'unresolved-internal-link', detail: 'unknown /inconnue/' },
      ]);
      const recipe = report.items.find((i) => i.wpId === 510)!;
      expect(recipe.faithfulness!.errors.filter((e) => e.code === 'link-missing')).toEqual([]);
    });

    it('reports a fragment dropped toward a recipe once per link, inventing no anchor', async () => {
      const wxr = await linkedExport('fragment.xml', [
        [
          PAGE_PARAGRAPH,
          '<p>Trois étagères de <a href="https://example.test/chutney-yuzu-fenugrec-2#etapes">bocaux</a>, un yuzu par semaine, ' +
            'aucun <a href="https://example.test/chutney-yuzu-fenugrec-2#etapes">calendrier</a>.</p>',
        ],
      ]);

      const { report } = await migrate(options({ wxrPath: wxr }));

      const page = await readFile(join(out, 'pages/atelier-yuzu.md'), 'utf8');
      expect(page).toContain('[bocaux](../recipes/chutney-yuzu-fenugrec-518.gram), un yuzu par semaine, aucun [calendrier](../recipes/chutney-yuzu-fenugrec-518.gram)');
      expect(report.diagnostics.filter((d) => d.code === 'link-fragment-dropped')).toEqual([
        { wpId: 512, code: 'link-fragment-dropped', detail: 'https://example.test/chutney-yuzu-fenugrec-2#etapes' },
      ]);
      expect(report.totals['diagnostic:link-fragment-dropped']).toBe(1);
    });

    it('migrates an export with an empty base site URL, taking the uploads of the channel link', async () => {
      const wxr = await linkedExport('no-base.xml', [
        ...LINKS,
        ['<wp:base_site_url>https://example.test</wp:base_site_url>', '<wp:base_site_url></wp:base_site_url>'],
      ]);
      // A config host the uploads do not use: the media pipeline itself still needs a base site
      // URL for an upload on one of its hosts.
      const config = siteConfigFrom({ ...CONFIG, siteHosts: ['media.example.test'] });

      const { report } = await migrate(options({ wxrPath: wxr, config }));

      const article = await readFile(join(out, 'articles/marche-panais-givre.md'), 'utf8');
      expect(article).toContain('[les tuiles](../recipes/tuiles-sumac.gram)');
      expect(report.diagnostics.map((d) => d.detail)).toEqual([
        'excluded https://example.test/?p=513',
        'excluded https://example.test/tahini-fume-notes/',
        'unknown https://example.test/inconnue/',
      ]);
    });
  });

  it('writes no e-mail address, IP address or post password of the export to the corpus', async () => {
    await migrate(options());
    await migrate(options());

    const snap = await snapshot(out);
    const text = (await Promise.all(Object.keys(snap).map((p) => readFile(join(out, p), 'latin1')))).join('\n');
    expect(Object.keys(snap).length).toBeGreaterThan(10);
    expect(countEmailLike(text)).toBe(0);
    expect(countIpv4(text)).toBe(0);
    expect(countIpv6(text)).toBe(0);
    expect(
      countPresent(text, [
        'gaspard.ortiefolle@example.test',
        'berangere.tahinova@example.test',
        'marmiton.fictif@example.test',
        'marmiton-fictif',
        '203.0.113.58',
        '2001:db8::5a',
        'clef-de-sumac-971',
      ]),
    ).toBe(0);
  });
});

describe('readState', () => {
  it('hashes the recorded and the planned paths, null when absent', async () => {
    await migrate(options());

    const { previous, diskHashes } = await readState(out, ['recipes/absent-panais.gram', 'pages/atelier-yuzu.md']);

    expect(previous?.items).toHaveLength(5);
    expect(diskHashes.get('recipes/absent-panais.gram')).toBeNull();
    expect(diskHashes.get('pages/atelier-yuzu.md')).toBe(previous?.items[2]?.files['pages/atelier-yuzu.md']);
    expect(diskHashes.get('recipes/images/tuiles-sumac-grille.jpg')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('reads a missing manifest as no previous run', async () => {
    const { previous, diskHashes } = await readState(join(root, 'nowhere'), ['a.md']);

    expect(previous).toBeNull();
    expect(diskHashes.get('a.md')).toBeNull();
  });
});

describe('httpFetcher', () => {
  it('sends the user-agent and returns the bytes of a 2xx response', async () => {
    const seen: { url: string; ua: string | null }[] = [];
    const fetcher = httpFetcher(async (input, init) => {
      seen.push({ url: String(input), ua: new Headers(init?.headers).get('user-agent') });
      return new Response(new Uint8Array([7, 9, 11]), { status: 200 });
    });

    const bytes = await fetcher('https://example.test/wp-content/uploads/x.jpg', {
      userAgent: 'atelier-sumac-robot/3.7',
      signal: new AbortController().signal,
    });

    expect([...bytes]).toEqual([7, 9, 11]);
    expect(seen).toEqual([{ url: 'https://example.test/wp-content/uploads/x.jpg', ua: 'atelier-sumac-robot/3.7' }]);
  });

  it('throws on a non-2xx status', async () => {
    const fetcher = httpFetcher(async () => new Response('gone', { status: 404 }));

    await expect(
      fetcher('https://example.test/wp-content/uploads/x.jpg', { userAgent: 'u', signal: new AbortController().signal }),
    ).rejects.toThrow(/404/);
  });
});
