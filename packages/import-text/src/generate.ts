/**
 * Deterministic first draft of a post: the Gram recipe, the Markdown article holding what Gram
 * cannot carry, the review declaring every guess, and notes for the conversion report.
 * Language-dependent reading goes through the language pack; messages stay in English.
 */
import { slugify } from '@gram-lang/kitchen';

import { markdownLiteral } from '@gram-convert/import-core';
import { contradictedTextMentions, listAmount, listItems } from '@gram-convert/import-core';
import type { ListedQuantity } from '@gram-convert/import-core';
import { segmentPost, sourceIndex } from './segment.js';
import type { Line } from './line.js';
import type { IngredientIssue, IngredientLine, LanguagePack } from '@gram-convert/import-core';
import type { ConversionReview, ReviewDiagnosticCode } from '@gram-convert/import-core';
import { emptyReview } from '@gram-convert/import-core';
import {
  annotateDurations,
  annotateTemperatures,
  ingredientMarkup,
  linkIngredient,
  linkStatedQuantities,
  mentionSpans,
  sharesMentionPhrase,
  statingMentions,
  writableSpec,
} from '@gram-convert/import-core';
import type { DeclaredQuantity } from '@gram-convert/import-core';
import { statedDeclaration } from '@gram-convert/import-core';
import { documentFrontmatter, oneLine } from '@gram-convert/import-core';
import { leavesGram } from './leaves-gram.js';
import type { ImageResolver, LinkResolver, SourceMetadata } from '@gram-convert/import-core';
import { runToolchain } from '@gram-convert/core';

/** A fact about the draft for the migration report; `detail` never carries recipe text. */
export interface DraftDiagnostic {
  code: ReviewDiagnosticCode;
  detail: string;
}

/**
 * Why the draft is no recipe at all: the segmentation found no ingredient group. The corpus
 * classifies such a post as an article, so a recipe never carries it; `detail` carries no
 * recipe text.
 */
export interface DraftFailure {
  code: 'no-ingredient-group';
  detail: string;
}

export interface Draft {
  gram: string;
  article: string;
  review: ConversionReview;
  /** Generator observations for the conversion report. */
  notes: string[];
  /**
   * Every list line the ingredient line parser could not read with certainty, with its issues,
   * in reading order: `index` is the position of the input line it comes from, `text` what the
   * parser read.
   */
  ingredientIssues: { index: number; text: string; issues: IngredientIssue[] }[];
  diagnostics: DraftDiagnostic[];
  failures: DraftFailure[];
}

/** Why the editorial text after the last step is in the article, as the review records it. */
export const OUTRO_REASON = 'editorial text after the last step';

/**
 * The review's reading of a list line whose ingredient a method shared by every list names
 * ambiguously (`interpretations`, its `source` being the list line): its quantity is declared at
 * the start of its section, or its mentions stay plain text, never referenced.
 */
export const SHARED_METHOD_AMBIGUOUS = 'ambiguous in the method every list shares';

/** The review's reading of groups whose lists all come first, followed by one shared method. */
export const SHARED_METHOD_GROUPS = 'groups kept as sections; their ingredients are referenced in the shared method';

/** The review's reason for an earlier group's declaration line in a method every list shares. */
export const SHARED_METHOD_DECLARATION = "declaration line holding the group's quantities; the method every list shares references them";

/**
 * Why a `DAY_OVERFLOW` warning is accepted: Gram's schedule advice on a long rest pushing a
 * working day back, not a misreading of the recipe. It is the only Gram warning a draft accepts.
 */
export const DAY_OVERFLOW_REASON = 'schedule advice on a long rest, not a reading error';

export type { ImageResolver, LinkResolver } from '@gram-convert/import-core';

/**
 * The target as written when it is a relative reference (`/x/`, `../x/`, `x/`, `//host/x`): no
 * scheme, neither empty nor a bare fragment; null otherwise.
 *
 * The scheme is looked for as the URL parser reads it, after dropping every ASCII tab and newline
 * and trimming C0 controls and spaces: `java\tscript:` is a `javascript:` URL, never relative.
 */
export function relativeReference(raw: string | null): string | null {
  const href = raw?.trim() ?? '';
  const parsed = href.replace(/[\t\n\r]/g, '').replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, '');
  return parsed !== '' && !parsed.startsWith('#') && !/^[a-z][a-z0-9+.-]*:/i.test(parsed) ? href : null;
}

/** How a draft was produced, as recorded in its review. */
export const REVIEW_METHOD = 'deterministic draft';

type Yields = { portions?: string; makes?: string };

const literal = markdownLiteral;
/** Only absolute http(s) URLs survive; `javascript:`, `data:` and the like are dropped. */
const safeUrl = (u: string | null): string | null => (u && /^https?:\/\/[^\s()<>]+$/i.test(u.trim()) ? u.trim() : null);
/**
 * A corpus path as a link resolver writes it: relative, percent-encoded segments with no scheme,
 * parenthesis, bracket, angle bracket, quote or whitespace, then an optional fragment of the same
 * alphabet (`:`, `/` and `?` allowed there).
 */
const CORPUS_PATH =
  /^(?:[A-Za-z0-9\-._~!$&*+,;=@]|%[0-9A-Fa-f]{2})+(?:\/(?:[A-Za-z0-9\-._~!$&*+,;=@]|%[0-9A-Fa-f]{2})+)*(?:#(?:[A-Za-z0-9\-._~!$&*+,;=@:/?]|%[0-9A-Fa-f]{2})*)?$/;
/** What a link resolver returns, written only as an http(s) URL `safeUrl` accepts or a corpus path. */
const safeTarget = (written: string | null): string | null =>
  written === null ? null : /^https?:/i.test(written) ? safeUrl(written) : CORPUS_PATH.test(written) ? written : null;

/**
 * The href written for a link target of the source, or null to write no link: an http(s) URL
 * through `resolveImage` (when given) then `resolveLink`, a relative reference only as
 * `resolveLink` writes it (its absolute URL then going through `resolveImage` too).
 */
function linkTarget(raw: string | null, resolveLink: LinkResolver, resolveImage: ImageResolver = () => null): string | null {
  const relative = relativeReference(raw);
  if (relative !== null) {
    const written = resolveLink(relative);
    if (written === null) return null;
    if (!/^https?:/i.test(written)) return safeTarget(written);
    const remote = safeUrl(written);
    return remote === null ? null : (resolveImage(remote) ?? remote);
  }
  const remote = safeUrl(raw);
  if (remote === null) return null;
  const image = resolveImage(remote);
  if (image !== null) return image;
  const written = resolveLink(remote);
  return written === null ? remote : safeTarget(written);
}

/**
 * A source line as Markdown, images through `resolveImage`, links kept only when http(s) or
 * relative and written through `resolveLink` (a corpus path in place of a link to another post).
 */
export function markdownLine(line: Line, resolveImage: ImageResolver = () => null, resolveLink: LinkResolver = () => null): string {
  const parts: string[] = [];
  for (const img of line.images) {
    const remote = safeUrl(img.src);
    if (!remote) continue;
    const src = resolveImage(remote) ?? remote;
    const md = `![${literal(oneLine(img.alt))}](${src})`;
    const href = linkTarget(img.href, resolveLink, resolveImage);
    parts.push(href ? `[${md}](${href})` : md);
  }
  let text = literal(line.text);
  // Links come in document order: each one is searched after the previous one, so two links
  // sharing a text wrap their own occurrences.
  let from = 0;
  for (const link of line.links) {
    const href = linkTarget(link.href, resolveLink);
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
 * Builds a deterministic first draft from the lines of a source; every guess is recorded in the
 * review. The source adapter reads its format into lines (`htmlToLines` for HTML): the
 * generator parses no source format.
 */
export function generateDraft(
  lines: Line[],
  meta: SourceMetadata,
  {
    language: pack,
    resolveImage,
    resolveLink = () => null,
  }: {
    language: LanguagePack;
    resolveImage: ImageResolver;
    /** For the links of the article, which sits next to the recipe. */
    resolveLink?: LinkResolver;
  },
): Draft {
  const seg = segmentPost(lines, pack);
  const review = emptyReview(meta.slug ?? '');
  review.method = REVIEW_METHOD;
  const notes: string[] = seg.diagnostics.map((d) => `segmentation: ${d.code} ${JSON.stringify(d.lines)}`);
  const ingredientIssues: Draft['ingredientIssues'] = [];
  const md = (line: Line) => markdownLine(line, resolveImage, resolveLink);
  const article: string[] = seg.intro.map(md);
  const body: string[] = [];
  /** Ingredient list lines holding a link, kept in the article as one Markdown list. */
  const linkedListLines: string[] = [];
  const yields = seg.groups.reduce<Yields>((acc, g) => ({ ...pack.yieldOf(g.heading?.text ?? ''), ...acc }), {});
  const multi = seg.groups.length > 1;
  // The items of a list line, each with its own quantity (`listItems`, read by the check too).
  const namesOf = (parsed: IngredientLine) => listItems(parsed, pack).map((item) => item.name);
  // Every list name of the recipe: a head noun two of them share anchors neither.
  const allNames = seg.groups.flatMap((g) => g.ingredients.flatMap((ing) => namesOf(pack.parseIngredientLine(ing.text))));
  const slug = (name: string) => slugify(name.toLowerCase());
  // A method every list shares sits in the last group: each group keeps its section, and the
  // method references (`@&`) the ingredients declared before it.
  const sharedGroup = seg.sharedMethod ? seg.groups.filter((g) => g.ingredients.length).at(-1) : undefined;
  const namesByGroup = new Map(seg.groups.map((g) => [g, g.ingredients.flatMap((ing) => namesOf(pack.parseIngredientLine(ing.text)))]));
  /**
   * The declarations made before the shared method, in reading order: each one's list line,
   * written name, id and stated quantity. Two groups may declare the same id.
   */
  const declaredBefore: { line: Line; name: string; id: string; stated: DeclaredQuantity }[] = [];
  /**
   * Why a list line's ingredient is ambiguous in the shared method, by list line of its group:
   * two groups holding the same line text each get their own review entry, which the check
   * takes for one declaration.
   */
  const ambiguity = new Map<Line, string[]>();
  const recordAmbiguity = (line: Line, reason: string) => {
    const reasons = ambiguity.get(line) ?? [];
    if (!reasons.includes(reason)) ambiguity.set(line, [...reasons, reason]);
  };
  /** The part word (`wholePartWord`) a text ends with before its "of" word, whole or elided. */
  const partBefore = (lead: string): string | null => {
    const { ofWord, elidedOf, wholePartWord } = pack.vocabulary;
    const words = lead.trimEnd().split(/\s+/);
    const last = words.at(-1) ?? '';
    const part = words.at(-2) ?? '';
    const of = ofWord.test(last) || (elidedOf.test(last) && last.replace(elidedOf, '') === '');
    return of && wholePartWord.test(part) ? part : null;
  };
  /**
   * The shared method with each mention of an ingredient declared before it written as an
   * unquantified reference to the declaring name. A mention that names list lines of different
   * ids stays text, and the declared ones are recorded as ambiguous. A mention of an id several
   * declarations hold names the one whose quantity its text states (`statedDeclaration`);
   * otherwise it stays text and each of them is recorded as ambiguous.
   */
  const referenceDeclared = (lines: string[]): string[] => {
    const listLines = seg.groups.flatMap((g) => g.ingredients.map((ing) => ({ ing, names: namesOf(pack.parseIngredientLine(ing.text)) })));
    const declaredIds = new Set(declaredBefore.map((d) => d.id));
    let next = lines;
    // Right to left, so that each offset still holds when it is rewritten.
    for (const span of mentionSpans(lines, [...namesByGroup.values()].flat(), pack).reverse()) {
      const ids = new Set(span.names.map(slug));
      const candidates = declaredBefore.filter((d) => ids.has(d.id));
      if (!candidates.length) continue;
      if (ids.size > 1) {
        for (const l of listLines) {
          if (l.names.some((n) => span.names.includes(n) && declaredIds.has(slug(n)))) {
            recordAmbiguity(l.ing, 'mentions left as text: the method does not say which group they name');
          }
        }
        continue;
      }
      const text = next[span.line] ?? '';
      const owner = candidates.length > 1 ? statedDeclaration(text.slice(0, span.at), candidates.map((d) => d.stated), pack) : 0;
      const name = owner === null ? undefined : candidates[owner]?.name;
      if (name === undefined) {
        for (const d of candidates) recordAmbiguity(d.line, 'mentions left as text: several groups declare it and the method does not say which');
        continue;
      }
      // "<part> of <mention>" names a part of the ingredient (a yolk of the eggs listed): never
      // a use of the declared one, unless its own name holds that part.
      const part = partBefore(text.slice(0, span.at));
      if (part !== null && !name.split(/\s+/).some((w) => w.toLowerCase() === part.toLowerCase())) {
        for (const l of listLines) {
          if (l.names.some((n) => slug(n) === slug(name))) recordAmbiguity(l.ing, 'a mention naming only a part of it left as text');
        }
        continue;
      }
      const markup =ingredientMarkup({ name, amount: null, unit: null, note: null, reference: true }, name, span.written);
      next = next.with(span.line, text.slice(0, span.at) + markup + text.slice(span.at + span.written.length));
    }
    return next;
  };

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
      if (leavesGram(line)) {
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
    const unlinked: { markup: string; text: string; after: boolean; line: Line; stated: DeclaredQuantity }[] = [];
    /** The list names of the other groups, when this group holds the shared method. */
    const elsewhere = group === sharedGroup ? [...namesByGroup].flatMap(([g, names]) => (g === group ? [] : names)) : [];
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
    // A "+" line states no single quantity to pair on, as in the gate; a list item states its own.
    const statedOf = (parsed: IngredientLine, id: string) => {
      if (parsed.plus.length) return { amount: null, unit: null };
      const item = listItems(parsed, pack).find((i) => slugify(i.name.toLowerCase()) === id);
      return item ? { amount: item.amount, unit: item.unit } : { amount: parsed.amount, unit: parsed.unit };
    };
    for (const [n, { ing, parsed }] of parsedLines.entries()) {
      // Gram text holds no link: the line, link included, goes to the article's closing list.
      if (ing.links.some((k) => linkTarget(k.href, resolveLink))) {
        linkedListLines.push(`- ${md(ing)}`);
        notes.push(`list line copied to the article for its link: ${ing.text}`);
      }
      if (parsed.issues.length) {
        notes.push(`ingredient needs review (${parsed.issues.join(', ')}): ${ing.text}`);
        ingredientIssues.push({ index: sourceIndex(ing), text: ing.text, issues: parsed.issues });
      }
      const items = listItems(parsed, pack);
      const names = items.map((item) => item.name);
      const specs = items.map(({ name, amount, unit, note, optional }) => ({ name, amount, unit, note, optional }));
      const othersOf = (id: string) => allNames.filter((o) => slugify(o.toLowerCase()) !== id);
      // A "+" line of one ingredient places each quantity only on a mention whose text states
      // it; when no text states any, the first quantity is linked as on any other line.
      const [single] = specs;
      const plus =
        single && specs.length === 1 && parsed.plus.length && parsed.plus.every((p) => !p.name) && writableSpec(single)
          ? linkStatedQuantities(lines, single, [single, ...parsed.plus], pack, { others: othersOf(slugify(single.name.toLowerCase())) })
          : null;
      const plusLinked = plus?.placed.some(Boolean) ? plus : null;
      if (plusLinked && !plusLinked.placed[0]) {
        notes.push(`quantity of a "+" line not linked (no step text states it; split it by hand): ${JSON.stringify([parsed.amount, parsed.unit])} in: ${ing.text}`);
      }
      // Which ingredient a "+" quantity belongs to is the reviewer's call: never guessed.
      for (const [k, p] of parsed.plus.entries()) {
        if (plusLinked?.placed[k + 1]) continue;
        notes.push(`second quantity after "+" not linked (split it by hand, declare the ids): ${JSON.stringify([p.amount, p.unit, p.name])} in: ${ing.text}`);
      }
      // The gate looks the line up by compiled ids, never by written names.
      if (names.length > 1) review.ingredientIds[ing.text] = names.map((name) => slugify(name.toLowerCase()));
      // Markup Gram would misread (a reserved character in the name or note) is never written:
      // the line stays as written in the article's closing list, and the gate reports the
      // ingredient missing.
      if (specs.some((spec) => !writableSpec(spec))) {
        if (!linkedListLines.includes(`- ${md(ing)}`)) linkedListLines.push(`- ${md(ing)}`);
        notes.push(`list line copied to the article, not declared (Gram-reserved character in a name or note): ${ing.text}`);
        review.losses.push(`list line not declared in the Gram, kept in the article (Gram-reserved character): ${ing.text}`);
      }
      for (const spec of specs) {
        if (!writableSpec(spec)) continue;
        const name = spec.name;
        const id = slugify(name.toLowerCase());
        if (plusLinked) {
          lines = plusLinked.lines;
          linkedIds.add(id);
          continue;
        }
        const others = othersOf(id);
        const claims = parsedLines
          .slice(n + 1)
          .filter((l) => idsOf(l.parsed).has(id))
          .map((l) => statedOf(l.parsed, id));
        // In a shared method, an ingredient another group lists too, or by a phrase a mention
        // may use, takes its quantity only on the one method mention whose text states it.
        if (group === sharedGroup && (elsewhere.some((o) => slug(o) === id) || sharesMentionPhrase(name, elsewhere, pack))) {
          const stated = statedOf(parsed, id);
          const s = linkIngredient(lines, spec, pack, { readingOrder: true, others, stated, claims, onlyStated: true });
          const [sole, ...more] = statingMentions(lines, name, stated, pack);
          if (s.line >= 0 && sole && !more.length && sole.line === s.line && sole.at === s.at && statingMentions(gramLines, name, stated, pack).length === 1) {
            lines = s.lines;
            linkedIds.add(id);
          } else {
            unlinked.push({ markup: ingredientMarkup(spec, name, name), text: name, after: false, line: ing, stated });
            recordAmbiguity(ing, 'quantity declared at the start of its section: another group lists it and no single method mention states it');
          }
          continue;
        }
        const r =linkIngredient(lines, spec, pack, { readingOrder: sharedIds.has(id), others, stated: statedOf(parsed, id), claims });
        // Gram shows a declaration as its written name, which is text the source never had. The
        // gate pairs list lines with usages in reading order, so an id an earlier list line
        // already linked is declared after the steps, never before its first mention.
        if (r.line < 0) {
          unlinked.push({
            markup: ingredientMarkup(spec, name, name),
            text: name,
            after: linkedIds.has(id),
            line: ing,
            stated: statedOf(parsed, id),
          });
        } else {
          lines = r.lines;
          linkedIds.add(id);
        }
      }
    }
    if (sharedGroup) {
      // What a declaration line defines before the shared method; the shared group's own
      // trailing line comes after it.
      for (const u of unlinked) {
        if (group !== sharedGroup || !u.after) declaredBefore.push({ line: u.line, name: u.text, id: slug(u.text), stated: u.stated });
      }
    }
    if (group === sharedGroup) lines = referenceDeclared(lines);
    const declare = (decls: typeof unlinked, where: 'leading' | 'trailing') => {
      if (!decls.length) return;
      const decl = decls.map((u) => u.markup).join(', ');
      if (where === 'leading') lines.unshift(decl);
      else lines.push(decl);
      notes.push(`ingredients not named in the instructions, declared in a ${where} step: ${decl}`);
      // An earlier group of a shared method keeps only its declaration line, which the method references.
      const reason = sharedGroup && group !== sharedGroup ? SHARED_METHOD_DECLARATION : `${where} step declaring list ingredients no instruction names`;
      review.additions.push({ text: decls.map((u) => u.text).join(', '), reason });
    };
    declare(unlinked.filter((u) => !u.after), 'leading');
    declare(unlinked.filter((u) => u.after), 'trailing');
    body.push(...lines);
  }
  if (sharedGroup) {
    review.interpretations.push({
      source: seg.groups.flatMap((g) => (g.ingredients.length && g.heading ? [g.heading.text] : [])).join(' / '),
      as: SHARED_METHOD_GROUPS,
      reason: 'every ingredient list comes first and one method serves them all',
    });
    for (const ing of seg.groups.flatMap((g) => g.ingredients)) {
      const reasons = ambiguity.get(ing);
      if (!reasons) continue;
      review.interpretations.push({ source: ing.text, as: SHARED_METHOD_AMBIGUOUS, reason: reasons.join('; ') });
    }
  }
  if (linkedListLines.length) article.push(linkedListLines.join('\n'));
  // Editorial text after the last step closes the article, as it closed the post.
  for (const line of seg.outro) {
    article.push(md(line));
    if (!line.text) continue;
    notes.push(`moved to article (${OUTRO_REASON}): ${line.text}`);
    review.movedToArticle.push({ source: line.text, reason: OUTRO_REASON });
  }
  // A mention left as text stating a quantity the list's cannot be compared with (another unit):
  // not a proven contradiction, so a non-blocking diagnostic; an overage is the check's
  // `mention-contradicts-list`. The detail names positions only.
  const listLines = seg.groups.flatMap((g) => g.ingredients.map((ing) => pack.parseIngredientLine(ing.text)));
  const listed = new Map<string, ListedQuantity[]>();
  const lineOf = new Map<string, number>();
  listLines.forEach((parsed, k) => {
    for (const item of listItems(parsed, pack)) {
      const id = slug(item.name);
      if (!lineOf.has(id)) lineOf.set(id, k + 1);
      const amount = parsed.plus.length ? null : item.amount;
      const q = { id, amount: listAmount(amount, pack), unit: parsed.plus.length ? null : item.unit, shown: [amount, item.unit].filter(Boolean).join(' ') };
      listed.set(item.name, [...(listed.get(item.name) ?? []), q]);
    }
  });
  const uncompared = contradictedTextMentions(body, listed, pack)
    .filter((m) => !m.overage)
    .map((m): DraftDiagnostic => ({
      code: 'mention-quantity-uncompared',
      detail: `method line ${m.line + 1} of ${body.length}: a quantity the list line ${m.ids.map((id) => lineOf.get(id) ?? 0).join(', ')} states in another unit`,
    }));
  const diagnostics: DraftDiagnostic[] = [
    ...uncompared,
    ...seg.diagnostics.flatMap(({ code, detail }): DraftDiagnostic[] => (code === 'no-ingredient-group' ? [] : [{ code, detail }])),
    ...seg.listKindAmbiguous.map(({ detail }): DraftDiagnostic => ({ code: 'list-kind-ambiguous', detail })),
    ...(seg.trailingAmbiguous ? [{ code: 'trailing-text-ambiguous', detail: seg.trailingAmbiguous.detail } as const] : []),
  ];
  // The review persists the same list, open, so a resume of a hand-edited item still reports it.
  review.diagnostics = diagnostics;
  // The article carries the recipe's frontmatter without the yield; an article without content
  // stays empty, so no Markdown file is written for it.
  const articleBody = article.filter(Boolean).join('\n\n');
  const gram = `${documentFrontmatter(meta, pack.code, resolveImage, yields)}\n${body.join('\n\n')}\n`;
  if (runToolchain(gram).warnings.some((w) => w.code === 'DAY_OVERFLOW')) {
    review.acceptedWarnings.push({ code: 'DAY_OVERFLOW', reason: DAY_OVERFLOW_REASON });
  }

  return {
    gram,
    article: articleBody ? `${documentFrontmatter(meta, pack.code, resolveImage)}\n${articleBody}\n` : '\n',
    review,
    notes,
    ingredientIssues,
    diagnostics,
    failures: seg.diagnostics.flatMap(({ code, detail }): DraftFailure[] => (code === 'no-ingredient-group' ? [{ code, detail }] : [])),
  };
}
