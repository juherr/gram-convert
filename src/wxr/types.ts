/**
 * Normalized, privacy-filtered view of a WordPress eXtended RSS (WXR) export.
 *
 * Fields that identify private persons (author and commenter e-mails, IP
 * addresses, commenter URLs, user agents) are intentionally absent: they are
 * dropped at parse time so that no later stage can leak them.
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
  displayName: string;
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
  dateGmt: string;
  contentHtml: string;
  approved: boolean;
  type: string;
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
