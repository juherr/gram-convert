/**
 * Plans which images to download for each post. Everything here is pure: URLs
 * come from untrusted post HTML, so they are filtered to the site's own
 * uploads, reduced to the original size and turned into safe file names.
 */
import { safeSlug } from '../paths.js';

const IMAGE_EXT = /\.(jpe?g|png|gif|webp)$/i;
/** WordPress resized copies: `name-300x200.jpg`. */
const SIZE_SUFFIX = /-\d+x\d+(\.[a-z0-9]+)$/i;

export interface MediaSource {
  slug: string;
  /** What the source is (`recipes`, `pages`…), for the caller's output layout. */
  kind: string;
  html: string;
  featured: string | null;
}

export interface MediaPlanOptions {
  /** Hosts whose uploads belong to the site, e.g. with and without `www.`. */
  siteHosts: readonly string[];
  /** Site address; its path locates `wp-content/uploads/` and its origin canonicalises URLs. */
  baseUrl: string;
  /** Destination of an image, given its source (with a safe slug) and its safe file name. */
  imagePath(source: MediaSource, fileName: string): string;
}

export interface MediaDownload {
  slug: string;
  url: string;
  /** Destination returned by `imagePath`. */
  path: string;
}

export interface MediaPlan {
  downloads: MediaDownload[];
  skipped: { slug: string; url: string; reason: string }[];
}

/** Path of the uploads directory, following the path of a WordPress installed in a subdirectory. */
export function uploadsPrefix(baseUrl: string): string {
  const path = new URL(baseUrl).pathname;
  return `${path.endsWith('/') ? path : `${path}/`}wp-content/uploads/`;
}

/** Canonical URL of the original upload, or null when it is not one. */
export function originalUploadUrl(raw: string, options: Pick<MediaPlanOptions, 'siteHosts' | 'baseUrl'>): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (!options.siteHosts.includes(url.hostname) || !url.pathname.startsWith(uploadsPrefix(options.baseUrl))) {
    return null;
  }
  let path: string;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  if (path.split('/').some((seg) => seg === '..' || seg === '.') || !IMAGE_EXT.test(path)) return null;
  const original = path.replace(SIZE_SUFFIX, '$1');
  return new URL(encodeURI(original.normalize('NFC')), options.baseUrl).href;
}

const asciiSlug = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '-')
    .replace(/^-+|-+$/g, '');

/** Lowercase ASCII basename with its extension; never contains a separator. */
export function mediaFileName(url: string): string {
  const base = decodeURIComponent(new URL(url).pathname).split('/').pop() ?? '';
  const dot = base.lastIndexOf('.');
  const ext = base
    .slice(dot + 1)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  return `${asciiSlug(base.slice(0, dot)) || 'image'}.${ext}`;
}

/** Slug for a post that has none (drafts): from the title, unique among `taken`. */
export function draftSlug(title: string, taken: Set<string>): string {
  const base = safeSlug(asciiSlug(title).replace(/_/g, '-').replace(/-+/g, '-') || 'untitled');
  let slug = base;
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
  return slug;
}

const URL_ATTR = /\b(?:src|href)\s*=\s*["']([^"']+)["']/gi;

export function planMedia(sources: readonly MediaSource[], options: MediaPlanOptions): MediaPlan {
  const plan: MediaPlan = { downloads: [], skipped: [] };
  for (const src of sources) {
    const slug = safeSlug(src.slug);
    const safeSource: MediaSource = { ...src, slug };
    const raws = [...src.html.matchAll(URL_ATTR)].map((m) => m[1] ?? '');
    if (src.featured) raws.push(src.featured);
    const seen = new Set<string>();
    const names = new Set<string>();
    for (const raw of raws) {
      const isImage = IMAGE_EXT.test(raw.split(/[?#]/)[0] ?? '');
      const url = originalUploadUrl(raw, options);
      if (!url) {
        if (isImage && /<img/i.test(src.html) && src.html.includes(raw)) {
          if (!seen.has(raw)) plan.skipped.push({ slug, url: raw, reason: 'not an upload of the site' });
          seen.add(raw);
        }
        continue;
      }
      if (seen.has(url)) continue;
      seen.add(url);
      const file = mediaFileName(url);
      const dot = file.lastIndexOf('.');
      let name = file;
      for (let n = 2; names.has(name); n++) name = `${file.slice(0, dot)}-${n}${file.slice(dot)}`;
      names.add(name);
      plan.downloads.push({ slug, url, path: options.imagePath(safeSource, name) });
    }
  }
  return plan;
}
