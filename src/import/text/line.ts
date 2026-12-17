/**
 * The unstructured source the text engine reads: one visual line of text with its marks, links,
 * images and list context. A source adapter produces it (`htmlToLines` for HTML).
 */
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
