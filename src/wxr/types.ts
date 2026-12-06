/**
 * Raw, unfiltered view of a WordPress eXtended RSS (WXR) export, as parsed.
 *
 * It keeps the private fields the export carries (author logins and e-mails,
 * commenter e-mails, URLs and IP addresses, comment bodies and meta, every
 * postmeta key): it exists in memory only. Anything that leaves the process
 * goes through `toPublishable` (`privacy.ts`), never through this type.
 * Not every WXR element is parsed (GUIDs, comment and ping status are not
 * read). Post passwords are read, and never leave this raw view.
 */
export interface WxrDocument {
  site: WxrSite;
  authors: WxrAuthor[];
  categories: WxrCategory[];
  tags: WxrTag[];
  items: WxrItem[];
}

export interface WxrSite {
  title: string;
  link: string;
  language: string;
  wxrVersion: string;
  baseSiteUrl: string;
  generator: string | null;
}

export interface WxrAuthor {
  id: number;
  login: string;
  email: string;
  displayName: string;
  firstName: string;
  lastName: string;
}

export interface WxrCategory {
  id: number;
  slug: string;
  name: string;
  parentSlug: string | null;
}

export interface WxrTag {
  id: number;
  slug: string;
  name: string;
}

export interface WxrTermRef {
  slug: string;
  name: string;
}

export interface WxrComment {
  id: number;
  parentId: number;
  authorName: string;
  authorEmail: string;
  /** Empty when the commenter left none. */
  authorUrl: string;
  /** IPv4 or IPv6 address, as WordPress recorded it. */
  authorIp: string;
  /** Site-local time. */
  date: string;
  dateGmt: string;
  contentHtml: string;
  approved: boolean;
  type: string;
  /** Comment meta (spam-filter results...); a key may repeat. */
  meta: Record<string, string[]>;
}

export interface WxrItem {
  id: number;
  /** `post`, `page`, `attachment`, `nav_menu_item`, custom post types... */
  type: string;
  /** `publish`, `draft`, `private`, `inherit`, `pending`, `future`, `trash`. */
  status: string;
  title: string;
  /** Empty for drafts that were never given a slug. */
  slug: string;
  link: string;
  creatorLogin: string;
  /** Site-local time, as WordPress stores it (`YYYY-MM-DD HH:MM:SS`). */
  postDate: string;
  postDateGmt: string;
  modifiedDate: string;
  modifiedDateGmt: string;
  parentId: number;
  menuOrder: number;
  /** `wp:post_password`; empty when the post is not password-protected. Private. */
  postPassword: string;
  contentHtml: string;
  excerptHtml: string;
  categories: WxrTermRef[];
  tags: WxrTermRef[];
  /** Other taxonomies, keyed by domain. */
  otherTerms: Record<string, WxrTermRef[]>;
  /** Post meta; a key may repeat in WordPress, hence arrays. */
  meta: Record<string, string[]>;
  attachmentUrl: string | null;
  comments: WxrComment[];
}
