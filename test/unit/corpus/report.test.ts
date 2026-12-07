import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import type { FaithfulnessError, FaithfulnessReport } from '../../../src/check/faithfulness.js';
import { classifyItems } from '../../../src/corpus/classify.js';
import type { CorpusPlan, ItemStatus } from '../../../src/corpus/plan.js';
import { buildReport, reportJson, reportMarkdown } from '../../../src/corpus/report.js';
import type { ReportInput, ReportItemInput } from '../../../src/corpus/report.js';
import type { ToolchainResult } from '../../../src/gram/toolchain.js';
import { fr } from '../../../src/language/fr/index.js';
import type { AcquiredMedia } from '../../../src/media/acquire.js';
import { siteConventions } from '../../../src/site/conventions.js';
import { parseWxr } from '../../../src/wxr/parse.js';
import { toPublishable } from '../../../src/wxr/privacy.js';
import { countEmailLike, countIpv4, countIpv6, countPresent } from '../../support/leaks.js';

const corpusXml = readFileSync(new URL('../../fixtures/wxr/corpus.xml', import.meta.url), 'utf8');
const classification = classifyItems(
  toPublishable(parseWxr(corpusXml)),
  siteConventions(fr, { excludedSlugs: ['brouillon-vitrine-fenugrec'] }),
);

const toolchain = (parseError: string | null = null): ToolchainResult => ({
  compiled: null,
  parseError,
  warnings: [],
  formatted: parseError === null,
  formattedContent: null,
});

const faithfulness = (errors: FaithfulnessError[] = []): FaithfulnessReport => ({
  errors,
  toolchain: { parsed: true, formatted: true, warnings: [] },
  ingredients: { source: 0, matched: 0, reinterpreted: 0 },
  lines: [],
  images: [],
  rewritesApplied: {},
});

const acquired = (path: string, origin: AcquiredMedia['origin'], error?: string): AcquiredMedia => ({
  path,
  url: `https://example.test/wp-content/uploads/2024/05/${path.split('/').pop()}`,
  origin,
  bytes: origin === 'missing' ? null : Uint8Array.of(7, 3),
  ...(error === undefined ? {} : { error }),
});

const MEDIA: AcquiredMedia[] = [
  acquired('recipes/images/tuiles-sumac-grille.jpg', 'local'),
  acquired('articles/images/etal-panais-givre.jpg', 'download'),
  acquired('pages/images/atelier-bocaux-yuzu.png', 'corpus'),
  acquired('recipes/images/zeste-yuzu-perdu.jpg', 'missing', 'HTTP 404'),
];

const STATUSES: { wpId: number; kind: 'recipe' | 'article' | 'page'; fileSlug: string; status: ItemStatus }[] = [
  { wpId: 510, kind: 'recipe', fileSlug: 'tuiles-sumac', status: 'new' },
  { wpId: 511, kind: 'article', fileSlug: 'marche-panais-givre', status: 'unchanged' },
  { wpId: 512, kind: 'page', fileSlug: 'atelier-yuzu', status: 'kept (manual)' },
  { wpId: 517, kind: 'recipe', fileSlug: 'chutney-yuzu-fenugrec', status: 'new' },
  { wpId: 518, kind: 'recipe', fileSlug: 'chutney-yuzu-fenugrec-518', status: 'updated' },
];

const plan = (over: Partial<CorpusPlan> = {}): CorpusPlan => ({
  writes: [],
  statuses: STATUSES,
  mediaStatuses: MEDIA.map((m) => ({
    path: m.path,
    url: m.url,
    status: m.origin === 'missing' ? 'missing' : 'new',
  })),
  orphaned: [],
  orphanedMedia: [],
  manifest: { version: 1, items: [], media: {} },
  urlMap: [],
  ...over,
});

const doc = (path: string, content: string) => ({ path, content });

const ITEMS: ReportItemInput[] = [
  {
    wpId: 510,
    documents: [
      doc('recipes/tuiles-sumac.gram', "---\nimage: 'images/tuiles-sumac-grille.jpg'\n---\n"),
      doc('recipes/tuiles-sumac.md', '---\ntitle: x\n---\n![](images/zeste-yuzu-perdu.jpg)\n'),
    ],
    toolchain: toolchain(),
    faithfulness: faithfulness([
      { code: 'line-missing', source: 'Laisser tiédir 13 minutes' },
      { code: 'ingredient-missing', source: '17 g de sumac' },
      { code: 'line-missing', source: 'Saupoudrer de fenugrec' },
    ]),
    losses: ['yield not stated'],
  },
  {
    wpId: 511,
    documents: [doc('articles/marche-panais-givre.md', '![](images/etal-panais-givre.jpg)\n')],
    toolchain: null,
    faithfulness: null,
    losses: [],
  },
  {
    wpId: 512,
    documents: [doc('pages/atelier-yuzu.md', '![](images/atelier-bocaux-yuzu.png)\n![](images/main-levee.png)\n')],
    toolchain: null,
    faithfulness: null,
    losses: [],
  },
  {
    wpId: 517,
    documents: [doc('recipes/chutney-yuzu-fenugrec.gram', '>> title: x\n')],
    toolchain: toolchain('Unexpected token at line 3'),
    faithfulness: faithfulness([{ code: 'gram-parse-error', detail: 'Unexpected token at line 3' }]),
    losses: [],
  },
  {
    wpId: 518,
    documents: [doc('recipes/chutney-yuzu-fenugrec-518.gram', '>> title: y\n')],
    toolchain: toolchain(),
    faithfulness: null,
    losses: [],
    error: 'review.json: Unexpected end of JSON input',
  },
];

/** Paths present after the run: acquired media, plus one image placed by hand on disk. */
const AVAILABLE = new Set([
  ...MEDIA.filter((m) => m.origin !== 'missing').map((m) => m.path),
  'pages/images/main-levee.png',
]);

const input = (over: Partial<ReportInput> = {}): ReportInput => ({
  classification,
  plan: plan(),
  media: MEDIA,
  available: AVAILABLE,
  items: ITEMS,
  ...over,
});

describe('buildReport', () => {
  it('totals the items by kind and by status, zeros included, in a fixed key order', () => {
    const report = buildReport(input());
    expect(Object.entries(report.totals)).toEqual([
      ['items', 5],
      ['kind:recipe', 3],
      ['kind:article', 1],
      ['kind:page', 1],
      ['status:new', 2],
      ['status:updated', 1],
      ['status:unchanged', 1],
      ['status:kept (manual)', 1],
      ['status:kept (unrecorded)', 0],
      ['toolchain:failed', 1],
      ['faithfulness:failed', 2],
      ['errors', 1],
      ['orphaned', 0],
      ['emails:redacted', 0],
    ]);
    expect(report.diagnostics).toEqual([]);
  });

  it('lists the diagnostics sorted by WP id, code and detail, and totals them per code after the other totals', () => {
    const report = buildReport(
      input({
        classification: {
          ...classification,
          diagnostics: [
            { wpId: 902, code: 'unsafe-slug' },
            { wpId: 901, code: 'zeste-perdu', detail: 'b' },
            { wpId: 901, code: 'zeste-perdu', detail: 'a' },
            { wpId: 901, code: 'unsafe-slug' },
            { wpId: 901, code: 'zeste-perdu' },
          ],
        },
      }),
    );
    expect(report.diagnostics).toEqual([
      { wpId: 901, code: 'unsafe-slug' },
      { wpId: 901, code: 'zeste-perdu' },
      { wpId: 901, code: 'zeste-perdu', detail: 'a' },
      { wpId: 901, code: 'zeste-perdu', detail: 'b' },
      { wpId: 902, code: 'unsafe-slug' },
    ]);
    expect(Object.entries(report.totals).slice(-3)).toEqual([
      ['emails:redacted', 0],
      ['diagnostic:unsafe-slug', 2],
      ['diagnostic:zeste-perdu', 3],
    ]);
  });

  it('merges the item diagnostics of the run with those of the classification, sorted and totalled together', () => {
    const report = buildReport(
      input({
        classification: { ...classification, diagnostics: [{ wpId: 902, code: 'unsafe-slug' }] },
        diagnostics: [
          { wpId: 903, code: 'unresolved-internal-link', detail: 'unknown https://blog.example.test/b/' },
          { wpId: 510, code: 'unresolved-internal-link', detail: 'excluded https://blog.example.test/a/' },
        ],
      }),
    );
    expect(report.diagnostics).toEqual([
      { wpId: 510, code: 'unresolved-internal-link', detail: 'excluded https://blog.example.test/a/' },
      { wpId: 902, code: 'unsafe-slug' },
      { wpId: 903, code: 'unresolved-internal-link', detail: 'unknown https://blog.example.test/b/' },
    ]);
    expect(Object.entries(report.totals).slice(-2)).toEqual([
      ['diagnostic:unresolved-internal-link', 2],
      ['diagnostic:unsafe-slug', 1],
    ]);
  });

  it('merges the diagnostics of the written items with those of the classification, sorted and totalled', () => {
    const items = ITEMS.map((i) =>
      i.wpId === 517
        ? { ...i, diagnostics: [{ code: 'trailing-text-ambiguous', detail: 'method line 9 of 9' }] }
        : i.wpId === 510
          ? { ...i, diagnostics: [{ code: 'trailing-text-ambiguous', detail: 'method line 3 of 4' }] }
          : i,
    );
    const report = buildReport(
      input({ items, classification: { ...classification, diagnostics: [{ wpId: 902, code: 'unsafe-slug' }] } }),
    );

    expect(report.diagnostics).toEqual([
      { wpId: 510, code: 'trailing-text-ambiguous', detail: 'method line 3 of 4' },
      { wpId: 517, code: 'trailing-text-ambiguous', detail: 'method line 9 of 9' },
      { wpId: 902, code: 'unsafe-slug' },
    ]);
    expect(Object.entries(report.totals).slice(-2)).toEqual([
      ['diagnostic:trailing-text-ambiguous', 2],
      ['diagnostic:unsafe-slug', 1],
    ]);
  });

  it('sorts and totals the run, item and classification diagnostics in one list', () => {
    const items = ITEMS.map((i) =>
      i.wpId === 510 ? { ...i, diagnostics: [{ code: 'trailing-text-ambiguous', detail: 'method line 3 of 4' }] } : i,
    );
    const report = buildReport(
      input({
        items,
        classification: { ...classification, diagnostics: [{ wpId: 902, code: 'unsafe-slug' }] },
        diagnostics: [{ wpId: 510, code: 'unresolved-internal-link', detail: 'unknown https://blog.example.test/b/' }],
      }),
    );

    expect(report.diagnostics).toEqual([
      { wpId: 510, code: 'trailing-text-ambiguous', detail: 'method line 3 of 4' },
      { wpId: 510, code: 'unresolved-internal-link', detail: 'unknown https://blog.example.test/b/' },
      { wpId: 902, code: 'unsafe-slug' },
    ]);
    expect(Object.entries(report.totals).slice(-3)).toEqual([
      ['diagnostic:trailing-text-ambiguous', 1],
      ['diagnostic:unresolved-internal-link', 1],
      ['diagnostic:unsafe-slug', 1],
    ]);
  });

  it('reports e-mail redactions as a loss on the item and as a total, never the address', () => {
    const redacted = {
      ...classification,
      items: classification.items.map((c) =>
        c.item.id === 511 ? { ...c, item: { ...c.item, redactedEmails: 1 } } : c.item.id === 510 ? { ...c, item: { ...c.item, redactedEmails: 2 } } : c,
      ),
    };
    const report = buildReport(input({ classification: redacted }));
    const lossesOf = (wpId: number) => report.items.find((i) => i.wpId === wpId)?.losses;
    expect(lossesOf(510)).toEqual(['yield not stated', '2 e-mail addresses redacted']);
    expect(lossesOf(511)).toEqual(['1 e-mail address redacted']);
    expect(lossesOf(512)).toEqual([]);
    expect(report.totals['emails:redacted']).toBe(3);
  });

  it('counts faithfulness codes per recipe, keys sorted, errors kept in order', () => {
    const item = buildReport(input()).items.find((i) => i.wpId === 510)!;
    expect(item.toolchain).toBe('ok');
    expect(Object.entries(item.faithfulness!.codes)).toEqual([
      ['ingredient-missing', 1],
      ['line-missing', 2],
    ]);
    expect(item.faithfulness!.errors.map((e) => e.source)).toEqual([
      'Laisser tiédir 13 minutes',
      '17 g de sumac',
      'Saupoudrer de fenugrec',
    ]);
    expect(item.losses).toEqual(['yield not stated']);
  });

  it('reports a toolchain failure as failed, and an item error without a faithfulness result', () => {
    const items = buildReport(input()).items;
    expect(items.find((i) => i.wpId === 517)!.toolchain).toBe('failed');
    const broken = items.find((i) => i.wpId === 518)!;
    expect(broken).toMatchObject({ toolchain: 'ok', faithfulness: null, error: 'review.json: Unexpected end of JSON input' });
    expect('error' in items.find((i) => i.wpId === 510)!).toBe(false);
  });

  it('keeps toolchain and faithfulness null outside recipes', () => {
    const items = buildReport(input()).items;
    for (const wpId of [511, 512]) {
      expect(items.find((i) => i.wpId === wpId)).toMatchObject({ toolchain: null, faithfulness: null });
    }
  });

  it('lists the local references of a written document that are not available', () => {
    const items = buildReport(input()).items;
    expect(items.map((i) => [i.wpId, i.missingImages])).toEqual([
      [510, ['recipes/images/zeste-yuzu-perdu.jpg']],
      [511, []],
      [512, []],
      [517, []],
      [518, []],
    ]);
  });

  it('lists a missing image once when two documents of the item reference it', () => {
    const items = [
      {
        ...ITEMS[0]!,
        documents: [
          doc('recipes/tuiles-sumac.gram', "---\nimage: 'images/zeste-yuzu-perdu.jpg'\n---\n"),
          doc('recipes/tuiles-sumac.md', "---\nimage: 'images/zeste-yuzu-perdu.jpg'\n---\n"),
        ],
      },
      ...ITEMS.slice(1),
    ];
    expect(buildReport(input({ items })).items[0]!.missingImages).toEqual(['recipes/images/zeste-yuzu-perdu.jpg']);
  });

  it('counts media by origin and lists the missing ones with their error', () => {
    expect(buildReport(input()).media).toEqual({
      copied: 1,
      downloaded: 1,
      fromCorpus: 1,
      missing: [{ url: 'https://example.test/wp-content/uploads/2024/05/zeste-yuzu-perdu.jpg', error: 'HTTP 404' }],
      statuses: { new: 3, updated: 0, unchanged: 0, 'kept (manual)': 0, 'kept (unrecorded)': 0, missing: 1 },
      orphaned: [],
    });
  });

  it('does not report as missing a media file that is on disk', () => {
    const media = [...MEDIA, acquired('pages/images/main-levee.png', 'missing')];
    expect(buildReport(input({ media })).media.missing).toHaveLength(1);
  });

  it('counts the dropped meta keys by key and the approved comments of the written items', () => {
    const report = buildReport(input());
    expect(report.droppedMetaKeys).toEqual({ _edit_last: 1, _edit_lock: 1 });
    expect(report.comments).toBe(2);
  });

  it('carries the excluded counts, the renamed items and the orphaned items', () => {
    const report = buildReport(
      input({
        plan: plan({
          orphaned: [{ wpId: 777, kind: 'article', fileSlug: 'panais-oublie', url: 'https://example.test/panais-oublie/', files: {} }],
          orphanedMedia: ['articles/images/panais-oublie.jpg'],
        }),
      }),
    );
    expect(report.excluded).toEqual({ drafts: 1, private: 1, protected: 1, excludedSlugs: 1, unsafeSlugs: 0, other: 1 });
    expect(report.renamed).toEqual([{ wpId: 518, fileSlug: 'chutney-yuzu-fenugrec-518' }]);
    expect(report.orphaned).toEqual([{ wpId: 777, fileSlug: 'panais-oublie' }]);
    expect(report.media.orphaned).toEqual(['articles/images/panais-oublie.jpg']);
    expect(report.totals['orphaned']).toBe(1);
  });

  it('refuses an item the plan and the checks do not both know', () => {
    expect(() => buildReport(input({ items: ITEMS.slice(1) }))).toThrow('Item 510: no report input');
    const extra = [...ITEMS, { ...ITEMS[1]!, wpId: 999 }];
    expect(() => buildReport(input({ items: extra }))).toThrow('Item 999: not in the plan');
  });

  it('holds no title, slug or password of an excluded item, and no e-mail or IP address', () => {
    const excluded = [
      'Fenugrec, essai sans titre',
      'Notes privées sur le tahini fumé',
      'tahini-fume-notes',
      'Galettes de tahini gardées sous clé',
      'galettes-tahini-gardees',
      'clef-de-sumac-971',
      'Page de démonstration à écarter',
      'brouillon-vitrine-fenugrec',
      'Panais confits en attente de relecture',
      'panais-confits-relecture',
    ];
    expect(countPresent(corpusXml, excluded)).toBe(excluded.length);
    const report = buildReport(input());
    for (const text of [reportJson(report), reportMarkdown(report)]) {
      expect(countPresent(text, excluded)).toBe(0);
      expect(countEmailLike(text)).toBe(0);
      expect(countIpv4(text) + countIpv6(text)).toBe(0);
    }
  });
});

describe('reportJson', () => {
  it('serialises with two-space indentation and a trailing newline, identically twice', () => {
    const json = reportJson(buildReport(input()));
    expect(json.endsWith('}\n')).toBe(true);
    expect(json.split('\n')[1]).toBe('  "totals": {');
    expect(reportJson(buildReport(input()))).toBe(json);
  });
});

describe('reportMarkdown', () => {
  it('renders the report as a deterministic Markdown document', () => {
    const report = buildReport(
      input({
        plan: plan({
          orphaned: [{ wpId: 777, kind: 'article', fileSlug: 'panais-oublie', url: 'https://example.test/panais-oublie/', files: {} }],
        }),
      }),
    );
    expect(reportMarkdown(report)).toBe(`# Migration report

## Totals

| Total | Count |
|---|---|
| items | 5 |
| kind:recipe | 3 |
| kind:article | 1 |
| kind:page | 1 |
| status:new | 2 |
| status:updated | 1 |
| status:unchanged | 1 |
| status:kept (manual) | 1 |
| status:kept (unrecorded) | 0 |
| toolchain:failed | 1 |
| faithfulness:failed | 2 |
| errors | 1 |
| orphaned | 1 |
| emails:redacted | 0 |

## Excluded

| Reason | Count |
|---|---|
| drafts | 1 |
| private | 1 |
| protected | 1 |
| excludedSlugs | 1 |
| unsafeSlugs | 0 |
| other | 1 |

## Diagnostics

None.

## Items

| WP id | Kind | File slug | Status | Toolchain | Faithfulness errors | Missing images |
|---|---|---|---|---|---|---|
| 510 | recipe | tuiles-sumac | new | ok | 3 | 1 |
| 511 | article | marche-panais-givre | unchanged | - | - | 0 |
| 512 | page | atelier-yuzu | kept (manual) | - | - | 0 |
| 517 | recipe | chutney-yuzu-fenugrec | new | failed | 1 | 0 |
| 518 | recipe | chutney-yuzu-fenugrec-518 | updated | ok | - | 0 |

## Renamed

| WP id | File slug |
|---|---|
| 518 | chutney-yuzu-fenugrec-518 |

## Orphaned

| WP id | File slug |
|---|---|
| 777 | panais-oublie |

## Media

| Media | Count |
|---|---|
| copied | 1 |
| downloaded | 1 |
| fromCorpus | 1 |
| missing | 1 |
| orphaned | 0 |

| Missing URL | Error |
|---|---|
| https://example.test/wp-content/uploads/2024/05/zeste-yuzu-perdu.jpg | HTTP 404 |

## Dropped meta keys

| Key | Items |
|---|---|
| _edit_last | 1 |
| _edit_lock | 1 |

## Comments

Approved comments on written items: 2

## Items in error

### tuiles-sumac (WP id 510)

- Toolchain: ok
- Faithfulness: ingredient-missing 1, line-missing 2
- Missing images: recipes/images/zeste-yuzu-perdu.jpg
- Losses: yield not stated

| Code | Source | Detail |
|---|---|---|
| line-missing | Laisser tiédir 13 minutes |  |
| ingredient-missing | 17 g de sumac |  |
| line-missing | Saupoudrer de fenugrec |  |

### chutney-yuzu-fenugrec (WP id 517)

- Toolchain: failed
- Faithfulness: gram-parse-error 1

| Code | Source | Detail |
|---|---|---|
| gram-parse-error |  | Unexpected token at line 3 |

### chutney-yuzu-fenugrec-518 (WP id 518)

- Error: review.json: Unexpected end of JSON input
- Toolchain: ok
`);
  });

  it('writes None for empty lists and escapes table cells', () => {
    const items = [
      {
        ...ITEMS[0]!,
        faithfulness: faithfulness([{ code: 'text-added' as const, source: 'sumac | yuzu\ntahini' }]),
      },
      ...ITEMS.slice(1),
    ];
    const markdown = reportMarkdown(buildReport(input({ items, media: [] })));
    expect(markdown).toContain('| text-added | sumac \\| yuzu tahini |  |');
    expect(markdown).toContain('## Orphaned\n\nNone.\n');
    expect(markdown).not.toContain('Missing URL');
  });

  it('counts the diagnostics per code, then lists them per item with their detail', () => {
    const diagnostics = [
      { wpId: 902, code: 'unsafe-slug' },
      { wpId: 901, code: 'zeste-perdu', detail: 'sumac | yuzu' },
      { wpId: 901, code: 'unsafe-slug' },
    ];
    const markdown = reportMarkdown(buildReport(input({ classification: { ...classification, diagnostics } })));
    expect(markdown).toContain(`## Diagnostics

| Code | Count |
|---|---|
| unsafe-slug | 2 |
| zeste-perdu | 1 |

| WP id | Code | Detail |
|---|---|---|
| 901 | unsafe-slug |  |
| 901 | zeste-perdu | sumac \\| yuzu |
| 902 | unsafe-slug |  |

## Items
`);
  });
});
