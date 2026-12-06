import { createHmac } from 'node:crypto';

import type { WxrCategory, WxrDocument, WxrItem, WxrSite, WxrTag, WxrTermRef } from './types.js';

/**
 * Post meta keys a publishable output may carry, matched exactly (no
 * prefixes): featured image, attachment file and alt text, old slugs for
 * redirects, and the SEO title and description of Yoast and Rank Math.
 */
export const DEFAULT_META_ALLOW_LIST: readonly string[] = Object.freeze([
  '_thumbnail_id',
  '_wp_attached_file',
  '_wp_attachment_image_alt',
  '_wp_old_slug',
  '_yoast_wpseo_title',
  '_yoast_wpseo_metadesc',
  'rank_math_title',
  'rank_math_description',
]);

export interface PrivacyOptions {
  /**
   * Secret supplied by the caller. When set, commenter pseudonyms become
   * `commenter-<8 hex>`, an HMAC-SHA256 of the normalised name keyed by the
   * salt, stable across exports. When absent, commenters are numbered by
   * first appearance (`commenter-<n>`).
   */
  salt?: string;
  /** Replaces `DEFAULT_META_ALLOW_LIST`; spread the default to extend it. */
  metaAllowList?: readonly string[];
}

/** Publishable view of a WXR export: what may leave the process. */
export interface PublishableDocument {
  site: WxrSite;
  authors: PublishableAuthor[];
  categories: WxrCategory[];
  tags: WxrTag[];
  items: PublishableItem[];
}

/** An author, without login or e-mail; the display name is the public byline. */
export interface PublishableAuthor {
  id: number;
  displayName: string;
}

/** A comment without its body nor any commenter identity. */
export interface PublishableComment {
  id: number;
  pseudonym: string;
  dateGmt: string;
  /** Id of the parent comment, 0 for a top-level comment. */
  parentId: number;
  approved: boolean;
}

export interface PublishableItem {
  id: number;
  type: string;
  status: string;
  title: string;
  slug: string;
  link: string;
  /** Display name of the item's author; null when the export lists no such author. */
  creatorDisplayName: string | null;
  postDate: string;
  postDateGmt: string;
  modifiedDate: string;
  modifiedDateGmt: string;
  parentId: number;
  menuOrder: number;
  /** Whether the post has a password; the password itself never leaves the raw view. */
  passwordProtected: boolean;
  contentHtml: string;
  excerptHtml: string;
  categories: WxrTermRef[];
  tags: WxrTermRef[];
  otherTerms: Record<string, WxrTermRef[]>;
  /** Allow-listed post meta only. */
  meta: Record<string, string[]>;
  /** Meta keys removed by the allow-list, unique, in order of first appearance. */
  droppedMetaKeys: string[];
  attachmentUrl: string | null;
  comments: PublishableComment[];
  /**
   * E-mail addresses replaced by `REDACTED_EMAIL` in the item's text fields (title, content,
   * excerpt, allow-listed meta values, term names), counted per occurrence, `mailto:` targets
   * included. The addresses themselves never leave the raw view.
   */
  redactedEmails: number;
}

/** What an e-mail address of a publishable text becomes. */
export const REDACTED_EMAIL = '[e-mail redacted]';

/** An address as the leak checks see it; the last label is captured to tell media names apart. */
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.([a-z]{2,})\b/gi;
/** Retina and size suffixes (`photo@2x.jpg`) look like addresses and are not. */
const MEDIA_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'svg', 'bmp', 'tif', 'tiff', 'heic']);
/** A `mailto:` href attribute, quoted or not, with the whitespace before it. */
const MAILTO_HREF = /\s+href\s*=\s*(?:"\s*mailto:[^"]*"|'\s*mailto:[^']*'|mailto:[^\s>]*)/gi;

/**
 * Replaces every e-mail address of a text (plain or HTML) by `REDACTED_EMAIL`, and removes
 * `mailto:` href attributes, leaving the link text in place. `count` is the number of addresses
 * removed, those of the removed hrefs included.
 */
export function redactEmails(text: string): { text: string; count: number } {
  let count = 0;
  const withoutMailto = text.replace(MAILTO_HREF, (href) => {
    count += redactAddresses(href).count;
    return '';
  });
  const redacted = redactAddresses(withoutMailto);
  return { text: redacted.text, count: count + redacted.count };
}

function redactAddresses(text: string): { text: string; count: number } {
  let count = 0;
  const redacted = text.replace(EMAIL, (match, label: string) => {
    if (MEDIA_EXTENSIONS.has(label.toLowerCase())) return match;
    count += 1;
    return REDACTED_EMAIL;
  });
  return { text: redacted, count };
}

/** Identity key of a commenter: trimmed, NFC-normalised, lowercased name. */
export function normaliseCommenterName(name: string): string {
  return name.trim().normalize('NFC').toLowerCase();
}

/**
 * Builds the publishable view of a raw export. Every field is copied
 * explicitly, so a private field added to the raw types never reaches the
 * view by accident.
 */
export function toPublishable(doc: WxrDocument, options: PrivacyOptions = {}): PublishableDocument {
  if (options.salt === '') {
    throw new Error('Privacy salt must not be empty: a known key makes pseudonyms reversible');
  }
  const allowList = new Set(options.metaAllowList ?? DEFAULT_META_ALLOW_LIST);
  const pseudonymOf = pseudonymiser(options.salt);
  const displayNames = new Map(doc.authors.map((a) => [a.login, a.displayName]));

  return {
    site: {
      title: doc.site.title,
      link: doc.site.link,
      language: doc.site.language,
      wxrVersion: doc.site.wxrVersion,
      baseSiteUrl: doc.site.baseSiteUrl,
      generator: doc.site.generator,
    },
    authors: doc.authors.map((a) => ({ id: a.id, displayName: a.displayName })),
    categories: doc.categories.map((c) => ({ id: c.id, slug: c.slug, name: c.name, parentSlug: c.parentSlug })),
    tags: doc.tags.map((t) => ({ id: t.id, slug: t.slug, name: t.name })),
    items: doc.items.map((item) => toPublishableItem(item, allowList, pseudonymOf, displayNames)),
  };
}

function toPublishableItem(
  item: WxrItem,
  allowList: ReadonlySet<string>,
  pseudonymOf: (name: string) => string,
  displayNames: ReadonlyMap<string, string>,
): PublishableItem {
  let redactedEmails = 0;
  const redact = (text: string): string => {
    const result = redactEmails(text);
    redactedEmails += result.count;
    return result.text;
  };
  const termRef = (ref: WxrTermRef): WxrTermRef => ({ slug: ref.slug, name: redact(ref.name) });

  const meta: Record<string, string[]> = {};
  const droppedMetaKeys: string[] = [];
  for (const [key, values] of Object.entries(item.meta)) {
    if (allowList.has(key)) meta[key] = values.map(redact);
    else droppedMetaKeys.push(key);
  }
  const otherTerms: Record<string, WxrTermRef[]> = {};
  for (const [domain, refs] of Object.entries(item.otherTerms)) otherTerms[domain] = refs.map(termRef);

  return {
    id: item.id,
    type: item.type,
    status: item.status,
    title: redact(item.title),
    slug: item.slug,
    link: item.link,
    creatorDisplayName: displayNames.get(item.creatorLogin) ?? null,
    postDate: item.postDate,
    postDateGmt: item.postDateGmt,
    modifiedDate: item.modifiedDate,
    modifiedDateGmt: item.modifiedDateGmt,
    parentId: item.parentId,
    menuOrder: item.menuOrder,
    passwordProtected: item.postPassword !== '',
    contentHtml: redact(item.contentHtml),
    excerptHtml: redact(item.excerptHtml),
    categories: item.categories.map(termRef),
    tags: item.tags.map(termRef),
    otherTerms,
    meta,
    droppedMetaKeys,
    attachmentUrl: item.attachmentUrl,
    comments: item.comments.map((c) => ({
      id: c.id,
      pseudonym: pseudonymOf(c.authorName),
      dateGmt: c.dateGmt,
      parentId: c.parentId,
      approved: c.approved,
    })),
    redactedEmails,
  };
}

/**
 * Without a salt, numbers commenters by first appearance in the order
 * `toPublishable` visits them (items, then comments, in export order): the
 * same export always yields the same pseudonyms. With a salt, derives them
 * from an HMAC so they stay stable across exports.
 */
function pseudonymiser(salt: string | undefined): (name: string) => string {
  if (salt !== undefined) {
    return (name) =>
      `commenter-${createHmac('sha256', salt).update(normaliseCommenterName(name)).digest('hex').slice(0, 8)}`;
  }
  const numbers = new Map<string, number>();
  return (name) => {
    const key = normaliseCommenterName(name);
    let n = numbers.get(key);
    if (n === undefined) {
      n = numbers.size + 1;
      numbers.set(key, n);
    }
    return `commenter-${n}`;
  };
}
