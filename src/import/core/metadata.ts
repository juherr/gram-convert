/**
 * What an import knows about its source beyond the recipe text, in a form no source format
 * shapes: every field is optional, and a value the source lacks stays absent (the frontmatter
 * leaves its key out). Each source adapter normalises its own data into it and keeps its native
 * identifiers in its provenance.
 */

/** A date as the source states it: its day and, when the source gives one, its UTC instant. */
export interface SourceDate {
  /** ISO 8601 calendar day (`YYYY-MM-DD`), in the source's own time zone. */
  day?: string;
  /** ISO 8601 UTC date-time (`YYYY-MM-DDTHH:MM:SSZ`). */
  instant?: string;
}

export interface SourceImage {
  url: string;
  /** Absent or null when the source has no alt text; an empty string marks a decorative image. */
  alt?: string | null;
}

export interface SourceMetadata {
  title?: string;
  /** A safe slug, chosen by the adapter. */
  slug?: string;
  /** Where the recipe was read from, written as `source:`. */
  sourceUrl?: string;
  published?: SourceDate;
  updated?: SourceDate;
  /** The display name of the one category the adapter chose. */
  category?: string;
  tags?: string[];
  image?: SourceImage;
}

/** Maps an image URL to the file it is written to, or null to keep the URL. */
export type ImageResolver = (url: string) => string | null;

/**
 * Maps a link target of the source to the href written in its place. Called on http(s) URLs,
 * for which it gives a corpus-relative path or null to keep the URL, and on relative references
 * (`relativeReference`), for which it gives a corpus-relative path or the reference's absolute
 * URL, or null when it cannot resolve it (the link is then not written).
 */
export type LinkResolver = (href: string) => string | null;

/** The ISO 8601 calendar day the frontmatter writes unquoted. */
export const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
/** The ISO 8601 UTC date-time the frontmatter writes. */
export const ISO_UTC_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

/**
 * Why each date of the metadata cannot be written, empty when every one can. Free-text values
 * need no check: the frontmatter quotes them and folds their line breaks.
 */
export function metadataProblems(meta: SourceMetadata): string[] {
  const problems: string[] = [];
  for (const key of ['published', 'updated'] as const) {
    const date = meta[key];
    if (date?.day !== undefined && !ISO_DAY.test(date.day)) problems.push(`${key}.day is not an ISO 8601 day (YYYY-MM-DD)`);
    if (date?.instant !== undefined && !ISO_UTC_INSTANT.test(date.instant)) {
      problems.push(`${key}.instant is not an ISO 8601 UTC date-time (YYYY-MM-DDTHH:MM:SSZ)`);
    }
  }
  return problems;
}
