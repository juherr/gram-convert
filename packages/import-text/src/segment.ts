import { leavesGram } from './leaves-gram.js';
import type { Line } from './line.js';
import type { LanguagePack } from '@wordpress-to-gram/import-core';

/**
 * Structural segmentation of a recipe post: an editorial intro, then one or more groups made
 * of a heading, a dash list of ingredients and the instruction lines that follow it. It does
 * not decide which group a trailing step (an oven step after the last group, say) belongs to.
 */
export interface IngredientGroup {
  heading: Line | null;
  /** Ingredient lines, without the leading bullet. */
  ingredients: Line[];
  /**
   * Lines between this ingredient list and the next heading, after the instruction that
   * introduced the list when there is one.
   */
  body: Line[];
}

export interface SegmentDiagnostic {
  code: 'no-ingredient-group' | 'list-in-steps' | 'list-without-heading';
  /** Texts of the lines concerned, bullets included; for the generator's notes only. */
  lines: string[];
  /**
   * Where the diagnostic sits, no recipe text: `list of 2 lines in the steps of ingredient group
   * 1, method lines 3-4 of 5`, `list of 2 lines before any heading, read as ingredient group 1`
   * or `no ingredient list in the post`.
   */
  detail: string;
}

/** A line after the last step that reads neither as a step nor as editorial text. */
export interface TrailingAmbiguity {
  line: Line;
  /** Its place in the method, e.g. `method line 9 of 9`; no recipe text. */
  detail: string;
}

export interface SegmentedPost {
  intro: Line[];
  groups: IngredientGroup[];
  /**
   * Editorial text after the last step (a note, a variant, a serving suggestion, an aside), taken
   * out of the last group's body in order, image lines between them included.
   */
  outro: Line[];
  /** The closing line the outro stopped at when it could not tell a step from editorial text. */
  trailingAmbiguous: TrailingAmbiguity | null;
  /**
   * Ordered lists right after an ingredient list that were kept as ingredients although some of
   * their lines read as steps; `detail` gives the list's size and group, no recipe text.
   */
  listKindAmbiguous: { detail: string }[];
  /**
   * Every ingredient list comes first and one method serves them all: at least two groups hold
   * ingredients, each one but the last has no step, and the last one has. A heading with no list
   * and no step (one that only introduces the groups below it) is left out.
   */
  sharedMethod: boolean;
  diagnostics: SegmentDiagnostic[];
}

const BULLET = /^[-–•]\s+/;
/** A line of an HTML list, or a line opening with a typed bullet. */
const isListItem = (l: Line) => l.listItem || BULLET.test(l.text);
/**
 * The position, in the lines given to `segmentPost`, of each line the segmentation hands out.
 * `segmentPost` reads a fresh copy of every input line, one per occurrence, and records its
 * position on that copy; every line it derives from one (a bullet stripped, a glued heading
 * split) carries the same position. The copies belong to one call: a line object given twice is
 * two occurrences with their own positions, and a later segmentation of the same lines changes
 * none of them.
 */
const SOURCE_INDEX = new WeakMap<Line, number>();
const derived = (from: Line, line: Line): Line => {
  SOURCE_INDEX.set(line, sourceIndex(from));
  return line;
};
/** The position, among the lines given to `segmentPost`, of the occurrence a segmented line comes from. */
export function sourceIndex(line: Line): number {
  const index = SOURCE_INDEX.get(line);
  if (index === undefined) throw new Error(`line not handed out by segmentPost: ${line.text}`);
  return index;
}
const stripBullet = (l: Line): Line => derived(l, { ...l, text: l.text.replace(BULLET, '') });
const endsWithColon = (l: Line) => /:\s*$/.test(l.text);
/**
 * Emphasis alone makes a heading only for a short label: an emphasised intro sentence that
 * mentions the ingredients ends like a sentence and runs longer. On the export this was
 * ported against, every emphasised line mentioning ingredients without a colon was such a
 * sentence (113-275 characters); real headings without a colon carried none.
 */
const isShortLabel = (l: Line) => l.text.length <= 80 && !/[.!?…]\s*$/.test(l.text);

/** Whether the first list item of `next` starts with a quantity. */
function startsMeasuredList(next: Line | undefined, pack: LanguagePack): boolean {
  return next !== undefined && isListItem(next) && pack.parseIngredientLine(stripBullet(next).text).amount !== null;
}

const unmeasured = (l: Line, pack: LanguagePack) => pack.parseIngredientLine(l.text).amount === null;
/** A sentence that does not start with a quantity. */
const readsAsStep = (l: Line, pack: LanguagePack) => !isShortLabel(l) && unmeasured(l, pack);
const asksToAct = (l: Line, pack: LanguagePack) => pack.vocabulary.instruction.test(l.text);
/** An instruction whose first word is followed by the object it acts on: "Verser dans un moule". */
const confidentStep = (l: Line, pack: LanguagePack) =>
  asksToAct(l, pack) && pack.vocabulary.instructionObject.test(l.text.trim().replace(/^\S+/, ''));

/** How an ordered list after an unordered ingredient list reads. */
type ListAfterIngredients = 'steps' | 'ingredients' | 'ambiguous';

/** Whether a line reads as a sentence or an instruction: the signal of an ambiguous list. */
const signalsStep = (l: Line, pack: LanguagePack) => readsAsStep(l, pack) || asksToAct(l, pack);

/** The list lines from `i` to the next line outside a list, nested sub-lists included. */
function listRun(lines: Line[], i: number): Line[] {
  const items: Line[] = [];
  for (let j = i; lines[j]?.listItem; j++) items.push(lines[j] as Line);
  return items;
}

/**
 * Whether the list run starting at `i` reads as steps: none of its lines starts with a
 * quantity, at least one is an instruction followed by its object, and every line reads as a
 * sentence or every line is an instruction. Nested sub-lists count, so a measured sub-list
 * keeps the whole run where it was.
 */
function readsAsStepList(lines: Line[], i: number, pack: LanguagePack): boolean {
  const items = listRun(lines, i);
  return (
    items.some((l) => confidentStep(l, pack)) &&
    items.every((l) => unmeasured(l, pack)) &&
    (items.every((l) => readsAsStep(l, pack)) || items.every((l) => asksToAct(l, pack)))
  );
}

/**
 * How the ordered list starting at `i` reads when it follows an unordered list item at
 * `before`; null for any other list. It reads as steps when `readsAsStepList` says so. A run
 * that does not read as steps is ambiguous when one of its lines still reads as a sentence or
 * an instruction: a list of ingredient names ending with periods, say.
 */
function readListAfterUnorderedList(lines: Line[], before: number, i: number, pack: LanguagePack): ListAfterIngredients | null {
  if (lines[before]?.list !== 'unordered' || lines[i]?.list !== 'ordered') return null;
  if (readsAsStepList(lines, i, pack)) return 'steps';
  return listRun(lines, i).some((l) => signalsStep(l, pack)) ? 'ambiguous' : 'ingredients';
}

function isHeading(lines: Line[], i: number, pack: LanguagePack): boolean {
  const line = lines[i];
  const next = lines[i + 1];
  if (!line || isListItem(line) || pack.isInstructionLead(line.text)) return false;
  if (pack.mentionsIngredients(line.text) && (endsWithColon(line) || (line.marks.length > 0 && isShortLabel(line)))) {
    return true;
  }
  // A colon line opening a preparation introduces ingredients; one announcing variations
  // introduces a list of instructions. Tell them apart by whether the first item starts with
  // a quantity.
  return endsWithColon(line) && startsMeasuredList(next, pack);
}

/**
 * A heading whose list does not start with a quantity (a preparation whose first item reads
 * "the juice of 2 lemons", a decoration whose items put the quantity last) is still a heading
 * when it carries the emphasis of a group heading already read in the post. Every other colon
 * line before an unmeasured list (a list of cooking variations, of topping ideas) stays a
 * step.
 */
function continuesHeadingStyle(lines: Line[], i: number, groups: IngredientGroup[], pack: LanguagePack): boolean {
  const line = lines[i];
  const next = lines[i + 1];
  if (!line || !next || isListItem(line) || !isListItem(next)) return false;
  if (!endsWithColon(line) || pack.isInstructionLead(line.text) || !isShortLabel(line) || line.marks.length === 0) {
    return false;
  }
  // A method heading between an ingredient list and an ordered list of steps.
  if (readListAfterUnorderedList(lines, i - 1, i + 1, pack) === 'steps') return false;
  return groups.some((g) => g.heading?.marks.some((m) => line.marks.includes(m)));
}

/**
 * A heading whose first list line follows it without a line break (`Ingredients for 4:- 150 g
 * …` in one line) is split back into the heading and that list line. Only a head that reads
 * as a heading in front of that line is split: a step glued to a list of instructions ("divide
 * into 3 bowls:- the first one…") stays whole.
 */
function splitGluedHeadings(lines: Line[], pack: LanguagePack): Line[] {
  return lines.flatMap((line) => {
    const glued = isListItem(line) ? null : /^(.*\S\s*:)\s*([-–•]\s+\S.*)$/.exec(line.text);
    if (!glued) return [line];
    const [, headText = '', itemText = ''] = glued;
    const head: Line = derived(line, { ...line, text: headText, links: line.links.filter((k) => headText.includes(k.text)) });
    const item: Line = derived(line, {
      ...line,
      text: itemText,
      links: line.links.filter((k) => !headText.includes(k.text)),
      images: [],
    });
    return isHeading([head, item], 0, pack) ? [head, item] : [line];
  });
}

export function segmentPost(source: Line[], pack: LanguagePack): SegmentedPost {
  const occurrences = source.map((line, index) => {
    const occurrence: Line = { ...line };
    SOURCE_INDEX.set(occurrence, index);
    return occurrence;
  });
  const lines = splitGluedHeadings(occurrences, pack);
  const intro: Line[] = [];
  const groups: IngredientGroup[] = [];
  const diagnostics: SegmentDiagnostic[] = [];
  let current: IngredientGroup | null = null;
  let inIngredientList = false;
  let strayList: Line[] = [];
  /**
   * The end of the last ordered list read as steps, after an ingredient list or after a line of
   * the steps: its lines are steps already, so they are no list left in the steps.
   */
  let stepsReadUntil = -1;
  const listKindAmbiguous: { detail: string }[] = [];
  /**
   * The ambiguous ordered list being read: its group, numbered, and the index of its first line
   * among that group's ingredients. It is reported once its run of list lines ends, with the
   * number of its lines kept among the ingredients, nested sub-lists included. A later read in
   * the same run (a steps list included) drops it when none of the lines kept so far reads as a
   * sentence or an instruction: the signal lay further on, in the list that read is about. Left
   * alone to the end of its run, every line of the run is kept, the signal among them.
   */
  let ambiguousList: { group: IngredientGroup; number: number; from: number } | null = null;
  const keptLines = (list: NonNullable<typeof ambiguousList>) => list.group.ingredients.slice(list.from);

  /**
   * Each `list-in-steps` diagnostic with its lines and its group, numbered, so the lines moved
   * to the outro leave it before its detail is written.
   */
  const strayDiagnostics: { diagnostic: SegmentDiagnostic; lines: Line[]; group: number }[] = [];

  const flushStray = () => {
    if (strayList.length > 0) {
      const diagnostic: SegmentDiagnostic = { code: 'list-in-steps', lines: strayList.map((l) => l.text), detail: '' };
      diagnostics.push(diagnostic);
      strayDiagnostics.push({ diagnostic, lines: strayList, group: groups.length });
      strayList = [];
    }
    if (ambiguousList !== null) {
      const { length } = keptLines(ambiguousList);
      listKindAmbiguous.push({ detail: `ordered list of ${length} lines after ingredient group ${ambiguousList.number}` });
      ambiguousList = null;
    }
  };

  lines.forEach((line, i) => {
    if (isHeading(lines, i, pack) || continuesHeadingStyle(lines, i, groups, pack)) {
      flushStray();
      current = { heading: line, ingredients: [], body: [] };
      groups.push(current);
      inIngredientList = true;
      return;
    }
    // An instruction introducing a measured list (a spice blend mixed first) is the first step
    // of the group that list opens. After a heading still waiting for its list, it is a step of
    // that heading's group (below).
    if (pack.isInstructionLead(line.text) && startsMeasuredList(lines[i + 1], pack) && !(current && inIngredientList)) {
      flushStray();
      current = { heading: null, ingredients: [], body: [line] };
      groups.push(current);
      inIngredientList = true;
      return;
    }
    if (isListItem(line)) {
      // An ordered list of steps right after the ingredient list ends it: its items go to the
      // steps, like a list after a step line. Once a step-like ordered item was kept among the
      // ingredients (its run disagreed), the rest of the list stays there too.
      if (current && inIngredientList && !current.ingredients.some((l) => l.list === 'ordered' && readsAsStep(l, pack))) {
        const list = readListAfterUnorderedList(lines, i - 1, i, pack);
        if (list !== null && ambiguousList !== null && !keptLines(ambiguousList).some((l) => signalsStep(l, pack))) {
          ambiguousList = null;
        }
        if (list === 'steps') {
          inIngredientList = false;
          stepsReadUntil = i;
          while (lines[stepsReadUntil]?.listItem) stepsReadUntil++;
        } else if (list === 'ambiguous') {
          ambiguousList ??= { group: current, number: groups.length, from: current.ingredients.length };
        }
      }
      if (current && inIngredientList) {
        current.ingredients.push(stripBullet(line));
        return;
      }
      if (!current) {
        // A list before any heading is treated as the ingredient list.
        current = { heading: null, ingredients: [stripBullet(line)], body: [] };
        groups.push(current);
        inIngredientList = true;
        diagnostics.push({ code: 'list-without-heading', lines: [line.text], detail: '' });
        return;
      }
      // An ordered list in the steps that opens after a line outside a list (a method heading)
      // and reads as steps is steps already, not a list left in them.
      if (line.list === 'ordered' && i >= stepsReadUntil && !isListItem(lines[i - 1] as Line) && readsAsStepList(lines, i, pack)) {
        stepsReadUntil = i;
        while (lines[stepsReadUntil]?.listItem) stepsReadUntil++;
      }
      if (i >= stepsReadUntil) strayList.push(line);
      current.body.push(line);
      return;
    }
    flushStray();
    if (current) {
      inIngredientList = inIngredientList && current.ingredients.length === 0;
      current.body.push(line);
    } else {
      intro.push(line);
    }
  });
  flushStray();

  if (groups.length === 0) diagnostics.push({ code: 'no-ingredient-group', lines: [], detail: 'no ingredient list in the post' });
  const unheaded = diagnostics.find((d) => d.code === 'list-without-heading');
  if (unheaded) {
    unheaded.detail = `${listOf(groups[0]?.ingredients.length ?? 0)} before any heading, read as ingredient group 1`;
  }
  const { outro, ambiguous } = splitOutro(groups, pack);
  const method = groups.flatMap((g) => g.body).filter((l) => l.text);
  // A line moved to the outro is no longer in the steps: it leaves its `list-in-steps`, and a
  // diagnostic left without lines is dropped.
  for (const { diagnostic, lines: stray, group } of strayDiagnostics) {
    const kept = stray.filter((l) => !outro.includes(l));
    diagnostic.lines = kept.map((l) => l.text);
    if (kept.length === 0) diagnostics.splice(diagnostics.indexOf(diagnostic), 1);
    else diagnostic.detail = `${listOf(kept.length)} in the steps of ingredient group ${group}${methodLines(kept, method)}`;
  }
  const trailingAmbiguous = ambiguous && { line: ambiguous, detail: `method line ${method.indexOf(ambiguous) + 1} of ${method.length}` };
  return { intro, groups, outro, trailingAmbiguous, listKindAmbiguous, sharedMethod: sharesOneMethod(groups), diagnostics };
}

const listOf = (n: number) => `list of ${n} line${n === 1 ? '' : 's'}`;

/**
 * `, method line 3 of 6` or `, method lines 3-4 of 6`: where the lines sit among the method's
 * lines with text; empty when none of them has text (an image-only list).
 */
function methodLines(lines: Line[], method: Line[]): string {
  const at = lines.map((l) => method.indexOf(l) + 1).filter((n) => n > 0);
  const first = at[0];
  const last = at.at(-1);
  if (first === undefined || last === undefined) return '';
  return first === last ? `, method line ${first} of ${method.length}` : `, method lines ${first}-${last} of ${method.length}`;
}

/** Whether the groups read as `SegmentedPost.sharedMethod`; image-only lines are no step. */
function sharesOneMethod(groups: IngredientGroup[]): boolean {
  const hasSteps = (g: IngredientGroup) => g.body.some((l) => l.text);
  const read = groups.filter((g) => g.ingredients.length > 0 || hasSteps(g));
  const last = read.at(-1);
  return (
    read.length >= 2 &&
    read.every((g) => g.ingredients.length > 0) &&
    read.slice(0, -1).every((g) => !hasSteps(g)) &&
    last !== undefined &&
    hasSteps(last)
  );
}

type TrailingVerdict = 'step' | 'editorial' | 'ambiguous';

const EMPHASIS = (l: Line) => l.marks.includes('em') || l.marks.includes('strong');
/** A line wholly inside parentheses or square brackets, closing punctuation aside. */
const PARENTHESISED = /^\s*(?:\(.*\)|\[.*\])\s*[.!…]*\s*$/;

const EDITORIAL_LEADS = (pack: LanguagePack) => [pack.vocabulary.advicePrefix, pack.vocabulary.editorialLead, pack.vocabulary.variantLead];

/** A lead that labels the line as editorial whatever it asks for: a note, a tip, a variant. */
const opensEditorially = (l: Line, pack: LanguagePack) => EDITORIAL_LEADS(pack).some((lead) => lead.test(l.text));

/** A notes, tips or variants heading: the lead alone, a colon at most after it. */
const isNotesHeading = (l: Line, pack: LanguagePack) =>
  EDITORIAL_LEADS(pack).some((lead) => {
    const m = lead.exec(l.text);
    return m !== null && /^\s*:?\s*$/.test(l.text.slice(m.index + m[0].length));
  });

/** A number: a temperature, a duration or a quantity, facts of the recipe. */
const statesFact = (l: Line, pack: LanguagePack) => /\d/.test(l.text) || new RegExp(pack.vocabulary.fractionCharacter).test(l.text);

/**
 * The text after the first editorial lead of the line, its separating punctuation and the
 * adverbs or negation opening it ("ne pas", "bien") dropped, so an infinitive after them leads.
 */
const afterLead = (l: Line, pack: LanguagePack): Line => {
  const m = EDITORIAL_LEADS(pack)
    .map((lead) => lead.exec(l.text))
    .find((found) => found !== null);
  const rest = m ? l.text.slice(m.index + m[0].length) : l.text;
  return { ...l, text: rest.replace(/^[\s:,;.)]+/, '').replace(pack.vocabulary.instructionModifier, '') };
};

/** An instruction (the infinitive lead tested after the lead itself) or a duration. */
const asksForAction = (l: Line, pack: LanguagePack) =>
  pack.vocabulary.instruction.test(l.text) || pack.vocabulary.durationMention.test(l.text);

/**
 * A modal offering an option, unless the clause before it opens with an instruction, or the line
 * sets a condition of the process ("if the sauce is too thin"): an optional step of this recipe.
 */
const offersOption = (l: Line, pack: LanguagePack) => {
  const m = pack.vocabulary.optionalModal.exec(l.text);
  return m !== null && !pack.vocabulary.instruction.test(m[1] ?? '') && !pack.vocabulary.processCondition.test(l.text);
};

/** Unit conversions and nothing else: "1 cup = 25 cl", several joined by "," or ";". */
const onlyConverts = (l: Line, pack: LanguagePack) => {
  const side = String.raw`(?:${pack.vocabulary.decimalNumber}|${pack.vocabulary.fractionCharacter})\s*(?:\p{L}+\.?\s*){0,3}`;
  const equation = String.raw`${side}=\s*${side}`;
  return new RegExp(String.raw`^\s*${equation}(?:[,;]\s*${equation})*[.!]?\s*$`, 'u').test(l.text);
};

/**
 * How a line after the steps reads, against the lines of its body before it. An ordered list item
 * is a step. A line that cannot live in Gram text (links, Gram-reserved characters) is editorial.
 * A variant lead makes it editorial whatever follows: a variant is not a step of this recipe. So
 * does a modal offering an option, after a note or tip lead too, unless the clause before the
 * modal opens with an instruction. A note or tip lead makes it editorial, unless the text after
 * the lead asks for an action or states a fact (a number): such a line is ambiguous; unit
 * conversions alone after the lead are no fact of the recipe. A first-person marker makes
 * it editorial, unless it asks for an action or states a fact: such a line is ambiguous, under a
 * notes heading too. A notes heading above it makes it editorial, and so does a whole-line aside
 * without a number; with an action, such a line is ambiguous. An emphasis the steps above do not
 * carry, or a paragraph after an ordered list of steps, is too weak alone: such a line is
 * ambiguous. Without any of these, an action (an instruction or a duration) is a step, and
 * anything else is ambiguous.
 */
function trailingVerdict(body: Line[], k: number, pack: LanguagePack): TrailingVerdict {
  const l = body[k] as Line;
  if (l.list === 'ordered') return 'step';
  // The generator moves it to the article whatever it says: it never stops the reading.
  if (leavesGram(l)) return 'editorial';
  if (pack.vocabulary.variantLead.test(l.text)) return 'editorial';
  if (opensEditorially(l, pack)) {
    const rest = afterLead(l, pack);
    if (offersOption(rest, pack) || onlyConverts(rest, pack)) return 'editorial';
    return asksForAction(rest, pack) || statesFact(rest, pack) ? 'ambiguous' : 'editorial';
  }
  if (offersOption(l, pack)) return 'editorial';
  const before = body.slice(0, k).filter((b) => b.text);
  const action = asksForAction(l, pack);
  const firstPerson = pack.vocabulary.firstPerson.test(l.text);
  const editorial =
    firstPerson || before.some((b) => isNotesHeading(b, pack)) || (PARENTHESISED.test(l.text) && !statesFact(l, pack));
  if (editorial) return action || (firstPerson && statesFact(l, pack)) ? 'ambiguous' : 'editorial';
  const weak = (EMPHASIS(l) && before.some((b) => !EMPHASIS(b))) || (!l.listItem && before.some((b) => b.list === 'ordered'));
  return action && !weak ? 'step' : 'ambiguous';
}

/**
 * Splits the editorial text after the last step off the last group's body. Lines are read from
 * the end and join it while they read as editorial; the first step stops the reading, and so does
 * an ambiguous line, which stays and is reported. A notes heading is read like any line, and so
 * are the lines after it: a step after it stops the reading. The first line of the body is never
 * taken: the method keeps a step, and that line is reported when it reads otherwise, whether the
 * lines after it moved or it is the only line of the body, unless it leaves the Gram anyway.
 */
function splitOutro(groups: IngredientGroup[], pack: LanguagePack): { outro: Line[]; ambiguous: Line | null } {
  const last = groups.at(-1);
  const body = last?.body ?? [];
  const texts = body.flatMap((l, i) => (l.text ? [i] : []));
  const first = texts[0];
  if (!last || first === undefined) return { outro: [], ambiguous: null };
  let start = body.length;
  let ambiguous: Line | null = null;
  let stopped = false;
  for (const k of texts.filter((i) => i > first).reverse()) {
    const verdict = trailingVerdict(body, k, pack);
    if (verdict !== 'editorial') {
      if (verdict === 'ambiguous') ambiguous = body[k] as Line;
      stopped = true;
      break;
    }
    start = k;
  }
  // Every line after the first one moves, or the first one is the only one: it stays, reported
  // unless it is a step or the generator moves it to the article anyway.
  const firstIsLast = !stopped && (start < body.length || texts.length === 1);
  const firstLine = body[first] as Line;
  if (firstIsLast && !leavesGram(firstLine) && trailingVerdict(body, first, pack) !== 'step') ambiguous = firstLine;
  last.body = body.slice(0, start);
  return { outro: body.slice(start), ambiguous };
}
