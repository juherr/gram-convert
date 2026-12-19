import { describe, expect, it, vi } from 'vitest';

import { acquireMedia, type MediaFetcher, type MediaFiles } from '../../../packages/wordpress/src/media/acquire.js';
import type { MediaDownload } from '../../../packages/wordpress/src/media/plan.js';

const uploads = 'https://example.test/wp-content/uploads';

const download = (file: string, month = '2021/03'): MediaDownload => ({
  slug: 'fenugrec-et-panais-rotis',
  url: `${uploads}/${month}/${file}`,
  path: `recipes/images/${file}`,
});

const bytes = (...values: number[]) => new Uint8Array(values);

const files = (entries: Record<string, Uint8Array>): MediaFiles => ({
  read: vi.fn(async (key: string) => entries[key] ?? null),
});

const corpusOf = (entries: Record<string, Uint8Array>, hashes: Record<string, string>) => ({
  ...files(entries),
  hashOf: vi.fn(async (path: string) => hashes[path] ?? null),
});

const noCorpus = () => corpusOf({}, {});

const base = {
  recordedHash: () => null,
  local: null,
  fetcher: null,
  userAgent: 'panais-bot/7.3',
  timeoutMs: 4321,
};

describe('acquireMedia', () => {
  it('takes a corpus file whose hash equals the recorded hash, before local and download', async () => {
    const d = download('sumac-moulu.jpg');
    const local = files({ [d.url]: bytes(2) });
    const fetcher = vi.fn<MediaFetcher>(async () => bytes(3));
    const result = await acquireMedia([d], {
      ...base,
      corpus: corpusOf({ [d.path]: bytes(1) }, { [d.path]: 'h-recorded' }),
      recordedHash: (path) => (path === d.path ? 'h-recorded' : null),
      local,
      fetcher,
    });
    expect(result).toEqual([{ path: d.path, url: d.url, origin: 'corpus', bytes: bytes(1) }]);
    expect(local.read).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('skips a corpus file edited by hand or never recorded, and falls back to the local copy', async () => {
    const edited = download('yuzu-zeste.png');
    const unrecorded = download('tahini-noir.webp');
    const local = files({ [edited.url]: bytes(5), [unrecorded.url]: bytes(6) });
    const fetcher = vi.fn<MediaFetcher>(async () => bytes(9));
    const result = await acquireMedia([edited, unrecorded], {
      ...base,
      corpus: corpusOf(
        { [edited.path]: bytes(4), [unrecorded.path]: bytes(4) },
        { [edited.path]: 'h-by-hand', [unrecorded.path]: 'h-any' },
      ),
      recordedHash: (path) => (path === edited.path ? 'h-recorded' : null),
      local,
      fetcher,
    });
    expect(result).toEqual([
      { path: edited.path, url: edited.url, origin: 'local', bytes: bytes(5) },
      { path: unrecorded.path, url: unrecorded.url, origin: 'local', bytes: bytes(6) },
    ]);
    expect(local.read).toHaveBeenCalledWith(edited.url);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('downloads what is found nowhere else, with the user-agent and a timeout signal', async () => {
    const d = download('panais-glaces.jpg');
    const fetcher = vi.fn<MediaFetcher>(async () => bytes(7, 8));
    const result = await acquireMedia([d], { ...base, corpus: noCorpus(), local: files({}), fetcher });
    expect(result).toEqual([{ path: d.path, url: d.url, origin: 'download', bytes: bytes(7, 8) }]);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0] ?? [];
    expect(url).toBe(d.url);
    expect(init?.userAgent).toBe('panais-bot/7.3');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('reports a failed download as missing with its error, and goes on with the next file', async () => {
    const failing = download('fenugrec-brule.jpg');
    const fine = download('fenugrec-dore.jpg');
    const fetcher = vi.fn<MediaFetcher>(async (url) => {
      if (url === failing.url) throw new Error('HTTP 418 from the teapot');
      return bytes(1, 2, 3);
    });
    const result = await acquireMedia([failing, fine], { ...base, corpus: noCorpus(), fetcher });
    expect(result).toEqual([
      { path: failing.path, url: failing.url, origin: 'missing', bytes: null, error: 'HTTP 418 from the teapot' },
      { path: fine.path, url: fine.url, origin: 'download', bytes: bytes(1, 2, 3) },
    ]);
  });

  it('fetches sequentially, one file at a time', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const fetcher = vi.fn<MediaFetcher>(async () => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 1));
      inFlight--;
      return bytes(0);
    });
    await acquireMedia([download('a-sumac.jpg'), download('b-sumac.jpg'), download('c-sumac.jpg')], {
      ...base,
      corpus: noCorpus(),
      fetcher,
    });
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(maxInFlight).toBe(1);
  });

  it('marks a file missing without any call when there is neither a source nor a fetcher', async () => {
    const d = download('tahini-perdu.gif');
    const corpus = noCorpus();
    const result = await acquireMedia([d], { ...base, corpus, local: null, fetcher: null });
    expect(result).toEqual([{ path: d.path, url: d.url, origin: 'missing', bytes: null }]);
    expect(corpus.read).not.toHaveBeenCalled();
  });

  it('keeps the order of the downloads', async () => {
    const ds = [download('z-yuzu.jpg'), download('a-yuzu.jpg'), download('m-yuzu.jpg')];
    const result = await acquireMedia(ds, {
      ...base,
      corpus: noCorpus(),
      local: files(Object.fromEntries(ds.map((d, i) => [d.url, bytes(i)]))),
    });
    expect(result.map((r) => r.path)).toEqual(ds.map((d) => d.path));
  });
});
