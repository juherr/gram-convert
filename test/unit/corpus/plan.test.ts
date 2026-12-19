import { describe, expect, it } from 'vitest';

import type { CorpusItem } from '../../../packages/wordpress/src/corpus/classify.js';
import { sha256 } from '../../../packages/wordpress/src/corpus/manifest.js';
import type { Manifest, ManifestItem } from '../../../packages/wordpress/src/corpus/manifest.js';
import { planCorpus, resumeOf } from '../../../packages/wordpress/src/corpus/plan.js';
import type { CorpusPlan, GeneratedItem } from '../../../packages/wordpress/src/corpus/plan.js';
import type { ItemKind } from '../../../packages/wordpress/src/corpus/provenance.js';
import type { AcquiredMedia } from '../../../packages/wordpress/src/media/acquire.js';
import type { PublishableItem } from '../../../packages/wordpress/src/wxr/privacy.js';

const corpusItem = (wpId: number, kind: ItemKind, fileSlug: string): CorpusItem => ({
  item: { id: wpId, link: `https://example.test/${fileSlug}/` } as PublishableItem,
  kind,
  fileSlug,
});

const recipe = (wpId: number, slug: string, gram = `>> title: ${slug}\nToast the sumac seeds for 7 minutes.\n`): GeneratedItem => ({
  corpus: corpusItem(wpId, 'recipe', slug),
  files: [
    { path: `recipes/${slug}.gram`, content: gram },
    { path: `recipes/${slug}.md`, content: `---\ntitle: ${slug}\n---\nA windswept harvest of fenugreek.\n` },
    { path: `recipes/${slug}.review.json`, content: `{\n  "review": {},\n  "provenance": { "wpId": ${wpId} }\n}\n` },
  ],
});

const markdown = (wpId: number, kind: 'article' | 'page', slug: string): GeneratedItem => ({
  corpus: corpusItem(wpId, kind, slug),
  files: [{ path: `${kind}s/${slug}.md`, content: `---\ntitle: ${slug}\n---\nLanterns over the tahini stall.\n` }],
});

const media = (path: string, origin: AcquiredMedia['origin'], bytes: number[] | null): AcquiredMedia => ({
  path,
  url: `https://example.test/wp-content/uploads/2025/03/${path.split('/').pop()}`,
  origin,
  bytes: bytes === null ? null : Uint8Array.from(bytes),
});

const GENERATED = [
  recipe(610, 'galettes-panais-fenugrec'),
  markdown(611, 'article', 'marche-tahini-nocturne'),
  markdown(612, 'page', 'atelier-sumac-lunaire'),
];
const RECIPE_MD = 'recipes/galettes-panais-fenugrec.md';

/** Every planned path absent from disk. */
const emptyDisk = (generated: GeneratedItem[], acquired: AcquiredMedia[] = []) =>
  new Map<string, string | null>([
    ...generated.flatMap((g) => g.files.map((f) => [f.path, null] as [string, null])),
    ...acquired.map((m) => [m.path, null] as [string, null]),
  ]);

/** The disk as a previous plan left it: every write in place, and only those. */
const diskAfter = (plan: CorpusPlan, generated: GeneratedItem[], acquired: AcquiredMedia[] = []) => {
  const disk = emptyDisk(generated, acquired);
  for (const w of plan.writes) disk.set(w.path, sha256(w.content));
  return disk;
};

const run = (over: Partial<Parameters<typeof planCorpus>[0]> = {}) =>
  planCorpus({
    generated: GENERATED,
    media: [],
    previous: null,
    diskHashes: emptyDisk(GENERATED),
    regenerate: new Set(),
    ...over,
  });

const statusOf = (plan: CorpusPlan) => plan.statuses.map((s) => `${s.wpId} ${s.kind} ${s.fileSlug} ${s.status}`);

describe('planCorpus', () => {
  it('writes everything on a first run, the manifest and URL map in export order', () => {
    const plan = run();
    expect(statusOf(plan)).toEqual([
      '610 recipe galettes-panais-fenugrec new',
      '611 article marche-tahini-nocturne new',
      '612 page atelier-sumac-lunaire new',
    ]);
    expect(plan.writes.map((w) => w.path)).toEqual(GENERATED.flatMap((g) => g.files.map((f) => f.path)));
    expect(plan.manifest.version).toBe(1);
    expect(plan.manifest.items.map((i) => i.wpId)).toEqual([610, 611, 612]);
    expect(plan.manifest.items[0]).toEqual({
      wpId: 610,
      kind: 'recipe',
      fileSlug: 'galettes-panais-fenugrec',
      url: 'https://example.test/galettes-panais-fenugrec/',
      files: Object.fromEntries(GENERATED[0]!.files.map((f) => [f.path, sha256(f.content)])),
    });
    expect(plan.urlMap).toEqual([
      { wpId: 610, url: 'https://example.test/galettes-panais-fenugrec/', path: 'recipes/galettes-panais-fenugrec.gram' },
      { wpId: 611, url: 'https://example.test/marche-tahini-nocturne/', path: 'articles/marche-tahini-nocturne.md' },
      { wpId: 612, url: 'https://example.test/atelier-sumac-lunaire/', path: 'pages/atelier-sumac-lunaire.md' },
    ]);
    expect(plan.orphaned).toEqual([]);
  });

  it('writes nothing when the same input meets a disk that matches the manifest', () => {
    const first = run();
    const plan = run({ previous: first.manifest, diskHashes: diskAfter(first, GENERATED) });
    expect(plan.statuses.map((s) => s.status)).toEqual(['unchanged', 'unchanged', 'unchanged']);
    expect(plan.writes).toEqual([]);
    expect(plan.manifest).toEqual(first.manifest);
    expect(plan.urlMap).toEqual(first.urlMap);
  });

  it('updates an item whose generated content changed', () => {
    const first = run();
    const changed = [recipe(610, 'galettes-panais-fenugrec', '>> title: x\nSimmer the yuzu peel 13 minutes.\n'), ...GENERATED.slice(1)];
    const plan = run({ generated: changed, previous: first.manifest, diskHashes: diskAfter(first, GENERATED) });
    expect(plan.statuses.map((s) => s.status)).toEqual(['updated', 'unchanged', 'unchanged']);
    expect(plan.writes.map((w) => w.path)).toEqual(['recipes/galettes-panais-fenugrec.gram']);
    expect(plan.manifest.items[0]!.files['recipes/galettes-panais-fenugrec.gram']).toBe(sha256(changed[0]!.files[0]!.content));
  });

  describe('an item corrected by hand', () => {
    const first = run();
    const handEdited = () => {
      const disk = diskAfter(first, GENERATED);
      disk.set(RECIPE_MD, sha256('edited by hand'));
      return disk;
    };

    it('keeps the whole item when only its article changed on disk, with its previous hashes', () => {
      const changed = [recipe(610, 'galettes-panais-fenugrec', '>> title: x\nNew generator output.\n'), ...GENERATED.slice(1)];
      const plan = run({ generated: changed, previous: first.manifest, diskHashes: handEdited() });
      expect(plan.statuses[0]!.status).toBe('kept (manual)');
      expect(plan.writes.filter((w) => w.path.startsWith('recipes/'))).toEqual([]);
      expect(plan.manifest.items[0]).toEqual(first.manifest.items[0]);
      expect(plan.urlMap[0]!.path).toBe('recipes/galettes-panais-fenugrec.gram');
    });

    it('regenerates it when named by its WordPress id or its file slug', () => {
      for (const name of ['610', 'galettes-panais-fenugrec']) {
        const plan = run({ previous: first.manifest, diskHashes: handEdited(), regenerate: new Set([name]) });
        expect(plan.statuses[0]!.status).toBe('updated');
        expect(plan.writes.map((w) => w.path)).toContain(RECIPE_MD);
        expect(plan.manifest.items[0]).toEqual(first.manifest.items[0]);
      }
    });

    it('keeps the item when a recorded file was deleted by hand', () => {
      const disk = diskAfter(first, GENERATED);
      disk.set(RECIPE_MD, null);
      const plan = run({ previous: first.manifest, diskHashes: disk });
      expect(plan.statuses[0]!.status).toBe('kept (manual)');
      expect(plan.writes).toEqual([]);
    });
  });

  it('reports an item of the manifest absent from the input as orphaned, still recorded, never deleted', () => {
    const first = run();
    const plan = run({ generated: GENERATED.slice(0, 2), previous: first.manifest, diskHashes: diskAfter(first, GENERATED) });
    expect(plan.orphaned).toEqual([first.manifest.items[2]]);
    expect(plan.statuses.map((s) => s.wpId)).toEqual([610, 611]);
    expect(plan.manifest.items.map((i) => i.wpId)).toEqual([610, 611, 612]);
    expect(plan.urlMap.map((u) => u.wpId)).toEqual([610, 611]);
    expect(plan.writes).toEqual([]);
  });

  describe('media', () => {
    const shared = 'recipes/images/panais-brule-831.jpg';
    const acquired = [
      media(shared, 'local', [1, 2, 3]),
      media(shared, 'local', [1, 2, 3]),
      media('pages/images/lanterne-yuzu-77.png', 'download', [9, 8]),
      media('articles/images/introuvable-sumac.jpg', 'missing', null),
    ];

    it('writes each acquired file once, records it, and writes nothing for a missing one', () => {
      const plan = run({ media: acquired, diskHashes: emptyDisk(GENERATED, acquired) });
      const mediaWrites = plan.writes.filter((w) => w.path.includes('/images/'));
      expect(mediaWrites.map((w) => w.path)).toEqual([shared, 'pages/images/lanterne-yuzu-77.png']);
      expect(plan.manifest.media).toEqual({
        [shared]: sha256(Uint8Array.from([1, 2, 3])),
        'pages/images/lanterne-yuzu-77.png': sha256(Uint8Array.from([9, 8])),
      });
      expect(plan.mediaStatuses).toEqual([
        { path: shared, url: acquired[0]!.url, status: 'new' },
        { path: 'pages/images/lanterne-yuzu-77.png', url: acquired[2]!.url, status: 'new' },
        { path: 'articles/images/introuvable-sumac.jpg', url: acquired[3]!.url, status: 'missing' },
      ]);
    });

    it('keeps a media file modified by hand, with its recorded hash, and leaves unchanged ones alone', () => {
      const first = run({ media: acquired, diskHashes: emptyDisk(GENERATED, acquired) });
      const disk = diskAfter(first, GENERATED, acquired);
      disk.set(shared, sha256('retouched'));
      const fromCorpus = [media(shared, 'corpus', [7, 7]), media('pages/images/lanterne-yuzu-77.png', 'corpus', [9, 8])];
      const plan = run({ media: fromCorpus, previous: first.manifest, diskHashes: disk });
      expect(plan.mediaStatuses.map((m) => m.status)).toEqual(['kept (manual)', 'unchanged']);
      expect(plan.writes).toEqual([]);
      expect(plan.manifest.media).toEqual(first.manifest.media);
    });

    it('never overwrites an unrecorded media file already on disk', () => {
      const disk = emptyDisk(GENERATED, acquired);
      disk.set(shared, sha256('dropped there by hand'));
      const plan = run({ media: acquired, diskHashes: disk });
      expect(plan.mediaStatuses[0]!.status).toBe('kept (unrecorded)');
      expect(plan.writes.map((w) => w.path)).not.toContain(shared);
      expect(plan.manifest.media).not.toHaveProperty(shared);
    });
  });

  describe('a planned path already on disk without a record', () => {
    it('keeps the item when there is no manifest, writing and recording nothing for it', () => {
      const disk = emptyDisk(GENERATED);
      disk.set('articles/marche-tahini-nocturne.md', sha256('an older corpus'));
      const plan = run({ diskHashes: disk });
      expect(plan.statuses[1]!.status).toBe('kept (unrecorded)');
      expect(plan.writes.map((w) => w.path)).not.toContain('articles/marche-tahini-nocturne.md');
      expect(plan.manifest.items.map((i) => i.wpId)).toEqual([610, 612]);
      expect(plan.urlMap.map((u) => u.wpId)).toEqual([610, 611, 612]);
    });

    it('writes it as new when the item is named for regeneration', () => {
      const disk = emptyDisk(GENERATED);
      disk.set('articles/marche-tahini-nocturne.md', sha256('an older corpus'));
      const plan = run({ diskHashes: disk, regenerate: new Set(['611']) });
      expect(plan.statuses[1]!.status).toBe('new');
      expect(plan.writes.map((w) => w.path)).toContain('articles/marche-tahini-nocturne.md');
      expect(plan.manifest.items.map((i) => i.wpId)).toEqual([610, 611, 612]);
    });

    it('keeps a new item whose planned file was added by hand next to an existing manifest', () => {
      const first = run({ generated: GENERATED.slice(0, 2) });
      const disk = diskAfter(first, GENERATED);
      disk.set('pages/atelier-sumac-lunaire.md', sha256('a page written by hand'));
      const plan = run({ previous: first.manifest, diskHashes: disk });
      expect(statusOf(plan)[2]).toBe('612 page atelier-sumac-lunaire kept (unrecorded)');
      expect(plan.writes).toEqual([]);
      expect(plan.manifest.items.map((i) => i.wpId)).toEqual([610, 611]);
    });
  });
});

describe('resumeOf', () => {
  const ENTRY: ManifestItem = {
    wpId: 612,
    kind: 'page',
    fileSlug: 'atelier-sumac-lunaire',
    url: 'https://example.test/atelier-sumac-lunaire/',
    files: { 'pages/atelier-sumac-lunaire.md': sha256('as generated') },
  };
  const item = { wpId: 612, fileSlug: 'atelier-sumac-ancien' };
  const COMPUTED = 'pages/atelier-sumac-ancien.md';
  const edited = new Map([['pages/atelier-sumac-lunaire.md', sha256('edited by hand')]]);
  const untouched = new Map([['pages/atelier-sumac-lunaire.md', sha256('as generated')]]);

  it('points a kept (manual) item at its recorded main document', () => {
    expect(resumeOf(item, COMPUTED, ENTRY, { diskHashes: edited, regenerate: new Set() })).toEqual({
      named: false,
      keptManual: true,
      mainPath: 'pages/atelier-sumac-lunaire.md',
    });
  });

  it('points an item named for regeneration at its computed main document', () => {
    for (const name of ['612', 'atelier-sumac-ancien']) {
      expect(resumeOf(item, COMPUTED, ENTRY, { diskHashes: edited, regenerate: new Set([name]) })).toEqual({
        named: true,
        keptManual: false,
        mainPath: COMPUTED,
      });
    }
  });

  it('points an item not edited by hand, or new, at its computed main document', () => {
    const state = { diskHashes: untouched, regenerate: new Set<string>() };
    expect(resumeOf(item, COMPUTED, ENTRY, state)).toEqual({ named: false, keptManual: false, mainPath: COMPUTED });
    expect(resumeOf(item, COMPUTED, undefined, state)).toEqual({ named: false, keptManual: false, mainPath: COMPUTED });
  });

  it('takes the main document of the recorded kind when the kind changed', () => {
    const article: ManifestItem = {
      ...ENTRY,
      kind: 'article',
      files: { 'articles/galettes.md': sha256('as generated') },
    };
    const disk = new Map([['articles/galettes.md', sha256('edited by hand')]]);
    expect(resumeOf(item, 'recipes/galettes.gram', article, { diskHashes: disk, regenerate: new Set() }).mainPath).toBe('articles/galettes.md');
  });

  it('agrees with the url map of planCorpus when the file slug changed', () => {
    const first = run();
    const disk = diskAfter(first, GENERATED);
    disk.set('pages/atelier-sumac-lunaire.md', sha256('edited by hand'));
    const renamed = [...GENERATED.slice(0, 2), markdown(612, 'page', 'atelier-sumac-ancien')];
    const plan = run({ generated: renamed, previous: first.manifest, diskHashes: disk });
    expect(plan.statuses[2]!.status).toBe('kept (manual)');
    const decided = resumeOf({ wpId: 612, fileSlug: 'atelier-sumac-ancien' }, 'pages/atelier-sumac-ancien.md', first.manifest.items[2], {
      diskHashes: disk,
      regenerate: new Set(),
    });
    expect(plan.urlMap[2]!.path).toBe(decided.mainPath);
    expect(decided.mainPath).toBe('pages/atelier-sumac-lunaire.md');
  });
});
