import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import type { FaithfulnessError, FaithfulnessReport } from '../../../packages/import-text/src/faithfulness.js';
import { classifyItems } from '../../../packages/wordpress/src/corpus/classify.js';
import type { CorpusPlan, ItemStatus } from '../../../packages/wordpress/src/corpus/plan.js';
import { buildReport, isInError, REVIEW_ITEM_CLARIFY, reportJson, reportMarkdown } from '../../../packages/wordpress/src/corpus/report.js';
import type { ReportDiagnostic, ReportInput, ReportItemInput, ReviewItemCode } from '../../../packages/wordpress/src/corpus/report.js';
import { SHARED_METHOD_AMBIGUOUS, SHARED_METHOD_GROUPS } from '../../../packages/import-text/src/generate.js';
import type { ToolchainResult } from '../../../packages/core/src/toolchain.js';
import { fr } from '../../../packages/import-core/src/language/fr/index.js';
import type { AcquiredMedia } from '../../../packages/wordpress/src/media/acquire.js';
import { siteConventions } from '../../../packages/wordpress/src/site/conventions.js';
import { parseWxr } from '../../../packages/wordpress/src/wxr/parse.js';
import { toPublishable } from '../../../packages/wordpress/src/wxr/privacy.js';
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

/** ITEMS whose checks found nothing: no item error, toolchain ok, no faithfulness error. */
const CLEAN_ITEMS: ReportItemInput[] = ITEMS.map(({ error: _error, ...i }) => ({
  ...i,
  toolchain: i.toolchain && toolchain(),
  faithfulness: i.faithfulness && faithfulness(),
}));

/** CLEAN_ITEMS whose first recipe's review records one open and one resolved diagnostic. */
const WITH_RESOLVED: ReportItemInput[] = [
  {
    ...CLEAN_ITEMS[0]!,
    diagnostics: [{ code: 'trailing-text-ambiguous', detail: 'method line 4 of 4' }],
    resolvedDiagnostics: [{ code: 'list-in-steps', detail: 'list of 2 lines, method lines 2-3 of 4', resolution: 'these lines are steps' }],
  },
  ...CLEAN_ITEMS.slice(1),
];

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
            { wpId: 901, code: 'list-kind-ambiguous', detail: 'b' },
            { wpId: 901, code: 'list-kind-ambiguous', detail: 'a' },
            { wpId: 901, code: 'unsafe-slug' },
            { wpId: 901, code: 'list-kind-ambiguous' },
          ],
        },
      }),
    );
    expect(report.diagnostics).toEqual([
      { wpId: 901, code: 'list-kind-ambiguous' },
      { wpId: 901, code: 'list-kind-ambiguous', detail: 'a' },
      { wpId: 901, code: 'list-kind-ambiguous', detail: 'b' },
      { wpId: 901, code: 'unsafe-slug' },
      { wpId: 902, code: 'unsafe-slug' },
    ]);
    expect(Object.entries(report.totals).slice(-3)).toEqual([
      ['emails:redacted', 0],
      ['diagnostic:list-kind-ambiguous', 3],
      ['diagnostic:unsafe-slug', 2],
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
        ? { ...i, diagnostics: [{ code: 'trailing-text-ambiguous' as const, detail: 'method line 9 of 9' }] }
        : i.wpId === 510
          ? { ...i, diagnostics: [{ code: 'trailing-text-ambiguous' as const, detail: 'method line 3 of 4' }] }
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
      i.wpId === 510 ? { ...i, diagnostics: [{ code: 'trailing-text-ambiguous' as const, detail: 'method line 3 of 4' }] } : i,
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

describe('review items', () => {
  const clarify = (code: ReviewItemCode) => REVIEW_ITEM_CLARIFY[code];

  it('lists each faithfulness error as a blocking item, by WP id then code, located by its source or detail', () => {
    expect(buildReport(input()).reviewItems).toEqual([
      { wpId: 510, code: 'ingredient-missing', location: '17 g de sumac', clarify: clarify('ingredient-missing'), blocking: true },
      { wpId: 510, code: 'line-missing', location: 'Laisser tiédir 13 minutes', clarify: clarify('line-missing'), blocking: true },
      { wpId: 510, code: 'line-missing', location: 'Saupoudrer de fenugrec', clarify: clarify('line-missing'), blocking: true },
      { wpId: 517, code: 'gram-parse-error', location: 'Unexpected token at line 3', clarify: clarify('gram-parse-error'), blocking: true },
      { wpId: 517, code: 'toolchain-failed', location: 'Unexpected token at line 3', clarify: clarify('toolchain-failed'), blocking: true },
      {
        wpId: 518,
        code: 'item-error',
        location: 'review.json: Unexpected end of JSON input',
        clarify: clarify('item-error'),
        blocking: true,
      },
    ]);
  });

  // Each blocking cause of an item outside the faithfulness check, as recheckFromDisk reports it.
  const failed = (failures: ReportItemInput['failures'] & object, over: Partial<ReportItemInput> = {}): ReportItemInput => ({
    ...ITEMS[4]!,
    error: failures.map((f) => f.detail).join('; '),
    failures,
    ...over,
  });
  const blockingOf = (items: ReportItemInput[]) =>
    buildReport(input({ items })).reviewItems.filter((r) => r.wpId === 518).map((r) => [r.code, r.location, r.blocking]);
  const withItem518 = (item: ReportItemInput) => [...ITEMS.slice(0, 4), item];

  it('lists a missing file of an item as a blocking item located by the error', () => {
    const item = failed([{ code: 'file-missing', detail: 'recipes/chutney-yuzu-fenugrec-518.gram is missing' }], { toolchain: null });
    expect(blockingOf(withItem518(item))).toEqual([['file-missing', 'recipes/chutney-yuzu-fenugrec-518.gram is missing', true]]);
  });

  it('lists a recipe without an ingredient group as a blocking item, in error', () => {
    const item = failed([{ code: 'no-ingredient-group', detail: 'no ingredient list in the post' }]);
    const report = buildReport(input({ items: withItem518(item) }));
    expect(blockingOf(withItem518(item))).toEqual([['no-ingredient-group', 'no ingredient list in the post', true]]);
    expect(report.items.filter(isInError).map((i) => i.wpId)).toContain(518);
    expect(clarify('no-ingredient-group')).toMatch(/ingredient list/);
  });

  it('lists an unreadable review as a blocking item located by the error', () => {
    const item = failed([{ code: 'review-unreadable', detail: 'recipes/x.review.json does not parse: Unexpected end' }]);
    expect(blockingOf(withItem518(item))).toEqual([['review-unreadable', 'recipes/x.review.json does not parse: Unexpected end', true]]);
  });

  it('lists a faithfulness check that threw as a blocking item located by the error', () => {
    const item = failed([{ code: 'check-failed', detail: 'the faithfulness check failed on the files on disk: boom' }]);
    expect(blockingOf(withItem518(item))).toEqual([['check-failed', 'the faithfulness check failed on the files on disk: boom', true]]);
  });

  it('lists every cause of an item error, one item each', () => {
    const item = failed(
      [
        { code: 'file-missing', detail: 'recipes/x.gram is missing' },
        { code: 'review-unreadable', detail: 'recipes/x.review.json does not parse: oops' },
      ],
      { toolchain: null },
    );
    expect(blockingOf(withItem518(item))).toEqual([
      ['file-missing', 'recipes/x.gram is missing', true],
      ['review-unreadable', 'recipes/x.review.json does not parse: oops', true],
    ]);
  });

  it('lists a toolchain failure without a faithfulness report as a blocking item located by the parse error', () => {
    const item: ReportItemInput = { ...ITEMS[4]!, toolchain: toolchain('Unexpected token at line 9'), faithfulness: null };
    delete item.error;
    expect(blockingOf(withItem518(item))).toEqual([['toolchain-failed', 'Unexpected token at line 9', true]]);
  });

  it('tells the reviewer to place what the location names on a "+" line or an unused group', () => {
    expect(clarify('ingredient-mismatch')).toBe(
      'Decide which quantity, unit or name is right for this ingredient: the source line or the Gram declaration. ' +
        'For a part of a "+" line that the location names, put that part on the mention of the step that uses it.',
    );
    expect(clarify('group-without-steps')).toBe(
      'Decide which steps use this ingredient group, and use in one of them each list line the location names.',
    );
  });

  it('gives every item in error at least one blocking review item on its WP id', () => {
    const items = [
      ITEMS[0]!,
      { ...ITEMS[1]!, error: 'articles/marche-panais-givre.md is missing', failures: [{ code: 'file-missing' as const, detail: 'x' }] },
      { ...ITEMS[2]!, error: 'an error no cause names' },
      { ...ITEMS[3]!, faithfulness: null },
      ITEMS[4]!,
    ];
    const report = buildReport(input({ items }));
    const inError = report.items.filter(isInError);
    expect(inError.map((i) => i.wpId)).toEqual([510, 511, 512, 517, 518]);
    for (const item of inError) {
      expect(report.reviewItems.some((r) => r.wpId === item.wpId && r.blocking), `WP id ${item.wpId}`).toBe(true);
    }
  });

  it('lists the diagnostics as non-blocking items after the blocking ones of the same WP id', () => {
    const items = [
      {
        ...ITEMS[0]!,
        faithfulness: faithfulness([{ code: 'ingredient-missing', source: '17 g de sumac', detail: 'sumac' }]),
        diagnostics: [{ code: 'trailing-text-ambiguous' as const, detail: 'method line 2 of 2' }],
      },
      ...ITEMS.slice(1, 3),
    ];
    const report = buildReport(
      input({
        plan: plan({ statuses: STATUSES.slice(0, 3) }),
        items,
        classification: { ...classification, diagnostics: [{ wpId: 902, code: 'unsafe-slug' }] },
        diagnostics: [
          { wpId: 511, code: 'list-kind-ambiguous', detail: 'list 1' },
          { wpId: 510, code: 'unresolved-internal-link', detail: 'unknown https://example.test/a/' },
        ],
      }),
    );
    expect(report.reviewItems).toEqual([
      { wpId: 510, code: 'ingredient-missing', location: '17 g de sumac (sumac)', clarify: clarify('ingredient-missing'), blocking: true },
      { wpId: 510, code: 'trailing-text-ambiguous', location: 'method line 2 of 2', clarify: clarify('trailing-text-ambiguous'), blocking: false },
      {
        wpId: 510,
        code: 'unresolved-internal-link',
        location: 'unknown https://example.test/a/',
        clarify: clarify('unresolved-internal-link'),
        blocking: false,
      },
      { wpId: 511, code: 'list-kind-ambiguous', location: 'list 1', clarify: clarify('list-kind-ambiguous'), blocking: false },
      { wpId: 902, code: 'unsafe-slug', location: '', clarify: clarify('unsafe-slug'), blocking: false },
    ]);
  });

  it('lists the segmentation diagnostics of a draft as non-blocking items with a sentence each', () => {
    const items = [
      {
        ...CLEAN_ITEMS[0]!,
        diagnostics: [
          { code: 'list-in-steps' as const, detail: 'list of 2 lines in the steps of ingredient group 1, method lines 3-4 of 5' },
          { code: 'list-without-heading' as const, detail: 'list of 2 lines before any heading, read as ingredient group 1' },
        ],
      },
      ...CLEAN_ITEMS.slice(1),
    ];
    const report = buildReport(input({ items }));
    expect(report.reviewItems).toEqual([
      {
        wpId: 510,
        code: 'list-in-steps',
        location: 'list of 2 lines in the steps of ingredient group 1, method lines 3-4 of 5',
        clarify: clarify('list-in-steps'),
        blocking: false,
      },
      {
        wpId: 510,
        code: 'list-without-heading',
        location: 'list of 2 lines before any heading, read as ingredient group 1',
        clarify: clarify('list-without-heading'),
        blocking: false,
      },
    ]);
    expect(report.items.filter(isInError)).toEqual([]);
    expect(report.totals['diagnostic:list-in-steps']).toBe(1);
    expect(clarify('list-in-steps')).toMatch(/^Decide /);
    expect(clarify('list-without-heading')).toMatch(/^Decide /);
  });

  it('lists each Gram warning the review accepts as a non-blocking item located by its code and reason', () => {
    const items = [
      {
        ...CLEAN_ITEMS[0]!,
        acceptedWarnings: [
          { code: 'DAY_OVERFLOW', reason: 'a long rest is schedule advice' },
          { code: 'INVALID_UNIT', reason: 'accepted by hand' },
        ],
      },
      ...CLEAN_ITEMS.slice(1),
    ];
    expect(buildReport(input({ items })).reviewItems).toEqual([
      {
        wpId: 510,
        code: 'warning-accepted',
        location: 'DAY_OVERFLOW: a long rest is schedule advice',
        clarify: clarify('warning-accepted'),
        blocking: false,
      },
      { wpId: 510, code: 'warning-accepted', location: 'INVALID_UNIT: accepted by hand', clarify: clarify('warning-accepted'), blocking: false },
    ]);
  });

  it('lists each list line the shared method names ambiguously as a non-blocking item, and no other reading', () => {
    const items = [
      {
        ...ITEMS[0]!,
        faithfulness: faithfulness(),
        interpretations: [
          { source: 'Pour la pâte : / Pour le crumble :', as: SHARED_METHOD_GROUPS, reason: 'one method serves every list' },
          { source: '50 g de farine', as: SHARED_METHOD_AMBIGUOUS, reason: 'quantity declared at the start of its section' },
          { source: 'Laisser reposer 2 jours', as: 'a rest of two days', reason: 'synthetic' },
          { source: '2 oeufs', as: SHARED_METHOD_AMBIGUOUS, reason: 'a mention naming only a part of it left as text' },
        ],
      },
      ...ITEMS.slice(1, 3),
    ];
    const report = buildReport(input({ plan: plan({ statuses: STATUSES.slice(0, 3) }), items }));
    expect(report.reviewItems).toEqual([
      { wpId: 510, code: 'shared-method-ambiguous', location: '50 g de farine', clarify: clarify('shared-method-ambiguous'), blocking: false },
      { wpId: 510, code: 'shared-method-ambiguous', location: '2 oeufs', clarify: clarify('shared-method-ambiguous'), blocking: false },
    ]);
    expect(clarify('shared-method-ambiguous')).toBe(
      "Decide which group's step uses this ingredient: the method every list shares does not say.",
    );
  });

  it('lists an open diagnostic of the review as an item, never a resolved one, and both with their status on the item', () => {
    const report = buildReport(input({ items: WITH_RESOLVED }));

    expect(report.reviewItems.filter((i) => i.wpId === 510).map((i) => [i.code, i.location])).toEqual([
      ['trailing-text-ambiguous', 'method line 4 of 4'],
    ]);
    expect(report.diagnostics).toEqual([{ wpId: 510, code: 'trailing-text-ambiguous', detail: 'method line 4 of 4' }]);
    expect(report.totals['diagnostic:list-in-steps']).toBeUndefined();
    expect(report.items.find((i) => i.wpId === 510)?.diagnostics).toEqual([
      { code: 'trailing-text-ambiguous', detail: 'method line 4 of 4', status: 'open' },
      { code: 'list-in-steps', detail: 'list of 2 lines, method lines 2-3 of 4', status: 'resolved', resolution: 'these lines are steps' },
    ]);
    expect(report.items.filter((i) => i.wpId !== 510).every((i) => !Object.hasOwn(i, 'diagnostics'))).toBe(true);
    expect(JSON.parse(reportJson(report)).items[0].diagnostics[1]).toEqual({
      code: 'list-in-steps',
      detail: 'list of 2 lines, method lines 2-3 of 4',
      status: 'resolved',
      resolution: 'these lines are steps',
    });
  });

  it('holds no item when no check found anything', () => {
    expect(buildReport(input({ items: CLEAN_ITEMS })).reviewItems).toEqual([]);
  });

  it('has a sentence for every faithfulness and diagnostic code', () => {
    // Exhaustive by type: a code added to either union without a key here fails the typecheck.
    const codes = {
      'gram-parse-error': 0,
      'gram-not-formatted': 0,
      'gram-warning': 0,
      'ingredient-missing': 0,
      'ingredient-mismatch': 0,
      'ingredient-added': 0,
      'group-split': 0,
      'groups-merged': 0,
      'step-moved-undeclared': 0,
      'line-missing': 0,
      'step-interpreted': 0,
      'text-added': 0,
      'image-missing': 0,
      'yield-missing': 0,
      'link-missing': 0,
      'note-not-in-source': 0,
      'alias-unrelated': 0,
      'quantity-contradicts-text': 0,
      'mention-contradicts-list': 0,
      'mention-quantity-uncompared': 0,
      'qualifier-contradicts-name': 0,
      'group-without-steps': 0,
      'ingredient-cross-group': 0,
      'timer-back-reference': 0,
      'timer-rate': 0,
      'editorial-in-steps': 0,
      'unsafe-slug': 0,
      'unresolved-internal-link': 0,
      'ambiguous-internal-link': 0,
      'link-fragment-dropped': 0,
      'trailing-text-ambiguous': 0,
      'list-kind-ambiguous': 0,
      'list-in-steps': 0,
      'list-without-heading': 0,
      'no-ingredient-group': 0,
      'shared-method-ambiguous': 0,
      'file-missing': 0,
      'review-unreadable': 0,
      'check-failed': 0,
      'toolchain-failed': 0,
      'item-error': 0,
      'warning-accepted': 0,
    } satisfies Record<ReviewItemCode, 0>;
    for (const code of Object.keys(codes) as ReviewItemCode[]) {
      expect(REVIEW_ITEM_CLARIFY[code], code).toMatch(/^[A-Z].*\.$/);
    }
    expect(Object.keys(REVIEW_ITEM_CLARIFY).sort()).toEqual(Object.keys(codes).sort());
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

## Review items

| WP id | File slug | Code | Blocking | Where | What to clarify |
|---|---|---|---|---|---|
| 510 | tuiles-sumac | ingredient-missing | yes | 17 g de sumac | ${REVIEW_ITEM_CLARIFY['ingredient-missing']} |
| 510 | tuiles-sumac | line-missing | yes | Laisser tiédir 13 minutes | ${REVIEW_ITEM_CLARIFY['line-missing']} |
| 510 | tuiles-sumac | line-missing | yes | Saupoudrer de fenugrec | ${REVIEW_ITEM_CLARIFY['line-missing']} |
| 517 | chutney-yuzu-fenugrec | gram-parse-error | yes | Unexpected token at line 3 | ${REVIEW_ITEM_CLARIFY['gram-parse-error']} |
| 517 | chutney-yuzu-fenugrec | toolchain-failed | yes | Unexpected token at line 3 | ${REVIEW_ITEM_CLARIFY['toolchain-failed']} |
| 518 | chutney-yuzu-fenugrec-518 | item-error | yes | review.json: Unexpected end of JSON input | ${REVIEW_ITEM_CLARIFY['item-error']} |
`);
  });

  it('writes None under Review items when no check found anything, and a dash for an item outside the corpus', () => {
    const items = CLEAN_ITEMS;
    expect(reportMarkdown(buildReport(input({ items })))).toMatch(/\n## Review items\n\nNone\.\n$/);
    const excluded = { ...classification, diagnostics: [{ wpId: 902, code: 'unsafe-slug' as const }] };
    expect(reportMarkdown(buildReport(input({ items, classification: excluded })))).toContain(
      `| 902 | - | unsafe-slug | no |  | ${REVIEW_ITEM_CLARIFY['unsafe-slug']} |`,
    );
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
    const diagnostics: ReportDiagnostic[] = [
      { wpId: 902, code: 'unsafe-slug' },
      { wpId: 901, code: 'list-kind-ambiguous', detail: 'sumac | yuzu' },
      { wpId: 901, code: 'unsafe-slug' },
    ];
    const markdown = reportMarkdown(buildReport(input({ classification: { ...classification, diagnostics } })));
    expect(markdown).toContain(`## Diagnostics

| Code | Count |
|---|---|
| list-kind-ambiguous | 1 |
| unsafe-slug | 2 |

| WP id | Code | Detail |
|---|---|---|
| 901 | list-kind-ambiguous | sumac \\| yuzu |
| 901 | unsafe-slug |  |
| 902 | unsafe-slug |  |

## Items
`);
  });

  it('counts the open and resolved diagnostics of the items, then lists the resolved ones with their resolution', () => {
    const markdown = reportMarkdown(buildReport(input({ items: WITH_RESOLVED })));
    expect(markdown).toContain(`| 510 | trailing-text-ambiguous | method line 4 of 4 |

Item diagnostics: 1 open, 1 resolved.

| WP id | Code | Detail | Resolution |
|---|---|---|---|
| 510 | list-in-steps | list of 2 lines, method lines 2-3 of 4 | these lines are steps |

## Items
`);
  });

  it('writes no resolved diagnostic part when none is resolved', () => {
    expect(reportMarkdown(buildReport(input()))).not.toContain('Item diagnostics:');
  });
});
