import { readFile } from 'node:fs/promises';
import { resolveProjectPath } from '@gram-lang/modules/node';
import type { ModuleHost } from '@wordpress-to-gram/core';

/**
 * The filesystem `ModuleHost` of `gram-convert`: `@use` specifiers resolve as the Gram CLI
 * resolves them, under the project root (`@/` from the root; nothing outside it).
 */
export function fileHost(root: string): ModuleHost {
  return {
    resolve: (specifier, fromUri) => resolveProjectPath(specifier, fromUri, root),
    read: (uri) => readFile(uri, 'utf8'),
  };
}
