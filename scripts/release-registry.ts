// What npm holds for one version of a package, and what the publish job does with it
// (release-rules.ts `registryState`, `publishDecision`). The publish job runs it from the
// `release-tools` artifact, without a checkout: Node built-ins and fetch only, no dependency.
// Usage: node release-registry.ts <name> <version> <built integrity>
// Prints `publish` or `skip` on stdout and exits 0; on a conflict or an unknown registry state it
// prints a GitHub `::error::` line on stderr and exits 1, so the release stops before publishing anything else.
// Env: NPM_REGISTRY (default https://registry.npmjs.org/).
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { publishDecision, registryState, retryable, type RegistryResponse, type RegistryState } from './release-rules.ts';

export interface LookupOptions {
  registry?: string;
  fetch?: typeof globalThis.fetch;
  /** Tries for a network error, a 429 or a 5xx before the state is `unknown`. */
  attempts?: number;
  sleep?: (ms: number) => Promise<void>;
}

/** The package document's URL: a scoped name keeps its `@` and encodes its `/`. */
export function packageUrl(registry: string, name: string): string {
  return `${registry.replace(/\/?$/, '/')}${name.replace('/', '%2f')}`;
}

/** The registry state of `name@version`, read from its package document. */
export async function lookupVersion(name: string, version: string, options: LookupOptions = {}): Promise<RegistryState> {
  const { registry = 'https://registry.npmjs.org/', fetch = globalThis.fetch, attempts = 3, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = options;
  const url = packageUrl(registry, name);
  let response: RegistryResponse = { error: 'not tried' };
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const r = await fetch(url, { headers: { accept: 'application/json', 'cache-control': 'no-cache' }, cache: 'no-store', signal: AbortSignal.timeout(30_000) });
      response = { status: r.status, body: await r.text() };
    } catch (error) {
      response = { error: error instanceof Error ? error.message : String(error) };
    }
    if (!retryable(response) || attempt === attempts) break;
    await sleep(1000 * 2 ** (attempt - 1));
  }
  return registryState(version, response);
}

/** The line the publish step reads, or the error that stops it. */
export function decide(name: string, version: string, built: string, state: RegistryState): { ok: true; decision: 'publish' | 'skip' } | { ok: false; error: string } {
  const decision = publishDecision(built, state);
  if (decision === 'publish' || decision === 'skip') return { ok: true, decision };
  if (decision === 'conflict' && state.kind === 'published') return { ok: false, error: `${name}@${version} is on npm with integrity ${state.integrity}, not this build's ${built}` };
  return { ok: false, error: `cannot tell whether ${name}@${version} is on npm (${state.kind === 'unknown' ? state.reason : state.kind}): nothing more is published` };
}

const isMain = process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
if (isMain) {
  const [name, version, built] = process.argv.slice(2);
  if (!name || !version || !built) throw new Error('usage: node release-registry.ts <name> <version> <built integrity>');
  const registry = process.env['NPM_REGISTRY'];
  const result = decide(name, version, built, await lookupVersion(name, version, registry ? { registry } : {}));
  if (result.ok) console.log(result.decision);
  else {
    console.error(`::error::${result.error}`);
    process.exitCode = 1;
  }
}
