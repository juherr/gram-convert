import type { Line } from '../html/lines.js';
import type { LanguagePack } from '../language/types.js';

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
  /** Texts of the lines concerned, bullets included. */
  lines: string[];
}

export interface SegmentedPost {
  intro: Line[];
  groups: IngredientGroup[];
  diagnostics: SegmentDiagnostic[];
}

const BULLET = /^[-–•]\s+/;
/** A line of an HTML list, or a line opening with a typed bullet. */
const isListItem = (l: Line) => l.listItem || BULLET.test(l.text);
const stripBullet = (l: Line): Line => ({ ...l, text: l.text.replace(BULLET, '') });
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

/**
 * Whether the ordered list starting at `i` follows an unordered list item at `before` and
 * reads as steps: no list line from `i` to the next line outside a list starts with a
 * quantity, and each reads as a sentence. Nested sub-lists count, so a measured sub-list
 * keeps the whole run where it was. A numbered ingredient list, or a run whose signals
 * disagree, does not read as steps.
 */
/** A sentence that does not start with a quantity. */
const readsAsStep = (l: Line, pack: LanguagePack) => !isShortLabel(l) && pack.parseIngredientLine(l.text).amount === null;

function opensStepListAfterUnorderedList(lines: Line[], before: number, i: number, pack: LanguagePack): boolean {
  if (lines[before]?.list !== 'unordered' || lines[i]?.list !== 'ordered') return false;
  const items: Line[] = [];
  for (let j = i; lines[j]?.listItem; j++) items.push(lines[j] as Line);
  return items.every((l) => readsAsStep(l, pack));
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
  if (opensStepListAfterUnorderedList(lines, i - 1, i + 1, pack)) return false;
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
    const head: Line = { ...line, text: headText, links: line.links.filter((k) => headText.includes(k.text)) };
    const item: Line = {
      ...line,
      text: itemText,
      links: line.links.filter((k) => !headText.includes(k.text)),
      images: [],
    };
    return isHeading([head, item], 0, pack) ? [head, item] : [line];
  });
}

export function segmentPost(source: Line[], pack: LanguagePack): SegmentedPost {
  const lines = splitGluedHeadings(source, pack);
  const intro: Line[] = [];
  const groups: IngredientGroup[] = [];
  const diagnostics: SegmentDiagnostic[] = [];
  let current: IngredientGroup | null = null;
  let inIngredientList = false;
  let strayList: Line[] = [];

  const flushStray = () => {
    if (strayList.length > 0) {
      diagnostics.push({ code: 'list-in-steps', lines: strayList.map((l) => l.text) });
      strayList = [];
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
      if (
        current &&
        inIngredientList &&
        opensStepListAfterUnorderedList(lines, i - 1, i, pack) &&
        !current.ingredients.some((l) => l.list === 'ordered' && readsAsStep(l, pack))
      ) {
        inIngredientList = false;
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
        diagnostics.push({ code: 'list-without-heading', lines: [line.text] });
        return;
      }
      strayList.push(line);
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

  if (groups.length === 0) diagnostics.push({ code: 'no-ingredient-group', lines: [] });
  return { intro, groups, diagnostics };
}
