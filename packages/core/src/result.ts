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
  /** A Gram file, generated or exported; line and column counted from 1. */
  | { kind: 'gram'; line: number; column: number };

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
