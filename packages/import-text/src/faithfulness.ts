/**
 * Faithfulness check: compares a Gram draft and its article with the source post, and lists
 * every difference the review does not declare. A syntactically valid recipe is not a
 * faithful one: the toolchain status and the faithfulness errors stay distinct.
 *
 * Every source-vs-Gram or source-vs-article comparison goes through `normalizeTypography` on
 * both sides. Language-dependent reading goes through the `LanguagePack`; messages stay in
 * English. Reads of Gram's compiled model go through `compiled.ts`.
 */
import type { Line } from './line.js';
import { slugify } from '@gram-lang/kitchen';

import type { SegmentedPost } from './segment.js';
import { listItems } from '@gram-convert/import-core';
import { segmentPost } from './segment.js';
import type { Amount } from '@gram-convert/import-core';
import { contradictingQualifier, contradictingQuantity, listAmount, sourceAmount } from '@gram-convert/import-core';
import type { ImageResolver, LinkResolver } from './generate.js';
import { mentionSpans, mentionsOf, sharesMentionPhrase } from '@gram-convert/import-core';
import { relativeReference, SHARED_METHOD_AMBIGUOUS } from './generate.js';
import { statedDeclaration } from '@gram-convert/import-core';
import { readingOrder } from '@gram-convert/import-core';
import type { Compiled } from '@gram-convert/core';
import { runToolchain } from '@gram-convert/core';
import type { LanguagePack } from '@gram-convert/import-core';
import type { ConversionReview } from '@gram-convert/import-core';
import { withinOneEdit } from '@gram-convert/import-core';
import { normalizeTypography } from '@gram-convert/import-core';
import type { CompiledAmount, CompiledTimer, IngredientToken } from '@gram-convert/core';
import { compiledAmount, compiledTimers, ingredientName, ingredientToken, plainText, rawIngredientName, stepsOf } from '@gram-convert/core';

export type FaithfulnessErrorCode =
  | 'gram-parse-error'
  | 'gram-not-formatted'
  | 'gram-warning'
  | 'ingredient-missing'
  | 'ingredient-mismatch'
  | 'ingredient-added'
  | 'group-split'
  | 'groups-merged'
  | 'step-moved-undeclared'
  | 'line-missing'
  | 'step-interpreted'
  | 'text-added'
  | 'image-missing'
  | 'yield-missing'
  | 'link-missing'
  | 'note-not-in-source'
  | 'alias-unrelated'
  | 'quantity-contradicts-text'
  | 'qualifier-contradicts-name'
  | 'mention-contradicts-list'
  | 'group-without-steps'
  | 'ingredient-cross-group'
  | 'timer-back-reference'
  | 'timer-rate'
  | 'editorial-in-steps';

export interface FaithfulnessError {
  code: FaithfulnessErrorCode;
  source?: string;
  detail?: string;
}

export type LineLocation = 'gram' | 'article' | 'frontmatter' | 'interpreted' | 'dropped';

export interface FaithfulnessReport {
  errors: FaithfulnessError[];
  toolchain: { parsed: boolean; formatted: boolean; warnings: { code: string; message: string }[] };
  ingredients: { source: number; matched: number; reinterpreted: number };
  lines: { role: 'intro' | 'heading' | 'step' | 'outro'; text: string; location: LineLocation | null }[];
  images: { src: string; found: boolean }[];
  rewritesApplied: Record<string, number>;
}

export interface FaithfulnessInput {
  /** The lines of the source, as the draft was generated from them. */
  lines: Line[];
  gramSource: string;
  articleMarkdown: string;
  review: ConversionReview;
}

export interface FaithfulnessOptions {
  pack: LanguagePack;
  /** The image resolver the draft was generated with. */
  resolveImage: ImageResolver;
  /** The link resolver the article was generated with; none rewrites no link. */
  resolveLink?: LinkResolver;
}

/**
 * One left-to-right pass over the Markdown the generator writes: a backslash escape, an entity
 * it encodes, an image (alt may hold escapes), a link (its label may hold an image), or an
 * emphasis mark. Escapes are read first, so an escaped `[` or `*` is never syntax.
 */
const MARKDOWN_TOKEN =
  /\\([\\[\]()*_`!])|&(lt|gt|amp);|!\[(?:\\.|[^\]\\])*\]\([^)]*\)|\[((?:!\[(?:\\.|[^\]\\])*\]\([^)]*\)|\\.|[^\]\\])*)\]\([^)]*\)|[*_]/g;
const ENTITIES: Readonly<Record<string, string>> = { lt: '<', gt: '>', amp: '&' };

/**
 * Visible text of the Markdown subset the generator writes: images go, links keep their label,
 * emphasis marks go, and the source text the generator escaped (backslash escapes, `&lt;`,
 * `&gt;`, `&amp;`) reads as written.
 */
export function markdownToText(md: string): string {
  return md.replace(MARKDOWN_TOKEN, (match, escaped?: string, entity?: string, label?: string) => {
    if (escaped !== undefined) return escaped;
    if (entity !== undefined) return ENTITIES[entity] ?? match;
    if (label !== undefined) return markdownToText(label);
    return '';
  });
}

/** Whitespace-insensitive, typography-normalised form used for every text comparison. */
const squash = (s: string) => normalizeTypography(s).replace(/\s+/g, '');

/**
 * Whether an alias only uses words of its ingredient name. Every content word of the alias
 * must match a word of the name once both are stemmed, allowing one edit between stems of 3+
 * letters. So plurals, imperatives and reordered or shortened names pass, while another
 * ingredient word or a number does not.
 */
export function aliasRelated(alias: string, name: string, pack: LanguagePack): boolean {
  const names = pack.contentWords(name).map((w) => pack.stem(w));
  return pack
    .contentWords(alias)
    .map((w) => pack.stem(w))
    .every((a) => names.some((n) => a === n || (a.length >= 3 && n.length >= 3 && withinOneEdit(a, n))));
}

interface CompiledUsage {
  id: string;
  qty: IngredientToken['qty'];
  unit: string | null;
  note: string | null;
  section: number;
  /** The text token right before the mention in its step ("" after another token). */
  before: string;
  /** The text token right after the mention in its step ("" before another token). */
  after: string;
  /** The step holds only ingredient mentions and separators (a generated declaration line). */
  declaration: boolean;
  /** The text shown for the mention: its alias, or the ingredient name. */
  name: string;
  /** A reference (`@&`) to an ingredient defined earlier. */
  reference: boolean;
  /** The index of its step in `method`, null on a declaration line. */
  step: number | null;
  /** Its offset in that step's text as `method` shows it. */
  at: number;
}

/**
 * Raw ingredient usages in reading order, definitions and references (`@&`) alike, and the
 * method: the text of every step but the declaration lines, each mention shown as its alias or
 * name and a space, any other token left out.
 */
function ingredientUsages(compiled: Compiled, pack: LanguagePack): { usages: CompiledUsage[]; method: string[] } {
  const usages: CompiledUsage[] = [];
  const method: string[] = [];
  compiled.sections.forEach((section, sectionIndex) => {
    const steps = stepsOf(section);
    steps.forEach((step, stepIndex) => {
      // A declaration line right before a step naming the whole list above is that step's
      // ingredient list, not a group whose steps went elsewhere.
      const next = steps[stepIndex + 1];
      const listedForNext = next !== undefined && pack.vocabulary.wholeList.test(plainText(next));
      const declaration =
        !listedForNext && step.content.every((t) => (typeof t === 'string' ? /^[\s,]*$/.test(t) : ingredientToken(t, section) !== null));
      let before = '';
      let shown = '';
      let last: CompiledUsage | null = null;
      for (const t of step.content) {
        if (typeof t === 'string') {
          before = t;
          shown += t;
          if (last) last.after = t;
          last = null;
          continue;
        }
        const previous = before;
        before = '';
        last = null;
        const u = ingredientToken(t, section);
        if (!u) continue;
        const at = shown.length;
        // The compiled text after a mention starts without its space.
        shown += `${u.alias ?? ingredientName(compiled, u.id) ?? ''} `;
        const name = rawIngredientName(compiled, u.id);
        if (name === null) continue;
        last = {
          id: u.id,
          qty: u.qty,
          unit: u.unit,
          note: u.note,
          section: sectionIndex,
          before: previous,
          after: '',
          declaration,
          name: u.alias ?? name,
          reference: u.reference,
          step: declaration ? null : method.length,
          at,
        };
        usages.push(last);
      }
      if (!declaration) method.push(shown);
    });
  });
  return { usages, method };
}

/**
 * The list names a mention left as text in the method names, read as the generator reads its
 * mentions (`mentionSpans`); the text each usage shows is blanked first.
 */
function mentionedAsText(method: string[], usages: CompiledUsage[], names: string[], pack: LanguagePack): Set<string> {
  return new Set(mentionSpans(textOnly(method, usages), names, pack).flatMap((span) => span.names));
}

/** The method with the text each usage shows blanked: what the steps leave as plain text. */
const textOnly = (method: string[], usages: CompiledUsage[]) =>
  method.map((step, n) =>
    usages.reduce((shown, u) => (u.step === n ? shown.slice(0, u.at) + ' '.repeat(u.name.length) + shown.slice(u.at + u.name.length) : shown), step),
  );

/**
 * In a method every list shares, whether the quantity a list line expects of `id`, placed on
 * the method mention `usage`, may belong to another group: the id, or a phrase a text may use to
 * mention it (`sharesMentionPhrase`), is listed by another group, and the mention is not the only
 * one of the method whose text states that quantity (`statesQuantity`, as `pick` reads it).
 */
function crossGroup(
  usage: CompiledUsage,
  id: string,
  expected: Quantity,
  elsewhere: { ids: Set<string>; names: string[] },
  method: string[],
  compiled: Compiled,
  pack: LanguagePack,
): boolean {
  const name = rawIngredientName(compiled, id);
  if (usage.step === null || expected.amount === null || name === null) return false;
  if (!elsewhere.ids.has(id) && !sharesMentionPhrase(name, elsewhere.names, pack)) return false;
  const stating = mentionsOf(method, name, pack).filter((m) => pack.statesQuantity(m.lead, expected.amount, expected.unit));
  const [only] = stating;
  return !(stating.length === 1 && only?.line === usage.step && only.at === usage.at);
}

type Quantity = { amount: string | null; unit: string | null };

const sameAmount = (a: Amount, b: CompiledAmount) =>
  b !== 'text' && (a === null ? b === null : b !== null && Math.abs(a.min - b.min) < 1e-9 && Math.abs(a.max - b.max) < 1e-9);

const unitKey = (u: string | null) => normalizeTypography(u ?? '').trim().toLowerCase();
const sameUnit = (a: string | null, b: string | null) => unitKey(a) === unitKey(b);

/** The sum of usages' amounts: a usage without an amount adds nothing, a text amount cannot be totalled. */
function totalAmount(usages: CompiledUsage[]): CompiledAmount {
  let total: CompiledAmount = null;
  usages.forEach((u, i) => {
    const amount = compiledAmount(u.qty);
    if (i === 0) total = amount;
    else if (total !== 'text' && amount !== 'text') {
      const [a, b] = [total ?? { min: 0, max: 0 }, amount ?? { min: 0, max: 0 }];
      total = { min: a.min + b.min, max: a.max + b.max };
    } else total = 'text';
  });
  return total;
}

/** A source line holding a second quantity after "+": its quantities and the ids it names. */
type PlusLine = { quantities: Quantity[]; ids: string[] };

/**
 * For each "+" line, the quantities the recipe's usages do not account for, consuming in the
 * recipe-wide `consumed` ledger the usages that do. Every quantity of every line is first matched
 * to a distinct free usage of its ids with the same amount and unit ("100 g + 20 g" placed as
 * 20 g, then 100 g by reference), before any line falls back to totals, so the outcome does not
 * depend on the order of the lines. A quantity left must then equal the total of the free usages
 * of one of its ids in its unit, definitions and references alike, which it consumes: a quantity
 * may be split over several usages (one in a dough, one by reference for a glaze), and one usage
 * never accounts for two quantities, of one line or of two.
 */
function uncoveredPlusQuantities(
  lines: PlusLine[],
  usages: CompiledUsage[],
  consumed: Set<CompiledUsage>,
  pack: LanguagePack,
): Quantity[][] {
  const free = (u: CompiledUsage, id: string) => u.id === id && !consumed.has(u);
  const unmatched = lines.map(({ quantities, ids }) =>
    quantities.filter((q) => {
      const expected = sourceAmount(q.amount, pack);
      const usage = usages.find(
        (u) => ids.some((id) => free(u, id)) && sameUnit(q.unit, u.unit) && sameAmount(expected, compiledAmount(u.qty)),
      );
      if (!usage) return true;
      consumed.add(usage);
      return false;
    }),
  );
  return unmatched.map((quantities, n) =>
    quantities.filter((q) => {
      const expected = sourceAmount(q.amount, pack);
      for (const id of lines[n]?.ids ?? []) {
        const split = usages.filter((u) => free(u, id) && sameUnit(q.unit, u.unit));
        if (!split.length || !sameAmount(expected, totalAmount(split))) continue;
        for (const u of split) consumed.add(u);
        return false;
      }
      return true;
    }),
  );
}

/**
 * For each source group, the one compiled section titled after its heading, compared as slugs
 * (case and accents aside); null with a single group, without a heading, with an empty title,
 * or when no section or several bear the title.
 */
function homeSections(groups: SegmentedPost['groups'], compiled: Compiled | null, pack: LanguagePack): (number | null)[] {
  if (!compiled || groups.length < 2) return groups.map(() => null);
  const titles = compiled.sections.map((s) => slugify(normalizeTypography(s.title ?? '')));
  return groups.map((g) => {
    const title = g.heading ? slugify(pack.sectionTitle(g.heading.text)) : '';
    if (!title) return null;
    const matches = titles.flatMap((t, i) => (t === title ? [i] : []));
    return matches.length === 1 ? (matches[0] ?? null) : null;
  });
}

/** What every check reads: the input, the toolchain result and the segmented source. */
interface CheckContext {
  input: FaithfulnessInput;
  pack: LanguagePack;
  resolveImage: ImageResolver;
  resolveLink: LinkResolver;
  compiled: Compiled | null;
  seg: SegmentedPost;
  errors: FaithfulnessError[];
}

/** The official toolchain: parse error, formatting and unaccepted diagnostics. */
function checkToolchain(input: FaithfulnessInput, errors: FaithfulnessError[]) {
  const tc = runToolchain(input.gramSource);
  if (tc.parseError) errors.push({ code: 'gram-parse-error', detail: tc.parseError });
  if (!tc.formatted) errors.push({ code: 'gram-not-formatted' });
  const accepted = new Set(input.review.acceptedWarnings.map((w) => w.code));
  for (const w of tc.warnings) {
    if (!accepted.has(w.code)) errors.push({ code: 'gram-warning', detail: `${w.code}: ${w.message}` });
  }
  return tc;
}

/**
 * Ingredients: each list line paired with its usages, its groups kept apart, the quantities
 * stated in the step text, the usages no line accounts for, and the aliases.
 */
function checkIngredients(ctx: CheckContext): FaithfulnessReport['ingredients'] {
  const { input, pack, compiled, seg, errors } = ctx;
  const { review } = input;
  // Each line keeps its own group: two groups may hold the same line text.
  const ingredientLines = seg.groups.flatMap((g, group) => g.ingredients.map((l) => ({ raw: l.text, group })));
  const sectionsByGroup = seg.groups.map(() => new Set<number>());
  /** Groups with at least one ingredient named in a step rather than on a declaration line. */
  const groupsInSteps = new Set<number>();
  /** Per group, each list line's id and the usage it paired with (null when missing). */
  const pairedOf = seg.groups.map((): { raw: string; id: string; usage: CompiledUsage | null }[] => []);
  /** The quantity the list line a usage paired with expects of it. */
  const listedQuantity = new Map<CompiledUsage, Quantity>();

  const { usages: allUsages, method } = compiled ? ingredientUsages(compiled, pack) : { usages: [], method: [] };
  // The definitions no list line has paired with yet.
  const remaining = allUsages.filter((u) => !u.reference);
  // The recipe-wide ledger: usages a source line accounts for. An ordinary line consumes the
  // usage it pairs with, a "+" line the usages holding its quantities, so no usage serves two.
  const consumed = new Set<CompiledUsage>();
  // `parts` holds each quantity's own text (amount, unit and what it counts), in line order.
  const plusLines: (PlusLine & { line: number; raw: string; parts: string[] })[] = [];
  // Two groups may list the same ingredient (the flour of a cake and of its crumble), and the
  // source may cook the second listed group first: a list line takes its usage from the
  // section titled after its group (the pack's `sectionTitle` of its heading), then from a
  // section no other group is titled after, then anywhere, each in reading order. A single
  // group, a group without a heading, or a title borne by no section or by several, has no
  // home section: its lines skip the first tier, so a recipe without any matching title pairs
  // in reading order.
  //
  // Within that order, list lines of one group sharing an id take the usage whose step text
  // states their quantity, compared with the list line, never with the usage; a line no step
  // text states takes the first usage whose text states no other pending line's quantity,
  // then the first usage. Quantities swapped between mentions whose texts state them so fail
  // as `ingredient-mismatch`.
  const homeOf = homeSections(seg.groups, compiled, pack);
  const homes = new Set(homeOf.filter((s) => s !== null));
  const listLines = ingredientLines.map(({ raw, group }) => {
    const parsed = pack.parseIngredientLine(raw);
    const override = review.ingredientQuantities[raw];
    const mapped = review.ingredientIds[raw];
    const ids = mapped === undefined ? [slugify(parsed.name)] : Array.isArray(mapped) ? mapped : [mapped];
    // Each id of a split line expects the quantity its own item states (`listItems`, as the
    // generator reads it), the ids taken in item order; ids the review mapped otherwise expect
    // the line's. A "+" line is checked as a whole: it states no single quantity to pair on.
    const items = listItems(parsed, pack);
    const quantities: Quantity[] = ids.map(
      (_, i) => override ?? (parsed.plus.length ? { amount: null, unit: null } : ids.length === items.length ? (items[i] ?? parsed) : parsed),
    );
    return { raw, group, parsed, override, ids, quantities };
  });
  /** The quantity a line expects for one of its ids. */
  const statedFor = (l: (typeof listLines)[number], id: string): Quantity => l.quantities[l.ids.indexOf(id)] ?? { amount: null, unit: null };
  const pick = (id: string, line: number) => {
    const current = listLines[line];
    const group = current?.group ?? -1;
    const stated = current ? statedFor(current, id) : { amount: null, unit: null };
    const claims = listLines
      .slice(line + 1)
      .filter((l) => l.group === group && l.ids.includes(id))
      .map((l) => statedFor(l, id));
    const states = (u: CompiledUsage, q: Quantity) => pack.statesQuantity(u.before, q.amount, q.unit);
    const home = homeOf[group] ?? null;
    const tiers: ((u: CompiledUsage) => boolean)[] = [
      ...(home === null ? [] : [(u: CompiledUsage) => u.section === home]),
      (u) => !homes.has(u.section),
      () => true,
    ];
    for (const ok of tiers) {
      const found = remaining.flatMap((u, i) => (u.id === id && ok(u) ? [i] : []));
      if (!found.length) continue;
      const at = (keep: (u: CompiledUsage) => boolean) => found.find((i) => keep(remaining[i] as CompiledUsage));
      return at((u) => states(u, stated)) ?? at((u) => !claims.some((q) => states(u, q))) ?? (found[0] as number);
    }
    return -1;
  };

  /** The ids and list names of the groups other than `group`, read as the generator reads them. */
  const elsewhereOf = (group: number) => ({
    ids: new Set(listLines.filter((l) => l.group !== group).flatMap((l) => l.ids)),
    names: listLines.filter((l) => l.group !== group).flatMap((l) => listItems(l.parsed, pack).map((item) => item.name)),
  });

  let matched = 0;
  let reinterpreted = 0;
  const failed = new Set<number>();
  for (const [line, { raw, group, parsed, override, ids, quantities }] of listLines.entries()) {
    if (override) reinterpreted++;
    let ok = true;
    // A "+" line the review declared a quantity for is an ordinary one.
    const plusLine = parsed.plus.length > 0 && !override;
    for (const [i, id] of ids.entries()) {
      const expected = quantities[i] ?? parsed;
      const expectedAmount = sourceAmount(expected.amount, pack);
      const expectedUnit = expected.unit;
      const idx = pick(id, line);
      if (idx < 0) {
        errors.push({ code: 'ingredient-missing', source: raw, detail: id });
        pairedOf[group]?.push({ raw, id, usage: null });
        ok = false;
        continue;
      }
      const [usage] = remaining.splice(idx, 1);
      pairedOf[group]?.push({ raw, id, usage: usage ?? null });
      if (usage) {
        listedQuantity.set(usage, { amount: expected.amount, unit: expected.unit });
        sectionsByGroup[group]?.add(usage.section);
        if (!usage.declaration) groupsInSteps.add(group);
        if (!plusLine) consumed.add(usage);
      }
      // A preparation note repeats words of its source line, or is declared.
      const declaredNote = review.ingredientNotes[raw]?.note;
      if (
        usage?.note &&
        !squash(raw).includes(squash(usage.note)) &&
        (declaredNote === undefined || squash(declaredNote) !== squash(usage.note))
      ) {
        errors.push({ code: 'note-not-in-source', source: raw, detail: usage.note });
      }
      // A "+" line is checked as a whole below, unless the review declared its quantity.
      if (plusLine) continue;
      // In a method every list shares, a quantity on a mention another group may own is a guess.
      if (usage && seg.sharedMethod && compiled && crossGroup(usage, id, expected, elsewhereOf(group), method, compiled, pack)) {
        errors.push({ code: 'ingredient-cross-group', source: raw, detail: `${id}: method step ${(usage.step ?? 0) + 1} of ${method.length}` });
      }
      // A line listing several bare ingredients has no quantity.
      if (usage && !(sameAmount(expectedAmount, compiledAmount(usage.qty)) && sameUnit(expectedUnit, usage.unit))) {
        errors.push({
          code: 'ingredient-mismatch',
          source: raw,
          detail: `${id}: expected ${JSON.stringify([override ? parsed.amount : expected.amount, expectedUnit])}, got ${JSON.stringify([usage.qty, usage.unit])}`,
        });
        ok = false;
      }
    }
    if (plusLine && ids.every((id) => allUsages.some((u) => u.id === id))) {
      const part = (amount: string | null, unit: string | null, name: string) => [amount, unit, name].filter((x) => x).join(' ');
      plusLines.push({
        line,
        raw,
        ids,
        quantities: [{ amount: parsed.amount, unit: parsed.unit }, ...parsed.plus],
        parts: [part(parsed.amount, parsed.unit, parsed.name), ...parsed.plus.map((p) => part(p.amount, p.unit, p.name))],
      });
    }
    if (ok) matched++;
    else failed.add(line);
  }
  // "+" lines are matched once every ordinary line has taken its usage.
  const failedIds = new Set<string>();
  uncoveredPlusQuantities(plusLines, allUsages, consumed, pack).forEach((uncovered, n) => {
    const { raw, ids, line, quantities, parts } = plusLines[n] as (typeof plusLines)[number];
    for (const q of uncovered) {
      // The part the reviewer must place: `uncovered` holds the line's own quantity objects.
      const k = quantities.indexOf(q);
      errors.push({
        code: 'ingredient-mismatch',
        source: raw,
        detail: `${ids.join(', ')}: part ${k + 1} of ${parts.length}, "${parts[k] ?? ''}": no usage or total of usages holds ${JSON.stringify([q.amount, q.unit])}`,
      });
    }
    if (uncovered.length) {
      for (const id of ids) failedIds.add(id);
      if (!failed.has(line)) {
        failed.add(line);
        matched--;
      }
    }
  });

  // Each source ingredient group must stay together, in a section of its own.
  sectionsByGroup.forEach((sections, i) => {
    if (sections.size > 1) {
      errors.push({ code: 'group-split', source: seg.groups[i]?.heading?.text ?? `group ${i + 1}`, detail: `sections ${[...sections].join(', ')}` });
    }
  });
  if (seg.groups.length > 1) {
    const used = sectionsByGroup.flatMap((s) => (s.size === 1 ? [...s] : []));
    if (new Set(used).size < used.length) errors.push({ code: 'groups-merged', detail: `sections ${used.join(', ')}` });
    // A group whose ingredients all sit on a declaration line lost its steps to another
    // section, and its quantities may sit on another group's mentions there. A group no source
    // instruction follows (a decoration list, the last group of a post) had none to lose. In a
    // method every list shares, a group keeps only its declaration line: each of its
    // ingredients is then referenced (`@&`) in a later method step, or the review records why
    // the method's text does not say which group's ingredient it names.
    //
    // Gram ties a reference to an id, never to one of its definitions: two groups may declare
    // the same id, and each declaration then needs a reference of its own. A reference of an id
    // a single declaration line holds before it goes to that declaration, each declaration
    // taking the first later reference no earlier one took. A reference of an id several
    // declaration lines hold before it names only the one whose quantity its text states
    // (`statedDeclaration`, the generator's rule), and none when its text states no single one:
    // reading order is no evidence of which group it names.
    //
    // A review entry exempts one unreferenced list line, and only when the method leaves a
    // mention of one of its names as text: the generator records a line once per group holding
    // it, so an entry is tied to a declaration by count, the n-th entry of a line text to its
    // n-th unreferenced occurrence in reading order.
    const ambiguous = new Map<string, number>();
    for (const x of review.interpretations) if (x.as === SHARED_METHOD_AMBIGUOUS) ambiguous.set(x.source, (ambiguous.get(x.source) ?? 0) + 1);
    const leftAsText = mentionedAsText(method, allUsages, listLines.flatMap((l) => listItems(l.parsed, pack).map((item) => item.name)), pack);
    const referenced = new Set<CompiledUsage>();
    const taken = new Set<CompiledUsage>();
    /** Whether the reference at `k` may name the declaration `usage`. */
    const names = (reference: CompiledUsage, k: number, usage: CompiledUsage) => {
      const candidates = allUsages.filter((d, j) => j < k && !d.reference && d.declaration && d.id === reference.id);
      if (candidates.length < 2) return true;
      const quantities = candidates.map((d) => listedQuantity.get(d) ?? { amount: null, unit: null });
      const owner = statedDeclaration(reference.before, quantities, pack);
      return owner !== null && candidates[owner] === usage;
    };
    for (const [at, usage] of allUsages.entries()) {
      if (usage.reference || !usage.declaration) continue;
      const reference = allUsages.find((u, k) => k > at && u.reference && u.id === usage.id && u.step !== null && !taken.has(u) && names(u, k, usage));
      if (reference === undefined) continue;
      taken.add(reference);
      referenced.add(usage);
    }
    /**
     * The list lines of the group neither referenced later nor exempted by a review entry, in
     * list order; consumes the review entries it exempts with, so it runs once per group.
     */
    const unreferencedLater = (group: number) => {
      const unreferenced = new Set((pairedOf[group] ?? []).flatMap(({ raw, usage }) => (usage !== null && referenced.has(usage) ? [] : [raw])));
      const lines: string[] = [];
      for (const raw of unreferenced) {
        const left = ambiguous.get(raw) ?? 0;
        const names = listItems(pack.parseIngredientLine(raw), pack).map((item) => item.name);
        if (left > 0 && names.some((n) => leftAsText.has(n))) ambiguous.set(raw, left - 1);
        else lines.push(raw);
      }
      return lines;
    };
    // The error names the list lines to place: in a shared method, those no later step
    // references; otherwise every line of the group, none of which a step uses.
    sectionsByGroup.forEach((sections, i) => {
      const stepsFollow = seg.groups.slice(i).some((g) => g.body.length > 0);
      if (sections.size === 0 || groupsInSteps.has(i) || !stepsFollow) return;
      const unused = seg.sharedMethod ? unreferencedLater(i) : [...new Set((pairedOf[i] ?? []).map(({ raw }) => raw))];
      if (seg.sharedMethod && unused.length === 0) return;
      const lead = seg.sharedMethod ? 'no later step references' : 'no step uses';
      errors.push({
        code: 'group-without-steps',
        source: seg.groups[i]?.heading?.text ?? `group ${i + 1}`,
        ...(unused.length > 0 ? { detail: `${lead}: ${unused.join('; ')}` } : {}),
      });
    });
  }

  // A quantity must not contradict the one the step text states right before its mention
  // (`contradictingQuantity`, the rule the generator avoids too).
  for (const u of allUsages) {
    const stated = contradictingQuantity(u.before, compiledAmount(u.qty), u.unit, pack);
    if (stated) {
      errors.push({
        code: 'quantity-contradicts-text',
        source: u.name,
        detail: `${u.id}: text says "${stated.text}", got ${JSON.stringify([u.qty, u.unit])}`,
      });
    }
  }

  // A mention left as text must not state a quantity contradicting its list line either
  // (`contradictingQuantity` again): a later "300 g de beurre" for a list's "200 g de beurre"
  // escapes the check on usages. When several list lines name the ingredient, the mention
  // contradicts only if it contradicts each of them; which quantity is right is not guessed. A
  // mention followed by the "of" word may name a longer ingredient no list line holds ("beurre
  // de cacahuète"): it is not read.
  const listed = new Map<string, { id: string; amount: CompiledAmount; unit: string | null; shown: string }[]>();
  for (const l of listLines) {
    const items = listItems(l.parsed, pack);
    l.ids.forEach((id, i) => {
      const name = (l.ids.length === items.length ? items[i]?.name : undefined) ?? l.parsed.name;
      const q = statedFor(l, id);
      const known = listed.get(name) ?? [];
      listed.set(name, [...known, { id, amount: listAmount(q.amount, pack), unit: q.unit, shown: [q.amount, q.unit].filter(Boolean).join(' ') }]);
    });
  }
  const plain = textOnly(method, allUsages);
  for (const span of mentionSpans(plain, [...listed.keys()], pack)) {
    const text = normalizeTypography(plain[span.line] ?? '');
    const lead = text.slice(0, span.at);
    const next = /^\s+(\S+)/u.exec(text.slice(span.at + span.written.length))?.[1] ?? '';
    if (pack.vocabulary.ofWord.test(next) || pack.vocabulary.elidedOf.test(next)) continue;
    // A name the qualifier next to the mention excludes ("le sucre glace" for "sucre en
    // poudre") is not the one it names: its quantity is not compared.
    const after = text.slice(span.at + span.written.length);
    const named = span.names.filter((n) => contradictingQualifier(n, span.written, lead, after, pack) === null);
    const lines = named.flatMap((n) => listed.get(n) ?? []);
    const stated = lines.map((q) => contradictingQuantity(lead, q.amount, q.unit, pack));
    const [first] = stated;
    if (!first || stated.some((s) => s === null)) continue;
    errors.push({
      code: 'mention-contradicts-list',
      source: span.written,
      detail: `${[...new Set(lines.map((q) => q.id))].join(', ')}: method step ${span.line + 1} of ${method.length} says "${first.text}", the list says ${lines.map((q) => JSON.stringify(q.shown)).join(', ')}`,
    });
  }

  // A mention shortening its ingredient's name must not sit next to a qualifier naming another
  // kind of it (`contradictingQualifier`, the rule the generator avoids too): "le sucre glace"
  // linked to caster sugar swaps two ingredients.
  for (const u of allUsages) {
    const name = compiled ? rawIngredientName(compiled, u.id) : null;
    const qualifier = name === null ? null : contradictingQualifier(name, u.name, u.before, u.after, pack);
    if (qualifier !== null) {
      errors.push({ code: 'qualifier-contradicts-name', source: u.name, detail: `${u.id}: shown as "${u.name}" next to "${qualifier}"` });
    }
  }

  const extras = new Set(review.extraIngredients.map((e) => e.id));
  const unpaired = new Set(remaining);
  // Ids whose quantity the review declared on a line: the reviewer accounts for their usages.
  const declaredQuantity = new Set(listLines.flatMap((l) => (l.override ? l.ids : [])));
  for (const u of allUsages) {
    if (consumed.has(u)) continue;
    if (unpaired.has(u)) {
      // A declared extra comes from the instruction text, so it may not carry an amount.
      if (extras.has(u.id) && compiledAmount(u.qty) === null) continue;
      errors.push({ code: 'ingredient-added', detail: u.id });
      continue;
    }
    // A reference, or the definition a "+" line paired with, holding an amount no source line
    // accounts for: a declared extra never carries one, and a "+" line already reported short
    // names the gap itself.
    if (compiledAmount(u.qty) === null || failedIds.has(u.id) || declaredQuantity.has(u.id)) continue;
    errors.push({ code: 'ingredient-added', detail: `${u.id}: ${JSON.stringify([u.qty, u.unit])} accounted for by no source line` });
  }

  // An alias showing another word than its ingredient's needs the mapping declared.
  const declaredIds = new Set(Object.values(review.ingredientIds).flat());
  for (const section of compiled?.sections ?? []) {
    for (const step of stepsOf(section)) {
      for (const t of step.content) {
        const u = ingredientToken(t, section);
        if (!u || u.alias === null || !compiled) continue;
        const name = ingredientName(compiled, u.id);
        if (name === null || declaredIds.has(u.id) || aliasRelated(u.alias, name, pack)) continue;
        errors.push({ code: 'alias-unrelated', source: u.alias, detail: u.id });
      }
    }
  }

  return { source: ingredientLines.length, matched, reinterpreted };
}

/**
 * Timers. A step pointing back to a duration already given must not time it again: Gram would
 * add it twice to the total time. A duration repeated without such a determiner is a second
 * step and stays timed. A duration per unit of mass or length is a rate: Gram would add it
 * once to the total time, so it is never timed.
 */
function checkTimers(ctx: CheckContext) {
  const { pack, compiled, errors } = ctx;
  const seen: CompiledTimer[] = [];
  for (const t of compiled ? compiledTimers(compiled) : []) {
    const before = normalizeTypography(t.before);
    const earlier = seen.find((e) => Math.abs(e.minutes - t.minutes) < 1e-9);
    if (earlier && pack.vocabulary.timerBackReference.test(before)) {
      errors.push({
        code: 'timer-back-reference',
        source: `${before.trim().split(/\s+/).slice(-3).join(' ')} ${t.raw}`,
        detail: `${t.raw} already timed as ${earlier.raw}`,
      });
    }
    seen.push(t);
    const rate = pack.vocabulary.ratePer.exec(normalizeTypography(t.after));
    if (rate) errors.push({ code: 'timer-rate', source: `${t.raw} ${rate[0].trim()}`, detail: `${t.raw} is a rate, not a duration` });
  }
}

/**
 * Source lines, in order: each one found in the Gram text (after the declared rewrites), in
 * the article, in the frontmatter, or declared interpreted or dropped. The Gram text between
 * the lines found must be declared as additions.
 */
function checkLines(ctx: CheckContext): Pick<FaithfulnessReport, 'lines' | 'rewritesApplied'> {
  const { input, compiled, seg, errors } = ctx;
  const { review } = input;
  const rewritesApplied: Record<string, number> = {};
  const rewrites = review.rewrites.map((r) => ({ key: r.from, from: normalizeTypography(r.from), to: normalizeTypography(r.to) }));
  const rewrite = (text: string) =>
    rewrites.reduce((acc, r) => {
      const n = acc.split(r.from).length - 1;
      if (n > 0) rewritesApplied[r.key] = (rewritesApplied[r.key] ?? 0) + n;
      return acc.split(r.from).join(r.to);
    }, normalizeTypography(text));

  // Section titles followed by their steps and comments, in document order.
  const gramText = squash(
    compiled
      ? compiled.sections.map((s) => (s.title ?? '') + readingOrder({ ...compiled, sections: [s] }).map((i) => i.text).join('')).join('')
      : '',
  );
  const article = squash(markdownToText(input.articleMarkdown));
  const metaValues = squash(
    Object.values(compiled?.meta ?? {})
      .flat()
      .join('\n'),
  );
  const dropped = new Set(review.dropped.map((d) => squash(d.source)));
  const interpreted = new Set(review.interpretations.map((i) => squash(i.source)));
  const movedToArticle = new Set(review.movedToArticle.map((m) => squash(m.source)));

  const lines: FaithfulnessReport['lines'] = [
    ...seg.intro.filter((l) => l.text).map((l) => ({ role: 'intro' as const, text: l.text, location: null })),
    ...seg.groups.flatMap((g) => [
      ...(g.heading ? [{ role: 'heading' as const, text: g.heading.text, location: null }] : []),
      ...g.body.filter((l) => l.text).map((l) => ({ role: 'step' as const, text: l.text, location: null })),
    ]),
    ...seg.outro.filter((l) => l.text).map((l) => ({ role: 'outro' as const, text: l.text, location: null })),
  ];

  let cursor = 0;
  const gaps: string[] = [];
  for (const line of lines) {
    const raw = squash(line.text);
    const needle = squash(rewrite(line.text));
    let location: LineLocation | null = null;
    // Interpretations cover headings and yields. An instruction is checked like any step: an
    // instruction once read as a list heading would vanish behind it. Editorial text after the
    // last step belongs to the article: kept as a step, it needs that reading declared.
    if (dropped.has(raw)) location = 'dropped';
    else if (interpreted.has(raw) && line.role !== 'step' && line.role !== 'outro') location = 'interpreted';
    else {
      const at = needle ? gramText.indexOf(needle, cursor) : -1;
      if (at >= 0) {
        gaps.push(gramText.slice(cursor, at));
        cursor = at + needle.length;
        location = 'gram';
        if (line.role === 'outro' && !interpreted.has(raw)) errors.push({ code: 'editorial-in-steps', source: line.text });
      } else if (article.includes(raw)) {
        location = 'article';
        // An instruction leaving the recipe for the editorial text is a decision to declare, and
        // so is the outro: the segmentation's reading of it is no declaration.
        if ((line.role === 'step' || line.role === 'outro') && !movedToArticle.has(raw)) errors.push({ code: 'step-moved-undeclared', source: line.text });
      } else if (metaValues.includes(raw)) location = 'frontmatter';
    }
    if (location === null) errors.push({ code: interpreted.has(raw) ? 'step-interpreted' : 'line-missing', source: line.text });
    line.location = location;
  }
  gaps.push(gramText.slice(cursor));
  const declared = review.additions.map((a) => squash(a.text)).sort((a, b) => b.length - a.length);
  for (const gap of gaps) {
    const rest = declared.reduce((acc, d) => acc.split(d).join(''), gap);
    if (rest) errors.push({ code: 'text-added', detail: rest });
  }
  return { lines, rewritesApplied };
}

/** A heading that states a yield must leave it in the frontmatter, or declare it lost. */
function checkYield(ctx: CheckContext) {
  const { input, pack, compiled, seg, errors } = ctx;
  const meta = compiled?.meta ?? {};
  const hasYield = 'portions' in meta || 'makes' in meta;
  const dropped = new Set(input.review.dropped.map((d) => squash(d.source)));
  for (const g of seg.groups) {
    const heading = g.heading?.text;
    if (!heading || !Object.keys(pack.yieldOf(heading)).length) continue;
    if (!hasYield && !dropped.has(squash(heading))) errors.push({ code: 'yield-missing', source: heading });
  }
}

/**
 * Every image of the post (the heading's paragraph may hold one too) is in the article, under
 * its URL or under the local file the resolver gives it.
 */
function checkImages(ctx: CheckContext): FaithfulnessReport['images'] {
  const { input, resolveImage, seg, errors } = ctx;
  const images = seg.intro
    .concat(seg.groups.flatMap((g) => [...(g.heading ? [g.heading] : []), ...g.body]), seg.outro)
    .flatMap((l) => l.images)
    .map((img) => {
      const file = resolveImage(img.src);
      return { src: img.src, found: input.articleMarkdown.includes(img.src) || (file !== null && input.articleMarkdown.includes(`](${file})`)) };
    });
  for (const img of images) if (!img.found) errors.push({ code: 'image-missing', detail: img.src });
  return images;
}

/**
 * Every http(s) or relative target of a text link survives somewhere, under its URL or under
 * the corpus path the link resolver rewrites it to, or is declared dropped. A relative target
 * survives under the absolute URL the resolver gives it; one it cannot resolve (or with no
 * resolver) is never written, and not checked.
 */
function checkLinks(ctx: CheckContext) {
  const { input, resolveImage, resolveLink, errors } = ctx;
  const droppedText = new Set(input.review.dropped.map((d) => d.source.trim()));
  const kept = `${input.gramSource}\n${input.articleMarkdown}`;
  const hrefs = new Set(
    input.lines
      .flatMap((l) => l.links.map((k) => k.href.trim()))
      .filter((h) => /^https?:\/\//i.test(h) || relativeReference(h) !== null),
  );
  for (const href of hrefs) {
    const target = resolveLink(href);
    const relative = relativeReference(href) !== null;
    if (relative && target === null) continue;
    const url = !relative ? href : target !== null && /^https?:/i.test(target) ? target : null;
    const file = url === null ? null : resolveImage(url);
    const found =
      (url !== null && kept.includes(url)) || (file !== null && kept.includes(`](${file})`)) || (target !== null && kept.includes(`](${target})`));
    if (!found && !droppedText.has(href)) errors.push({ code: 'link-missing', detail: href });
  }
}

/** A `---` block opening a Markdown document. */
const LEADING_FRONTMATTER = /^---\n[\s\S]*?\n---\n/;

/**
 * Checks a Gram draft and its article against the source post. Checks run in a fixed order
 * (toolchain, ingredients, timers, lines, yields, images, links), read the same `CheckContext`,
 * append to one error list and fill their own report fields.
 */
export function checkFaithfulness(input: FaithfulnessInput, options: FaithfulnessOptions): FaithfulnessReport {
  const errors: FaithfulnessError[] = [];
  const tc = checkToolchain(input, errors);
  const ctx: CheckContext = {
    // The article's frontmatter repeats the post's metadata (source URL, featured image): it
    // keeps no source line, image or link of the body.
    input: { ...input, articleMarkdown: input.articleMarkdown.replace(LEADING_FRONTMATTER, '') },
    pack: options.pack,
    resolveImage: options.resolveImage,
    resolveLink: options.resolveLink ?? (() => null),
    compiled: tc.compiled,
    seg: segmentPost(input.lines, options.pack),
    errors,
  };
  const ingredients = checkIngredients(ctx);
  checkTimers(ctx);
  const { lines, rewritesApplied } = checkLines(ctx);
  checkYield(ctx);
  const images = checkImages(ctx);
  checkLinks(ctx);
  return {
    errors,
    toolchain: { parsed: tc.compiled !== null, formatted: tc.formatted, warnings: tc.warnings },
    ingredients,
    lines,
    images,
    rewritesApplied,
  };
}
