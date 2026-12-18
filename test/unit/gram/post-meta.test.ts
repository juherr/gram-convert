import { describe, expect, it } from 'vitest';

import { postMetaOf, sourceMetadataOf } from '../../../packages/wordpress/src/post-meta.js';
import type { PostMeta } from '../../../packages/wordpress/src/post-meta.js';
import type { PublishableDocument, PublishableItem } from '../../../packages/wordpress/src/wxr/privacy.js';

const item = (over: Partial<PublishableItem>): PublishableItem => ({
  id: 0,
  type: 'post',
  status: 'publish',
  title: '',
  slug: '',
  link: '',
  creatorDisplayName: null,
  postDate: '',
  postDateGmt: '',
  modifiedDate: '',
  modifiedDateGmt: '',
  parentId: 0,
  menuOrder: 0,
  passwordProtected: false,
  contentHtml: '',
  excerptHtml: '',
  categories: [],
  tags: [],
  otherTerms: {},
  meta: {},
  droppedMetaKeys: [],
  attachmentUrl: null,
  comments: [],
  redactedEmails: 0,
  ...over,
});

const post = item({
  id: 5813,
  title: 'Tartinade de panais au sumac fumé',
  slug: 'tartinade-panais-sumac-fume',
  link: 'https://example.test/tartinade-panais-sumac-fume/',
  postDate: '2018-04-29 23:41:07',
  postDateGmt: '2018-04-29 21:41:07',
  modifiedDate: '2022-10-01 00:12:55',
  modifiedDateGmt: '2022-09-30 22:12:55',
  categories: [{ slug: 'tartinades-froides', name: 'Tartinades froides' }],
  tags: [{ slug: 'sumac', name: 'Sumac' }],
  meta: { _thumbnail_id: ['5820'] },
});

const attachment = (meta: Record<string, string[]>, attachmentUrl: string | null = 'https://example.test/wp-content/uploads/2018/04/panais-sumac-77.jpg') =>
  item({ id: 5820, type: 'attachment', status: 'inherit', attachmentUrl, meta });

const doc = (...items: PublishableItem[]): PublishableDocument => ({
  site: { title: '', link: 'https://example.test', language: 'fr-FR', wxrVersion: '1.2', baseSiteUrl: 'https://example.test', generator: null },
  authors: [],
  categories: [],
  tags: [],
  items,
});

describe('postMetaOf', () => {
  it('copies the public fields of the item, local and GMT dates included', () => {
    const meta = postMetaOf(post, doc(post, attachment({})));
    expect(meta).toEqual({
      id: 5813,
      title: 'Tartinade de panais au sumac fumé',
      slug: 'tartinade-panais-sumac-fume',
      link: 'https://example.test/tartinade-panais-sumac-fume/',
      postDate: '2018-04-29 23:41:07',
      postDateGmt: '2018-04-29 21:41:07',
      modifiedDate: '2022-10-01 00:12:55',
      modifiedDateGmt: '2022-09-30 22:12:55',
      categories: [{ slug: 'tartinades-froides', name: 'Tartinades froides' }],
      tags: [{ slug: 'sumac', name: 'Sumac' }],
      featuredImage: { url: 'https://example.test/wp-content/uploads/2018/04/panais-sumac-77.jpg', alt: null, attachmentId: 5820 },
    });
  });

  it('takes the alt text of the featured attachment', () => {
    const meta = postMetaOf(post, doc(post, attachment({ _wp_attachment_image_alt: ['Bocal de tartinade ocre sur ardoise'] })));
    expect(meta.featuredImage?.alt).toBe('Bocal de tartinade ocre sur ardoise');
  });

  it('keeps an empty alt text as an empty string: it marks a decorative image', () => {
    const meta = postMetaOf(post, doc(post, attachment({ _wp_attachment_image_alt: [''] })));
    expect(meta.featuredImage?.alt).toBe('');
  });

  it('leaves the alt text null when the attachment has no alt meta', () => {
    expect(postMetaOf(post, doc(post, attachment({}))).featuredImage?.alt).toBeNull();
  });

  it('has no featured image without _thumbnail_id', () => {
    const bare = item({ ...post, meta: {} });
    expect(postMetaOf(bare, doc(bare, attachment({}))).featuredImage).toBeNull();
  });

  it('has no featured image when _thumbnail_id names no attachment of the export', () => {
    const dangling = item({ ...post, meta: { _thumbnail_id: ['99031'] } });
    expect(postMetaOf(dangling, doc(dangling, attachment({}))).featuredImage).toBeNull();
  });

  it('has no featured image when _thumbnail_id is not a plain id', () => {
    const odd = item({ ...post, meta: { _thumbnail_id: ['5820x'] } });
    expect(postMetaOf(odd, doc(odd, attachment({}))).featuredImage).toBeNull();
  });

  it('has no featured image when the attachment has no URL', () => {
    expect(postMetaOf(post, doc(post, attachment({}, null))).featuredImage).toBeNull();
  });

  it('only resolves _thumbnail_id to an attachment, never to another post', () => {
    const other = item({ id: 5820, type: 'post', attachmentUrl: 'https://example.test/x.jpg' });
    expect(postMetaOf(post, doc(post, other)).featuredImage).toBeNull();
  });
});

describe('sourceMetadataOf', () => {
  const wp = (over: Partial<PostMeta> = {}): PostMeta => ({
    id: 41,
    title: 'Tarte au citron',
    slug: 'tarte-au-citron',
    link: 'https://example.test/tarte-au-citron/',
    postDate: '2025-03-10 10:00:00',
    postDateGmt: '2025-03-10 09:00:00',
    modifiedDate: '2025-03-12 11:30:00',
    modifiedDateGmt: '2025-03-12 10:30:00',
    categories: [
      { slug: 'uncategorized', name: 'Sans rubrique' },
      { slug: 'tartes', name: 'Tartes' },
    ],
    tags: [{ slug: 'citron', name: 'Citron' }],
    featuredImage: { url: 'https://example.test/a.jpg', alt: 'Une tarte', attachmentId: 42 },
    ...over,
  });

  it('reads the dates as days and UTC instants, and keeps no WordPress identifier', () => {
    expect(sourceMetadataOf(wp(), ['uncategorized'])).toEqual({
      title: 'Tarte au citron',
      slug: 'tarte-au-citron',
      sourceUrl: 'https://example.test/tarte-au-citron/',
      published: { day: '2025-03-10', instant: '2025-03-10T09:00:00Z' },
      updated: { day: '2025-03-12', instant: '2025-03-12T10:30:00Z' },
      category: 'Tartes',
      tags: ['Citron'],
      image: { url: 'https://example.test/a.jpg', alt: 'Une tarte' },
    });
  });

  it('keeps the day alone when the GMT date is zero', () => {
    const meta = sourceMetadataOf(wp({ postDateGmt: '0000-00-00 00:00:00' }), []);
    expect(meta.published).toEqual({ day: '2025-03-10' });
  });

  it('leaves out a date the export does not hold, and every empty value', () => {
    const meta = sourceMetadataOf(
      wp({
        title: '',
        slug: '',
        link: '',
        postDate: '0000-00-00 00:00:00',
        postDateGmt: '0000-00-00 00:00:00',
        modifiedDate: '',
        modifiedDateGmt: '',
        categories: [],
        tags: [],
        featuredImage: null,
      }),
      [],
    );
    expect(meta).toEqual({});
  });

  it('skips the ignored categories and keeps a null alt text as none', () => {
    const meta = sourceMetadataOf(wp({ featuredImage: { url: 'https://example.test/b.jpg', alt: null, attachmentId: 7 } }), [
      'uncategorized',
      'tartes',
    ]);
    expect(meta.category).toBeUndefined();
    expect(meta.image).toEqual({ url: 'https://example.test/b.jpg', alt: null });
  });
});
