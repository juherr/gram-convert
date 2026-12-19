import { readFile } from 'node:fs/promises';
import { resolveProjectPath } from '@gram-lang/modules/node';
import type { ModuleHost } from '@wordpress-to-gram/core';

/**
 * The filesystem `ModuleHost` of `gram-convert`: `@use` specifiers resolve as the Gram CLI
 * resolves them, under the project root (`@/` from the root, `@alias/` through `paths`, the
 * `paths:` of `.gram/config.yaml`; nothing outside the root).
 */
export function fileHost(root: string, paths: Record<string, string> = Object.create(null)): ModuleHost {
  return {
    resolve: (specifier, fromUri) => resolveProjectPath(specifier, fromUri, root, paths),
    read: (uri) => readFile(uri, 'utf8'),
  };
}
