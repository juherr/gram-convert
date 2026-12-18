/**
 * Plans which images to download for each post. Everything here is pure: URLs
 * come from untrusted post HTML, so they are filtered to the site's own
 * uploads, reduced to the original size and turned into safe file names.
 */
import { safeSlug } from '../paths.js';

const IMAGE_EXT = /\.(jpe?g|png|gif|webp)$/i;
/** WordPress resized copies: `name-300x200.jpg`. */
const SIZE_SUFFIX = /-\d+x\d+(\.[a-z0-9]+)$/i;
/**
 * Characters a decoded path segment must not hold: URL delimiters (`/` can only
 * come from `%2F` here), `\`, `%` (a double-encoded escape) and control characters.
 */
// eslint-disable-next-line no-control-regex
const UNSAFE_PATH_CHAR = /[/?#\\%\u0000-\u001f\u007f-\u009f]/;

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
  // Decode segment by segment, so an encoded `/` stays inside its segment and is caught below.
  let segments: string[];
  try {
    segments = url.pathname.split('/').map((seg) => decodeURIComponent(seg).normalize('NFC'));
  } catch {
    return null;
  }
  if (segments.some((seg) => seg === '..' || seg === '.' || UNSAFE_PATH_CHAR.test(seg))) return null;
  const original = segments.join('/').replace(SIZE_SUFFIX, '$1');
  if (!IMAGE_EXT.test(original)) return null;
  const built = new URL(original.split('/').map(encodeURIComponent).join('/'), options.baseUrl);
  // Check the URL that is actually built, not only the path it was built from.
  if (
    built.origin !== new URL(options.baseUrl).origin ||
    built.search !== '' ||
    built.hash !== '' ||
    !built.pathname.startsWith(uploadsPrefix(options.baseUrl)) ||
    !IMAGE_EXT.test(decodeURIComponent(built.pathname))
  ) {
    return null;
  }
  return built.href;
}

const asciiSlug = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '-')
    .replace(/^-+|-+$/g, '');

/**
 * Lowercase ASCII basename with its image extension; never contains a separator.
 * Takes a URL returned by `originalUploadUrl` and throws on any other.
 */
export function mediaFileName(url: string): string {
  const base = decodeURIComponent(new URL(url).pathname).split('/').pop() ?? '';
  if (!IMAGE_EXT.test(base)) throw new Error(`Not an image upload URL: ${url}`);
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

/**
 * Plans the downloads of every source. Within one call a destination path belongs to exactly
 * one upload, even across sources that share an images directory: a name taken by another
 * upload gets the next suffix, and an upload already planned at a path by an earlier source
 * is planned at that same path again, so one path may appear in several downloads.
 */
export function planMedia(sources: readonly MediaSource[], options: MediaPlanOptions): MediaPlan {
  const plan: MediaPlan = { downloads: [], skipped: [] };
  const owners = new Map<string, string>();
  for (const src of sources) {
    const slug = safeSlug(src.slug);
    const safeSource: MediaSource = { ...src, slug };
    const raws = [...src.html.matchAll(URL_ATTR)].map((m) => m[1] ?? '');
    if (src.featured) raws.push(src.featured);
    const seen = new Set<string>();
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
      let path = options.imagePath(safeSource, file);
      for (let n = 2; (owners.get(path) ?? url) !== url; n++) {
        path = options.imagePath(safeSource, `${file.slice(0, dot)}-${n}${file.slice(dot)}`);
      }
      owners.set(path, url);
      plan.downloads.push({ slug, url, path });
    }
  }
  return plan;
}
