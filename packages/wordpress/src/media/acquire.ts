/**
 * Acquires the bytes of planned media from the sources the run was given. Every source is a
 * port, so the core reads no file and opens no connection itself.
 */
import type { MediaDownload } from './plan.js';

/** Fetches a URL; must honour `signal` (aborted on timeout) and send `userAgent`. */
export type MediaFetcher = (url: string, init: { userAgent: string; signal: AbortSignal }) => Promise<Uint8Array>;

/** Reads a file by key; `null` when it does not exist. */
export interface MediaFiles {
  read(path: string): Promise<Uint8Array | null>;
}

export interface AcquiredMedia {
  /** Planned path, relative to the corpus root. */
  path: string;
  url: string;
  origin: 'corpus' | 'local' | 'download' | 'missing';
  /** `null` exactly when `origin` is `missing`. */
  bytes: Uint8Array | null;
  /** Why the download failed, when it did. */
  error?: string;
}

export interface MediaSources {
  /** The output corpus, keyed by planned path; `hashOf` is the SHA-256 hex of a file, or `null`. */
  corpus: MediaFiles & { hashOf(path: string): Promise<string | null> };
  /** Hash recorded in the manifest for a planned path, `null` when none. */
  recordedHash(path: string): string | null;
  /** A copy of the site uploads, keyed by upload URL (see `uploadRelativePath`). */
  local: MediaFiles | null;
  fetcher: MediaFetcher | null;
  userAgent: string;
  timeoutMs: number;
}

/**
 * One result per download, in order. Sources are tried in turn: the corpus file when its hash
 * equals the recorded one, then the local uploads, then the fetcher (sequentially, each call
 * bounded by `timeoutMs`); a file found nowhere is `missing`.
 */
export async function acquireMedia(downloads: MediaDownload[], sources: MediaSources): Promise<AcquiredMedia[]> {
  const acquired: AcquiredMedia[] = [];
  for (const { path, url } of downloads) {
    acquired.push({ path, url, ...(await acquireOne(path, url, sources)) });
  }
  return acquired;
}

async function acquireOne(
  path: string,
  url: string,
  sources: MediaSources,
): Promise<Omit<AcquiredMedia, 'path' | 'url'>> {
  const recorded = sources.recordedHash(path);
  if (recorded !== null && (await sources.corpus.hashOf(path)) === recorded) {
    const bytes = await sources.corpus.read(path);
    if (bytes !== null) return { origin: 'corpus', bytes };
  }
  const local = sources.local ? await sources.local.read(url) : null;
  if (local !== null) return { origin: 'local', bytes: local };
  if (!sources.fetcher) return { origin: 'missing', bytes: null };
  try {
    const bytes = await sources.fetcher(url, {
      userAgent: sources.userAgent,
      signal: AbortSignal.timeout(sources.timeoutMs),
    });
    return { origin: 'download', bytes };
  } catch (err) {
    return { origin: 'missing', bytes: null, error: err instanceof Error ? err.message : String(err) };
  }
}
