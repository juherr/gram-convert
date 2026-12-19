import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parse, YAMLParseError } from 'yaml';
import type { Diagnostic } from '@wordpress-to-gram/core';

/** The Gram project configuration, relative to the project root. */
export const GRAM_CONFIG_FILE = '.gram/config.yaml';

/**
 * The named `@use` aliases (`paths:`) of `<root>/.gram/config.yaml`, read with the `yaml`
 * package as the Gram CLI reads them, or why the file cannot be used. A missing file means no
 * alias; an unreadable, unparsable or invalid one is reported, never ignored. Only `paths:` is
 * read. The map has no prototype, so `@toString/` stays an undeclared alias.
 */
export async function readProjectPaths(root: string): Promise<{ paths: Record<string, string> } | { diagnostics: Diagnostic[] }> {
  const uri = join(root, GRAM_CONFIG_FILE);
  const invalid = (message: string, position?: { line: number; column: number }): { diagnostics: Diagnostic[] } => ({
    diagnostics: [
      {
        code: 'config-invalid',
        severity: 'error',
        message: `${GRAM_CONFIG_FILE}: ${message}`,
        location: position ? { kind: 'gram', uri, ...position } : { kind: 'gram', uri },
      },
    ],
  });
  let source: string;
  try {
    source = await readFile(join(root, GRAM_CONFIG_FILE), 'utf8');
  } catch (err) {
    const code = err instanceof Error && 'code' in err ? err.code : undefined;
    if (code === 'ENOENT') return { paths: Object.create(null) };
    return invalid(`cannot be read (${typeof code === 'string' ? code : 'unknown error'})`);
  }
  let config: unknown;
  try {
    config = parse(source) ?? {};
  } catch (err) {
    // The `yaml` message ends with the position (`at line 2, column 1:`), given as the location instead.
    const position = err instanceof YAMLParseError ? err.linePos?.[0] : undefined;
    const first = (err instanceof Error ? err.message : String(err)).split('\n')[0] ?? '';
    return invalid(
      `is not valid YAML: ${first.replace(/ at line \d+, column \d+:?$/, '')}`,
      position && { line: position.line, column: position.col },
    );
  }
  if (typeof config !== 'object' || config === null || Array.isArray(config)) return invalid('is not a mapping');
  const declared = 'paths' in config ? config.paths : undefined;
  const paths: Record<string, string> = Object.create(null);
  if (declared === undefined || declared === null) return { paths };
  if (typeof declared !== 'object' || Array.isArray(declared)) return invalid('`paths` is not a mapping of alias to directory');
  for (const [alias, dir] of Object.entries(declared)) {
    if (typeof dir !== 'string') return invalid(`\`paths.${alias}\` is not a directory path`);
    paths[alias] = dir;
  }
  return { paths };
}
