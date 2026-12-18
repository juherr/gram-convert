#!/usr/bin/env node
/**
 * The `wp2gram` entry point: `inventory` and `migrate`. `main` returns the exit code; only the
 * direct-execution guard at the bottom sets it on the process.
 *
 * Exit codes: 0 when the run completes (faithfulness errors included, they are in the report),
 * 1 on an input, config, manifest or write error, 2 on invalid usage.
 */
import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { siteConfigFrom } from '../site/config.js';
import type { SiteConfig } from '../site/config.js';
import { httpFetcher } from './fetch.js';
import { inventory } from './inventory.js';
import { migrate } from './migrate.js';

export interface MainIo {
  stdout: (s: string) => void;
  stderr: (s: string) => void;
}

const USAGE = [
  'Usage: wp2gram inventory <wxr> [--config <file>]',
  '       wp2gram migrate <wxr> --out <dir> [--config <file>] [--media <dir>] [--download] [--dry-run]',
  '                       [--regenerate <id|slug>]...',
].join('\n');

/** Invalid command line: exit code 2 with the usage. */
class UsageError extends Error {}

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

const isParseArgsError = (err: unknown): boolean => {
  const code = err instanceof Error ? (err as Error & { code?: unknown }).code : undefined;
  return typeof code === 'string' && code.startsWith('ERR_PARSE_ARGS_');
};

/** Parses the options of one command; any parse failure is a usage error. */
function parseCommand<T extends NonNullable<Parameters<typeof parseArgs>[0]>['options']>(args: string[], options: T) {
  let parsed;
  try {
    parsed = parseArgs({ args, options, allowPositionals: true, strict: true });
  } catch (err) {
    if (isParseArgsError(err)) throw new UsageError(message(err));
    throw err;
  }
  if (parsed.positionals.length !== 1) throw new UsageError(`expected exactly one <wxr> argument, got ${parsed.positionals.length}`);
  return { wxrPath: parsed.positionals[0]!, values: parsed.values };
}

/** The site config of `--config`, or the defaults: French, site hosts from the export. */
async function loadConfig(path: string | undefined): Promise<SiteConfig> {
  if (path === undefined) return siteConfigFrom({ language: 'fr' });
  const raw = await readFile(path, 'utf8');
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (err) {
    throw new Error(`config: ${path}: ${message(err)}`);
  }
  return siteConfigFrom(json);
}

const totalsLines = (totals: Record<string, number>): string =>
  Object.entries(totals)
    .map(([key, value]) => `${key}: ${value}\n`)
    .join('');

async function runInventory(args: string[], io: MainIo): Promise<number> {
  const { wxrPath, values } = parseCommand(args, { config: { type: 'string' } });
  const config = await loadConfig(values.config);
  io.stdout(`${JSON.stringify(await inventory(wxrPath, config.conventions), null, 2)}\n`);
  return 0;
}

async function runMigrate(args: string[], io: MainIo): Promise<number> {
  const { wxrPath, values } = parseCommand(args, {
    out: { type: 'string' },
    config: { type: 'string' },
    media: { type: 'string' },
    download: { type: 'boolean' },
    'dry-run': { type: 'boolean' },
    regenerate: { type: 'string', multiple: true },
  });
  if (values.out === undefined) throw new UsageError('missing --out <dir>');
  const config = await loadConfig(values.config);
  const dryRun = values['dry-run'] === true;
  const { report, plan } = await migrate({
    wxrPath,
    outDir: values.out,
    config,
    mediaDir: values.media ?? null,
    download: values.download === true,
    dryRun,
    regenerate: values.regenerate ?? [],
    fetcher: httpFetcher(fetch),
  });

  if (dryRun) {
    const paths = new Map(plan.urlMap.map((e) => [e.wpId, e.path]));
    const lines = report.items.map((i) => `${i.status}\t${paths.get(i.wpId) ?? i.fileSlug}\n`).join('');
    io.stdout(`${lines}\n${totalsLines(report.totals)}\nDry run: nothing written.\n`);
  } else {
    const reports = join(values.out, config.conventions.outputLayout.reports);
    io.stdout(`${totalsLines(report.totals)}\nReports: ${join(reports, 'migration.json')}, ${join(reports, 'migration.md')}\n`);
  }
  return 0;
}

export async function main(argv: string[], io: MainIo): Promise<number> {
  const [command, ...args] = argv;
  try {
    if (command === 'inventory') return await runInventory(args, io);
    if (command === 'migrate') return await runMigrate(args, io);
    throw new UsageError(command === undefined ? 'missing command' : `unknown command "${command}"`);
  } catch (err) {
    if (err instanceof UsageError) {
      io.stderr(`wp2gram: ${err.message}\n${USAGE}\n`);
      return 2;
    }
    io.stderr(`wp2gram: ${message(err)}\n`);
    return 1;
  }
}

/** True when this module is the script node (or tsx) was started with. */
function isDirectExecution(): boolean {
  const script = process.argv[1];
  if (script === undefined) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(script)).href;
  } catch {
    return false;
  }
}

if (isDirectExecution()) {
  const code = await main(process.argv.slice(2), {
    stdout: (s) => process.stdout.write(s),
    stderr: (s) => process.stderr.write(s),
  });
  // `exitCode` rather than `process.exit`: stdout to a pipe is asynchronous on macOS, and an
  // immediate exit would cut a long inventory short.
  process.exitCode = code;
}
