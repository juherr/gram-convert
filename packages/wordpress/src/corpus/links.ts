/**
 * Internal links: a body link to a post or page of the source blog becomes the corpus path of
 * that item, written relative to the linking document, so the corpus stays portable and
 * independent of any site routing. Pure: the index is built once from every corpus item (the
 * entries `url-map.json` is written from) before any document is rendered, so no answer depends
 * on the order of the items.
 *
 * The blog's hosts are only those the source data establishes: the channel link, the base site
 * URL and every item's own `<link>`. A `www.` alias resolves only when one of those names it;
 * otherwise a link to `www.<blog host>` is still reported, never resolved. The scheme is
 * ignored, the host compared case-insensitively, the path on its decoded form (NFC) with or
 * without a trailing slash (an encoded `%`, `/`, `?` or `#` stays apart from the character
 * itself); no case folding is applied to the path. A relative link (`/x/`, `../x/`, `x/`) is
 * read against the linking post's own link, or the channel link, then resolved like an absolute
 * one. A link matching several corpus items is ambiguous: none is picked, and it is reported.
 */
import { posix } from 'node:path';

import type { LinkResolver } from '@wordpress-to-gram/import-text';
import { relativeReference } from '@wordpress-to-gram/import-text';
import { uploadsPrefix } from '../media/plan.js';
import type { ReportDiagnostic } from './report.js';

/** A corpus item as `url-map.json` records it: its historical URL and its main document. */
export interface LinkTarget {
  url: string;
  /** Corpus-root-relative path of the item's main document (`.gram` or `.md`). */
  path: string;
}

export interface LinkIndexInput {
  /** The channel link of the export: the site's own URL. */
  channelLink: string;
  /**
   * The base site URL, which locates `wp-content/uploads/`; the channel link stands for it when
   * it is empty or invalid.
   */
  baseSiteUrl: string;
  /** The own `<link>` of every item of the export, whatever its type or status. */
  itemUrls: readonly string[];
  /** Every corpus item, as the url map records it. */
  targets: readonly LinkTarget[];
  /** The own `<link>` of each post or page left out of the corpus. */
  excludedUrls: readonly string[];
}

export type UnresolvedReason = 'excluded' | 'unknown';

export type LinkResolution =
  /**
   * Not a link to the blog (another site, another scheme, a bare fragment): left as it is,
   * never reported.
   */
  | { kind: 'external' }
  /** An upload of the blog: left to the media pipeline, never reported. */
  | { kind: 'media' }
  /** A corpus item: `path` is corpus-root-relative, `fragment` empty or starting with `#`. */
  | { kind: 'resolved'; path: string; fragment: string }
  /**
   * A URL of the blog with no corpus item: kept and reported (a relative link as its absolute
   * URL, or as unknown when the export gives no URL to resolve it against).
   */
  | { kind: 'unresolved'; reason: UnresolvedReason }
  /**
   * A URL of the blog matching several corpus items whose own links share its key: none is
   * picked; written and reported like an unresolved link.
   */
  | { kind: 'ambiguous' };

export interface LinkIndex {
  /**
   * `href` as an absolute URL: an http(s) URL as written, a relative reference (`/x/`, `../x/`,
   * `x/`, `//host/x`) resolved against `documentUrl` (the linking post's own link) or, when that
   * is not a URL, the site's; null for anything else, or with no URL to resolve against.
   */
  absolute(href: string, documentUrl?: string): string | null;
  /** What `href`, a link of the post whose own link is `documentUrl`, points to. */
  resolve(href: string, documentUrl?: string): LinkResolution;
}

export const UNRESOLVED_INTERNAL_LINK = 'unresolved-internal-link';
export const AMBIGUOUS_INTERNAL_LINK = 'ambiguous-internal-link';
export const LINK_FRAGMENT_DROPPED = 'link-fragment-dropped';

const parse = (raw: string): URL | null => {
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
};

export function linkIndex(input: LinkIndexInput): LinkIndex {
  // `URL` already lowercases the host.
  const hosts = new Set<string>();
  for (const raw of [input.channelLink, input.baseSiteUrl, ...input.itemUrls, ...input.targets.map((t) => t.url), ...input.excludedUrls]) {
    const url = parse(raw);
    if (url !== null) hosts.add(url.host);
  }
  /** `www.<host>` stands for `<host>` when the source data establishes both. */
  const canonicalHost = (host: string): string => (host.startsWith('www.') && hosts.has(host.slice(4)) ? host.slice(4) : host);

  /**
   * Canonical host, path without trailing slash, then the query string as written; null when a
   * path segment is not valid percent-encoding. Each segment is decoded and NFC-normalised, then
   * `%`, `/`, `?` and `#` are encoded again, so an encoded one never matches the character
   * itself: segment boundaries and the split between path and query survive.
   */
  const keyOf = (url: URL | null): string | null => {
    if (url === null) return null;
    try {
      const path = url.pathname
        .split('/')
        .map((segment) => decodeURIComponent(segment).normalize('NFC').replace(/[%/?#]/g, percent))
        .join('/')
        .replace(/\/+$/, '');
      return `${canonicalHost(url.host)}${path}${url.search}`;
    } catch {
      return null;
    }
  };
  // The uploads sit below the base site URL, or below the channel link when the export gives no
  // valid base; with neither, no link is taken for an upload (each is reported as unknown).
  const site = parse(input.baseSiteUrl) ?? parse(input.channelLink);
  const uploads = site === null ? null : uploadsPrefix(site.href);

  // Every distinct path of each key: a key with more than one is ambiguous, whatever the order.
  const targets = new Map<string, Set<string>>();
  for (const { url, path } of input.targets) {
    const key = keyOf(parse(url));
    if (key === null) continue;
    const paths = targets.get(key) ?? new Set<string>();
    targets.set(key, paths.add(path));
  }
  const excluded = new Set<string>();
  for (const raw of input.excludedUrls) {
    const key = keyOf(parse(raw));
    if (key !== null) excluded.add(key);
  }

  // A relative link is read against the linking post's own URL, or the site's when it has none.
  const siteUrl = parse(input.channelLink) ?? site;
  const absolute = (href: string, documentUrl?: string): string | null => {
    const relative = relativeReference(href);
    if (relative === null) return parse(href) === null ? null : href.trim();
    const base = (documentUrl === undefined ? null : parse(documentUrl)) ?? siteUrl;
    if (base === null) return null;
    try {
      // The scheme comes from the base, unless the reference carries one the URL parser reads.
      return parse(new URL(relative, base).href)?.href ?? null;
    } catch {
      return null;
    }
  };

  return {
    absolute,
    resolve(href, documentUrl) {
      const target = absolute(href, documentUrl);
      const url = target === null ? null : parse(target);
      if (url === null) return relativeReference(href) === null ? { kind: 'external' } : { kind: 'unresolved', reason: 'unknown' };
      // `www.<blog host>` when the source data never names it: surely the blog, but not a host
      // a target may be resolved on.
      const unnamedAlias = !hosts.has(url.host) && url.host.startsWith('www.') && hosts.has(url.host.slice(4));
      if (!hosts.has(url.host) && !unnamedAlias) return { kind: 'external' };
      if (uploads !== null && url.pathname.startsWith(uploads)) return { kind: 'media' };
      const key = keyOf(url);
      if (key === null || unnamedAlias) return { kind: 'unresolved', reason: 'unknown' };
      // The query string is part of the key: a link resolves only when it equals a corpus item's
      // own link, query included (a plain permalink, `?p=<id>`). Any other query is reported,
      // as excluded when it is the own link of an item left out (often `?p=<id>` for a draft).
      const paths = targets.get(key);
      if (paths !== undefined && paths.size > 1) return { kind: 'ambiguous' };
      if (paths !== undefined) return { kind: 'resolved', path: [...paths][0]!, fragment: url.hash };
      return { kind: 'unresolved', reason: excluded.has(key) ? 'excluded' : 'unknown' };
    },
  };
}

/**
 * The resolver of the links of one document: a resolved target written relative (posix) to the
 * document's directory, each segment percent-encoded so a Markdown link target holds it.
 *
 * The fragment is kept toward a Markdown document, whose renderer may give its headings the same
 * anchors, and dropped toward a Gram recipe, which has no anchors to point at (reported by
 * `linkDiagnostics`, never here: generation and every check call this resolver).
 *
 * Any other relative link is written as its absolute URL, parentheses percent-encoded so the
 * Markdown link target holds it: left relative, it would point inside the corpus.
 * `documentUrl` is the linking post's own link, which relative links are read against.
 */
export function linkResolverFor(index: LinkIndex, document: string, documentUrl?: string): LinkResolver {
  const dir = posix.dirname(document);
  return (href) => {
    const resolution = index.resolve(href, documentUrl);
    if (resolution.kind !== 'resolved') {
      if (relativeReference(href) === null) return null;
      return index.absolute(href, documentUrl)?.replace(/\(/g, '%28').replace(/\)/g, '%29') ?? null;
    }
    const relative = posix
      .relative(dir, resolution.path)
      .split('/')
      .map((segment) => (segment === '..' ? segment : encodeSegment(segment)))
      .join('/');
    return keepsFragment(resolution.path) ? `${relative}${encodeFragment(resolution.fragment)}` : relative;
  };
}

/** Whether a link to the corpus document `path` keeps its fragment: only toward Markdown. */
const keepsFragment = (path: string): boolean => path.endsWith('.md');

const percent = (c: string): string => `%${c.charCodeAt(0).toString(16).toUpperCase()}`;
/** A path segment percent-encoded, `!'()*` included, which `encodeURIComponent` leaves as is. */
const encodeSegment = (segment: string): string => encodeURIComponent(segment).replace(/[!'()*]/g, percent);
/**
 * A fragment (`#` then its text) percent-encoded outside the RFC 3986 fragment characters, and
 * always for `'`, `(` and `)`, so it cannot end a Markdown link target or start a title; a valid
 * `%XX` is kept, any other `%` encoded.
 */
const encodeFragment = (fragment: string): string =>
  fragment === ''
    ? ''
    : `#${fragment.slice(1).replace(/%(?![0-9A-Fa-f]{2})|[^A-Za-z0-9\-._~!$&*+,;=@:/?%]/gu, (c) => (c === '%' ? '%25' : /[\0-\x7f]/.test(c) ? percent(c) : encodeURIComponent(c)))}`;

/**
 * The link diagnostics of an item, one per distinct href in the order of `hrefs`, each href as
 * the published post shows it (never the title or slug of an excluded item):
 * `unresolved-internal-link`, whose `detail` is the reason, a space, then the href;
 * `ambiguous-internal-link` and `link-fragment-dropped` (a resolved link whose fragment the
 * corpus link loses, toward a Gram recipe), whose `detail` is the href.
 */
export function linkDiagnostics(
  wpId: number,
  hrefs: readonly string[],
  index: LinkIndex,
  documentUrl?: string,
): ReportDiagnostic[] {
  const seen = new Set<string>();
  const diagnostics: ReportDiagnostic[] = [];
  for (const raw of hrefs) {
    const href = raw.trim();
    if (seen.has(href)) continue;
    seen.add(href);
    const resolution = index.resolve(href, documentUrl);
    if (resolution.kind === 'unresolved') {
      diagnostics.push({ wpId, code: UNRESOLVED_INTERNAL_LINK, detail: `${resolution.reason} ${href}` });
    } else if (resolution.kind === 'ambiguous') {
      diagnostics.push({ wpId, code: AMBIGUOUS_INTERNAL_LINK, detail: href });
    } else if (resolution.kind === 'resolved' && resolution.fragment !== '' && !keepsFragment(resolution.path)) {
      diagnostics.push({ wpId, code: LINK_FRAGMENT_DROPPED, detail: href });
    }
  }
  return diagnostics;
}
