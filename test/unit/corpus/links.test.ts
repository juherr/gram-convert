import { describe, expect, it } from 'vitest';

import { linkIndex, linkResolverFor, linkDiagnostics } from '../../../packages/wordpress/src/corpus/links.js';
import type { LinkIndexInput } from '../../../packages/wordpress/src/corpus/links.js';
import { markdownLine, relativeReference } from '../../../packages/import-text/src/generate.js';
import type { Line } from '../../../packages/import-html/src/lines.js';

const SITE = 'https://blog.example.test';

const TARGETS = [
  { url: `${SITE}/tarte-sumac/`, path: 'recipes/tarte-sumac.gram' },
  { url: `${SITE}/marche-hiver/`, path: 'articles/marche-hiver.md' },
  { url: `${SITE}/a-propos/`, path: 'pages/a-propos.md' },
  { url: `${SITE}/cr%C3%A8me-br%C3%BBl%C3%A9e/`, path: 'recipes/creme-brulee.gram' },
  { url: `${SITE}/2021/03/galette-sans-slash`, path: 'recipes/galette-sans-slash.gram' },
];

const INPUT: LinkIndexInput = {
  channelLink: SITE,
  baseSiteUrl: SITE,
  itemUrls: [...TARGETS.map((t) => t.url), `${SITE}/?p=20`, `${SITE}/tahini-prive/`, `${SITE}/tarte-sumac/photo-tarte/`],
  targets: TARGETS,
  excludedUrls: [`${SITE}/?p=20`, `${SITE}/tahini-prive/`],
};

const index = linkIndex(INPUT);
const from = (document: string) => linkResolverFor(index, document);

describe('linkIndex.resolve', () => {
  it('resolves a link to a published recipe to its url-map path', () => {
    expect(index.resolve(`${SITE}/tarte-sumac/`)).toEqual({ kind: 'resolved', path: 'recipes/tarte-sumac.gram', fragment: '' });
  });

  it('treats a trailing slash as optional on both sides', () => {
    expect(index.resolve(`${SITE}/tarte-sumac`)).toMatchObject({ kind: 'resolved', path: 'recipes/tarte-sumac.gram' });
    expect(index.resolve(`${SITE}/2021/03/galette-sans-slash/`)).toMatchObject({ kind: 'resolved', path: 'recipes/galette-sans-slash.gram' });
  });

  it('compares percent-encoded and non-ASCII paths on their decoded form', () => {
    for (const href of [`${SITE}/crème-brûlée/`, `${SITE}/cr%c3%a8me-br%c3%bbl%c3%a9e`, `${SITE}/cr%C3%A8me-br%C3%BBl%C3%A9e/`]) {
      expect(index.resolve(href)).toMatchObject({ kind: 'resolved', path: 'recipes/creme-brulee.gram' });
    }
  });

  it('ignores the scheme and the case of the host', () => {
    expect(index.resolve('http://blog.example.test/marche-hiver/')).toMatchObject({ kind: 'resolved', path: 'articles/marche-hiver.md' });
    expect(index.resolve('HTTPS://Blog.Example.TEST/marche-hiver/')).toMatchObject({ kind: 'resolved' });
  });

  it('keeps the fragment of a link to a resolved post', () => {
    expect(index.resolve(`${SITE}/marche-hiver/#etal`)).toEqual({ kind: 'resolved', path: 'articles/marche-hiver.md', fragment: '#etal' });
  });

  it('leaves a link with a query string unresolved unless the query is part of a corpus item link', () => {
    expect(index.resolve(`${SITE}/tarte-sumac/?replytocom=3`)).toEqual({ kind: 'unresolved', reason: 'unknown' });
    expect(index.resolve(`${SITE}/?p=10`)).toEqual({ kind: 'unresolved', reason: 'unknown' });
  });

  it('resolves a plain permalink, whose query string is the corpus item link itself', () => {
    const plain = linkIndex({ ...INPUT, targets: [...TARGETS, { url: `${SITE}/?p=30`, path: 'recipes/galette-p30.gram' }] });
    expect(plain.resolve(`${SITE}/?p=30`)).toEqual({ kind: 'resolved', path: 'recipes/galette-p30.gram', fragment: '' });
    expect(plain.resolve(`http://blog.example.test/?p=30#etape`)).toMatchObject({ kind: 'resolved', path: 'recipes/galette-p30.gram' });
    expect(plain.resolve(`${SITE}/?p=30&replytocom=3`)).toEqual({ kind: 'unresolved', reason: 'unknown' });
    expect(plain.resolve(`${SITE}/?p=20`)).toEqual({ kind: 'unresolved', reason: 'excluded' });
  });

  it('gives the reason excluded to a link matching an item left out of the corpus, query included', () => {
    expect(index.resolve(`${SITE}/tahini-prive/`)).toEqual({ kind: 'unresolved', reason: 'excluded' });
    expect(index.resolve(`${SITE}/tahini-prive`)).toEqual({ kind: 'unresolved', reason: 'excluded' });
    expect(index.resolve(`http://blog.example.test/?p=20`)).toEqual({ kind: 'unresolved', reason: 'excluded' });
  });

  it('gives the reason unknown to any other path of the blog host, attachment pages and the home page included', () => {
    expect(index.resolve(`${SITE}/inconnue/`)).toEqual({ kind: 'unresolved', reason: 'unknown' });
    expect(index.resolve(`${SITE}/tarte-sumac/photo-tarte/`)).toEqual({ kind: 'unresolved', reason: 'unknown' });
    expect(index.resolve(`${SITE}/`)).toEqual({ kind: 'unresolved', reason: 'unknown' });
  });

  it('reports a malformed percent-encoding as unknown instead of throwing', () => {
    expect(index.resolve(`${SITE}/tarte-%E0%A4%A/`)).toEqual({ kind: 'unresolved', reason: 'unknown' });
  });

  it('leaves the uploads to the media pipeline', () => {
    expect(index.resolve(`${SITE}/wp-content/uploads/2021/03/tarte.jpg`)).toEqual({ kind: 'media' });
    expect(index.resolve('http://blog.example.test/wp-content/uploads/2021/03/tarte-1024x768.jpg')).toEqual({ kind: 'media' });
  });

  it('follows the uploads of a WordPress installed in a subdirectory', () => {
    const sub = linkIndex({ ...INPUT, baseSiteUrl: `${SITE}/site`, channelLink: `${SITE}/site` });
    expect(sub.resolve(`${SITE}/site/wp-content/uploads/2021/03/tarte.jpg`)).toEqual({ kind: 'media' });
  });

  it('takes the uploads of the channel link when the base site URL is empty or invalid', () => {
    for (const baseSiteUrl of ['', 'pas une url']) {
      const noBase = linkIndex({ ...INPUT, baseSiteUrl });
      expect(noBase.resolve(`${SITE}/wp-content/uploads/2021/03/tarte.jpg`)).toEqual({ kind: 'media' });
      expect(noBase.resolve(`${SITE}/tarte-sumac/`)).toMatchObject({ kind: 'resolved', path: 'recipes/tarte-sumac.gram' });
    }
  });

  it('reports the uploads as unknown links when neither the base site URL nor the channel link is a URL', () => {
    const noSite = linkIndex({ ...INPUT, baseSiteUrl: '', channelLink: '' });
    expect(noSite.resolve(`${SITE}/wp-content/uploads/2021/03/tarte.jpg`)).toEqual({ kind: 'unresolved', reason: 'unknown' });
    expect(noSite.resolve(`${SITE}/tarte-sumac/`)).toMatchObject({ kind: 'resolved', path: 'recipes/tarte-sumac.gram' });
  });

  it('leaves external links, other schemes, bare fragments and empty targets alone', () => {
    for (const href of ['https://ailleurs.example.test/tarte-sumac/', 'mailto:chef@example.test', '#etal', '', '//ailleurs.example.test/tarte-sumac/', 'https://www.ailleurs.example.test/']) {
      expect(index.resolve(href)).toEqual({ kind: 'external' });
    }
  });

  it('resolves a root-relative link against the site, like an absolute one', () => {
    expect(index.resolve('/tarte-sumac/')).toEqual({ kind: 'resolved', path: 'recipes/tarte-sumac.gram', fragment: '' });
    expect(index.resolve('/marche-hiver/#etal')).toEqual({ kind: 'resolved', path: 'articles/marche-hiver.md', fragment: '#etal' });
    expect(index.resolve('//blog.example.test/a-propos/')).toMatchObject({ kind: 'resolved', path: 'pages/a-propos.md' });
    expect(index.resolve('/tahini-prive/')).toEqual({ kind: 'unresolved', reason: 'excluded' });
    expect(index.resolve('/inconnue/')).toEqual({ kind: 'unresolved', reason: 'unknown' });
    expect(index.resolve('/wp-content/uploads/2021/03/tarte.jpg')).toEqual({ kind: 'media' });
  });

  it('resolves a document-relative link against the linking post, the site when it has no URL', () => {
    const post = `${SITE}/2021/03/galette-sans-slash/`;
    expect(index.resolve('../../../tarte-sumac/', post)).toMatchObject({ kind: 'resolved', path: 'recipes/tarte-sumac.gram' });
    expect(index.resolve('photo/', `${SITE}/tarte-sumac/`)).toEqual({ kind: 'unresolved', reason: 'unknown' });
    expect(index.resolve('tarte-sumac/', `${SITE}/tarte-sumac/`)).toEqual({ kind: 'unresolved', reason: 'unknown' });
    expect(index.resolve('tarte-sumac/')).toMatchObject({ kind: 'resolved', path: 'recipes/tarte-sumac.gram' });
    expect(index.resolve('tarte-sumac/', 'pas une url')).toMatchObject({ kind: 'resolved', path: 'recipes/tarte-sumac.gram' });
  });

  it('reports a relative link as unknown when the export gives no URL to resolve it against', () => {
    const noSite = linkIndex({ ...INPUT, baseSiteUrl: '', channelLink: '' });
    expect(noSite.resolve('/tarte-sumac/')).toEqual({ kind: 'unresolved', reason: 'unknown' });
  });

  it('never resolves through a www. host the source data does not name, but reports it', () => {
    expect(index.resolve('https://www.blog.example.test/tarte-sumac/')).toEqual({ kind: 'unresolved', reason: 'unknown' });
    expect(index.resolve('http://www.blog.example.test/wp-content/uploads/2021/03/tarte.jpg')).toEqual({ kind: 'media' });
  });

  it('accepts a www. host once an item link of the source data names it', () => {
    const withWww = linkIndex({ ...INPUT, itemUrls: [...INPUT.itemUrls, 'https://www.blog.example.test/vieux-lien/'] });
    expect(withWww.resolve('https://www.blog.example.test/tarte-sumac/')).toMatchObject({ kind: 'resolved', path: 'recipes/tarte-sumac.gram' });
  });

  it('takes the blog hosts from the channel link and the base site URL too', () => {
    const channelOnly = linkIndex({ ...INPUT, channelLink: 'https://canal.example.test', itemUrls: [] });
    expect(channelOnly.resolve('https://canal.example.test/inconnue/')).toEqual({ kind: 'unresolved', reason: 'unknown' });
  });

  it('gives the same answers whatever the order of the targets and excluded items', () => {
    const reversed = linkIndex({
      ...INPUT,
      targets: [...TARGETS].reverse(),
      excludedUrls: [...INPUT.excludedUrls].reverse(),
      itemUrls: [...INPUT.itemUrls].reverse(),
    });
    for (const href of [`${SITE}/tarte-sumac`, `${SITE}/crème-brûlée/`, `${SITE}/tahini-prive/`, `${SITE}/inconnue/`, `${SITE}/a-propos/#equipe`]) {
      expect(reversed.resolve(href)).toEqual(index.resolve(href));
    }
  });
});

describe('linkIndex keys', () => {
  const at = (url: string, path: string) => linkIndex({ ...INPUT, targets: [...TARGETS, { url, path }] });

  it('never takes an encoded slash, question mark, hash or percent inside a segment for the character itself', () => {
    const encoded = at(`${SITE}/tarte%2Fsumac/`, 'recipes/tarte-slash.gram');
    expect(encoded.resolve(`${SITE}/tarte/sumac/`)).toEqual({ kind: 'unresolved', reason: 'unknown' });
    const plain = at(`${SITE}/tarte/sumac/`, 'recipes/tarte-plain.gram');
    expect(plain.resolve(`${SITE}/tarte%2Fsumac/`)).toEqual({ kind: 'unresolved', reason: 'unknown' });
    const question = at(`${SITE}/tarte%3Fsumac`, 'recipes/tarte-question.gram');
    expect(question.resolve(`${SITE}/tarte?sumac`)).toEqual({ kind: 'unresolved', reason: 'unknown' });
    const hash = at(`${SITE}/tarte%23sumac/`, 'recipes/tarte-hash.gram');
    expect(hash.resolve(`${SITE}/tarte#sumac/`)).toEqual({ kind: 'unresolved', reason: 'unknown' });
    const percent = at(`${SITE}/cent%25-sumac/`, 'recipes/cent.gram');
    expect(percent.resolve(`${SITE}/cent%2525-sumac/`)).toEqual({ kind: 'unresolved', reason: 'unknown' });
    const literal = at(`${SITE}/tarte%252Fsumac/`, 'recipes/tarte-literal.gram');
    expect(literal.resolve(`${SITE}/tarte%2Fsumac/`)).toEqual({ kind: 'unresolved', reason: 'unknown' });
    expect(literal.resolve(`${SITE}/tarte%252fsumac/`)).toEqual({ kind: 'unresolved', reason: 'unknown' });
  });

  it('keeps the path apart from the query string', () => {
    const query = at(`${SITE}/galette?p=30`, 'recipes/galette-p30.gram');
    expect(query.resolve(`${SITE}/galette%3Fp=30`)).toEqual({ kind: 'unresolved', reason: 'unknown' });
    expect(query.resolve(`${SITE}/galette?p=30`)).toMatchObject({ kind: 'resolved', path: 'recipes/galette-p30.gram' });
  });

  it('still matches an encoded character whatever the case of its hex digits', () => {
    const encoded = at(`${SITE}/tarte%2Fsumac/`, 'recipes/tarte-slash.gram');
    expect(encoded.resolve(`${SITE}/tarte%2fsumac`)).toMatchObject({ kind: 'resolved', path: 'recipes/tarte-slash.gram' });
    const question = at(`${SITE}/tarte%3Fsumac`, 'recipes/tarte-question.gram');
    expect(question.resolve(`${SITE}/tarte%3fsumac/`)).toMatchObject({ kind: 'resolved', path: 'recipes/tarte-question.gram' });
  });

  it('matches a decomposed (NFD) path to its composed (NFC) form', () => {
    for (const href of [`${SITE}/crème-brûlée/`, `${SITE}/cre%CC%80me-bru%CC%82le%CC%81e`]) {
      expect(index.resolve(href), href).toMatchObject({ kind: 'resolved', path: 'recipes/creme-brulee.gram' });
    }
  });
});

describe('ambiguous link targets', () => {
  const PAIRS: [string, [string, string][]][] = [
    ['a trailing slash', [[`${SITE}/double/`, 'recipes/double-a.gram'], [`${SITE}/double`, 'articles/double-b.md']]],
    ['the scheme', [['http://blog.example.test/double/', 'recipes/double-a.gram'], ['https://blog.example.test/double/', 'articles/double-b.md']]],
    ['a named www. alias', [['https://www.blog.example.test/double/', 'recipes/double-a.gram'], [`${SITE}/double/`, 'articles/double-b.md']]],
  ];
  const ambiguous = (pair: [string, string][]) => linkIndex({ ...INPUT, targets: [...TARGETS, ...pair.map(([url, path]) => ({ url, path }))] });

  it.each(PAIRS)('never picks one of two corpus targets that differ only by %s', (_, pair) => {
    for (const order of [pair, [...pair].reverse()]) {
      const amb = ambiguous(order);
      expect(amb.resolve(`${SITE}/double/`)).toEqual({ kind: 'ambiguous' });
      expect(amb.resolve('http://blog.example.test/double')).toEqual({ kind: 'ambiguous' });
      expect(amb.resolve(`${SITE}/tarte-sumac/`)).toMatchObject({ kind: 'resolved', path: 'recipes/tarte-sumac.gram' });
    }
  });

  it('resolves two targets sharing a key and a path as one', () => {
    const same = ambiguous([[`${SITE}/double/`, 'recipes/double.gram'], [`${SITE}/double`, 'recipes/double.gram']]);
    expect(same.resolve(`${SITE}/double/`)).toMatchObject({ kind: 'resolved', path: 'recipes/double.gram' });
  });

  it('writes an ambiguous link as an unresolved one: unchanged, or as its absolute URL when relative', () => {
    const resolve = linkResolverFor(ambiguous(PAIRS[0]![1]), 'articles/marche-hiver.md', `${SITE}/marche-hiver/`);
    expect(resolve(`${SITE}/double/`)).toBeNull();
    expect(resolve('/double/')).toBe(`${SITE}/double/`);
  });

  it('reports each distinct ambiguous href of an item once, as written', () => {
    const hrefs = [`${SITE}/double/`, '/double', ` ${SITE}/double/ `, `${SITE}/tarte-sumac/`];
    for (const [, pair] of PAIRS.slice(0, 1)) {
      for (const order of [pair, [...pair].reverse()]) {
        expect(linkDiagnostics(14, hrefs, ambiguous(order), `${SITE}/marche-hiver/`)).toEqual([
          { wpId: 14, code: 'ambiguous-internal-link', detail: `${SITE}/double/` },
          { wpId: 14, code: 'ambiguous-internal-link', detail: '/double' },
        ]);
      }
    }
  });
});

describe('linkResolverFor', () => {
  it('writes a cross-directory target relative to the linking document', () => {
    expect(from('articles/marche-hiver.md')(`${SITE}/tarte-sumac/`)).toBe('../recipes/tarte-sumac.gram');
    expect(from('recipes/tarte-sumac.md')(`${SITE}/marche-hiver/`)).toBe('../articles/marche-hiver.md');
    expect(from('pages/a-propos.md')(`${SITE}/tarte-sumac/`)).toBe('../recipes/tarte-sumac.gram');
    expect(from('recipes/tarte-sumac.md')(`${SITE}/a-propos/`)).toBe('../pages/a-propos.md');
  });

  it('writes a target of the same directory as a bare file name', () => {
    expect(from('recipes/tarte-sumac.md')(`${SITE}/crème-brûlée/`)).toBe('creme-brulee.gram');
  });

  it('keeps the fragment toward a Markdown document and drops it toward a Gram recipe', () => {
    expect(from('recipes/tarte-sumac.md')(`${SITE}/marche-hiver/#etal`)).toBe('../articles/marche-hiver.md#etal');
    expect(from('articles/marche-hiver.md')(`${SITE}/tarte-sumac/#etape-2`)).toBe('../recipes/tarte-sumac.gram');
  });

  it('follows a non-default output layout, nested directories included', () => {
    const nested = linkIndex({
      ...INPUT,
      targets: [
        { url: `${SITE}/tarte-sumac/`, path: 'contenu/recettes/tarte-sumac.gram' },
        { url: `${SITE}/marche-hiver/`, path: 'billets/marche-hiver.md' },
      ],
    });
    expect(linkResolverFor(nested, 'billets/marche-hiver.md')(`${SITE}/tarte-sumac/`)).toBe('../contenu/recettes/tarte-sumac.gram');
    expect(linkResolverFor(nested, 'contenu/recettes/tarte-sumac.md')(`${SITE}/marche-hiver/`)).toBe('../../billets/marche-hiver.md');
  });

  it('percent-encodes a layout directory a Markdown link target could not hold as is', () => {
    const spaced = linkIndex({ ...INPUT, targets: [{ url: `${SITE}/tarte-sumac/`, path: 'mes recettes/tarte-sumac.gram' }] });
    expect(linkResolverFor(spaced, 'articles/x.md')(`${SITE}/tarte-sumac/`)).toBe('../mes%20recettes/tarte-sumac.gram');
  });

  it('returns null for every link it does not rewrite', () => {
    const resolve = from('articles/marche-hiver.md');
    for (const href of [`${SITE}/inconnue/`, `${SITE}/tahini-prive/`, `${SITE}/wp-content/uploads/2021/03/tarte.jpg`, 'https://ailleurs.example.test/']) {
      expect(resolve(href)).toBeNull();
    }
  });

  it('writes a relative link to a corpus item as its path, and any other relative link as its absolute URL', () => {
    const resolve = linkResolverFor(index, 'articles/marche-hiver.md', `${SITE}/marche-hiver/`);
    expect(resolve('/tarte-sumac/')).toBe('../recipes/tarte-sumac.gram');
    expect(resolve('../a-propos/#equipe')).toBe('../pages/a-propos.md#equipe');
    expect(resolve('/inconnue/')).toBe(`${SITE}/inconnue/`);
    expect(resolve('/tahini-prive/')).toBe(`${SITE}/tahini-prive/`);
    expect(resolve('etal/')).toBe(`${SITE}/marche-hiver/etal/`);
    expect(resolve('/wp-content/uploads/2021/03/tarte.jpg')).toBe(`${SITE}/wp-content/uploads/2021/03/tarte.jpg`);
    expect(resolve('//ailleurs.example.test/x')).toBe('https://ailleurs.example.test/x');
    // Parentheses would end a Markdown link target: written percent-encoded, the same URL.
    expect(resolve('/notes(1)/')).toBe(`${SITE}/notes%281%29/`);
    for (const href of ['#etal', '', 'mailto:chef@example.test', 'javascript:void(0)']) expect(resolve(href)).toBeNull();
  });
});

describe('linkDiagnostics', () => {
  it('reports each unresolved blog link of an item once, with its reason then its href', () => {
    const hrefs = [
      `${SITE}/inconnue/`,
      `${SITE}/tarte-sumac/`,
      `${SITE}/tahini-prive/`,
      ` ${SITE}/inconnue/ `,
      `${SITE}/wp-content/uploads/2021/03/tarte.jpg`,
      'https://ailleurs.example.test/',
    ];
    expect(linkDiagnostics(11, hrefs, index)).toEqual([
      { wpId: 11, code: 'unresolved-internal-link', detail: `unknown ${SITE}/inconnue/` },
      { wpId: 11, code: 'unresolved-internal-link', detail: `excluded ${SITE}/tahini-prive/` },
    ]);
  });

  it('reports a relative link as the post shows it, resolved against the linking post', () => {
    const hrefs = ['/inconnue/', '/tarte-sumac/', 'photo/', '#etal', '/wp-content/uploads/2021/03/tarte.jpg'];
    expect(linkDiagnostics(12, hrefs, index, `${SITE}/tarte-sumac/`)).toEqual([
      { wpId: 12, code: 'unresolved-internal-link', detail: 'unknown /inconnue/' },
      { wpId: 12, code: 'unresolved-internal-link', detail: 'unknown photo/' },
    ]);
  });

  it('reports each distinct link whose fragment is dropped toward a recipe once, as written', () => {
    const hrefs = [
      `${SITE}/tarte-sumac/#etape-2`,
      ` ${SITE}/tarte-sumac/#etape-2 `,
      '/tarte-sumac/#etape-2',
      `${SITE}/tarte-sumac/#`,
      `${SITE}/tarte-sumac/`,
      `${SITE}/marche-hiver/#etal`,
    ];
    expect(linkDiagnostics(15, hrefs, index, `${SITE}/marche-hiver/`)).toEqual([
      { wpId: 15, code: 'link-fragment-dropped', detail: `${SITE}/tarte-sumac/#etape-2` },
      { wpId: 15, code: 'link-fragment-dropped', detail: '/tarte-sumac/#etape-2' },
    ]);
    const resolve = linkResolverFor(index, 'articles/marche-hiver.md', `${SITE}/marche-hiver/`);
    expect(resolve(`${SITE}/tarte-sumac/#etape-2`)).toBe('../recipes/tarte-sumac.gram');
  });
});

describe('hostile link targets', () => {
  const line = (href: string): Line => ({ text: 'lien', marks: [], links: [{ href, text: 'lien' }], images: [], paragraph: 0, listItem: false });
  const post = `${SITE}/marche-hiver/`;
  // The URL parser drops every ASCII tab and newline and trims C0 controls and spaces before
  // reading the scheme: each of these is a `javascript:`, `data:` or `vbscript:` URL to it.
  const SCHEME_CONFUSED = [
    'java\tscript:alert(1)',
    'jav\nascript:alert(1)',
    'java\r\nscript:alert(1)',
    '\njavascript:alert(1)',
    ' javascript:alert(1)',
    '\u0001javascript:alert(1)',
    'javascript\t:alert(1)',
    'da\tta:text/html,<b>x</b>',
    'vb\nscript:msgbox(1)',
  ];

  it('never classifies a scheme the URL parser would read as a relative reference', () => {
    for (const href of SCHEME_CONFUSED) expect(relativeReference(href), JSON.stringify(href)).toBeNull();
  });

  it('never resolves, reports or rewrites a scheme-confused href, and never throws', () => {
    const resolve = linkResolverFor(index, 'articles/marche-hiver.md', post);
    for (const href of SCHEME_CONFUSED) {
      expect(index.absolute(href, post), JSON.stringify(href)).toBeNull();
      expect(index.resolve(href, post), JSON.stringify(href)).toEqual({ kind: 'external' });
      expect(resolve(href), JSON.stringify(href)).toBeNull();
    }
    expect(linkDiagnostics(13, SCHEME_CONFUSED, index, post)).toEqual([]);
  });

  it('writes no javascript:, data: or vbscript: target into Markdown', () => {
    const resolve = linkResolverFor(index, 'articles/marche-hiver.md', post);
    for (const href of SCHEME_CONFUSED) {
      const md = markdownLine(line(href), () => null, resolve);
      expect(md, JSON.stringify(href)).toBe('lien');
    }
  });

  it('percent-encodes a fragment so it cannot end the Markdown link target', () => {
    const resolve = linkResolverFor(index, 'recipes/tarte-sumac.md', `${SITE}/tarte-sumac/`);
    expect(resolve(`${SITE}/marche-hiver/#x)(y`)).toBe('../articles/marche-hiver.md#x%29%28y');
    expect(resolve('/marche-hiver/#a[b]<c>\'d"e f')).toBe('../articles/marche-hiver.md#a%5Bb%5D%3Cc%3E%27d%22e%20f');
    expect(resolve('/marche-hiver/#etape-2:a/b?c=d&e')).toBe('../articles/marche-hiver.md#etape-2:a/b?c=d&e');
    expect(resolve('/marche-hiver/#%C3%A9tal')).toBe('../articles/marche-hiver.md#%C3%A9tal');
    expect(markdownLine(line('/marche-hiver/#x)(javascript:alert(1)'), () => null, resolve)).toBe(
      '[lien](../articles/marche-hiver.md#x%29%28javascript:alert%281%29)',
    );
  });

  it('percent-encodes a path segment a Markdown link target could not hold', () => {
    const odd = linkIndex({ ...INPUT, targets: [{ url: `${SITE}/tarte-sumac/`, path: "mes (recettes)/[l'été]*!.md" }] });
    expect(linkResolverFor(odd, 'articles/x.md')(`${SITE}/tarte-sumac/#a`)).toBe('../mes%20%28recettes%29/%5Bl%27%C3%A9t%C3%A9%5D%2A%21.md#a');
  });
});
