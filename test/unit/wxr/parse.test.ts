import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { parseWxr, UnsafeXmlError } from '../../../packages/wordpress/src/wxr/parse.js';

const minimal = readFileSync(new URL('../../fixtures/wxr/minimal.xml', import.meta.url), 'utf8');

const itemById = (id: number) => {
  const item = parseWxr(minimal).items.find((i) => i.id === id);
  if (!item) throw new Error(`fixture has no item ${id}`);
  return item;
};

describe('parseWxr', () => {
  it('reads site, terms and items', () => {
    const doc = parseWxr(minimal);
    expect(doc.site).toEqual({
      title: 'Example Kitchen',
      link: 'https://example.test',
      language: 'en-US',
      wxrVersion: '1.2',
      baseSiteUrl: 'https://example.test',
      generator: 'WordPress/6.5',
    });
    expect(doc.categories).toEqual([
      { id: 2, slug: 'desserts', name: 'Desserts', parentSlug: null },
      { id: 4, slug: 'tarts', name: 'Tarts', parentSlug: 'desserts' },
      { id: 5, slug: 'soups-stews', name: 'Soups & stews', parentSlug: null },
    ]);
    expect(doc.tags).toEqual([
      { id: 7, slug: 'lemon', name: 'lemon' },
      { id: 8, slug: 'winter', name: 'winter' },
    ]);
    expect(doc.items.map((i) => [i.id, i.type, i.status])).toEqual([
      [101, 'post', 'publish'],
      [102, 'post', 'publish'],
      [103, 'page', 'publish'],
      [110, 'attachment', 'inherit'],
      [120, 'post', 'draft'],
    ]);
  });

  it('normalizes a post with its taxonomy, dates and meta', () => {
    const item = itemById(101);
    expect(item).toMatchObject({
      type: 'post',
      status: 'publish',
      title: 'Lemon tart',
      slug: 'lemon-tart',
      link: 'https://example.test/lemon-tart/',
      creatorLogin: 'chef',
      postDate: '2025-03-10 10:00:00',
      postDateGmt: '2025-03-10 09:00:00',
      modifiedDate: '2025-03-12 11:30:00',
      modifiedDateGmt: '2025-03-12 10:30:00',
      parentId: 0,
      menuOrder: 0,
      excerptHtml: 'A sharp tart.',
      categories: [{ slug: 'tarts', name: 'Tarts' }],
      tags: [{ slug: 'lemon', name: 'lemon' }],
      otherTerms: { post_format: [{ slug: 'post-format-standard', name: 'Standard' }] },
      attachmentUrl: null,
    });
    expect(item.contentHtml).toBe(
      '<p><strong>Ingredients:</strong></p>\n<ul><li>3 lemons</li><li>120 g sugar</li></ul>',
    );
  });

  it('keeps every postmeta key, repeated keys included', () => {
    expect(itemById(101).meta).toEqual({
      _edit_last: ['3'],
      _thumbnail_id: ['110'],
      _yoast_wpseo_metadesc: ['A sharp lemon tart.'],
    });
    expect(itemById(102).meta).toEqual({
      _edit_lock: ['1762102800:3', '1762106400:3'],
      rank_math_title: ['Salt and pepper soup'],
      _oembed_0f1e2d: ['{{unknown}}'],
    });
  });

  it('decodes HTML entities WordPress leaves in titles', () => {
    expect(itemById(102).title).toBe('Salt & pepper soup');
    expect(itemById(102).categories).toEqual([{ slug: 'soups-stews', name: 'Soups & stews' }]);
  });

  it('decodes every HTML5 character reference of titles and term names, once', () => {
    const xml = minimal
      .replace('<![CDATA[Salt &amp; pepper soup]]>', '<![CDATA[Ask cook&commat;example&period;test &amp; co&#64;example.test]]>')
      .replace(
        '<category domain="category" nicename="soups-stews"><![CDATA[Soups &amp; stews]]>',
        '<category domain="category" nicename="soups-stews"><![CDATA[cat&#x40;example.test &amp;#64; &amp;commat;]]>',
      )
      .replace('<wp:cat_name><![CDATA[Soups &amp; stews]]>', '<wp:cat_name><![CDATA[Tarte <maison> &amp; co &eacute;t&eacute;]]>')
      .replace('<wp:tag_name><![CDATA[winter]]>', '<wp:tag_name><![CDATA[tag&commat;example.test]]>')
      .replace('<![CDATA[winter]]></category>', '<![CDATA[tag&commat;example.test]]></category>');
    const doc = parseWxr(xml);
    const item = doc.items.find((i) => i.id === 102);

    expect(item?.title).toBe('Ask cook@example.test & co@example.test');
    expect(item?.categories).toEqual([{ slug: 'soups-stews', name: 'cat@example.test &#64; &commat;' }]);
    expect(item?.tags).toEqual([{ slug: 'winter', name: 'tag@example.test' }]);
    expect(doc.categories.find((c) => c.slug === 'soups-stews')?.name).toBe('Tarte <maison> & co été');
    expect(doc.tags.find((t) => t.slug === 'winter')?.name).toBe('tag@example.test');
  });

  it('reads a page and its menu order', () => {
    expect(itemById(103)).toMatchObject({ type: 'page', slug: 'about', menuOrder: 2 });
  });

  it('keeps the empty slug of a draft that was never given one', () => {
    expect(itemById(120)).toMatchObject({ status: 'draft', slug: '', postDateGmt: '0000-00-00 00:00:00' });
  });

  it('keeps every comment field, private ones included', () => {
    const item = itemById(101);
    expect(item.comments).toEqual([
      {
        id: 12,
        parentId: 0,
        authorName: 'Jane Placeholder',
        authorEmail: 'jane@example.test',
        authorUrl: 'https://jane.example.test',
        authorIp: '192.0.2.1',
        date: '2025-03-11 12:00:00',
        dateGmt: '2025-03-11 11:00:00',
        contentHtml: 'Lovely!',
        approved: true,
        type: 'comment',
        meta: { akismet_result: ['false'] },
      },
      {
        id: 13,
        parentId: 12,
        authorName: 'John Sample',
        authorEmail: 'john@example.test',
        authorUrl: '',
        authorIp: '2001:db8::7',
        date: '2025-03-11 13:00:00',
        dateGmt: '2025-03-11 12:00:00',
        contentHtml: 'Agreed.',
        approved: false,
        type: 'comment',
        meta: {},
      },
    ]);
  });

  it('keeps author e-mails and names in the raw document', () => {
    expect(parseWxr(minimal).authors).toEqual([
      {
        id: 3,
        login: 'chef',
        email: 'chef@example.test',
        displayName: 'Chef Example',
        firstName: 'Chef',
        lastName: 'Example',
      },
    ]);
  });

  it('reads attachment URL and parent', () => {
    expect(itemById(110)).toMatchObject({
      type: 'attachment',
      parentId: 101,
      attachmentUrl: 'https://example.test/wp-content/uploads/2025/03/lemon-tart.jpg',
      meta: {
        _wp_attached_file: ['2025/03/lemon-tart.jpg'],
        _wp_attachment_image_alt: ['A lemon tart on a plate'],
      },
    });
  });

  it('rejects documents declaring a DTD (XXE / entity expansion)', () => {
    const laughs = `<?xml version="1.0"?>
<!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;&lol;">]>
<rss><channel><title>&lol2;</title></channel></rss>`;
    expect(() => parseWxr(laughs)).toThrow(UnsafeXmlError);
    const xxe = `<?xml version="1.0"?><!DOCTYPE r [<!ENTITY x SYSTEM "file:///etc/passwd">]><rss><channel><title>&x;</title></channel></rss>`;
    expect(() => parseWxr(xxe)).toThrow(UnsafeXmlError);
  });

  it('reads the post password, empty when the item has none', () => {
    const xml = minimal.replace(
      '<wp:post_password><![CDATA[]]></wp:post_password>',
      '<wp:post_password><![CDATA[quokka-sumac-9137]]></wp:post_password>',
    );
    const items = parseWxr(xml).items;
    expect(items.find((i) => i.id === 101)?.postPassword).toBe('quokka-sumac-9137');
    expect(items.find((i) => i.id === 102)?.postPassword).toBe('');
    expect(itemById(101).postPassword).toBe('');
  });

  it('rejects a document that is not a WXR export', () => {
    expect(() => parseWxr('<html></html>')).toThrow(/not a WXR/);
  });
});
