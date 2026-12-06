import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { parseWxr } from '../../../src/wxr/parse.js';
import { DEFAULT_META_ALLOW_LIST, toPublishable } from '../../../src/wxr/privacy.js';
import type { WxrComment, WxrDocument } from '../../../src/wxr/types.js';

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
});
