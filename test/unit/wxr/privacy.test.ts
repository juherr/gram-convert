import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { htmlToLines } from '../../../packages/import-html/src/lines.js';
import { parseWxr } from '../../../packages/wordpress/src/wxr/parse.js';
import { decodeHtmlEntities } from '../../../packages/wordpress/src/wxr/entities.js';
import {
  DEFAULT_META_ALLOW_LIST,
  REDACTED_EMAIL,
  redactEmails,
  redactHtmlEmails,
  toPublishable,
} from '../../../packages/wordpress/src/wxr/privacy.js';
import type { WxrComment, WxrDocument } from '../../../packages/wordpress/src/wxr/types.js';
import { countEmailLike } from '../../support/leaks.js';

const minimal = readFileSync(new URL('../../fixtures/wxr/minimal.xml', import.meta.url), 'utf8');

const itemOf = (doc: ReturnType<typeof toPublishable>, id: number) => {
  const item = doc.items.find((i) => i.id === id);
  if (!item) throw new Error(`view has no item ${id}`);
  return item;
};

const comment = (id: number, authorName: string): WxrComment => ({
  id,
  parentId: 0,
  authorName,
  authorEmail: '',
  authorUrl: '',
  authorIp: '',
  date: '2025-01-01 00:00:00',
  dateGmt: '2025-01-01 00:00:00',
  contentHtml: 'text',
  approved: true,
  type: 'comment',
  meta: {},
});

/** The fixture with its first item's comments replaced. */
const withComments = (comments: WxrComment[]): WxrDocument => {
  const doc = parseWxr(minimal);
  const [first, ...rest] = doc.items;
  if (!first) throw new Error('fixture has no item');
  return { ...doc, items: [{ ...first, comments }, ...rest.map((i) => ({ ...i, comments: [] }))] };
};

describe('toPublishable', () => {
  it('flags a password-protected item without ever copying its password', () => {
    const password = 'quokka-sumac-9137-fenugrec';
    const doc = parseWxr(minimal);
    const view = toPublishable({ ...doc, items: doc.items.map((i) => (i.id === 102 ? { ...i, postPassword: password } : i)) });
    expect(itemOf(view, 102).passwordProtected).toBe(true);
    expect(itemOf(view, 101).passwordProtected).toBe(false);
    expect(itemOf(view, 102)).not.toHaveProperty('postPassword');
    expect(JSON.stringify(view)).not.toContain(password);
  });

  it('drops author logins and e-mails, keeping the display name', () => {
    const view = toPublishable(parseWxr(minimal));
    expect(view.authors).toEqual([{ id: 3, displayName: 'Chef Example' }]);
  });

  it('replaces the item creator login with the author display name', () => {
    const view = toPublishable(parseWxr(minimal));
    const item = itemOf(view, 101);
    expect(item.creatorDisplayName).toBe('Chef Example');
    expect(item).not.toHaveProperty('creatorLogin');
  });

  it('never falls back to the login when the creator has no author entry', () => {
    const doc = parseWxr(minimal);
    const view = toPublishable({ ...doc, authors: [] });
    expect(itemOf(view, 101).creatorDisplayName).toBeNull();
  });

  it('keeps only id, pseudonym, date, parent and approval per comment', () => {
    const view = toPublishable(parseWxr(minimal));
    expect(itemOf(view, 101).comments).toEqual([
      { id: 12, pseudonym: 'commenter-1', dateGmt: '2025-03-11 11:00:00', parentId: 0, approved: true },
      { id: 13, pseudonym: 'commenter-2', dateGmt: '2025-03-11 12:00:00', parentId: 12, approved: false },
    ]);
  });

  it('numbers commenters by first appearance across items, on the normalised name', () => {
    const view = toPublishable(parseWxr(minimal));
    expect(itemOf(view, 102).comments.map((c) => [c.id, c.pseudonym])).toEqual([
      [14, 'commenter-1'],
      [15, 'commenter-3'],
    ]);
  });

  it('normalises names with trim, NFC and lowercase', () => {
    const view = toPublishable(
      withComments([comment(1, 'Zoé'), comment(2, ' ZOÉ '), comment(3, 'Other')]),
    );
    expect(view.items[0]?.comments.map((c) => c.pseudonym)).toEqual([
      'commenter-1',
      'commenter-1',
      'commenter-2',
    ]);
  });

  it('is reproducible for the same export', () => {
    const doc = parseWxr(minimal);
    expect(toPublishable(doc)).toEqual(toPublishable(parseWxr(minimal)));
  });

  it('uses an HMAC-SHA256 of the normalised name when a salt is given', () => {
    const view = toPublishable(parseWxr(minimal), { salt: 'test-salt' });
    expect(itemOf(view, 101).comments.map((c) => c.pseudonym)).toEqual([
      'commenter-fb53d009',
      'commenter-33bb5040',
    ]);
    expect(itemOf(view, 102).comments.map((c) => c.pseudonym)).toEqual([
      'commenter-fb53d009',
      'commenter-be2e36e8',
    ]);
    const nfc = toPublishable(withComments([comment(1, ' Zoé ')]), { salt: 'test-salt' });
    expect(nfc.items[0]?.comments[0]?.pseudonym).toBe('commenter-601b97cb');
  });

  it('rejects an empty salt', () => {
    expect(() => toPublishable(parseWxr(minimal), { salt: '' })).toThrow(/salt/);
  });

  it('keeps only allow-listed postmeta keys and lists the dropped ones', () => {
    const view = toPublishable(parseWxr(minimal));
    expect(itemOf(view, 101).meta).toEqual({
      _thumbnail_id: ['110'],
      _yoast_wpseo_metadesc: ['A sharp lemon tart.'],
    });
    expect(itemOf(view, 101).droppedMetaKeys).toEqual(['_edit_last']);
    expect(itemOf(view, 102).meta).toEqual({ rank_math_title: ['Salt and pepper soup'] });
    expect(itemOf(view, 102).droppedMetaKeys).toEqual(['_edit_lock', '_oembed_0f1e2d']);
    expect(itemOf(view, 110).droppedMetaKeys).toEqual([]);
  });

  it('matches meta keys exactly, without prefixes', () => {
    const doc = parseWxr(minimal);
    const view = toPublishable(doc, { metaAllowList: ['_edit'] });
    expect(itemOf(view, 101).meta).toEqual({});
    expect(itemOf(view, 101).droppedMetaKeys).toEqual(['_edit_last', '_thumbnail_id', '_yoast_wpseo_metadesc']);
  });

  it('lets the caller replace the allow-list', () => {
    const view = toPublishable(parseWxr(minimal), {
      metaAllowList: [...DEFAULT_META_ALLOW_LIST, '_edit_last'],
    });
    expect(itemOf(view, 101).meta).toHaveProperty('_edit_last', ['3']);
    expect(itemOf(view, 101).droppedMetaKeys).toEqual([]);
  });

  it('ships the default allow-list of the decisions', () => {
    expect([...DEFAULT_META_ALLOW_LIST]).toEqual([
      '_thumbnail_id',
      '_wp_attached_file',
      '_wp_attachment_image_alt',
      '_wp_old_slug',
      '_yoast_wpseo_title',
      '_yoast_wpseo_metadesc',
      'rank_math_title',
      'rank_math_description',
    ]);
  });

  it('exposes exactly the publishable keys', () => {
    const view = toPublishable(parseWxr(minimal));
    expect(Object.keys(view).sort()).toEqual(['authors', 'categories', 'items', 'site', 'tags']);
    expect(Object.keys(view.authors[0] ?? {}).sort()).toEqual(['displayName', 'id']);
    expect(Object.keys(itemOf(view, 101)).sort()).toEqual(
      [
        'attachmentUrl',
        'categories',
        'comments',
        'contentHtml',
        'creatorDisplayName',
        'droppedMetaKeys',
        'excerptHtml',
        'id',
        'link',
        'menuOrder',
        'meta',
        'modifiedDate',
        'modifiedDateGmt',
        'otherTerms',
        'parentId',
        'passwordProtected',
        'redactedEmails',
        'postDate',
        'postDateGmt',
        'slug',
        'status',
        'tags',
        'title',
        'type',
      ].sort(),
    );
    expect(Object.keys(itemOf(view, 101).comments[0] ?? {}).sort()).toEqual(
      ['approved', 'dateGmt', 'id', 'parentId', 'pseudonym'].sort(),
    );
  });

  it('leaks no private field of the fixture', () => {
    const serialized = JSON.stringify(toPublishable(parseWxr(minimal)));
    for (const secret of [
      'chef@example.test',
      'jane@example.test',
      'john@example.test',
      'ada@example.test',
      'jane.example.test',
      '192.0.2.1',
      '198.51.100.4',
      '2001:db8::7',
      'Jane Placeholder',
      'JANE PLACEHOLDER',
      'John Sample',
      'Ada Example',
      'Lovely!',
      'Made it twice.',
      'akismet_result',
      '"chef"',
    ]) {
      expect(serialized, secret).not.toContain(secret);
    }
  });

  it('does not share arrays with the raw document', () => {
    const doc = parseWxr(minimal);
    const view = toPublishable(doc);
    const raw = doc.items[0];
    const pub = view.items[0];
    expect(pub?.categories).not.toBe(raw?.categories);
    expect(pub?.tags).not.toBe(raw?.tags);
    expect(pub?.otherTerms).not.toBe(raw?.otherTerms);
    expect(view.categories).not.toBe(doc.categories);
  });

  it('redacts e-mail addresses from every text field of an item that reaches the corpus', () => {
    const doc = parseWxr(minimal);
    const [first, ...rest] = doc.items;
    if (!first) throw new Error('fixture has no item');
    const raw: WxrDocument = {
      ...doc,
      items: [
        {
          ...first,
          title: 'Ask cook@example.test',
          contentHtml: '<p>Write to <a href="mailto:cook@example.test">cook@example.test</a>.</p>',
          excerptHtml: 'Questions: help@example.test',
          meta: { ...first.meta, _yoast_wpseo_metadesc: ['Mail seo@example.test'] },
          tags: [{ slug: 'contact', name: 'tag@example.test' }],
          categories: [{ slug: 'contact', name: 'cat@example.test' }],
          otherTerms: { series: [{ slug: 'contact', name: 'term@example.test' }] },
        },
        ...rest,
      ],
    };
    const before = JSON.stringify(raw);
    const view = toPublishable(raw);
    const item = itemOf(view, first.id);

    expect(item.title).toBe(`Ask ${REDACTED_EMAIL}`);
    expect(item.contentHtml).toBe(`<p>Write to <a>${REDACTED_EMAIL}</a>.</p>`);
    expect(item.excerptHtml).toBe(`Questions: ${REDACTED_EMAIL}`);
    expect(item.meta['_yoast_wpseo_metadesc']).toEqual([`Mail ${REDACTED_EMAIL}`]);
    expect(item.tags[0]?.name).toBe(REDACTED_EMAIL);
    expect(item.categories[0]?.name).toBe(REDACTED_EMAIL);
    expect(item.otherTerms['series']?.[0]?.name).toBe(REDACTED_EMAIL);
    expect(item.redactedEmails).toBe(8);
    expect(countEmailLike(JSON.stringify(item))).toBe(0);
    expect(JSON.stringify(raw)).toBe(before);
  });

  it('redacts addresses written with HTML5 references from the title and the term names, on the item', () => {
    const xml = minimal
      .replace('<![CDATA[Salt &amp; pepper soup]]>', '<![CDATA[Ask cook&#64;example.test or chef&#x40;example.test]]>')
      .replace(
        '<category domain="category" nicename="soups-stews"><![CDATA[Soups &amp; stews]]>',
        '<category domain="category" nicename="soups-stews"><![CDATA[cook&commat;example.test]]>',
      )
      .replace('<![CDATA[winter]]></category>', '<![CDATA[cook&commat;example&period;test]]></category>');
    const item = itemOf(toPublishable(parseWxr(xml)), 102);

    expect(item.title).toBe(`Ask ${REDACTED_EMAIL} or ${REDACTED_EMAIL}`);
    expect(item.categories).toEqual([{ slug: 'soups-stews', name: REDACTED_EMAIL }]);
    expect(item.tags).toEqual([{ slug: 'winter', name: REDACTED_EMAIL }]);
    expect(item.redactedEmails).toBe(4);
  });

  it('redacts double-encoded addresses from the title and the term names, decoding nothing else', () => {
    const xml = minimal
      .replace(
        '<![CDATA[Salt &amp; pepper soup]]>',
        '<![CDATA[someone&amp;#64;example.invalid and someone&amp;commat;example.invalid, Tom &amp;amp; Jerry]]>',
      )
      .replace(
        '<category domain="category" nicename="soups-stews"><![CDATA[Soups &amp; stews]]>',
        '<category domain="category" nicename="soups-stews"><![CDATA[Ask someone&amp;#x40;example.invalid]]>',
      )
      .replace('<![CDATA[winter]]></category>', '<![CDATA[someone&amp;amp;#64;example.invalid]]></category>');
    const item = itemOf(toPublishable(parseWxr(xml)), 102);

    expect(item.title).toBe(`${REDACTED_EMAIL} and ${REDACTED_EMAIL}, Tom &amp; Jerry`);
    expect(item.categories).toEqual([{ slug: 'soups-stews', name: `Ask ${REDACTED_EMAIL}` }]);
    expect(item.tags).toEqual([{ slug: 'winter', name: REDACTED_EMAIL }]);
    expect(item.redactedEmails).toBe(4);
  });

  it('redacts addresses written with HTML entities from the content and the excerpt', () => {
    const doc = parseWxr(minimal);
    const [first, ...rest] = doc.items;
    if (!first) throw new Error('fixture has no item');
    const raw: WxrDocument = {
      ...doc,
      items: [
        {
          ...first,
          contentHtml: '<p><a href="&#109;ailto:cook&#64;example.test">us</a> or cook&commat;example.test</p>',
          excerptHtml: 'Questions: help&#x40;example&#46;test',
        },
        ...rest,
      ],
    };
    const item = itemOf(toPublishable(raw), first.id);

    expect(item.contentHtml).toBe(`<p><a>us</a> or ${REDACTED_EMAIL}</p>`);
    expect(item.excerptHtml).toBe(`Questions: ${REDACTED_EMAIL}`);
    expect(item.redactedEmails).toBe(3);
  });

  it('redacts encoded and split addresses from allow-listed meta, keeping the rest of each value', () => {
    const doc = parseWxr(minimal);
    const [first, ...rest] = doc.items;
    if (!first) throw new Error('fixture has no item');
    const raw: WxrDocument = {
      ...doc,
      items: [
        {
          ...first,
          meta: {
            ...first.meta,
            _wp_attachment_image_alt: ['Tarte & thé : cook&#64;example.test'],
            _yoast_wpseo_metadesc: ['Write to cook<span>@example&#46;test</span> today'],
            rank_math_description: ['Mail help&commat;example.test & seo@example.test'],
            rank_math_title: ['Literal cook&amp;#64;example.test, R&D team'],
          },
        },
        ...rest,
      ],
    };
    const item = itemOf(toPublishable(raw, { metaAllowList: [...DEFAULT_META_ALLOW_LIST] }), first.id);

    expect(item.meta['_wp_attachment_image_alt']).toEqual([`Tarte & thé : ${REDACTED_EMAIL}`]);
    expect(item.meta['_yoast_wpseo_metadesc']).toEqual([`Write to ${REDACTED_EMAIL}<span></span> today`]);
    expect(item.meta['rank_math_description']).toEqual([`Mail ${REDACTED_EMAIL} & ${REDACTED_EMAIL}`]);
    expect(item.meta['rank_math_title']).toEqual([`Literal ${REDACTED_EMAIL}, R&D team`]);
    expect(item.redactedEmails).toBe(5);
  });

  describe('featured image alt text', () => {
    /** The fixture with its attachment 110's meta and extra items. */
    const withAttachmentMeta = (meta: Record<string, string[]>, extra: (doc: WxrDocument) => WxrDocument['items'] = () => []) => {
      const doc = parseWxr(minimal);
      return {
        ...doc,
        items: [...doc.items.map((i) => (i.id === 110 ? { ...i, meta: { ...i.meta, ...meta } } : i)), ...extra(doc)],
      };
    };
    const ALT = { _wp_attachment_image_alt: ['Tart by cook&#64;example.test'] };

    it('counts a redaction of the alt text on the item using the attachment as its featured image', () => {
      const view = toPublishable(withAttachmentMeta(ALT));
      expect(itemOf(view, 110).meta['_wp_attachment_image_alt']).toEqual([`Tart by ${REDACTED_EMAIL}`]);
      expect(itemOf(view, 101).redactedEmails).toBe(1);
      expect(itemOf(view, 102).redactedEmails).toBe(0);
    });

    it('counts it once on each item sharing the attachment', () => {
      const second = (doc: WxrDocument) => {
        const first = doc.items.find((i) => i.id === 101);
        if (!first) throw new Error('fixture has no item 101');
        return [{ ...first, id: 130, slug: 'second', title: 'Second', meta: { _thumbnail_id: ['110'] } }];
      };
      const view = toPublishable(withAttachmentMeta({ _wp_attachment_image_alt: ['a@example.test, b&#64;example.test'] }, second));
      expect(itemOf(view, 101).redactedEmails).toBe(2);
      expect(itemOf(view, 130).redactedEmails).toBe(2);
    });

    it('counts only the first alt value, the one the frontmatter writes', () => {
      const view = toPublishable(withAttachmentMeta({ _wp_attachment_image_alt: ['A tart', 'cook@example.test'] }));
      expect(itemOf(view, 101).redactedEmails).toBe(0);
    });

    it('counts nothing when the featured image does not reach the item', () => {
      const withoutThumbnail = DEFAULT_META_ALLOW_LIST.filter((k) => k !== '_thumbnail_id');
      expect(itemOf(toPublishable(withAttachmentMeta(ALT), { metaAllowList: withoutThumbnail }), 101).redactedEmails).toBe(0);
      const withoutAlt = DEFAULT_META_ALLOW_LIST.filter((k) => k !== '_wp_attachment_image_alt');
      expect(itemOf(toPublishable(withAttachmentMeta(ALT), { metaAllowList: withoutAlt }), 101).redactedEmails).toBe(0);
      const doc = withAttachmentMeta(ALT);
      const noUrl = { ...doc, items: doc.items.map((i) => (i.id === 110 ? { ...i, attachmentUrl: null } : i)) };
      expect(itemOf(toPublishable(noUrl), 101).redactedEmails).toBe(0);
    });
  });

  it('counts no redaction on an item without an address', () => {
    const view = toPublishable(parseWxr(minimal));
    expect(view.items.map((i) => i.redactedEmails)).toEqual(view.items.map(() => 0));
  });
});

describe('redactEmails', () => {
  /** Hand-written inputs: addresses, and look-alikes the leak check does not count. */
  const INPUTS = [
    'cook@example.test',
    'Write to cook@example.test, or to Name.Last+tag@sub.example.test.',
    '(first@example.test;second@example.test)',
    'Retina images: photo@2x.jpg, Photo@3X.PNG and icon@2x.webp.',
    '<img src="https://example.test/wp-content/uploads/2024/05/tart@2x.jpg" alt="A tart">',
    'Follow @kitchen, meet at 7 @ noon, user@localhost, a@b.c',
    'https://example.test/@kitchen/recipes',
    'No address here, only text: 120 g sugar.',
    '<p>Booking: <strong>book@example.test</strong></p>',
    '',
  ];

  it.each(INPUTS)('alters exactly what the leak check counts in %j', (input) => {
    const { text, count } = redactEmails(input);
    expect(countEmailLike(text)).toBe(0);
    expect(count).toBe(countEmailLike(input));
    if (count === 0) {
      expect(text).toBe(input);
      return;
    }
    // Every piece around a placeholder is copied verbatim, in order, and each gap between two
    // pieces is one token the leak check counts as one address.
    const pieces = text.split(REDACTED_EMAIL);
    expect(pieces).toHaveLength(count + 1);
    let at = 0;
    const gaps: string[] = [];
    pieces.forEach((piece, i) => {
      const found = i === pieces.length - 1 ? input.length - piece.length : input.indexOf(piece, at);
      expect(input.slice(found, found + piece.length)).toBe(piece);
      if (i > 0) gaps.push(input.slice(at, found));
      at = found + piece.length;
    });
    for (const gap of gaps) {
      expect(gap).toMatch(/^\S+$/);
      expect(countEmailLike(gap)).toBe(1);
    }
  });

  it('uses a placeholder the leak check does not count', () => {
    expect(countEmailLike(REDACTED_EMAIL)).toBe(0);
  });

  it('drops mailto hrefs, whatever their quoting and case, keeping the link text redacted', () => {
    expect(redactEmails('<a href="mailto:cook@example.test?subject=Hi">cook@example.test</a>')).toEqual({
      text: `<a>${REDACTED_EMAIL}</a>`,
      count: 2,
    });
    expect(redactEmails("<a class='x' HREF='MailTo:cook@example.test'>us</a>")).toEqual({
      text: "<a class='x'>us</a>",
      count: 1,
    });
    expect(redactEmails('<a href=mailto:cook@example.test>us</a>')).toEqual({ text: '<a>us</a>', count: 1 });
  });

  it('keeps links that are not mailto', () => {
    const html = '<a href="https://example.test/contact/">contact</a>';
    expect(redactEmails(html)).toEqual({ text: html, count: 0 });
  });

  it.each([
    'someone@example.invalid',
    'someone&#64;example.invalid',
    'someone&#064;example.invalid',
    'someone&#x40;example.invalid',
    'someone&#X40;example.invalid',
    'someone&commat;example.invalid',
    'someone&amp;#64;example.invalid',
    'someone&amp;#x40;example.invalid',
    'someone&amp;commat;example.invalid',
    'someone&amp;amp;#64;example.invalid',
    'someone&#64example.invalid',
    'someone&amp;#x40mail.invalid',
  ])('redacts an address whose @ is written %j, encoded once or more', (address) => {
    expect(redactEmails(`Ask ${address} now`)).toEqual({ text: `Ask ${REDACTED_EMAIL} now`, count: 1 });
  });

  it.each([
    'Soups &amp; stews',
    'Tom &amp; Jerry',
    'R&amp;D team',
    'Soups &amp;amp; stews &amp;#64; home',
    'a &#64; b',
    '100&#64;',
    'photo@2x.jpg',
    'photo&#64;2x.png',
    'someone&#640example.invalid',
    'someone&#x401mail.invalid',
    // HTML reads `&#x40e` as one reference (U+040E), so this is no `@`.
    'someone&#x40example.invalid',
  ])('leaves %j untouched, an encoded @ with no address around it', (text) => {
    expect(redactEmails(text)).toEqual({ text, count: 0 });
  });

  it.each([
    'someone@example&period;invalid',
    'someone&#64;example.invalid',
    'someone&amp;#64;example&amp;#46;invalid',
    'someone&amp;#64;example&amp;period;invalid',
    'someone@example&#46invalid',
    'someone@example&#046;invalid',
    'someone@example&#x2e;invalid',
    'someone@example&#X2E;invalid',
    'someone@example&#x02E;invalid',
    'someone@example&amp;amp;#x2e;invalid',
    'someone&commat;mail&#46;sub.example&period;invalid',
    'someone@mail.sub&#x2e;example&amp;#46;invalid',
  ])('redacts an address whose dots are written %j, encoded once or more', (address) => {
    expect(redactEmails(`Ask ${address} now`)).toEqual({ text: `Ask ${REDACTED_EMAIL} now`, count: 1 });
  });

  it.each([
    'first&#46;last@example.invalid',
    'first&period;last&#64;example&period;invalid',
    'first&amp;#46;last&amp;#64;example&amp;#46;invalid',
    'name&#43;tag@example.invalid',
    'name&plus;tag&#64;example&period;invalid',
    'first&#45;last@example.invalid',
    'someone@my&#45;site.invalid',
    'someone@my&#x2d;site&period;invalid',
  ])('redacts the whole of an address whose local part or domain has an encoded %j', (address) => {
    expect(redactEmails(`Ask ${address} now`)).toEqual({ text: `Ask ${REDACTED_EMAIL} now`, count: 1 });
  });

  it.each([
    // A longer number is another character: `&#460;` is U+01CC, `&#x2e5` is U+02E5.
    'someone@example&#460;invalid',
    'someone@example&#x2e5invalid',
    'someone@example&#460sub.invalid',
    'someone@example&#x2e5sub.invalid',
    // HTML reads `&#x2eb` as one reference (U+02EB), so this is no dot.
    'someone@example&#x2ebinvalid',
    // A named reference needs its `;` here: `&period` alone is not decoded.
    'someone@example&periodinvalid',
    'someone@example&perio;invalid',
    'someone@example&amp;perio;invalid',
  ])('leaves %j untouched, a reference that is no dot', (text) => {
    expect(redactEmails(text)).toEqual({ text, count: 0 });
  });

  it.each([
    'Soups &amp; stews',
    '3&#46;5 kg',
    'version 1&period;2',
    '3&amp;#46;5 kg of flour&period; Bake',
    // Spaces around the `@`, and a one-letter last label: no address, decoded or not.
    'a &#64; b&#46;c',
  ])('leaves %j untouched, an encoded dot with no address around it', (text) => {
    expect(redactEmails(text)).toEqual({ text, count: 0 });
  });

  it.each([
    'photo@2x.jpg',
    'photo@2x&#46;jpg',
    'photo@2x&period;jpg',
    'photo&#64;2x&period;png',
    'photo&amp;#64;2x&amp;#46;png',
    'image@3x.webp',
    'image@3x&#x2e;webp',
    '<img src="https://example.test/uploads/tart@2x&#46;jpg" alt="A tart">',
  ])('leaves the media name %j untouched, its dot plain or encoded', (text) => {
    expect(redactEmails(text)).toEqual({ text, count: 0 });
  });
});

describe('redactHtmlEmails', () => {
  /** Hand-written HTML whose addresses only appear once entities are decoded. */
  const ENCODED = [
    '<p>Write to cook&#64;example&#46;test.</p>',
    '<p>Write to cook&#x40;example.test or COOK&#X40;EXAMPLE.TEST</p>',
    '<p>Write to cook&commat;example&period;test</p>',
    '<p>&#99;&#111;&#111;&#107;&#64;&#101;xample.test</p>',
    '<a href="&#109;ailto:cook&#64;example.test">us</a>',
    '<a href="&#x6d;&#x61;ilto:us">us</a>',
    '<img src="cake.jpg" alt="by cook&#64;example.test" title="cook&commat;example.test">',
    '<textarea>cook&#64;example.test</textarea>',
  ];
  const PLAIN = [
    '<p>Caf&eacute; &amp; <b>th&eacute;</b>&nbsp;&mdash; 120&#8239;g</p>',
    '<img src="photo&#64;2x.jpg" alt="photo&#64;2x.jpg">photo&commat;3x.png',
    '<a href="https://example.test/?a=1&amp;b=2">x</a><!-- c --><br/>',
    '<p>Unclosed <b>tag & stray < sign',
  ];

  it.each([...ENCODED, ...PLAIN])('leaves no address once %j is decoded', (input) => {
    const { text } = redactHtmlEmails(input);
    expect(countEmailLike(decodeHtmlEntities(text))).toBe(0);
    expect(text).not.toMatch(/mailto/i);
  });

  it.each(PLAIN)('leaves %j byte-identical', (input) => {
    expect(redactHtmlEmails(input)).toEqual({ text: input, count: 0 });
  });

  it('redacts decimal, hex and named entity forms of @ and .', () => {
    expect(redactHtmlEmails('<p>Write to cook&#64;example&#46;test.</p>')).toEqual({
      text: `<p>Write to ${REDACTED_EMAIL}.</p>`,
      count: 1,
    });
    expect(redactHtmlEmails('<p>cook&#x40;example.test</p>')).toEqual({ text: `<p>${REDACTED_EMAIL}</p>`, count: 1 });
    expect(redactHtmlEmails('<p>cook&commat;example&period;test</p>')).toEqual({
      text: `<p>${REDACTED_EMAIL}</p>`,
      count: 1,
    });
  });

  it('drops an entity-encoded mailto href, counting its address', () => {
    expect(redactHtmlEmails('<a class="x" href="&#109;ailto:cook&#64;example.test">us</a>')).toEqual({
      text: '<a class="x">us</a>',
      count: 1,
    });
  });

  it('redacts an entity-encoded address in an attribute value', () => {
    expect(redactHtmlEmails('<img src="cake.jpg" alt="by cook&#64;example.test">')).toEqual({
      text: `<img src="cake.jpg" alt="by ${REDACTED_EMAIL}">`,
      count: 1,
    });
  });

  it('redacts an address split across inline markup, keeping the markup', () => {
    expect(redactHtmlEmails('<p>Write to cook<span>@example.test</span>.</p>')).toEqual({
      text: `<p>Write to ${REDACTED_EMAIL}<span></span>.</p>`,
      count: 1,
    });
    expect(redactHtmlEmails('<p>Mail <em>cook</em>&#64;example&#46;<b>test</b> today</p>')).toEqual({
      text: `<p>Mail <em>${REDACTED_EMAIL}</em><b></b> today</p>`,
      count: 1,
    });
    expect(redactHtmlEmails('cook<!-- x -->@example.test')).toEqual({
      text: `${REDACTED_EMAIL}<!-- x -->`,
      count: 1,
    });
    expect(redactHtmlEmails('cook<b></b>@example.test')).toEqual({ text: `${REDACTED_EMAIL}<b></b>`, count: 1 });
  });

  it('does not join text across a line break or a block', () => {
    for (const html of [
      '<p>cook</p><p>@example.test</p>',
      'cook<br>@example.test',
      '<li>cook</li><li>@example.test</li>',
    ]) {
      expect(redactHtmlEmails(html)).toEqual({ text: html, count: 0 });
    }
  });

  it('joins text across a skipped element, as htmlToLines drops it without ending the line', () => {
    expect(htmlToLines('cook<script>x</script>@example.test').map((l) => l.text)).toEqual(['cook@example.test']);
    expect(redactHtmlEmails('cook<script>x</script>@example.test')).toEqual({
      text: `${REDACTED_EMAIL}<script>x</script>`,
      count: 1,
    });
    expect(redactHtmlEmails('<p>cook<style>p{}</style><iframe></iframe>&#64;example.test</p>')).toEqual({
      text: `<p>${REDACTED_EMAIL}<style>p{}</style><iframe></iframe></p>`,
      count: 1,
    });
  });

  it('keeps the text of a skipped element out of the run around it', () => {
    const html = 'cook<script>@example.test</script>';
    expect(redactHtmlEmails(html)).toEqual({ text: html, count: 0 });
  });

  it('decodes entities once, and only where an address is found', () => {
    for (const html of ['<p>Soups &amp;amp; stews &amp;#64; home</p>', 'Tom &amp;amp; Jerry', 'a&lt;b&gt;c']) {
      expect(redactHtmlEmails(html)).toEqual({ text: html, count: 0 });
    }
    expect(redactHtmlEmails('<p>someone&amp;#64;example.invalid &amp;amp; co</p>')).toEqual({
      text: `<p>${REDACTED_EMAIL} &amp;amp; co</p>`,
      count: 1,
    });
    expect(redactHtmlEmails('<p>Caf&eacute; &amp; cook&#64;example.test&nbsp;!</p>')).toEqual({
      text: `<p>Caf&eacute; &amp; ${REDACTED_EMAIL}&nbsp;!</p>`,
      count: 1,
    });
  });

  it('keeps CRLF line ends around an encoded address', () => {
    expect(redactHtmlEmails('a\r\ncook&#64;example.test\r\nb')).toEqual({ text: `a\r\n${REDACTED_EMAIL}\r\nb`, count: 1 });
  });

  it('rewrites a text node from its decoded value when its source cannot be mapped', () => {
    // parse5 drops the NUL character, so the source no longer decodes token by token to the node.
    // A letter of the domain is encoded too, so the raw pass misses the address and the decoded
    // pass finds it.
    expect(redactHtmlEmails('<p>Caf&eacute;\u0000 &amp; cook&#64;&#101;xample.test</p>')).toEqual({
      text: `<p>Café &amp; ${REDACTED_EMAIL}</p>`,
      count: 1,
    });
  });

  it('counts two addresses of one run, and one address once', () => {
    expect(redactHtmlEmails('<p>a&#64;example.test, <i>b</i>@example.test</p>')).toEqual({
      text: `<p>${REDACTED_EMAIL}, <i>${REDACTED_EMAIL}</i></p>`,
      count: 2,
    });
  });

  it('leaves a media name that only looks like an address', () => {
    const html = '<img src="photo&#64;2x.jpg"> photo&#64;2x.jpg';
    expect(redactHtmlEmails(html)).toEqual({ text: html, count: 0 });
  });

  it('behaves like redactEmails on HTML without entities', () => {
    for (const input of [
      '<p>Booking: <strong>book@example.test</strong></p>',
      '<a href="mailto:cook@example.test?subject=Hi">cook@example.test</a>',
      "<a class='x' HREF='MailTo:cook@example.test'>us</a>",
      '<img src="https://example.test/wp-content/uploads/2024/05/tart@2x.jpg" alt="A tart">',
    ]) {
      expect(redactHtmlEmails(input)).toEqual(redactEmails(input));
    }
  });
});
