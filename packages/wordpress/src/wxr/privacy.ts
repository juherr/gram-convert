import { createHmac } from 'node:crypto';

import { parseFragment } from 'parse5';
import type { DefaultTreeAdapterTypes } from 'parse5';

import { BLOCKS, SKIP } from '@wordpress-to-gram/import-html';
import { ALT_TEXT_KEY, featuredAttachmentOf } from './featured-image.js';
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
   * included, and in the content, excerpt and meta values those written with entities
   * (`cook&#64;example.test`) or split across inline markup (`cook<span>@example.test</span>`).
   * Those of the alt text of the item's featured image are added, as the corpus writes that alt
   * text with the item: an attachment shared by several items counts on each of them.
   * The addresses themselves never leave the raw view.
   */
  redactedEmails: number;
}

/** What an e-mail address of a publishable text becomes. */
export const REDACTED_EMAIL = '[e-mail redacted]';

/**
 * A character reference, encoded once or more through `&amp;`. A numeric reference may lack its
 * `;`, as HTML decodes it anyway, but not run on into a longer number (`&#640`, `&#x40e`); a
 * named one needs its `;`. It never matches the plain character, so that an alternation with it
 * stays unambiguous.
 */
const reference = (code: number, name?: string): string => {
  const named = name ? `|${name};` : '';
  return `&(?:amp;)*(?:#0*${code}(?![0-9]);?|#x0*${code.toString(16)}(?![0-9a-f]);?${named})`;
};
const DOT = `(?:\\.|${reference(0x2e, 'period')})`;
/** A character of a local part: plain, or an encoded `.`, `+` or `-`. */
const LOCAL = `(?:[\\w.+-]|${reference(0x2e, 'period')}|${reference(0x2b, 'plus')}|${reference(0x2d)})`;
/** A character of a domain label: plain, or an encoded `-`. */
const LABEL = `(?:[\\w-]|${reference(0x2d)})`;
/**
 * An address as the leak checks see it; the last label is captured to tell media names apart.
 * Its `@` and dots, and the `+` and `-` of its local part or domain, may also be written as
 * character references (`&#64;`, `&commat;`, `&#x2e;`, `&period;`), encoded once or more through
 * `&amp;`: an export that double-encodes them reaches the outputs as `&#64;`, which a Markdown
 * renderer shows as `@`. Nothing is decoded; any other character written as a reference is not
 * recognised.
 */
const EMAIL = new RegExp(
  `${LOCAL}+(?:@|${reference(0x40, 'commat')})${LABEL}+(?:${DOT}${LABEL}+)*${DOT}([a-z]{2,})\\b`,
  'gi',
);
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

/**
 * `redactEmails` for an HTML field, extended to addresses that only appear once entities are
 * decoded (`cook&#64;example.test`, `&#109;ailto:`), as the generator's HTML parser will decode
 * them, and to addresses split across inline markup (`cook<span>@example.test</span>`), as
 * `htmlToLines` joins them into one text. After the raw pass, the HTML is parsed with source
 * locations. Its text nodes are read in runs, a run ending where `htmlToLines` ends a line (a
 * block, `br`); comments and skipped elements do not end one, the text of the latter being read
 * apart. An address found in the decoded text of a run has its source characters replaced: by
 * `REDACTED_EMAIL` in the node where it starts,
 * by nothing in the next ones, markup kept. An attribute whose decoded value holds an address is
 * rewritten from its decoded value, and a `mailto:` href is removed. Everything else is left
 * byte-identical, and entities are decoded once.
 */
export function redactHtmlEmails(html: string): { text: string; count: number } {
  const raw = redactEmails(html);
  let count = raw.count;
  const source = raw.text;
  const edits: Edit[] = [];
  const runs: TextPiece[][] = [];
  let run: TextPiece[] = [];
  const endRun = (): void => {
    if (run.length > 0) runs.push(run);
    run = [];
  };
  const visit = (node: DefaultTreeAdapterTypes.Node): void => {
    if (node.nodeName === '#text') {
      const text = node as DefaultTreeAdapterTypes.TextNode;
      const location = text.sourceCodeLocation;
      if (location) run.push({ value: text.value, start: location.startOffset, end: location.endOffset });
      else endRun();
      return;
    }
    if (node.nodeName === '#comment') return;
    if ('attrs' in node) {
      const locations = node.sourceCodeLocation?.attrs;
      for (const attr of node.attrs) {
        const location = locations?.[attr.name];
        if (!location) continue;
        if (attr.name === 'href' && /^\s*mailto:/i.test(attr.value)) {
          count += redactAddresses(attr.value).count;
          let start = location.startOffset;
          while (start > 0 && /\s/.test(source[start - 1] ?? '')) start -= 1;
          edits.push({ start, end: location.endOffset, text: '' });
          continue;
        }
        const redacted = redactAddresses(attr.value);
        if (redacted.count === 0) continue;
        count += redacted.count;
        edits.push({
          start: location.startOffset,
          end: location.endOffset,
          text: `${attr.name}="${escapeAttribute(redacted.text)}"`,
        });
      }
    }
    // A skipped element is dropped from the line around it, which goes on after it: its own
    // text is read as runs of its own, and the outer run resumes.
    const skipped = SKIP.has(node.nodeName);
    const outer = run;
    if (skipped) run = [];
    const splits = node.nodeName === 'br' || BLOCKS.has(node.nodeName);
    if (splits) endRun();
    if ('content' in node) visit(node.content);
    if ('childNodes' in node) node.childNodes.forEach(visit);
    if (splits || skipped) endRun();
    if (skipped) run = outer;
  };
  visit(parseFragment(source, { sourceCodeLocationInfo: true }));
  endRun();
  for (const pieces of runs) {
    const found = redactRun(pieces, source);
    count += found.count;
    edits.push(...found.edits);
  }
  if (edits.length === 0) return { text: source, count };
  let text = source;
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    text = text.slice(0, edit.start) + edit.text + text.slice(edit.end);
  }
  return { text, count };
}

interface Edit {
  start: number;
  end: number;
  text: string;
}

const escapeText = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/ /g, '&nbsp;');

const escapeAttribute = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/ /g, '&nbsp;');

/** A text node: its decoded value and its span in the source. */
interface TextPiece {
  value: string;
  start: number;
  end: number;
}

/** A replacement in a decoded value, at offsets of that value. */
interface Cut {
  start: number;
  end: number;
  text: string;
}

/** The spans of the addresses of a text, media names left out. */
function addressesIn(text: string): { start: number; end: number }[] {
  return [...text.matchAll(EMAIL)]
    .filter((m) => !MEDIA_EXTENSIONS.has((m[1] ?? '').toLowerCase()))
    .map((m) => ({ start: m.index, end: m.index + m[0].length }));
}

function applyCuts(value: string, cuts: readonly Cut[]): string {
  let text = '';
  let at = 0;
  for (const cut of cuts) {
    text += value.slice(at, cut.start) + cut.text;
    at = cut.end;
  }
  return text + value.slice(at);
}

function redactAddresses(text: string): { text: string; count: number } {
  const found = addressesIn(text);
  return { text: applyCuts(text, found.map((f) => ({ ...f, text: REDACTED_EMAIL }))), count: found.length };
}

/** Source edits that redact the addresses of a run's decoded text. */
function redactRun(run: readonly TextPiece[], source: string): { count: number; edits: Edit[] } {
  const found = addressesIn(run.map((p) => p.value).join(''));
  if (found.length === 0) return { count: 0, edits: [] };
  const edits: Edit[] = [];
  let from = 0;
  for (const piece of run) {
    const to = from + piece.value.length;
    const cuts: Cut[] = [];
    for (const f of found) {
      const start = Math.max(f.start, from);
      const end = Math.min(f.end, to);
      if (start < end) cuts.push({ start: start - from, end: end - from, text: f.start >= from ? REDACTED_EMAIL : '' });
    }
    if (cuts.length > 0) edits.push(...pieceEdits(piece, source, cuts));
    from = to;
  }
  return { count: found.length, edits };
}

/**
 * The edits of a text node's source that apply its cuts: each cut replaces the source characters
 * its decoded characters come from. When the source cannot be mapped character by character, the
 * whole node is rewritten from its decoded value instead, escaped.
 */
function pieceEdits(piece: TextPiece, source: string, cuts: readonly Cut[]): Edit[] {
  const spans = sourceSpans(source.slice(piece.start, piece.end), piece.value);
  if (spans) {
    const edits = cuts.map((c) => ({
      start: piece.start + (spans[c.start]?.start ?? 0),
      end: piece.start + (spans[c.end - 1]?.end ?? 0),
      text: c.text,
    }));
    if (edits.every((e, i) => e.start < e.end && (i === 0 || (edits[i - 1]?.end ?? 0) <= e.start))) return edits;
  }
  return [{ start: piece.start, end: piece.end, text: escapeText(applyCuts(piece.value, cuts)) }];
}

/** A character reference as the HTML tokenizer reads it, a CRLF pair, or one code point. */
const SOURCE_TOKEN = /&(?:#[xX][0-9a-fA-F]+;?|#\d+;?|[A-Za-z][A-Za-z0-9]*;?)|\r\n|[\s\S]/gu;
/**
 * What parse5 decodes a lone token of a text node to. `cache` belongs to one node, so it holds no
 * more references than that node's source.
 */
function decodeToken(token: string, cache: Map<string, string>): string {
  if (token === '\r\n' || token === '\r') return '\n';
  if (token[0] !== '&') return token;
  let decoded = cache.get(token);
  if (decoded === undefined) {
    const node = parseFragment(token).childNodes[0];
    decoded = node?.nodeName === '#text' ? (node as DefaultTreeAdapterTypes.TextNode).value : token;
    cache.set(token, decoded);
  }
  return decoded;
}

/**
 * For each UTF-16 unit of `decoded`, the span of `raw` it is decoded from; null when decoding
 * `raw` token by token does not give `decoded`.
 */
function sourceSpans(raw: string, decoded: string): { start: number; end: number }[] | null {
  const spans: { start: number; end: number }[] = [];
  const references = new Map<string, string>();
  let text = '';
  for (const m of raw.matchAll(SOURCE_TOKEN)) {
    const piece = decodeToken(m[0], references);
    text += piece;
    for (let i = 0; i < piece.length; i += 1) spans.push({ start: m.index, end: m.index + m[0].length });
  }
  return text === decoded ? spans : null;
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
    items: withFeaturedAltRedactions(doc.items.map((item) => toPublishableItem(item, allowList, pseudonymOf, displayNames))),
  };
}

/**
 * Adds to each item the redactions of its featured image's alt text, which the corpus writes in
 * the item's frontmatter: once per item using the attachment, so a shared attachment counts on
 * each. The attachment keeps them too, though it is never written.
 */
function withFeaturedAltRedactions(built: readonly BuiltItem[]): PublishableItem[] {
  const attachments = new Map<number, BuiltItem>();
  for (const b of built) if (b.item.type === 'attachment' && !attachments.has(b.item.id)) attachments.set(b.item.id, b);
  return built.map(({ item }) => {
    const featured = featuredAttachmentOf(item, (id) => attachments.get(id)?.item);
    const extra = featured === null || featured.id === item.id ? 0 : (attachments.get(featured.id)?.altRedactions ?? 0);
    return extra === 0 ? item : { ...item, redactedEmails: item.redactedEmails + extra };
  });
}

/** A publishable item, with the redactions of its own alt text (`altTextOf`) apart. */
interface BuiltItem {
  item: PublishableItem;
  altRedactions: number;
}

function toPublishableItem(
  item: WxrItem,
  allowList: ReadonlySet<string>,
  pseudonymOf: (name: string) => string,
  displayNames: ReadonlyMap<string, string>,
): BuiltItem {
  let redactedEmails = 0;
  let altRedactions = 0;
  const redact = (text: string): string => {
    const result = redactEmails(text);
    redactedEmails += result.count;
    return result.text;
  };
  const redactHtml = (html: string): string => {
    const result = redactHtmlEmails(html);
    redactedEmails += result.count;
    return result.text;
  };
  const termRef = (ref: WxrTermRef): WxrTermRef => ({ slug: ref.slug, name: redact(ref.name) });

  const meta: Record<string, string[]> = {};
  const droppedMetaKeys: string[] = [];
  for (const [key, values] of Object.entries(item.meta)) {
    if (!allowList.has(key)) {
      droppedMetaKeys.push(key);
      continue;
    }
    meta[key] = values.map((value, index) => {
      const result = redactHtmlEmails(value);
      redactedEmails += result.count;
      if (key === ALT_TEXT_KEY && index === 0) altRedactions = result.count;
      return result.text;
    });
  }
  const otherTerms: Record<string, WxrTermRef[]> = {};
  for (const [domain, refs] of Object.entries(item.otherTerms)) otherTerms[domain] = refs.map(termRef);

  const publishable: PublishableItem = {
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
    contentHtml: redactHtml(item.contentHtml),
    excerptHtml: redactHtml(item.excerptHtml),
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
  return { item: publishable, altRedactions };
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
