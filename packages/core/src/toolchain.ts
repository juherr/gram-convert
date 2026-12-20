import { formatGram } from '@gram-lang/format';
import { compile } from '@gram-lang/kitchen';
import { getAST } from '@gram-lang/parser';

/**
 * Thin wrapper over the official Gram 1.7 libraries (floor 1.7.1): parse, compile and
 * format a document, turning every failure mode into data instead of throws.
 */
export type Compiled = ReturnType<typeof compile>;

export interface GramDiagnostic {
  code: string;
  message: string;
  item?: string;
}

export interface ToolchainResult {
  /** Present when the document parsed; compile never throws once parsed. */
  compiled: Compiled | null;
  parseError: string | null;
  warnings: GramDiagnostic[];
  /** True when `formatGram` leaves the document byte-identical. */
  formatted: boolean;
  formattedContent: string | null;
}

export function runToolchain(source: string): ToolchainResult {
  let compiled: Compiled | null = null;
  let parseError: string | null = null;
  try {
    compiled = compile(getAST(source));
  } catch (e) {
    parseError = e instanceof Error ? e.message : String(e);
  }
  let formattedContent: string | null = null;
  try {
    formattedContent = formatGram(source).content;
  } catch {
    formattedContent = null;
  }
  return {
    compiled,
    parseError,
    warnings: (compiled?.warnings ?? []).map((w) => ({
      code: w.code,
      message: w.message,
      ...(w.item ? { item: w.item } : {}),
    })),
    formatted: formattedContent === source,
    formattedContent,
  };
}
