/**
 * Deterministic first draft of a post: the Gram recipe, the Markdown article holding what Gram
 * cannot carry, the review declaring every guess, and notes for the conversion report.
 * Language-dependent reading goes through `conventions.language`; messages stay in English.
 */
import { slugify } from '@gram-lang/kitchen';

import { segmentPost } from '../extract/segment.js';
import type { Line } from '../html/lines.js';
import { htmlToLines } from '../html/lines.js';
import type { IngredientLine } from '../language/types.js';
import type { ConversionReview } from '../review/review.js';
import { emptyReview } from '../review/review.js';
import type { SiteConventions } from '../site/conventions.js';
import { annotateDurations, annotateTemperatures, gramQuantity, ingredientSigil, linkIngredient } from './annotate.js';

/** Public post metadata a draft is generated from. */
export interface PostMeta {
  id: number;
  title: string;
  slug: string;
  link: string;
  postDate: string;
  postDateGmt: string;
  modifiedDateGmt: string;
  categories: { slug: string; name: string }[];
  tags: { slug: string; name: string }[];
  featuredImage: { url: string } | null;
}

export interface Draft {
  gram: string;
  article: string;
  review: ConversionReview;
  /** Generator observations for the conversion report. */
  notes: string[];
}

/** Maps an image URL to the file it is written to, or null to keep the URL. */
export type ImageResolver = (url: string) => string | null;

/** How a draft was produced, as recorded in its review. */
export const REVIEW_METHOD = 'deterministic draft';

type Yields = { portions?: string; makes?: string };

/**
 * Line breaks and control characters, with the spaces around them: in a frontmatter value they
 * could close the quoted scalar or the block, so each run becomes one space.
 */
const CONTROL_RUN = /[ \p{Cc}\p{Zl}\p{Zp}]*[\p{Cc}\p{Zl}\p{Zp}][ \p{Cc}\p{Zl}\p{Zp}]*/gu;
const oneLine = (v: string) => v.replace(CONTROL_RUN, ' ');
const q = (v: string) => `'${oneLine(v).replace(/'/g, "''")}'`;
const list = (vs: string[]) => `[${vs.map(q).join(', ')}]`;
const isoGmt = (wp: string) => `${wp.replace(' ', 'T')}Z`;

function frontmatter(meta: PostMeta, yields: Yields, conventions: SiteConventions, resolveImage: ImageResolver): string {
  const categories = meta.categories.filter((c) => !conventions.ignoredCategories.includes(c.slug));
  const lines = [
    `title: ${q(meta.title)}`,
    `date: ${meta.postDate.slice(0, 10)}`,
    ...(categories[0] ? [`category: ${q(categories[0].name)}`] : []),
    `tags: ${list(meta.tags.map((t) => t.name))}`,
    `language: ${conventions.language.code}`,
    ...(yields.portions ? [`portions: ${yields.portions}`] : []),
    ...(yields.makes ? [`makes: ${q(yields.makes)}`] : []),
    `source: [${q(meta.link)}]`,
    `permalink: ${q(new URL(meta.link).pathname)}`,
    `published: ${isoGmt(meta.postDateGmt)}`,
    `updated: ${isoGmt(meta.modifiedDateGmt)}`,
    `wp_id: ${meta.id}`,
    `wp_categories: ${list(categories.map((c) => c.slug))}`,
    `wp_tags: ${list(meta.tags.map((t) => t.slug))}`,
    ...(meta.featuredImage ? [`featured_image: ${q(resolveImage(meta.featuredImage.url) ?? meta.featuredImage.url)}`] : []),
  ];
  return `---\n${lines.join('\n')}\n---\n`;
}

/** Source text is untrusted: decoded entities must not become live HTML in Markdown. */
const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/**
 * Source text is literal: Markdown link, image, emphasis and code syntax it holds is
 * backslash-escaped (`<` is already an entity), so only the links read from the HTML are live.
 */
const literal = (s: string) => escapeHtml(s).replace(/[\\[\]()*_`!]/g, '\\$&');
/** Only absolute http(s) URLs survive; `javascript:`, `data:` and the like are dropped. */
const safeUrl = (u: string | null): string | null => (u && /^https?:\/\/[^\s()<>]+$/i.test(u.trim()) ? u.trim() : null);

/** A source line as Markdown, images through `resolveImage`, links kept only when http(s). */
export function markdownLine(line: Line, resolveImage: ImageResolver = () => null): string {
  const parts: string[] = [];
  for (const img of line.images) {
    const remote = safeUrl(img.src);
    if (!remote) continue;
    const src = resolveImage(remote) ?? remote;
    const md = `![${literal(oneLine(img.alt))}](${src})`;
    const remoteHref = safeUrl(img.href);
    const href = remoteHref ? (resolveImage(remoteHref) ?? remoteHref) : null;
    parts.push(href ? `[${md}](${href})` : md);
  }
  let text = literal(line.text);
  // Links come in document order: each one is searched after the previous one, so two links
  // sharing a text wrap their own occurrences.
  let from = 0;
  for (const link of line.links) {
    const href = safeUrl(link.href);
    if (!href) continue;
    const label = literal(link.text);
    const at = text.indexOf(label, from);
    if (at < 0) continue;
    const wrapped = `[${label}](${href})`;
    text = text.slice(0, at) + wrapped + text.slice(at + label.length);
    from = at + wrapped.length;
  }
  if (text) parts.push(line.marks.includes('em') ? `*${text}*` : line.marks.includes('strong') ? `**${text}**` : text);
  return parts.join('\n\n');
}

/**
 * Text the Gram grammar would read as markup or comments, or that holds links. A "^" opens a
 * temperature only before "{" (caught by `\{`): Gram reads "^^" and "^_^" as plain text, so
 * those emoticons stay in the recipe.
 */
const UNSAFE_IN_GRAM = /\/\/|https?:|(^|\s)[@#~&]\S|^\[|\{|\}/;

/** Builds a deterministic first draft; every guess is recorded in the review. */
export function generateDraft(
  sourceHtml: string,
  meta: PostMeta,
  { conventions, resolveImage }: { conventions: SiteConventions; resolveImage: ImageResolver },
): Draft {
  const pack = conventions.language;
  const seg = segmentPost(htmlToLines(sourceHtml), pack);
  const review = emptyReview(meta.slug);
  review.method = REVIEW_METHOD;
  const notes: string[] = seg.diagnostics.map((d) => `segmentation: ${d.code} ${JSON.stringify(d.lines)}`);
  const md = (line: Line) => markdownLine(line, resolveImage);
  const article: string[] = seg.intro.map(md);
  const body: string[] = [];
  /** Ingredient list lines holding a link, kept in the article as one Markdown list. */
  const linkedListLines: string[] = [];
  const yields = seg.groups.reduce<Yields>((acc, g) => ({ ...pack.yieldOf(g.heading?.text ?? ''), ...acc }), {});
  const multi = seg.groups.length > 1;
  const namesOf = (parsed: IngredientLine) => (parsed.issues.includes('possible-list') ? pack.splitList(parsed.name) : [parsed.name]);
  // Every list name of the recipe: a head noun two of them share anchors neither.
  const allNames = seg.groups.flatMap((g) => g.ingredients.flatMap((ing) => namesOf(pack.parseIngredientLine(ing.text))));

  for (const group of seg.groups) {
    // A heading with no list and no step only introduces the groups below it: it opens no
    // section.
    if (group.heading && !group.ingredients.length && !group.body.length) {
      review.interpretations.push({
        source: group.heading.text,
        as: 'no section; the heading only introduces the groups that follow',
        reason: 'Gram declares ingredients inside the steps',
      });
      if (group.heading.images.length) article.push(md({ ...group.heading, text: '', links: [] }));
      continue;
    }
    if (group.heading) {
      const title = pack.sectionTitle(group.heading.text);
      if (multi) {
        body.push(title ? `## ${title}` : '##');
        review.additions.push({ text: title, reason: `section title derived from heading "${group.heading.text}"` });
      }
      review.interpretations.push({
        source: group.heading.text,
        as: multi ? `section "${title}" with inline ingredient declarations` : 'inline ingredient declarations',
        reason: Object.keys(pack.yieldOf(group.heading.text)).length
          ? "Gram declares ingredients inside the steps; the heading's yield goes to portions/makes"
          : 'Gram declares ingredients inside the steps',
      });
      // An image sharing the heading's paragraph goes to the article; the heading text does not.
      if (group.heading.images.length) article.push(md({ ...group.heading, text: '', links: [] }));
    }
    const gramLines: string[] = [];
    for (const line of group.body) {
      if (!line.text) {
        if (line.images.length) article.push(md(line));
        continue;
      }
      if (line.links.length || UNSAFE_IN_GRAM.test(line.text)) {
        article.push(md(line));
        notes.push(`moved to article (links or Gram-reserved characters): ${line.text}`);
        review.movedToArticle.push({ source: line.text, reason: 'links or Gram-reserved characters cannot live in Gram text' });
        continue;
      }
      const t = annotateTemperatures(line.text);
      const d = annotateDurations(t.text, pack);
      for (const u of d.untimed) {
        notes.push(`duration left as text (alternative or aside, not added to the total time): "${u}" in: ${line.text}`);
      }
      for (const r of [...t.rewrites, ...d.rewrites]) {
        if (review.rewrites.some((x) => x.from === r.from)) continue;
        // Built field by field: the range word the annotation reports is not a review field.
        review.rewrites.push({
          from: r.from,
          to: r.to,
          reason: r.to.endsWith('°C') ? 'Gram temperatures need a unit; Celsius assumed' : `Gram ranges use '-'; '${r.rangeWord ?? ''}' is mis-read`,
        });
      }
      gramLines.push(d.text);
    }
    let lines = gramLines;
    const unlinked: { markup: string; text: string; after: boolean }[] = [];
    const linkedIds = new Set<string>();
    const parsedLines = group.ingredients.map((ing) => ({ ing, parsed: pack.parseIngredientLine(ing.text) }));
    // List lines sharing an id take its mentions as the gate pairs them: the mention whose text
    // states the line's quantity, else in reading order, skipping the mentions whose text states
    // the quantity of a later line sharing the id.
    const idsOf = (parsed: IngredientLine) => new Set(namesOf(parsed).map((n) => slugify(n.toLowerCase())));
    const seenIds = new Set<string>();
    const sharedIds = new Set<string>();
    for (const { parsed } of parsedLines) {
      for (const id of idsOf(parsed)) {
        if (seenIds.has(id)) sharedIds.add(id);
        seenIds.add(id);
      }
    }
    // A "+" line states no single quantity to pair on, as in the gate.
    const statedOf = (parsed: IngredientLine) =>
      parsed.plus.length ? { amount: null, unit: null } : { amount: parsed.amount, unit: parsed.unit };
    for (const [n, { ing, parsed }] of parsedLines.entries()) {
      // Gram text holds no link: the line, link included, goes to the article's closing list.
      if (ing.links.some((k) => safeUrl(k.href))) {
        linkedListLines.push(`- ${md(ing)}`);
        notes.push(`list line copied to the article for its link: ${ing.text}`);
      }
      if (parsed.issues.length) notes.push(`ingredient needs review (${parsed.issues.join(', ')}): ${ing.text}`);
      // Which ingredient a "+" quantity belongs to is the reviewer's call: never guessed.
      for (const p of parsed.plus) {
        notes.push(`second quantity after "+" not linked (split it by hand, declare the ids): ${JSON.stringify([p.amount, p.unit, p.name])} in: ${ing.text}`);
      }
      const names = namesOf(parsed);
      // The gate looks the line up by compiled ids, never by written names.
      if (names.length > 1) review.ingredientIds[ing.text] = names.map((name) => slugify(name.toLowerCase()));
      for (const name of names) {
        const spec = { name, amount: parsed.amount, unit: parsed.unit, note: parsed.note, optional: parsed.optional };
        const id = slugify(name.toLowerCase());
        const others = allNames.filter((o) => slugify(o.toLowerCase()) !== id);
        const claims = parsedLines
          .slice(n + 1)
          .filter((l) => idsOf(l.parsed).has(id))
          .map((l) => statedOf(l.parsed));
        const r = linkIngredient(lines, spec, pack, { readingOrder: sharedIds.has(id), others, stated: statedOf(parsed), claims });
        // Gram shows a declaration as its written name, which is text the source never had. The
        // gate pairs list lines with usages in reading order, so an id an earlier list line
        // already linked is declared after the steps, never before its first mention.
        if (r.line < 0) {
          unlinked.push({
            markup: `${ingredientSigil(spec)}${name.toLowerCase()}${name === name.toLowerCase() ? '' : `:${name}`}${gramQuantity(spec)}`,
            text: name,
            after: linkedIds.has(id),
          });
        } else {
          lines = r.lines;
          linkedIds.add(id);
        }
      }
    }
    const declare = (decls: typeof unlinked, where: 'leading' | 'trailing') => {
      if (!decls.length) return;
      const decl = decls.map((u) => u.markup).join(', ');
      if (where === 'leading') lines.unshift(decl);
      else lines.push(decl);
      notes.push(`ingredients not named in the instructions, declared in a ${where} step: ${decl}`);
      review.additions.push({ text: decls.map((u) => u.text).join(', '), reason: `${where} step declaring list ingredients no instruction names` });
    };
    declare(unlinked.filter((u) => !u.after), 'leading');
    declare(unlinked.filter((u) => u.after), 'trailing');
    body.push(...lines);
  }
  if (linkedListLines.length) article.push(linkedListLines.join('\n'));

  return {
    gram: `${frontmatter(meta, yields, conventions, resolveImage)}\n${body.join('\n\n')}\n`,
    article: `${article.filter(Boolean).join('\n\n')}\n`,
    review,
    notes,
  };
}
