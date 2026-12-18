import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { compiledTimers } from '../../../packages/core/src/compiled.js';
import { checkFaithfulness } from '../../../packages/import-text/src/faithfulness.js';
import type { FaithfulnessReport } from '../../../packages/import-text/src/faithfulness.js';
import type { Draft, ImageResolver } from '../../../packages/import-text/src/generate.js';
import type { PostMeta } from '../../../packages/wordpress/src/post-meta.js';
import { runToolchain } from '../../../packages/core/src/toolchain.js';
import { fr } from '../../../packages/import-core/src/language/fr/index.js';
import type { ConversionReview } from '../../../packages/import-core/src/review.js';
import { siteConventions } from '../../../packages/wordpress/src/site/conventions.js';
import { htmlToLines } from '../../../packages/import-html/src/lines.js';
import { wordpressDraft } from '../../../packages/wordpress/src/post-meta.js';

const fixture = (name: string) => readFileSync(new URL(`../../fixtures/html/${name}`, import.meta.url), 'utf8');

const meta: PostMeta = {
  id: 6127,
  title: 'Essai de minuteries au fenugrec',
  slug: 'essai-minuteries-fenugrec',
  link: 'https://example.test/essai-minuteries-fenugrec/',
  postDate: '2018-03-17 05:41:09',
  postDateGmt: '2018-03-17 04:41:09',
  modifiedDate: '2021-08-02 15:26:44',
  modifiedDateGmt: '2021-08-02 13:26:44',
  categories: [],
  tags: [],
  featuredImage: null,
};

const resolveImage: ImageResolver = (url) => (url.endsWith('/a.jpg') ? 'images/a-resolved-7.jpg' : null);
const conventions = siteConventions(fr);

const draftOf = (html: string): Draft => wordpressDraft(htmlToLines(html), meta, { conventions, resolveImage });

const check = (html: string, draft: Draft, overrides: { gram?: string; article?: string; review?: ConversionReview } = {}) =>
  checkFaithfulness(
    {
      lines: htmlToLines(html),
      gramSource: overrides.gram ?? draft.gram,
      articleMarkdown: overrides.article ?? draft.article,
      review: overrides.review ?? draft.review,
    },
    { pack: fr, resolveImage },
  );

const replaceOnce = (text: string, from: string, to: string) => {
  expect(text.split(from)).toHaveLength(2);
  return text.replace(from, to);
};

const codes = (report: FaithfulnessReport) => report.errors.map((e) => e.code);

/** A one-group recipe: a sumac list line, then the given step lines. */
const recipe = (...steps: string[]) => `<strong>Ingrédients :</strong>\n- 7 g de sumac\n\n${steps.join('\n')}`;

describe('checkFaithfulness on the faithful recipe-simple draft', () => {
  const html = fixture('recipe-simple.html');
  const draft = draftOf(html);
  const report = check(html, draft);

  it('reports no error at all', () => {
    expect(report.errors).toEqual([]);
  });

  it('locates every source line', () => {
    expect(report.lines.map((l) => [l.role, l.location])).toEqual([
      ['intro', 'article'],
      ['heading', 'interpreted'],
      ['step', 'gram'],
      ['step', 'gram'],
      ['step', 'gram'],
      ['outro', 'article'],
    ]);
  });

  it('finds the image through the resolver', () => {
    expect(report.images).toEqual([{ src: 'https://example.test/wp-content/uploads/2020/01/a.jpg', found: true }]);
  });

  it('counts the rewrites it applied', () => {
    expect(report.rewritesApplied).toEqual({ '23 à 37 minutes': 1, '170°': 1 });
  });
});

describe('checkFaithfulness: timers', () => {
  it('reports timer-back-reference for a duration that points back to a timed one', () => {
    const html = recipe('Torréfiez le sumac 13 minutes.', 'Au bout des 13 minutes, retirez du feu.');
    const draft = draftOf(html);
    expect(draft.gram).toContain('Au bout des 13 minutes');
    const report = check(html, draft, { gram: replaceOnce(draft.gram, 'des 13 minutes', 'des ~{13 minutes}') });
    expect(report.errors).toEqual([
      { code: 'timer-back-reference', source: 'Au bout des 13 minutes', detail: '13 minutes already timed as 13 minutes' },
    ]);
  });

  it('keeps a repeated duration without a back-reference timed', () => {
    const html = recipe('Torréfiez le sumac 13 minutes.', 'Remuez puis poursuivez de nouveau 13 minutes.');
    const draft = draftOf(html);
    expect(compiledTimers(runToolchain(draft.gram).compiled!).map((t) => t.raw)).toEqual(['13 minutes', '13 minutes']);
    expect(check(html, draft).errors).toEqual([]);
  });

  it('never times a rate, so it adds nothing to the total time', () => {
    const html = recipe('Rôtissez le sumac 17 minutes par livre.');
    const draft = draftOf(html);
    expect(compiledTimers(runToolchain(draft.gram).compiled!)).toEqual([]);
    expect(check(html, draft).errors).toEqual([]);
  });

  it('reports timer-rate for a timed duration per unit of mass', () => {
    const html = recipe('Rôtissez le sumac 17 minutes par livre.');
    const draft = draftOf(html);
    const report = check(html, draft, { gram: replaceOnce(draft.gram, '17 minutes par', '~{17 minutes} par') });
    expect(report.errors).toEqual([
      { code: 'timer-rate', source: '17 minutes par livre', detail: '17 minutes is a rate, not a duration' },
    ]);
  });

  it('reads a duration in alternative as a range, the rewrite declared and counted', () => {
    const html = recipe('Laissez gonfler le sumac 11 ou 19 minutes selon la braise.');
    const draft = draftOf(html);
    expect(compiledTimers(runToolchain(draft.gram).compiled!).map((t) => t.raw)).toEqual(['11-19 minutes']);
    const report = check(html, draft);
    expect(report.errors).toEqual([]);
    expect(report.rewritesApplied).toEqual({ '11 ou 19 minutes': 1 });
  });
});

describe('checkFaithfulness: lines and added text', () => {
  const html = fixture('recipe-simple.html');
  const draft = draftOf(html);

  it('reports line-missing for a step the Gram file lost', () => {
    const report = check(html, draft, { gram: replaceOnce(draft.gram, "Couvrez d'eau et laissez mijoter ~_{23-37 minutes}.\n\n", '') });
    expect(report.errors).toEqual([{ code: 'line-missing', source: 'Couvrez d’eau et laissez mijoter 23 à 37 minutes.' }]);
    expect(report.lines[3]?.location).toBeNull();
    expect(report.rewritesApplied).toEqual({ '23 à 37 minutes': 1, '170°': 1 });
  });

  it('reports step-moved-undeclared for a step found only in the article without a declaration', () => {
    const report = check(html, draft, { review: { ...draft.review, movedToArticle: [] } });
    expect(report.errors).toEqual([{ code: 'step-moved-undeclared', source: 'Une variante au tahini est décrite dans ce billet.' }]);
    expect(report.lines[5]?.location).toBe('article');
  });

  it('reports step-interpreted for an interpreted step the Gram file does not hold', () => {
    const step = 'Couvrez d’eau et laissez mijoter 23 à 37 minutes.';
    const review = { ...draft.review, interpretations: [...draft.review.interpretations, { source: step, as: 'a simmer', reason: 'test' }] };
    const gram = replaceOnce(draft.gram, "Couvrez d'eau et laissez mijoter ~_{23-37 minutes}.", 'Couvrez et laissez frémir ~_{23-37 minutes}.');
    const report = check(html, draft, { gram, review });
    expect(report.errors.filter((e) => e.code !== 'text-added')).toEqual([{ code: 'step-interpreted', source: step }]);
  });

  it('reports text-added for Gram text no source line holds, and accepts it once declared', () => {
    const gram = replaceOnce(draft.gram, 'pendant ~{9 minutes}.', 'pendant ~{9 minutes}.\n\nParsemez de graines de nigelle.');
    expect(codes(check(html, draft, { gram }))).toEqual(['text-added']);
    expect(check(html, draft, { gram }).errors[0]?.detail).toBe('Parsemezdegrainesdenigelle.');
    const review = { ...draft.review, additions: [{ text: 'Parsemez de graines de nigelle.', reason: 'test' }] };
    expect(check(html, draft, { gram, review }).errors).toEqual([]);
  });

  it('applies a rewrite written with a straight apostrophe to a source line holding a curly one', () => {
    const source = recipe('Nappez le sumac de lait d’avoine.');
    const own = draftOf(source);
    const gram = replaceOnce(own.gram, "de lait d'avoine", 'de sirop de yuzu');
    const review = { ...own.review, rewrites: [...own.review.rewrites, { from: "lait d'avoine", to: 'sirop de yuzu', reason: 'test' }] };
    const report = check(source, own, { gram, review });
    expect(report.errors).toEqual([]);
    expect(report.rewritesApplied["lait d'avoine"]).toBe(1);
  });

  it('round-trips source text holding Markdown characters without a false error', () => {
    const odd = [
      'Un essai [presque] réussi, *vraiment* au_hasard.',
      '<strong>Ingrédients :</strong>',
      '- 7 g de sumac',
      '',
      'Saupoudrez le sumac [à la volée], *très* peu, en_pluie.',
    ].join('\n');
    const oddDraft = draftOf(odd);
    const report = check(odd, oddDraft);
    expect(report.errors).toEqual([]);
    expect(report.lines.map((l) => l.location)).toEqual(['article', 'interpreted', 'gram']);
  });
});

describe('checkFaithfulness: yield', () => {
  const html = fixture('recipe-simple.html');
  const draft = draftOf(html);
  const gram = replaceOnce(draft.gram, 'portions: 5\n', '');
  const heading = 'Ingrédients (pour 5 personnes) :';

  it('reports yield-missing when the frontmatter lost the heading yield', () => {
    expect(check(html, draft, { gram }).errors).toEqual([{ code: 'yield-missing', source: heading }]);
  });

  it('accepts a lost yield the review declares dropped', () => {
    const review = { ...draft.review, dropped: [{ source: heading, reason: 'test' }] };
    expect(check(html, draft, { gram, review }).errors).toEqual([]);
  });
});

describe('checkFaithfulness: images and links', () => {
  const html = fixture('recipe-simple.html');
  const draft = draftOf(html);
  const src = 'https://example.test/wp-content/uploads/2020/01/a.jpg';
  const href = 'https://example.test/veloute-tahini/';

  it('reports image-missing for an image the article lost', () => {
    const article = replaceOnce(draft.article, '[![Le velouté fumant](images/a-resolved-7.jpg)](images/a-resolved-7.jpg)', '');
    const report = check(html, draft, { article });
    expect(report.errors).toEqual([{ code: 'image-missing', detail: src }]);
    expect(report.images).toEqual([{ src, found: false }]);
  });

  it('finds an image kept under its remote URL', () => {
    const article = replaceOnce(draft.article, '(images/a-resolved-7.jpg)](images/a-resolved-7.jpg)', `(${src})](${src})`);
    expect(check(html, draft, { article }).images).toEqual([{ src, found: true }]);
  });

  it('reports link-missing for a link target kept nowhere, and accepts it once dropped', () => {
    const article = replaceOnce(draft.article, `[dans ce billet](${href})`, 'dans ce billet');
    expect(check(html, draft, { article }).errors).toEqual([{ code: 'link-missing', detail: href }]);
    const review = { ...draft.review, dropped: [{ source: href, reason: 'test' }] };
    expect(check(html, draft, { article, review }).errors).toEqual([]);
  });

  it("does not count the article's frontmatter as keeping an image or a link", () => {
    // The featured image is the body image and the source URL is the body link: only the
    // frontmatter still names them once the body loses both.
    const remote = wordpressDraft(htmlToLines(html), { ...meta, link: href, featuredImage: { url: src, alt: null, attachmentId: 6130 } }, { conventions, resolveImage: () => null });
    expect(remote.article).toContain(`image: '${src}'`);
    expect(remote.article).toContain(`source: ['${href}']`);
    const article = replaceOnce(replaceOnce(remote.article, `[![Le velouté fumant](${src})](${src})`, ''), `[dans ce billet](${href})`, 'dans ce billet');
    const gram = remote.gram.replace(`source: ['${href}']`, "source: ['https://example.test/ailleurs-31/']");
    expect(codes(check(html, remote, { article, gram }))).toEqual(['image-missing', 'link-missing']);
  });
});

describe('checkFaithfulness: editorial text after the last step', () => {
  const html = recipe('Pilez le sumac.', 'Je le pile toujours au mortier de ma grand-tante.');
  const outro = 'Je le pile toujours au mortier de ma grand-tante.';
  const draft = draftOf(html);

  it('accepts the outro in the article and lists it after the steps', () => {
    const report = check(html, draft);

    expect(report.errors).toEqual([]);
    expect(report.lines.at(-1)).toEqual({ role: 'outro', text: outro, location: 'article' });
  });

  it('flags the outro kept as a Gram step, once, and not as added text', () => {
    const report = check(html, draft, { gram: `${draft.gram}\n${outro}\n`, article: '\n' });

    expect(report.errors).toEqual([{ code: 'editorial-in-steps', source: outro }]);
    expect(report.lines.at(-1)?.location).toBe('gram');
  });

  it('accepts the outro kept as a step when the review declares it', () => {
    const review = {
      ...draft.review,
      interpretations: [...draft.review.interpretations, { source: outro, as: 'step', reason: 'a closing step after all' }],
    };
    const report = check(html, draft, { gram: `${draft.gram}\n${outro}\n`, article: '\n', review });

    expect(report.errors).toEqual([]);
  });

  it('reports the outro found in the article without its declaration as a step moved undeclared', () => {
    const report = check(html, draft, { review: { ...draft.review, movedToArticle: [] } });

    expect(report.errors).toEqual([{ code: 'step-moved-undeclared', source: outro }]);
  });

  it('reports an outro found nowhere as a missing line', () => {
    const report = check(html, draft, { article: '\n' });

    expect(report.errors).toEqual([{ code: 'line-missing', source: outro }]);
  });

  it('reports an image of the outro missing from the article', () => {
    const withImage = `${recipe('Pilez le sumac.', outro)}\n<img src="https://example.test/b.jpg" alt="Le mortier" />`;
    const d = draftOf(withImage);

    expect(check(withImage, d).errors).toEqual([]);
    expect(codes(check(withImage, d, { article: replaceOnce(d.article, '](https://example.test/b.jpg)', '](https://example.test/c.jpg)') }))).toEqual([
      'image-missing',
    ]);
  });
});
