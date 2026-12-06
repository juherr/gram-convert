import { describe, expect, it } from 'vitest';

import { postMetaOf } from '../../../src/gram/post-meta.js';
import type { PublishableDocument, PublishableItem } from '../../../src/wxr/privacy.js';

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
