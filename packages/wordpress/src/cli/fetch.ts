/**
 * The media fetcher over an HTTP `fetch` function (the global `fetch` in the CLI, a stub in
 * tests).
 */
import type { MediaFetcher } from '../media/acquire.js';

/** A fetcher sending the user-agent and honouring the abort signal; a non-2xx status throws. */
export function httpFetcher(fetchImpl: typeof fetch): MediaFetcher {
  return async (url, { userAgent, signal }) => {
    const response = await fetchImpl(url, { headers: { 'user-agent': userAgent }, signal });
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
    return new Uint8Array(await response.arrayBuffer());
  };
}
