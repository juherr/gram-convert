import { htmlToLines } from '@wordpress-to-gram/import-html';
import type { IngredientIssue, LanguagePack } from '@wordpress-to-gram/import-core';
import type { SiteConventions } from './site/conventions.js';
import { redactEmails } from './wxr/privacy.js';
import type { WxrDocument } from './wxr/types.js';
import { segmentPost } from '@wordpress-to-gram/import-text';

/**
 * Aggregated, content-free statistics over a WXR export: counts, public slugs and public
 * permalinks only, so the result can be committed without exposing private drafts, authors or
 * comments. It reads the raw document in memory; category names, the one free text it copies,
 * have their e-mail addresses redacted as `toPublishable` redacts the term names of items.
 */
export interface Inventory {
  site: WxrDocument['site'];
  itemsByTypeAndStatus: Record<string, number>;
  categories: { id: number; slug: string; name: string; parentSlug: string | null; publishedPosts: number }[];
  tagCount: number;
  publishedPosts: PostStats;
  draftPosts: PostStats;
  comments: { total: number; approved: number; onPublishedPosts: number };
  media: { attachments: number; postsWithFeaturedImage: number; inlineImages: number; inlineImagesWithoutAlt: number };
  /** Published links compared with the expected permalink of the site conventions. */
  permalinks: { publishedMatchingRootSlug: number; publishedOther: string[] };
}

export interface PostStats {
  count: number;
  byYear: Record<string, number>;
  html: Record<string, number>;
  groupsPerPost: Record<string, number>;
  diagnostics: Record<string, number>;
  ingredientLines: number;
  ingredientLinesWithAmount: number;
  ingredientIssues: Partial<Record<IngredientIssue, number>>;
  postsWithCleanIngredients: number;
  servingsInHeading: number;
  temperatureMentioned: number;
  durationMentioned: number;
  /** Slugs of the posts without an ingredient group; only listed for published posts. */
  postsWithoutGroup: string[];
}

const inc = (r: Record<string, number>, k: string, n = 1) => {
  r[k] = (r[k] ?? 0) + n;
};

function postStats(posts: WxrDocument['items'], listSlugs: boolean, pack: LanguagePack): PostStats {
  const s: PostStats = {
    count: posts.length,
    byYear: {},
    html: {},
    groupsPerPost: {},
    diagnostics: {},
    ingredientLines: 0,
    ingredientLinesWithAmount: 0,
    ingredientIssues: {},
    postsWithCleanIngredients: 0,
    servingsInHeading: 0,
    temperatureMentioned: 0,
    durationMentioned: 0,
    postsWithoutGroup: [],
  };
  for (const p of posts) {
    const html = p.contentHtml;
    inc(s.byYear, p.postDate.slice(0, 4));
    inc(
      s.html,
      html.includes('<!-- wp:')
        ? 'gutenberg-blocks'
        : html.includes('<div')
          ? 'classic-div'
          : html.includes('<p')
            ? 'classic-p'
            : 'classic-raw-newlines',
    );
    if (/<(ul|ol)\b/.test(html)) inc(s.html, 'html-lists');
    if (/\[[a-z_]+[^\]]*\]/.test(html)) inc(s.html, 'shortcode-like');
    const seg = segmentPost(htmlToLines(html), pack);
    inc(s.groupsPerPost, String(Math.min(seg.groups.length, 3)) + (seg.groups.length >= 3 ? '+' : ''));
    for (const d of seg.diagnostics) inc(s.diagnostics, d.code);
    if (seg.groups.length === 0 && listSlugs) s.postsWithoutGroup.push(p.slug);
    let clean = seg.groups.length > 0;
    for (const g of seg.groups) {
      if (g.heading && pack.vocabulary.servingsInHeading.test(g.heading.text)) s.servingsInHeading++;
      for (const l of g.ingredients) {
        const parsed = pack.parseIngredientLine(l.text);
        s.ingredientLines++;
        if (parsed.amount !== null) s.ingredientLinesWithAmount++;
        for (const i of parsed.issues) s.ingredientIssues[i] = (s.ingredientIssues[i] ?? 0) + 1;
        if (parsed.issues.length > 0) clean = false;
      }
    }
    if (clean && seg.diagnostics.length === 0) s.postsWithCleanIngredients++;
    const text = html.replace(/<[^>]+>/g, ' ');
    if (/\d{2,3}\s*°/.test(text)) s.temperatureMentioned++;
    if (pack.vocabulary.durationMention.test(text)) s.durationMentioned++;
  }
  return s;
}

export function buildInventory(doc: WxrDocument, conventions: SiteConventions): Inventory {
  const itemsByTypeAndStatus: Record<string, number> = {};
  for (const i of doc.items) inc(itemsByTypeAndStatus, `${i.type}/${i.status}`);
  const posts = doc.items.filter((i) => i.type === 'post');
  const published = posts.filter((p) => p.status === 'publish');
  const drafts = posts.filter((p) => p.status !== 'publish');
  const attachmentIds = new Set(doc.items.filter((i) => i.type === 'attachment').map((i) => i.id));
  const inlineImages = published.flatMap((p) => p.contentHtml.match(/<img\b[^>]*>/g) ?? []);
  const allComments = doc.items.flatMap((i) => i.comments);
  // A trailing slash is not a difference, on either side.
  const withoutSlash = (url: string) => url.replace(/\/$/, '');
  const isExpected = (p: WxrDocument['items'][number]) =>
    withoutSlash(p.link) === withoutSlash(conventions.expectedPermalink(doc.site.baseSiteUrl, p.slug));

  return {
    site: doc.site,
    itemsByTypeAndStatus,
    // Copied field by field, so a field added to the raw category never reaches the output.
    categories: doc.categories.map((c) => ({
      id: c.id,
      slug: c.slug,
      name: redactEmails(c.name).text,
      parentSlug: c.parentSlug,
      publishedPosts: published.filter((p) => p.categories.some((pc) => pc.slug === c.slug)).length,
    })),
    tagCount: doc.tags.length,
    publishedPosts: postStats(published, true, conventions.language),
    draftPosts: postStats(drafts, false, conventions.language),
    comments: {
      total: allComments.length,
      approved: allComments.filter((c) => c.approved).length,
      onPublishedPosts: published.reduce((n, p) => n + p.comments.length, 0),
    },
    media: {
      attachments: attachmentIds.size,
      postsWithFeaturedImage: published.filter((p) => attachmentIds.has(Number(p.meta['_thumbnail_id']?.[0]))).length,
      inlineImages: inlineImages.length,
      inlineImagesWithoutAlt: inlineImages.filter((t) => !/\balt="[^"]+"/.test(t)).length,
    },
    permalinks: {
      publishedMatchingRootSlug: published.filter(isExpected).length,
      publishedOther: published.filter((p) => !isExpected(p)).map((p) => p.link),
    },
  };
}
