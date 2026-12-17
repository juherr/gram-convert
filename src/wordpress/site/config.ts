/**
 * The site configuration file: a parsed JSON value turned into the site conventions and the
 * hosts the site serves its uploads from. Reading the file is the caller's business.
 */
import { languagePack } from '../../import/core/language/index.js';
import { siteConventions } from './conventions.js';
import type { OutputLayout, SiteConventions, SiteConventionsOverrides } from './conventions.js';

export interface SiteConfig {
  conventions: SiteConventions;
  siteHosts: string[];
}

const KEYS = new Set(['language', 'ignoredCategories', 'excludedSlugs', 'userAgent', 'outputLayout', 'siteHosts']);
const LAYOUT_KEYS = new Set<string>(['recipes', 'articles', 'pages', 'images', 'reports']);

/** The config file as read, before any value is checked. */
interface RawConfig {
  language?: unknown;
  ignoredCategories?: unknown;
  excludedSlugs?: unknown;
  userAgent?: unknown;
  outputLayout?: unknown;
  siteHosts?: unknown;
}

/** The site configuration of a parsed JSON value; an unknown key or a wrong value is an error. */
export function siteConfigFrom(json: unknown): SiteConfig {
  const object = objectAt(json, 'config');
  for (const key of Object.keys(object)) {
    if (!KEYS.has(key)) throw new Error(`config: unknown key "${key}"`);
  }
  const raw: RawConfig = object;
  if (raw.language === undefined) throw new Error('config: "language" is required');
  const language = languagePack(stringAt(raw.language, 'language'));
  const overrides: SiteConventionsOverrides = {};
  if (raw.ignoredCategories !== undefined) {
    overrides.ignoredCategories = stringsAt(raw.ignoredCategories, 'ignoredCategories');
  }
  if (raw.excludedSlugs !== undefined) overrides.excludedSlugs = stringsAt(raw.excludedSlugs, 'excludedSlugs');
  if (raw.userAgent !== undefined) overrides.userAgent = stringAt(raw.userAgent, 'userAgent');
  if (raw.outputLayout !== undefined) overrides.outputLayout = layoutAt(raw.outputLayout);
  const siteHosts = raw.siteHosts === undefined ? [] : stringsAt(raw.siteHosts, 'siteHosts');
  return { conventions: siteConventions(language, overrides), siteHosts };
}

function layoutAt(value: unknown): Partial<OutputLayout> {
  const layout = objectAt(value, 'outputLayout');
  const result: Partial<OutputLayout> = {};
  for (const [key, path] of Object.entries(layout)) {
    const name = `outputLayout.${key}`;
    if (!LAYOUT_KEYS.has(key)) throw new Error(`config: unknown key "${name}"`);
    result[key as keyof OutputLayout] = layoutPath(stringAt(path, name), name);
  }
  return result;
}

function layoutPath(path: string, name: string): string {
  if (path === '') throw new Error(`config: "${name}" must not be empty`);
  if (/^[\\/]/.test(path) || /^[A-Za-z]:/.test(path)) {
    throw new Error(`config: "${name}" must be relative, not absolute: ${path}`);
  }
  if (path.split(/[\\/]/).includes('..')) {
    throw new Error(`config: "${name}" must stay inside the output directory, no "..": ${path}`);
  }
  return path;
}

function objectAt(value: unknown, name: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`config: "${name}" must be an object`);
  }
  return value as Record<string, unknown>;
}

function stringAt(value: unknown, name: string): string {
  if (typeof value !== 'string') throw new Error(`config: "${name}" must be a string`);
  return value;
}

function stringsAt(value: unknown, name: string): string[] {
  if (!Array.isArray(value) || !value.every((v) => typeof v === 'string')) {
    throw new Error(`config: "${name}" must be an array of strings`);
  }
  return [...(value as string[])];
}
