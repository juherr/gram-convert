import { describe, expect, it } from 'vitest';

import { attachedMedia, featuredImage, indexAttachments } from '../../../packages/wordpress/src/wxr/media.js';
import type { WxrDocument, WxrItem } from '../../../packages/wordpress/src/wxr/types.js';

const item = (over: Partial<WxrItem>): WxrItem => ({
  id: 0,
  type: 'post',
  status: 'publish',
  title: '',
  slug: '',
  link: '',
  creatorLogin: '',
  postDate: '',
  postDateGmt: '',
  modifiedDate: '',
  modifiedDateGmt: '',
  parentId: 0,
  menuOrder: 0,
  postPassword: '',
  contentHtml: '',
  excerptHtml: '',
  categories: [],
  tags: [],
  otherTerms: {},
  meta: {},
  attachmentUrl: null,
  comments: [],
  ...over,
});

const post = item({ id: 10, meta: { _thumbnail_id: ['21'] } });
const doc: WxrDocument = {
  site: { title: '', link: '', language: '', wxrVersion: '1.2', baseSiteUrl: '', generator: null },
  authors: [],
  categories: [],
  tags: [],
  items: [
    post,
    item({
      id: 21,
      type: 'attachment',
      parentId: 10,
      attachmentUrl: 'https://example.test/a.jpg',
      meta: { _wp_attached_file: ['2018/08/a.jpg'] },
    }),
    item({ id: 20, type: 'attachment', parentId: 10, attachmentUrl: 'https://example.test/b.jpg' }),
    item({ id: 30, type: 'attachment', parentId: 99, attachmentUrl: 'https://example.test/c.jpg' }),
  ],
};

describe('media references', () => {
  const atts = indexAttachments(doc);

  it('resolves the featured image from _thumbnail_id', () => {
    expect(featuredImage(post, atts)).toEqual({
      attachmentId: 21,
      url: 'https://example.test/a.jpg',
      uploadPath: '2018/08/a.jpg',
      title: '',
    });
  });

  it('returns null when the thumbnail id does not resolve', () => {
    expect(featuredImage(item({ meta: { _thumbnail_id: ['404'] } }), atts)).toBeNull();
    expect(featuredImage(item({}), atts)).toBeNull();
  });

  it('lists attachments whose parent is the post, ordered by id', () => {
    expect(attachedMedia(post, atts).map((m) => m.attachmentId)).toEqual([20, 21]);
  });
});
