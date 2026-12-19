/**
 * The result vocabulary every adapter shares, in both directions: located diagnostics and the
 * losses a conversion reports instead of dropping them silently.
 */

export type Severity = 'error' | 'warning' | 'info';

/** Where a diagnostic or a loss points, in the source or in a Gram file. */
export type SourceLocation =
  /** A line of an unstructured source (`Line[]`), counted from 0. */
  | { kind: 'line'; index: number }
  /** A JSON Pointer into a structured source. */
  | { kind: 'pointer'; pointer: string }
  /**
   * A Gram file, generated or exported; line and column counted from 1. `uri` names the file of
   * a composed recipe (the entry or one of its `@use` modules), as its `ModuleHost` names it.
   */
  | { kind: 'gram'; line: number; column: number; uri?: string }
  /** A whole Gram file, when Gram gives no position in it. */
  | { kind: 'gram'; uri: string };

export interface Diagnostic {
  code: string;
  severity: Severity;
  message: string;
  location?: SourceLocation;
}

/** Something of the source the output does not carry. */
export interface Loss {
  what: string;
  /** Why, when the record states it apart from `what`. */
  reason?: string;
  location?: SourceLocation;
}

/**
 * What an exporter gives for a compiled recipe: the exported value, or `failed` when it cannot
 * read the model. A field the recipe lacks is not a failure: it stays out of the value, and a
 * value the exporter read but could not carry is a loss.
 */
export type ExportResult<T> =
  | { status: 'exported'; value: T; diagnostics: Diagnostic[]; losses: Loss[] }
  | { status: 'failed'; diagnostics: Diagnostic[]; losses: Loss[] };
