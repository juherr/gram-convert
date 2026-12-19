import type { ComposedCompilationResult } from '@gram-lang/modules';
import type { Diagnostic, ExportResult, Loss } from './result.js';

/**
 * The contract between `gram-convert` and the adapters it loads (ADR-0001 "Two CLIs"). An adapter
 * package exports `gramConvertAdapter`; `gram-convert` refuses one whose `contract` is not
 * `CONVERT_CONTRACT` (exit code 4). Adapters are not `gram-convert`'s dependencies, so the
 * contract lives here, in the package both depend on.
 */
export const CONVERT_CONTRACT = 1;

/** One command-line option of an adapter, in the terms of `node:util` `parseArgs`. */
export interface AdapterOption {
  type: 'string' | 'boolean';
  multiple?: boolean;
  /** The value's placeholder and meaning, for the usage text (`<url>  canonical URL of the page`). */
  description: string;
}

/** The values `parseArgs` gives for an adapter's options. */
export type AdapterValues = Readonly<Record<string, string | boolean | (string | boolean)[] | undefined>>;

/** An invalid option value: `gram-convert` reports it as invalid usage (exit code 2). */
export class AdapterUsageError extends Error {
  override readonly name = 'AdapterUsageError';
}

export interface ExportAdapter {
  contract: typeof CONVERT_CONTRACT;
  direction: 'export';
  /** The format name of the command line (`gram-convert export <format>`). */
  format: string;
  options: Readonly<Record<string, AdapterOption>>;
  /** Exports a composed recipe; throws an `AdapterUsageError` for an invalid option value. */
  export(recipe: ComposedCompilationResult, values: AdapterValues): ExportResult<unknown>;
}

/**
 * What an import adapter gives `gram-convert`: the shape every import entry point returns
 * (`ImportResult` of `import-core`), seen from the dispatcher, which needs only these fields.
 */
export type ImportOutcome =
  | { status: 'failed'; diagnostics: Diagnostic[]; losses: Loss[] }
  | {
      status: 'converted';
      gram: string;
      article?: string;
      validity: 'valid' | 'invalid';
      fidelity: 'faithful' | 'unfaithful' | 'unchecked';
      diagnostics: Diagnostic[];
      losses: Loss[];
    };

export interface ImportAdapter {
  contract: typeof CONVERT_CONTRACT;
  direction: 'import';
  /** The format name of the command line (`gram-convert import <format>`). */
  format: string;
  options: Readonly<Record<string, AdapterOption>>;
  /** Imports a source given as its text; throws an `AdapterUsageError` for an invalid option value. */
  import(input: string, values: AdapterValues): ImportOutcome;
}
