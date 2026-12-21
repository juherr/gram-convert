/**
 * The JSON-LD reader: finds the Schema.org `Recipe` of a JSON-LD document and keeps what it
 * states, each value with the JSON Pointer it was read at. It interprets nothing (no ingredient
 * parsing, no duration reading): that is the mapper's. What it cannot carry is a loss, located.
 *
 * It reads compact Schema.org as publishers write it, not expanded JSON-LD: `@context` is not
 * processed, so a term aliased by a context (`"nom"` for `name`) or a property written as a full
 * IRI (`"http://schema.org/name"`) is not read as that property; it is reported as an unmapped
 * property, never dropped. Only `@type` values accept the `schema.org` prefix. Full expansion is
 * left for later.
 *
 * Temporary until Gram ships a library reader keeping `HowToSection` names (gram#468; ADR-0001
 * "Upstream retirement criteria"); the Gram CLI's own reader is internal to its `import` command.
 */
import type { Diagnostic, Loss } from '@gram-convert/core';

/** A text value of the source and where it was read. */
export interface JsonLdText {
  text: string;
  /** JSON Pointer (RFC 6901) into the document the reader was given. */
  pointer: string;
}

/** A `HowToSection`, or a run of steps outside any section (`name` and `pointer` null). */
export interface JsonLdSection {
  name: string | null;
  pointer: string | null;
  steps: JsonLdText[];
}

export type DurationProperty = 'prepTime' | 'cookTime' | 'totalTime';

export interface JsonLdRecipe {
  /** Pointer of the `Recipe` node (`''` for the root). */
  pointer: string;
  name?: JsonLdText;
  description?: JsonLdText;
  ingredients: JsonLdText[];
  sections: JsonLdSection[];
  /** `HowToTip` texts, wherever the instructions hold them. */
  tips: JsonLdText[];
  /** `recipeYield`, each value as written (a number as its decimal text). */
  yields: JsonLdText[];
  durations: Partial<Record<DurationProperty, JsonLdText>>;
  category: JsonLdText[];
  cuisine: JsonLdText[];
  keywords: JsonLdText[];
  authors: JsonLdText[];
  /** Image URLs, from a URL or an `ImageObject`'s `url`. */
  images: JsonLdText[];
  datePublished?: JsonLdText;
  dateModified?: JsonLdText;
  inLanguage?: JsonLdText;
  url?: JsonLdText;
  /** What the recipe states that the reader cannot carry. */
  losses: Loss[];
}

export type ReadResult =
  | { status: 'read'; recipe: JsonLdRecipe; diagnostics: Diagnostic[] }
  | { status: 'failed'; diagnostics: Diagnostic[] };

type Node = Record<string, unknown>;

const SCHEMA = /^(?:https?:\/\/schema\.org\/|schema:)/;
const isNode = (value: unknown): value is Node => typeof value === 'object' && value !== null && !Array.isArray(value);
const typesOf = (node: Node): string[] =>
  (Array.isArray(node['@type']) ? node['@type'] : [node['@type']]).flatMap((t) => (typeof t === 'string' ? [t.replace(SCHEMA, '')] : []));
const isA = (value: unknown, type: string): value is Node => isNode(value) && typesOf(value).includes(type);
const escape = (key: string) => key.replace(/~/g, '~0').replace(/\//g, '~1');
const at = (pointer: string, key: string | number) => `${pointer}/${escape(String(key))}`;
const located = (pointer: string) => ({ kind: 'pointer' as const, pointer });
const show = (value: unknown) => JSON.stringify(value) ?? String(value);
const asList = (value: unknown, pointer: string): [unknown, string][] =>
  Array.isArray(value) ? value.map((item, i) => [item, at(pointer, i)]) : [[value, pointer]];

/** Every node the document holds at its top: itself, the items of an array, its `@graph`. */
function* candidates(value: unknown, pointer: string): Generator<[unknown, string]> {
  yield [value, pointer];
  if (Array.isArray(value)) for (const [i, item] of value.entries()) yield* candidates(item, at(pointer, i));
  else if (isNode(value) && Array.isArray(value['@graph'])) yield* candidates(value['@graph'], at(pointer, '@graph'));
}

/** The properties the reader maps; every other one is a loss, `@`-keywords aside. */
const MAPPED = new Set([
  'name',
  'description',
  'recipeIngredient',
  'recipeInstructions',
  'recipeYield',
  'prepTime',
  'cookTime',
  'totalTime',
  'recipeCategory',
  'recipeCuisine',
  'keywords',
  'author',
  'image',
  'datePublished',
  'dateModified',
  'inLanguage',
  'url',
]);

/** Finds the first `Recipe` of a JSON-LD document (a JSON text or a parsed value) and reads it. */
export function readJsonLd(input: unknown): ReadResult {
  let document = input;
  if (typeof input === 'string') {
    try {
      document = JSON.parse(input);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      return { status: 'failed', diagnostics: [{ code: 'jsonld-unreadable', severity: 'error', message: `not JSON: ${message}` }] };
    }
  }
  const found: [Node, string][] = [];
  for (const [value, pointer] of candidates(document, '')) if (isA(value, 'Recipe')) found.push([value, pointer]);
  const [first, ...others] = found;
  if (!first) {
    const types = [...new Set([...candidates(document, '')].flatMap(([value]) => (isNode(value) ? typesOf(value) : [])))];
    const message = types.length ? `no Schema.org Recipe; the document describes ${types.join(', ')}` : 'no Schema.org Recipe and no typed node';
    return { status: 'failed', diagnostics: [{ code: 'no-recipe', severity: 'error', message }] };
  }
  const diagnostics = others.map(([, pointer]): Diagnostic => ({
    code: 'several-recipes',
    severity: 'warning',
    message: 'another Recipe of the document is not read',
    location: located(pointer),
  }));
  return { status: 'read', recipe: readRecipe(first[0], first[1]), diagnostics };
}

function readRecipe(node: Node, pointer: string): JsonLdRecipe {
  const losses: Loss[] = [];
  const lose = (what: string, reason: string, where: string) => losses.push({ what, reason, location: located(where) });
  /** The text values of a property: strings, and numbers as their decimal text when allowed. */
  const texts = (key: string, what: string, numbers = false): JsonLdText[] => {
    if (!(key in node)) return [];
    return asList(node[key], at(pointer, key)).flatMap(([value, where]): JsonLdText[] => {
      if (typeof value === 'string') return value.trim() === '' ? [] : [{ text: value, pointer: where }];
      if (numbers && typeof value === 'number' && Number.isFinite(value)) return [{ text: String(value), pointer: where }];
      lose(`${what} ${show(value)}`, 'unreadable', where);
      return [];
    });
  };
  /** One text value; the values after the first are losses. */
  const single = (key: string, what: string): JsonLdText | undefined => {
    const [first, ...rest] = texts(key, what);
    for (const r of rest) lose(`${what} ${show(r.text)}`, 'list', r.pointer);
    return first;
  };
  /**
   * Text values, or the named property of the nodes given instead (`Person.name`,
   * `ImageObject.url`); every other property of such a node (an author's `url` or `sameAs`, an
   * image's `caption` or `width`…) is a located loss. So is the type of a node that is not
   * `type` (an `Organization` author): what reads the text takes it for one.
   */
  const named = (key: string, what: string, property: string, type?: string): JsonLdText[] => {
    if (!(key in node)) return [];
    return asList(node[key], at(pointer, key)).flatMap(([value, where]): JsonLdText[] => {
      if (typeof value === 'string' && value.trim() !== '') return [{ text: value, pointer: where }];
      if (isNode(value) && typeof value[property] === 'string' && value[property].trim() !== '') {
        for (const other of Object.keys(value)) {
          if (!other.startsWith('@') && other !== property) lose(`${what} ${other}`, 'unmapped', at(where, other));
        }
        if (type !== undefined && '@type' in value && !isA(value, type)) lose(`${what} @type ${show(value['@type'])}`, 'type', at(where, '@type'));
        return [{ text: value[property], pointer: at(where, property) }];
      }
      lose(`${what} ${show(value)}`, 'unreadable', where);
      return [];
    });
  };

  const ingredients = texts('recipeIngredient', 'ingredient');
  const { sections, tips } = readInstructions(node, pointer, lose);
  const recipe: JsonLdRecipe = {
    pointer,
    ingredients,
    sections,
    tips,
    yields: texts('recipeYield', 'yield', true),
    durations: {},
    category: texts('recipeCategory', 'category'),
    cuisine: texts('recipeCuisine', 'cuisine'),
    keywords: texts('keywords', 'keywords'),
    authors: named('author', 'author', 'name', 'Person'),
    images: named('image', 'image', 'url'),
    losses,
  };
  for (const key of ['prepTime', 'cookTime', 'totalTime'] as const) {
    const value = single(key, key);
    if (value) recipe.durations[key] = value;
  }
  for (const key of ['name', 'description', 'datePublished', 'dateModified', 'inLanguage', 'url'] as const) {
    const value = single(key, key);
    if (value) recipe[key] = value;
  }
  for (const key of Object.keys(node)) {
    if (!key.startsWith('@') && !MAPPED.has(key)) lose(`property ${key}`, 'unmapped', at(pointer, key));
  }
  return recipe;
}

/** The keys the reader reads, by kind of instruction node; `position` is checked apart. */
const STEP_KEYS = new Set(['text', 'name', 'itemListElement']);
const SECTION_KEYS = new Set(['name', 'itemListElement']);
const TIP_KEYS = new Set(['text']);

/** The sections of `recipeInstructions`, and the tips they hold, in document order. */
function readInstructions(
  node: Node,
  pointer: string,
  lose: (what: string, reason: string, where: string) => void,
): { sections: JsonLdSection[]; tips: JsonLdText[] } {
  const sections: JsonLdSection[] = [];
  const tips: JsonLdText[] = [];
  if (!('recipeInstructions' in node)) return { sections, tips };
  const top = (): JsonLdSection => {
    const last = sections.at(-1);
    if (last && last.name === null) return last;
    const section: JsonLdSection = { name: null, pointer: null, steps: [] };
    sections.push(section);
    return section;
  };
  /**
   * Every key of an instruction node the reader does not read is a loss (a step or section
   * `url`, `image`, `description`…). `position` is carried by the reading order when it equals
   * the node's ordinal in its list, counted from 1; otherwise it is a loss too.
   */
  const unread = (node: Node, where: string, what: string, keys: ReadonlySet<string>, ordinal: number) => {
    for (const key of Object.keys(node)) {
      if (key.startsWith('@') || keys.has(key)) continue;
      const value = node[key];
      if (key === 'position' && (value === ordinal || value === String(ordinal))) continue;
      lose(key === 'position' ? `${what} position ${show(value)}` : `${what} ${key}`, key === 'position' ? 'position' : 'unmapped', at(where, key));
    }
  };
  const readStep = (step: Node, where: string, into: () => JsonLdSection, ordinal: number) => {
    unread(step, where, 'step', STEP_KEYS, ordinal);
    const text = typeof step['text'] === 'string' && step['text'].trim() !== '' ? step['text'] : undefined;
    const name = typeof step['name'] === 'string' && step['name'].trim() !== '' ? step['name'] : undefined;
    const children = 'itemListElement' in step ? step['itemListElement'] : undefined;
    if (text !== undefined) {
      into().steps.push({ text, pointer: at(where, 'text') });
      if (name !== undefined && !abbreviates(name, text)) lose(`step name ${show(name)}`, 'stepName', at(where, 'name'));
      // The text wins; children it does not already say are not read, which is a loss.
      if (children !== undefined && !repeats(text, children)) lose(`step itemListElement ${show(children)}`, 'shadowedByText', at(where, 'itemListElement'));
      return;
    }
    if (Array.isArray(children)) {
      const said = shallowTexts(children);
      if (name !== undefined && !(said !== null && abbreviates(name, said.join(' ')))) lose(`step name ${show(name)}`, 'stepName', at(where, 'name'));
      read(children, at(where, 'itemListElement'), into, true);
      return;
    }
    if (name !== undefined) {
      into().steps.push({ text: name, pointer: at(where, 'name') });
      return;
    }
    lose(`instruction ${show(step)}`, 'unreadable', where);
  };
  const read = (value: unknown, where: string, into: () => JsonLdSection, nested: boolean) => {
    for (const [index, [item, itemAt]] of asList(value, where).entries()) {
      const ordinal = index + 1;
      if (typeof item === 'string') {
        // One text holding the whole method: one step per line, as a cook reads it.
        const lines = item.split(/\r?\n/).filter((l) => l.trim() !== '');
        for (const line of lines) into().steps.push({ text: line, pointer: itemAt });
      } else if (isA(item, 'HowToTip')) {
        unread(item, itemAt, 'tip', TIP_KEYS, ordinal);
        if (typeof item['text'] === 'string' && item['text'].trim() !== '') tips.push({ text: item['text'], pointer: at(itemAt, 'text') });
        else lose(`instruction ${show(item)}`, 'unreadable', itemAt);
      } else if (isA(item, 'HowToSection')) {
        const name = typeof item['name'] === 'string' && item['name'].trim() !== '' ? item['name'] : null;
        unread(item, itemAt, 'section', SECTION_KEYS, ordinal);
        if (nested) {
          // Gram sections do not nest: the steps stay in the enclosing section, the name is lost.
          if (name !== null) lose(`section name ${show(name)}`, 'nestedSection', at(itemAt, 'name'));
          read(item['itemListElement'], at(itemAt, 'itemListElement'), into, true);
          continue;
        }
        const section: JsonLdSection = { name, pointer: itemAt, steps: [] };
        sections.push(section);
        read(item['itemListElement'], at(itemAt, 'itemListElement'), () => section, true);
      } else if (isA(item, 'HowToStep') || isA(item, 'HowToDirection')) {
        readStep(item, itemAt, into, ordinal);
      } else {
        lose(`instruction ${show(item)}`, 'unreadable', itemAt);
      }
    }
  };
  read(node['recipeInstructions'], at(pointer, 'recipeInstructions'), top, false);
  return { sections, tips };
}

/**
 * The texts of a step's children, one level down (a string, or a node's `text`, else its
 * `name`); null when one holds none, such as a nested list.
 */
function shallowTexts(children: unknown): string[] | null {
  const texts: string[] = [];
  for (const child of Array.isArray(children) ? children : [children]) {
    if (typeof child === 'string' && child.trim() !== '') texts.push(child);
    else if (isNode(child) && typeof child['text'] === 'string' && child['text'].trim() !== '') texts.push(child['text']);
    else if (isNode(child) && typeof child['name'] === 'string' && child['name'].trim() !== '') texts.push(child['name']);
    else return null;
  }
  return texts;
}

/**
 * Whether a child says nothing but its text: a string, or a `HowToDirection`/`HowToStep` with
 * only a `text` (and a `name` abbreviating it). Any other key (`image`, `url`, nested
 * `itemListElement`…) or a tip is information the step's text cannot stand for.
 */
function plainLeaf(child: unknown): boolean {
  if (typeof child === 'string') return true;
  if (!isNode(child) || !(isA(child, 'HowToDirection') || isA(child, 'HowToStep'))) return false;
  const text = child['text'];
  if (typeof text !== 'string' || text.trim() === '') return false;
  return Object.keys(child).every((key) => {
    if (key.startsWith('@') || key === 'text') return true;
    const name = child[key];
    return key === 'name' && typeof name === 'string' && abbreviates(name, text);
  });
}

/** Whether a step's text already says every one of its children, in order, and they say nothing more. */
function repeats(text: string, children: unknown): boolean {
  if (!(Array.isArray(children) ? children : [children]).every(plainLeaf)) return false;
  const said = shallowTexts(children);
  if (said === null) return false;
  const t = words(text).join(' ');
  let from = 0;
  for (const child of said) {
    const at = ` ${t} `.indexOf(` ${words(child).join(' ')} `, from);
    if (at < 0) return false;
    from = at + 1;
  }
  return true;
}

/** Comparable words of a text: letters and digits, lower-cased. */
const words = (text: string) => text.toLowerCase().normalize('NFC').match(/[\p{L}\p{N}]+/gu) ?? [];

/** Whether a step name only repeats the start of its text (plugins name a step by truncating it). */
function abbreviates(name: string, text: string): boolean {
  const n = words(name);
  const t = words(text);
  return n.length > 0 && n.every((w, i) => t[i] === w || (i === n.length - 1 && (t[i] ?? '').startsWith(w)));
}
