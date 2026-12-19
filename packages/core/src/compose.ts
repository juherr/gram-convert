import type { Warning } from '@gram-lang/kitchen';
import {
  compileComposedGraph,
  loadModuleGraph,
  warningSeverityOf,
  type ComposedCompilationResult,
  type ModuleHost,
} from '@gram-lang/modules';
import type { Diagnostic, SourceLocation } from './result.js';

export type { ComposedCompilationResult, ModuleHost } from '@gram-lang/modules';

/**
 * A recipe composed with its `@use` imports, or why it could not be. `diagnostics` hold every
 * warning of the graph, the composition and the compilation, in that order, with Gram's own
 * severity (`warningSeverityOf`).
 *
 * The fatality policy: `failed` when the module graph could not be loaded whole (a missing or
 * unparsable file, a cycle: any diagnostic of the graph), or when the composition or the
 * compilation reports a diagnostic of severity `error` (an undefined reference, an invalid
 * quantity…), since what Gram compiled is then not what the author meant. Diagnostics of
 * severity `warning` or `info` leave the recipe `composed`, with them.
 */
export type ComposeResult =
  | { status: 'composed'; recipe: ComposedCompilationResult; diagnostics: Diagnostic[] }
  | { status: 'failed'; diagnostics: Diagnostic[] };

/**
 * Loads the module graph of `entry` through `host`, then composes and compiles it as the Gram
 * CLI does (`loadModuleGraph`, then `compileComposedGraph`, which runs `composeRecipe`,
 * `compile` and `finalizeComposed`). The host is the caller's: this package reads no file. A
 * recipe without `@use` comes out as a one-module composition.
 */
export async function composeRecipe(entry: string, host: ModuleHost): Promise<ComposeResult> {
  const sources = new Map<string, string>();
  const recording: ModuleHost = {
    resolve: (specifier, fromUri) => host.resolve(specifier, fromUri),
    read: async (uri) => {
      const source = await host.read(uri);
      sources.set(uri, source);
      return source;
    },
  };
  const graph = await loadModuleGraph(entry, recording);
  const located = (warning: Warning): Diagnostic => diagnosticOf(warning, sources);
  if (graph.diagnostics.length > 0) return { status: 'failed', diagnostics: graph.diagnostics.map(located) };
  const { composed, compiled } = compileComposedGraph(graph);
  const diagnostics = dedupe([...composed.warnings, ...compiled.warnings]).map(located);
  if (diagnostics.some((diagnostic) => diagnostic.severity === 'error')) return { status: 'failed', diagnostics };
  return { status: 'composed', recipe: compiled, diagnostics };
}

/** `compileComposedGraph` copies the composition's warnings into the compiled ones. */
function dedupe(warnings: readonly Warning[]): Warning[] {
  const seen = new Set<string>();
  return warnings.filter((warning) => {
    const key = JSON.stringify([warning.code, warning.message, warning.uri, warning.loc?.start, warning.item]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function diagnosticOf(warning: Warning, sources: ReadonlyMap<string, string>): Diagnostic {
  const diagnostic: Diagnostic = { code: warning.code, severity: warningSeverityOf(warning.code), message: warning.message };
  const uri = warning.loc?.uri ?? warning.uri;
  const location = locationOf(warning.loc?.start, uri, uri === undefined ? undefined : sources.get(uri));
  if (location) diagnostic.location = location;
  return diagnostic;
}

/** Line and column, from 1, of a UTF-16 offset into `source`. */
function locationOf(offset: number | undefined, uri: string | undefined, source: string | undefined): SourceLocation | undefined {
  if (uri === undefined) return undefined;
  if (offset === undefined || source === undefined) return { kind: 'gram', uri };
  const before = source.slice(0, offset).split('\n');
  return { kind: 'gram', uri, line: before.length, column: (before.at(-1) ?? '').length + 1 };
}
