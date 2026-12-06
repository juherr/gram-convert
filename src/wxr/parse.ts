import { XMLParser } from 'fast-xml-parser';

import { decodeHtmlEntities } from './entities.js';
import type {
  WxrAuthor,
  WxrCategory,
  WxrComment,
  WxrDocument,
  WxrItem,
  WxrTag,
  WxrTermRef,
} from './types.js';

export class UnsafeXmlError extends Error {
  override name = 'UnsafeXmlError';
}

/**
 * WXR never needs a DTD. Refusing any DOCTYPE/ENTITY declaration before the
 * parser sees the document rules out XXE and entity-expansion ("billion
 * laughs") attacks regardless of the parser's own entity handling.
 */
function assertNoDtd(xml: string): void {
  if (/<!DOCTYPE/i.test(xml) || /<!ENTITY/i.test(xml)) {
    throw new UnsafeXmlError('WXR input must not declare a DOCTYPE or ENTITY');
  }
}

const ARRAY_PATHS = new Set([
  'rss.channel.item',
  'rss.channel.wp:author',
  'rss.channel.wp:category',
  'rss.channel.wp:tag',
  'rss.channel.wp:term',
  'rss.channel.item.category',
  'rss.channel.item.wp:postmeta',
  'rss.channel.item.wp:comment',
  'rss.channel.item.wp:comment.wp:commentmeta',
]);

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  cdataPropName: '__cdata',
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  // Only the five predefined XML entities can occur once DTDs are refused.
  processEntities: true,
  htmlEntities: false,
  isArray: (_name, jpath) => ARRAY_PATHS.has(String(jpath)),
});

type Node = Record<string, unknown>;

/** Text of an element, joining split CDATA sections (WordPress splits `]]>`). */
function text(node: unknown): string {
  if (node === undefined || node === null) return '';
  if (typeof node === 'string') return node;
  if (typeof node === 'number' || typeof node === 'boolean') return String(node);
  const n = node as Node;
  if (n['__cdata'] !== undefined) {
    const parts: unknown[] = Array.isArray(n['__cdata']) ? n['__cdata'] : [n['__cdata']];
    return parts.map((p) => text(p)).join('');
  }
  if (n['#text'] !== undefined) return text(n['#text']);
  return '';
}

const int = (node: unknown): number => Number.parseInt(text(node) || '0', 10);
const arr = (node: unknown): Node[] => (Array.isArray(node) ? (node as Node[]) : []);
/** WordPress stores term names HTML-escaped inside CDATA (`Soups &amp; stews`). */
const termName = (node: unknown): string => decodeHtmlEntities(text(node));

export function parseWxr(xml: string): WxrDocument {
  assertNoDtd(xml);
  const root = parser.parse(xml) as Node;
  const channel = (root['rss'] as Node | undefined)?.['channel'] as Node | undefined;
  if (!channel || channel['wp:wxr_version'] === undefined) {
    throw new Error('Input is not a WXR export (missing rss/channel/wp:wxr_version)');
  }
  const generator = /generator="([^"]+)"/.exec(xml)?.[1] ?? null;

  return {
    site: {
      title: text(channel['title']),
      link: text(channel['link']),
      language: text(channel['language']),
      wxrVersion: text(channel['wp:wxr_version']),
      baseSiteUrl: text(channel['wp:base_site_url']),
      generator,
    },
    authors: arr(channel['wp:author']).map(
      (a): WxrAuthor => ({
        id: int(a['wp:author_id']),
        login: text(a['wp:author_login']),
        email: text(a['wp:author_email']),
        displayName: text(a['wp:author_display_name']),
        firstName: text(a['wp:author_first_name']),
        lastName: text(a['wp:author_last_name']),
      }),
    ),
    categories: arr(channel['wp:category']).map(
      (c): WxrCategory => ({
        id: int(c['wp:term_id']),
        slug: text(c['wp:category_nicename']),
        name: termName(c['wp:cat_name']),
        parentSlug: text(c['wp:category_parent']) || null,
      }),
    ),
    tags: arr(channel['wp:tag']).map(
      (t): WxrTag => ({
        id: int(t['wp:term_id']),
        slug: text(t['wp:tag_slug']),
        name: termName(t['wp:tag_name']),
      }),
    ),
    items: arr(channel['item']).map(toItem),
  };
}

/** `wp:postmeta` / `wp:commentmeta` entries; a key may repeat in WordPress. */
function metaOf(nodes: unknown): Record<string, string[]> {
  const meta: Record<string, string[]> = {};
  for (const m of arr(nodes)) {
    (meta[text(m['wp:meta_key'])] ??= []).push(text(m['wp:meta_value']));
  }
  return meta;
}

function toItem(i: Node): WxrItem {
  const categories: WxrTermRef[] = [];
  const tags: WxrTermRef[] = [];
  const otherTerms: Record<string, WxrTermRef[]> = {};
  for (const c of arr(i['category'])) {
    const ref = { slug: String(c['@_nicename'] ?? ''), name: termName(c) };
    const domain = String(c['@_domain'] ?? '');
    if (domain === 'category') categories.push(ref);
    else if (domain === 'post_tag') tags.push(ref);
    else (otherTerms[domain] ??= []).push(ref);
  }

  const meta = metaOf(i['wp:postmeta']);

  return {
    id: int(i['wp:post_id']),
    type: text(i['wp:post_type']),
    status: text(i['wp:status']),
    title: decodeHtmlEntities(text(i['title'])),
    slug: text(i['wp:post_name']),
    link: text(i['link']),
    creatorLogin: text(i['dc:creator']),
    postDate: text(i['wp:post_date']),
    postDateGmt: text(i['wp:post_date_gmt']),
    modifiedDate: text(i['wp:post_modified']),
    modifiedDateGmt: text(i['wp:post_modified_gmt']),
    parentId: int(i['wp:post_parent']),
    menuOrder: int(i['wp:menu_order']),
    postPassword: text(i['wp:post_password']),
    contentHtml: text(i['content:encoded']),
    excerptHtml: text(i['excerpt:encoded']),
    categories,
    tags,
    otherTerms,
    meta,
    attachmentUrl: text(i['wp:attachment_url']) || null,
    comments: arr(i['wp:comment']).map(
      (c): WxrComment => ({
        id: int(c['wp:comment_id']),
        parentId: int(c['wp:comment_parent']),
        authorName: text(c['wp:comment_author']),
        authorEmail: text(c['wp:comment_author_email']),
        authorUrl: text(c['wp:comment_author_url']),
        authorIp: text(c['wp:comment_author_IP']),
        date: text(c['wp:comment_date']),
        dateGmt: text(c['wp:comment_date_gmt']),
        contentHtml: text(c['wp:comment_content']),
        approved: text(c['wp:comment_approved']) === '1',
        type: text(c['wp:comment_type']) || 'comment',
        meta: metaOf(c['wp:commentmeta']),
      }),
    ),
  };
}
