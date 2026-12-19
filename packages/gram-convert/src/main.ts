/**
 * `gram-convert export <format> <file.gram>`: composes the recipe with its `@use` modules, then
 * hands it to the export adapter of `<format>`. `gram-convert import <format> <file>`: reads the
 * file as text and hands it to the import adapter of `<format>`. Adapters are loaded with
 * `import()` from the package the static table names; they are not dependencies of this
 * package: the user installs the ones they want next to it (ADR-0001 "Two CLIs"). `main`
 * returns the exit code.
 *
 * Exit codes: 0 for an `exported` or `converted` result (a converted recipe may be invalid or
 * unfaithful: its statuses are in the output); 1 for an unreadable input, a `failed` result or
 * an unexpected error; 2 for invalid usage; 3 when the adapter is not installed; 4 when it is
 * installed but fails to load or does not speak `CONVERT_CONTRACT`.
 *
 * The command line is checked in two passes. Before any adapter is loaded: the command, the
 * format, the file (right after the format), the `--json` flag (no value) and the option syntax
 * (long options only). Then, once loaded, the adapter's own options: with the adapter missing,
 * exit code 3 wins over an option only the adapter knows.
 *
 * With `--json` (a flag before any `--`; `parseArgs` refuses an option value starting with a
 * dash unless written `--name=value`, so `--json` is never a value), stdout carries one JSON
 * object whatever the outcome: the `ExportResult` or the import result, or the failure envelope
 * `{ "status": "failed", "diagnostics": [{ "code", "severity": "error", "message" }], "losses": [] }`
 * with code `usage` (exit 2), `adapter-missing` (3, with `package`), `adapter-broken` (4, with
 * `package`) or `internal-error` (1). Without it, the exported value or the imported Gram goes
 * to stdout and the statuses, diagnostics, losses and errors to stderr (an import's article is
 * only in the `--json` output); stderr has the same messages in both modes.
 */
import { readFile } from 'node:fs/promises';
import { dirname, relative, resolve, sep } from 'node:path';
import { parseArgs, type ParseArgsOptionsConfig } from 'node:util';
import { searchProjectRoot } from '@gram-lang/modules/node';
import {
  AdapterUsageError,
  composeRecipe,
  CONVERT_CONTRACT,
  type AdapterValues,
  type Diagnostic,
  type ExportAdapter,
  type ExportResult,
  type ImportAdapter,
  type ImportOutcome,
  type Loss,
} from '@wordpress-to-gram/core';
import { readProjectPaths } from './config.js';
import { fileHost } from './host.js';

/** The adapter package of each format. A new adapter gets its line here. */
export const EXPORT_ADAPTERS: Readonly<Record<string, string>> = {
  'schema-org': '@wordpress-to-gram/export-schema-org',
};
export const IMPORT_ADAPTERS: Readonly<Record<string, string>> = {
  html: '@wordpress-to-gram/import-html',
  jsonld: '@wordpress-to-gram/import-jsonld',
};
const TABLES = { export: EXPORT_ADAPTERS, import: IMPORT_ADAPTERS } as const;
type Command = keyof typeof TABLES;
type Adapter = ExportAdapter | ImportAdapter;

export interface MainIo {
  stdout: (s: string) => void;
  stderr: (s: string) => void;
  /** Loads an adapter package; `import()` by default, replaced in tests. */
  load?: (specifier: string) => Promise<unknown>;
}

const USAGE = [
  'Usage: gram-convert export <format> <file.gram> [--json] [<adapter options>]',
  '       gram-convert import <format> <file> [--json] [<adapter options>]',
  `Export formats: ${Object.keys(EXPORT_ADAPTERS).join(', ')}`,
  `Import formats: ${Object.keys(IMPORT_ADAPTERS).join(', ')}`,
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
  const end = argv.indexOf('--');
  const json = (end === -1 ? argv : argv.slice(0, end)).includes('--json');
  const fail = (code: string, message: string, extra: Record<string, string> = {}) => {
    if (json) io.stdout(`${JSON.stringify({ status: 'failed', diagnostics: [{ code, severity: 'error', message, ...extra }], losses: [] }, null, 2)}\n`);
  };
  try {
    const { command, pkg, format, file, rest } = parseGeneric(argv);
    const adapter = await loadAdapter(pkg, command, format, io.load ?? ((specifier) => import(specifier)));
    const values = adapterValues(parseAdapterOptions(rest, adapter));
    if (adapter.direction === 'import') {
      const result = await importFile(file, adapter, values);
      if (json) io.stdout(`${JSON.stringify(result, null, 2)}\n`);
      else if (result.status === 'converted') io.stdout(result.gram);
      if (result.status === 'converted') {
        io.stderr(`gram-convert: converted, ${result.validity}, ${result.fidelity}\n`);
        if (!json && result.article !== undefined) io.stderr('gram-convert: the recipe has an article, printed with --json only\n');
      }
      report(result.diagnostics, result.losses, io);
      return result.status === 'converted' ? 0 : 1;
    }
    const result = await exportFile(file, adapter, values);
    if (json) io.stdout(`${JSON.stringify(result, null, 2)}\n`);
    else if (result.status === 'exported') io.stdout(`${JSON.stringify(result.value, null, 2)}\n`);
    report(result.diagnostics, result.losses, io);
    return result.status === 'exported' ? 0 : 1;
  } catch (err) {
    if (err instanceof UsageError || err instanceof AdapterUsageError) {
      fail('usage', err.message);
      io.stderr(`gram-convert: ${err.message}\n${USAGE}\n`);
      return 2;
    }
    if (err instanceof AdapterError) {
      fail(err.code, err.message, { package: err.pkg });
      io.stderr(`gram-convert: ${err.message}\n`);
      return err.code === 'adapter-missing' ? 3 : 4;
    }
    fail('internal-error', message(err));
    io.stderr(`gram-convert: ${message(err)}\n`);
    return 1;
  }
}

/** The first pass: what needs no adapter. Throws a `UsageError`. */
function parseGeneric(argv: string[]): { command: Command; pkg: string; format: string; file: string; rest: string[] } {
  const [command, format, file, ...rest] = argv;
  if (command !== 'export' && command !== 'import') throw new UsageError(command === undefined ? 'missing command' : `unknown command "${command}"`);
  if (format === undefined || format.startsWith('-')) throw new UsageError('missing <format>');
  const table = TABLES[command];
  const pkg = Object.hasOwn(table, format) ? table[format] : undefined;
  if (pkg === undefined) throw new UsageError(`unknown ${command} format "${format}"`);
  const input = command === 'export' ? '<file.gram>' : '<file>';
  if (file === undefined || file.startsWith('-')) throw new UsageError(`missing ${input}, which comes right after the format`);
  for (const arg of rest) {
    if (arg === '--') break;
    if (arg.startsWith('--json=')) throw new UsageError('--json takes no value');
    if (arg.startsWith('-') && !arg.startsWith('--')) throw new UsageError(`unknown option "${arg}": options are long (--name)`);
  }
  return { command, pkg, format, file, rest };
}

/**
 * The adapter of `pkg`: missing when `import()` cannot find that very package (one of its own
 * dependencies missing makes it broken), broken when it fails to load or does not match the
 * contract.
 */
async function loadAdapter(pkg: string, command: Command, format: string, load: (specifier: string) => Promise<unknown>): Promise<Adapter> {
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
  if (!isAdapter(adapter, command, format)) {
    throw new AdapterError(
      'adapter-broken',
      pkg,
      `${pkg} does not export a gramConvertAdapter for "${command} ${format}" at contract ${CONVERT_CONTRACT}`,
    );
  }
  return adapter;
}

function isAdapter(value: unknown, command: Command, format: string): value is Adapter {
  return (
    typeof value === 'object' &&
    value !== null &&
    'contract' in value &&
    value.contract === CONVERT_CONTRACT &&
    'direction' in value &&
    value.direction === command &&
    'format' in value &&
    value.format === format &&
    'options' in value &&
    typeof value.options === 'object' &&
    value.options !== null &&
    (command === 'export' ? 'export' in value && typeof value.export === 'function' : 'import' in value && typeof value.import === 'function')
  );
}

/** The second pass: the adapter's own options, after the file; no other positional. */
function parseAdapterOptions(args: string[], adapter: Adapter): Record<string, unknown> {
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
      throw new UsageError(`${message(err)}\nOptions of ${adapter.direction} ${adapter.format}:\n${lines.join('\n')}`);
    }
    throw err;
  }
  if (parsed.positionals.length > 0) {
    const input = adapter.direction === 'export' ? '<file.gram>' : '<file>';
    throw new UsageError(`expected exactly one ${input} argument, got ${parsed.positionals.length + 1}`);
  }
  return parsed.values;
}

/**
 * Composes `file` under its project root (the nearest folder holding a `.gram` entry, else the
 * file's own folder), with the `paths:` aliases of its `.gram/config.yaml`, then exports it.
 * Diagnostics carry paths relative to that root.
 */
async function exportFile(file: string, adapter: ExportAdapter, values: AdapterValues): Promise<ExportResult<unknown>> {
  const entry = resolve(file);
  const root = searchProjectRoot(dirname(entry)) ?? dirname(entry);
  const relativize = (diagnostic: Diagnostic): Diagnostic => {
    const location = diagnostic.location;
    if (location?.kind !== 'gram' || location.uri === undefined) return diagnostic;
    return { ...diagnostic, location: { ...location, uri: relative(root, location.uri).split(sep).join('/') } };
  };
  const config = await readProjectPaths(root);
  if ('diagnostics' in config) return { status: 'failed', diagnostics: config.diagnostics.map(relativize), losses: [] };
  const composed = await composeRecipe(entry, fileHost(root, config.paths));
  if (composed.status === 'failed') return { status: 'failed', diagnostics: composed.diagnostics.map(relativize), losses: [] };
  const exported = adapter.export(composed.recipe, values);
  return { ...exported, diagnostics: [...composed.diagnostics.map(relativize), ...exported.diagnostics] };
}

/** Reads `file` as UTF-8 text and imports it; a file that cannot be read is a failed result. */
async function importFile(file: string, adapter: ImportAdapter, values: AdapterValues): Promise<ImportOutcome> {
  let input: string;
  try {
    input = await readFile(file, 'utf8');
  } catch (err) {
    return { status: 'failed', diagnostics: [{ code: 'input-unreadable', severity: 'error', message: `${file}: ${message(err)}` }], losses: [] };
  }
  return adapter.import(input, values);
}

function adapterValues(values: Record<string, unknown>): AdapterValues {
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
        : location?.kind === 'pointer'
          ? ` (at ${location.pointer || '/'})`
          : location?.kind === 'line'
            ? ` (text line ${location.index + 1})`
            : '';
    io.stderr(`gram-convert: ${diagnostic.severity} ${diagnostic.code}: ${diagnostic.message}${where}\n`);
  }
  for (const loss of losses) {
    const at = loss.location?.kind === 'pointer' ? ` at ${loss.location.pointer || '/'}` : '';
    io.stderr(`gram-convert: loss: ${loss.what}${loss.reason ? ` (${loss.reason})` : ''}${at}\n`);
  }
}
