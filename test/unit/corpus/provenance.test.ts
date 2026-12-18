import { describe, expect, it } from 'vitest';

import { provenanceOf } from '../../../packages/wordpress/src/corpus/provenance.js';
import type { PostMeta } from '../../../packages/wordpress/src/post-meta.js';
import type { PublishableItem } from '../../../packages/wordpress/src/wxr/privacy.js';

const item = (over: Partial<PublishableItem> = {}): PublishableItem => ({
  id: 7342,
  type: 'post',
  status: 'publish',
  title: 'Galettes de fenugrec à la cendre',
  slug: 'galettes-fenugrec-cendre',
  link: 'https://example.test/2016/11/galettes-fenugrec-cendre/',
  creatorDisplayName: null,
  postDate: '2016-11-05 00:20:44',
  postDateGmt: '2016-11-04 23:20:44',
  modifiedDate: '2019-07-14 01:02:03',
  modifiedDateGmt: '2019-07-13 23:02:03',
  parentId: 0,
  menuOrder: 0,
  passwordProtected: false,
  contentHtml: '',
  excerptHtml: '',
  categories: [
    { slug: 'uncategorized', name: 'Sans rubrique' },
    { slug: 'galettes-anciennes', name: 'Galettes anciennes' },
  ],
  tags: [{ slug: 'fenugrec', name: 'Fenugrec' }],
  otherTerms: {},
  meta: { _thumbnail_id: ['7350'] },
  droppedMetaKeys: ['_edit_lock', '_oembed_4c1d'],
  attachmentUrl: null,
  comments: [],
  redactedEmails: 0,
  ...over,
});

const metaOf = (i: PublishableItem, featured: PostMeta['featuredImage']): PostMeta => ({
  id: i.id,
  title: i.title,
  slug: i.slug,
  link: i.link,
  postDate: i.postDate,
  postDateGmt: i.postDateGmt,
  modifiedDate: i.modifiedDate,
  modifiedDateGmt: i.modifiedDateGmt,
  categories: i.categories,
  tags: i.tags,
  featuredImage: featured,
});

describe('provenanceOf', () => {
  it('records the WordPress identity, dates with time (GMT), term slugs and dropped meta keys', () => {
    const i = item();
    const featured = { url: 'https://example.test/wp-content/uploads/2016/11/galette-31.jpg', alt: null, attachmentId: 7350 };
    expect(provenanceOf(i, metaOf(i, featured), 'recipe')).toStrictEqual({
      wpId: 7342,
      kind: 'recipe',
      url: 'https://example.test/2016/11/galettes-fenugrec-cendre/',
      permalinkPath: '/2016/11/galettes-fenugrec-cendre/',
      postDateGmt: '2016-11-04T23:20:44Z',
      modifiedDateGmt: '2019-07-13T23:02:03Z',
      categories: ['uncategorized', 'galettes-anciennes'],
      tags: ['fenugrec'],
      featuredAttachmentId: 7350,
      droppedMetaKeys: ['_edit_lock', '_oembed_4c1d'],
    });
  });

  it('has no featured attachment id without a featured image', () => {
    const i = item({ meta: {} });
    expect(provenanceOf(i, metaOf(i, null), 'page').featuredAttachmentId).toBeNull();
  });

  it('copies the dropped keys and terms rather than sharing them', () => {
    const i = item();
    const p = provenanceOf(i, metaOf(i, null), 'article');
    p.droppedMetaKeys.push('x');
    p.categories.push('y');
    expect(i.droppedMetaKeys).toEqual(['_edit_lock', '_oembed_4c1d']);
    expect(i.categories).toHaveLength(2);
  });

  it('leaves the permalink path empty when the link is not a URL', () => {
    const i = item({ link: 'pas une adresse' });
    expect(provenanceOf(i, metaOf(i, null), 'article')).toMatchObject({ url: 'pas une adresse', permalinkPath: '' });
  });

  it('leaves a date the export does not hold empty, never invented', () => {
    const i = item({ modifiedDateGmt: '0000-00-00 00:00:00', postDateGmt: '' });
    expect(provenanceOf(i, metaOf(i, null), 'article')).toMatchObject({ postDateGmt: '', modifiedDateGmt: '' });
  });
});
