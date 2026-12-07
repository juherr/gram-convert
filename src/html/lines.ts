import { parseFragment } from 'parse5';

export type Mark = 'em' | 'strong' | 'underline';

export interface LineImage {
  src: string;
  alt: string;
  /** Target of the enclosing link, usually the full-size image. */
  href: string | null;
}

export interface LineLink {
  href: string;
  text: string;
}

/**
 * One visual line of a classic-editor WordPress post: WordPress turns raw
 * newlines into `<br>`/`<p>` at render time, so a newline, a `<br>` and a block
 * element all end a line.
 */
export interface Line {
  text: string;
  /** Marks that cover every non-blank character of the line, sorted. */
  marks: Mark[];
  links: LineLink[];
  images: LineImage[];
  /** Index of the paragraph (block element or blank-line separated run). */
  paragraph: number;
  /** Whether the line comes from an HTML list item (`<li>`), whatever its text. */
  listItem: boolean;
  /**
   * Kind of the nearest list enclosing a list item: `ordered` for `<ol>`, `unordered` for
   * `<ul>`. Absent on a line that is not a list item, and on an item outside any list.
   */
  list?: ListKind;
}

export type ListKind = 'ordered' | 'unordered';

interface P5Node {
  nodeName: string;
  value?: string;
  attrs?: { name: string; value: string }[];
  childNodes?: P5Node[];
}

/** Elements that end a line and a paragraph; with `br`, all that splits a text. */
export const BLOCKS: ReadonlySet<string> = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'ul', 'ol', 'blockquote', 'table', 'tr']);
/** Elements whose content never reaches a line. */
export const SKIP: ReadonlySet<string> = new Set(['script', 'style', 'noscript', 'iframe', 'template', 'object', 'embed']);

const attr = (n: P5Node, name: string) => n.attrs?.find((a) => a.name === name)?.value ?? null;

function marksOf(n: P5Node): Mark[] {
  switch (n.nodeName) {
    case 'strong':
    case 'b':
      return ['strong'];
    case 'em':
    case 'i':
      return ['em'];
    case 'u':
      return ['underline'];
    case 'span':
      return /text-decoration:\s*underline/i.test(attr(n, 'style') ?? '') ? ['underline'] : [];
    default:
      return [];
  }
}

interface Segment {
  text: string;
  marks: Set<Mark>;
}

export function htmlToLines(html: string): Line[] {
  const lines: Line[] = [];
  let segments: Segment[] = [];
  let links: LineLink[] = [];
  let images: LineImage[] = [];
  let paragraph = 0;
  let paragraphHasContent = false;
  /** Number of `<li>` elements being walked: a line flushed inside one is a list item. */
  let listDepth = 0;
  /** Kinds of the `<ul>`/`<ol>` elements being walked, the nearest last. */
  const listKinds: ListKind[] = [];
  /** Anchor being walked, and where its text starts among the current line's segments. */
  let openLink: { href: string; start: number } | null = null;

  const linkText = (start: number) => segments.slice(start).map((s) => s.text).join('').replace(/\s+/g, ' ').trim();

  const flushLine = () => {
    // A line break inside an anchor ends the line: the anchor's text so far is linked on it.
    if (openLink) {
      const text = linkText(openLink.start);
      if (text) links.push({ href: openLink.href, text });
      openLink.start = 0;
    }
    const text = segments.map((s) => s.text).join('').replace(/\s+/g, ' ').trim();
    if (text || images.length > 0) {
      const covering = segments.filter((s) => s.text.trim() !== '');
      const marks = (['em', 'strong', 'underline'] as Mark[]).filter(
        (m) => covering.length > 0 && covering.every((s) => s.marks.has(m)),
      );
      const listItem = listDepth > 0;
      const list = listItem ? listKinds.at(-1) : undefined;
      lines.push({ text, marks, links, images, paragraph, listItem, ...(list ? { list } : {}) });
      paragraphHasContent = true;
    }
    segments = [];
    links = [];
    images = [];
  };

  const breakParagraph = () => {
    flushLine();
    if (paragraphHasContent) {
      paragraph++;
      paragraphHasContent = false;
    }
  };

  const walk = (node: P5Node, marks: Set<Mark>, href: string | null) => {
    const name = node.nodeName;
    if (SKIP.has(name) || name === '#comment') return;
    if (name === '#text') {
      const parts = (node.value ?? '').replace(/ /g, ' ').split(/\r?\n/);
      parts.forEach((part, idx) => {
        if (idx > 0) {
          // A blank line (two consecutive newlines) separates paragraphs.
          const lineIsEmpty = segments.every((s) => s.text.trim() === '') && images.length === 0;
          if (lineIsEmpty) breakParagraph();
          else flushLine();
        }
        if (part) segments.push({ text: part, marks: new Set(marks) });
      });
      return;
    }
    if (name === 'br') {
      flushLine();
      return;
    }
    if (name === 'img') {
      images.push({ src: attr(node, 'src') ?? '', alt: attr(node, 'alt') ?? '', href });
      return;
    }
    const isBlock = BLOCKS.has(name);
    if (isBlock) breakParagraph();
    const isItem = name === 'li';
    if (isItem) listDepth++;
    // Pushed after the opening break and popped after the closing one, so the text of an outer
    // item around a nested list keeps the outer kind.
    const kind: ListKind | null = name === 'ol' ? 'ordered' : name === 'ul' ? 'unordered' : null;
    if (kind) listKinds.push(kind);
    const childMarks = new Set([...marks, ...marksOf(node)]);
    const childHref = name === 'a' ? attr(node, 'href') : href;
    const anchor = name === 'a' && childHref ? { href: childHref, start: segments.length } : null;
    const outer = openLink;
    if (anchor) openLink = anchor;
    for (const child of node.childNodes ?? []) walk(child, childMarks, childHref);
    if (anchor) {
      const text = linkText(anchor.start);
      if (text) links.push({ href: anchor.href, text });
      openLink = outer;
    }
    if (isBlock) breakParagraph();
    if (isItem) listDepth--;
    if (kind) listKinds.pop();
  };

  const root = parseFragment(html) as unknown as P5Node;
  for (const child of root.childNodes ?? []) walk(child, new Set(), null);
  flushLine();
  return lines;
}
