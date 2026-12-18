/**
 * The contract of every import entry point (`importHtml`, `importText`, later structured
 * sources): one result shape, whatever the source. Validity (the official toolchain) and
 * fidelity (the source-specific check) are kept apart.
 */
import type { Diagnostic, Loss } from '@wordpress-to-gram/core';
import type { LanguagePack } from './language/types.js';
import type { ImageResolver, LinkResolver, SourceMetadata } from './metadata.js';
import type { ConversionReview } from './review.js';

export interface ImportOptions {
  /** The language of the source; there is no default (`languagePack(code)` resolves one). */
  language: LanguagePack;
  /** What the caller knows beyond the source itself; nothing is assumed when absent. */
  metadata?: SourceMetadata;
  /** Images keep their URL without one. */
  resolveImage?: ImageResolver;
  /** Links are written as found, http(s) ones only, without one. */
  resolveLink?: LinkResolver;
}

/** Where a result was read from; a source adapter's own identifiers stay with that adapter. */
export interface Provenance {
  /** The input format of the entry point (`html`, `lines`). */
  format: string;
  sourceUrl?: string;
}

/**
 * `failed`: no recipe could be read (malformed metadata, an unreadable source, or one without a
 * recipe); blocking. `converted`: a Gram text exists. Two independent statuses qualify it:
 * `validity` is the official toolchain's verdict (it parses, is formatted, carries no warning
 * the review does not accept); `fidelity` is the source-specific check's, on what the source
 * states (ingredients, quantities, steps, timers, images, links), toolchain codes excluded. A
 * result may be `invalid` and `faithful`, or `valid` and `unfaithful`; it is kept for review,
 * never fixed silently. `unchecked` means no fidelity check exists for that source.
 */
export type ImportResult =
  | { status: 'failed'; diagnostics: Diagnostic[]; losses: Loss[] }
  | {
      status: 'converted';
      gram: string;
      /** The editorial article, holding what the recipe cannot carry; absent when empty. */
      article?: string;
      validity: 'valid' | 'invalid';
      fidelity: 'faithful' | 'unfaithful' | 'unchecked';
      review: ConversionReview;
      provenance: Provenance;
      diagnostics: Diagnostic[];
      losses: Loss[];
    };
