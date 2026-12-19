/**
 * `gram-convert export <format> <file.gram>`: composes the recipe with its `@use` modules, then
 * hands it to the export adapter of `<format>`, loaded with `import()` from the package the
 * static table names. Adapters are not dependencies of this package: the user installs the ones
 * they want next to it (ADR-0001 "Two CLIs"). `main` returns the exit code.
 *
 * Exit codes: 0 for an `exported` result; 1 for an unreadable input or a `failed` result; 2 for
 * invalid usage; 3 when the adapter is not installed; 4 when it is installed but fails to load or
 * does not speak `CONVERT_CONTRACT`. With `--json`, the result (or the failure) is printed on
 * stdout as JSON; without it, the exported value goes to stdout and diagnostics to stderr.
 */
import { dirname, relative, resolve, sep } from 'node:path';
import { parseArgs, type ParseArgsOptionsConfig } from 'node:util';
import { searchProjectRoot } from '@gram-lang/modules/node';
import {
  AdapterUsageError,
  composeRecipe,
  CONVERT_CONTRACT,
  type Diagnostic,
  type ExportAdapter,
  type ExportResult,
  type Loss,
} from '@wordpress-to-gram/core';
import { fileHost } from './host.js';

/** The adapter package of each format. A new adapter gets its line here. */
export const EXPORT_ADAPTERS: Readonly<Record<string, string>> = {
  'schema-org': '@wordpress-to-gram/export-schema-org',
};

export interface MainIo {
  stdout: (s: string) => void;
  stderr: (s: string) => void;
  /** Loads an adapter package; `import()` by default, replaced in tests. */
  load?: (specifier: string) => Promise<unknown>;
}

const USAGE = [
  'Usage: gram-convert export <format> <file.gram> [--json] [<adapter options>]',
  `Formats: ${Object.keys(EXPORT_ADAPTERS).join(', ')}`,
].join('\n');

/** Invalid command line: exit code 2 with the usage. */
class UsageError extends Error {}

/** An adapter that cannot be used: exit code 3 (`adapter-missing`) or 4 (`adapter-broken`). */
class AdapterError extends Error {
  constructor(
    readonly code: 'adapter-missing' | 'adapter-broken',
    readonly pkg: string,
    message: string,
  ) {
    super(message);
  }
}

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export async function main(argv: string[], io: MainIo): Promise<number> {
  const json = argv.includes('--json');
  try {
    const [command, format, ...args] = argv;
    if (command !== 'export') throw new UsageError(command === undefined ? 'missing command' : `unknown command "${command}"`);
    if (format === undefined || format.startsWith('-')) throw new UsageError('missing <format>');
    const pkg = Object.hasOwn(EXPORT_ADAPTERS, format) ? EXPORT_ADAPTERS[format] : undefined;
    if (pkg === undefined) throw new UsageError(`unknown format "${format}"`);
    const adapter = await loadAdapter(pkg, format, io.load ?? ((specifier) => import(specifier)));
    const { file, values } = parseCommand(args, adapter);
    const result = await exportFile(file, adapter, values);
    if (json) io.stdout(`${JSON.stringify(result, null, 2)}\n`);
    else {
      if (result.status === 'exported') io.stdout(`${JSON.stringify(result.value, null, 2)}\n`);
      report(result.diagnostics, result.losses, io);
    }
    return result.status === 'exported' ? 0 : 1;
  } catch (err) {
    if (err instanceof UsageError || err instanceof AdapterUsageError) {
      io.stderr(`gram-convert: ${err.message}\n${USAGE}\n`);
      return 2;
    }
    if (err instanceof AdapterError) {
      if (json) {
        const diagnostic = { code: err.code, severity: 'error', message: err.message, package: err.pkg };
        io.stdout(`${JSON.stringify({ status: 'failed', diagnostics: [diagnostic], losses: [] }, null, 2)}\n`);
      } else io.stderr(`gram-convert: ${err.message}\n`);
      return err.code === 'adapter-missing' ? 3 : 4;
    }
    io.stderr(`gram-convert: ${message(err)}\n`);
    return 1;
  }
}

/**
 * The adapter of `pkg`: missing when `import()` cannot find that very package (one of its own
 * dependencies missing makes it broken), broken when it fails to load or does not match the
 * contract.
 */
async function loadAdapter(pkg: string, format: string, load: (specifier: string) => Promise<unknown>): Promise<ExportAdapter> {
  let module: unknown;
  try {
    module = await load(pkg);
  } catch (err) {
    const code = err instanceof Error && 'code' in err ? err.code : undefined;
    if (code === 'ERR_MODULE_NOT_FOUND' && message(err).includes(`'${pkg}'`)) {
      throw new AdapterError('adapter-missing', pkg, `the ${format} adapter is not installed: npm install ${pkg}`);
    }
    throw new AdapterError('adapter-broken', pkg, `the ${format} adapter (${pkg}) failed to load: ${message(err)}`);
  }
  const adapter = typeof module === 'object' && module !== null && 'gramConvertAdapter' in module ? module.gramConvertAdapter : undefined;
  if (!isExportAdapter(adapter, format)) {
    throw new AdapterError(
      'adapter-broken',
      pkg,
      `${pkg} does not export a gramConvertAdapter for "export ${format}" at contract ${CONVERT_CONTRACT}`,
    );
  }
  return adapter;
}

function isExportAdapter(value: unknown, format: string): value is ExportAdapter {
  return (
    typeof value === 'object' &&
    value !== null &&
    'contract' in value &&
    value.contract === CONVERT_CONTRACT &&
    'direction' in value &&
    value.direction === 'export' &&
    'format' in value &&
    value.format === format &&
    'options' in value &&
    typeof value.options === 'object' &&
    value.options !== null &&
    'export' in value &&
    typeof value.export === 'function'
  );
}

function parseCommand(args: string[], adapter: ExportAdapter) {
  const options: ParseArgsOptionsConfig = { json: { type: 'boolean' } };
  for (const [name, option] of Object.entries(adapter.options)) {
    if (name === 'json') continue;
    options[name] = option.multiple === true ? { type: option.type, multiple: true } : { type: option.type };
  }
  let parsed;
  try {
    parsed = parseArgs({ args, options, allowPositionals: true, strict: true });
  } catch (err) {
    const code = err instanceof Error && 'code' in err ? err.code : undefined;
    if (typeof code === 'string' && code.startsWith('ERR_PARSE_ARGS_')) {
      const lines = Object.entries(adapter.options).map(([name, option]) => `  --${name} ${option.description}`);
      throw new UsageError(`${message(err)}\nOptions of export ${adapter.format}:\n${lines.join('\n')}`);
    }
    throw err;
  }
  const [file, ...extra] = parsed.positionals;
  if (file === undefined || extra.length > 0) {
    throw new UsageError(`expected exactly one <file.gram> argument, got ${parsed.positionals.length}`);
  }
  return { file, values: parsed.values };
}

/**
 * Composes `file` under its project root (the nearest folder holding a `.gram` entry, else the
 * file's own folder), then exports it. Diagnostics carry paths relative to that root.
 */
async function exportFile(file: string, adapter: ExportAdapter, values: Record<string, unknown>): Promise<ExportResult<unknown>> {
  const entry = resolve(file);
  const root = searchProjectRoot(dirname(entry)) ?? dirname(entry);
  const composed = await composeRecipe(entry, fileHost(root));
  const relativize = (diagnostic: Diagnostic): Diagnostic => {
    const location = diagnostic.location;
    if (location?.kind !== 'gram' || location.uri === undefined) return diagnostic;
    return { ...diagnostic, location: { ...location, uri: relative(root, location.uri).split(sep).join('/') } };
  };
  if (composed.status === 'failed') return { status: 'failed', diagnostics: composed.diagnostics.map(relativize), losses: [] };
  const exported = adapter.export(composed.recipe, adapterValues(values));
  return { ...exported, diagnostics: [...composed.diagnostics.map(relativize), ...exported.diagnostics] };
}

function adapterValues(values: Record<string, unknown>): Record<string, string | boolean | (string | boolean)[] | undefined> {
  const result: Record<string, string | boolean | (string | boolean)[] | undefined> = {};
  for (const [name, value] of Object.entries(values)) {
    if (name === 'json') continue;
    if (typeof value === 'string' || typeof value === 'boolean') result[name] = value;
    else if (Array.isArray(value)) result[name] = value.filter((item) => typeof item === 'string' || typeof item === 'boolean');
  }
  return result;
}

function report(diagnostics: readonly Diagnostic[], losses: readonly Loss[], io: MainIo): void {
  for (const diagnostic of diagnostics) {
    const location = diagnostic.location;
    const where =
      location?.kind === 'gram' && location.uri !== undefined
        ? ` (${location.uri}${'line' in location ? `:${location.line}:${location.column}` : ''})`
        : '';
    io.stderr(`gram-convert: ${diagnostic.severity} ${diagnostic.code}: ${diagnostic.message}${where}\n`);
  }
  for (const loss of losses) io.stderr(`gram-convert: loss: ${loss.what}${loss.reason ? ` (${loss.reason})` : ''}\n`);
}
