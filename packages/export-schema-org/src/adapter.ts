import { AdapterUsageError, CONVERT_CONTRACT, type AdapterValues, type ExportAdapter } from '@wordpress-to-gram/core';
import { exportSchemaOrgRecipe, SchemaOrgOptionError, type SchemaOrgOptions } from './schema-org.js';

/** The `{n}` of a `--step-url` template, replaced by the step ordinal. */
const ORDINAL = '{n}';

/** `gram-convert export schema-org <file.gram>`: the command-line face of `exportSchemaOrgRecipe`. */
export const gramConvertAdapter: ExportAdapter = {
  contract: CONVERT_CONTRACT,
  direction: 'export',
  format: 'schema-org',
  options: {
    locale: { type: 'string', description: '<lang>  language of quantities for a recipe without `language` (default en)' },
    description: { type: 'string', description: '<text>  summary, instead of the frontmatter `description`' },
    author: { type: 'string', multiple: true, description: '<name>  author, repeatable, instead of the frontmatter `author`' },
    'date-published': { type: 'string', description: '<iso>  ISO 8601 date, instead of the frontmatter `published`' },
    'date-modified': { type: 'string', description: '<iso>  ISO 8601 date, instead of the frontmatter `updated`' },
    image: { type: 'string', multiple: true, description: '<url>  absolute URL of a photo, repeatable' },
    url: { type: 'string', description: '<url>  canonical URL of the recipe page' },
    'step-url': { type: 'string', description: `<template>  URL of each step, ${ORDINAL} being its ordinal from 1` },
    'computed-durations': { type: 'boolean', description: "  also publish Gram's computed total time" },
  },
  export(recipe, values) {
    try {
      return exportSchemaOrgRecipe(recipe, optionsOf(values));
    } catch (error) {
      if (error instanceof SchemaOrgOptionError) throw new AdapterUsageError(error.message);
      throw error;
    }
  },
};

function optionsOf(values: AdapterValues): SchemaOrgOptions {
  const options: SchemaOrgOptions = {};
  const locale = text(values['locale']);
  if (locale !== undefined) options.locale = locale;
  const description = text(values['description']);
  if (description !== undefined) options.description = description;
  const author = texts(values['author']);
  if (author !== undefined) options.author = author;
  const datePublished = text(values['date-published']);
  if (datePublished !== undefined) options.datePublished = datePublished;
  const dateModified = text(values['date-modified']);
  if (dateModified !== undefined) options.dateModified = dateModified;
  const image = texts(values['image']);
  if (image !== undefined) options.image = image;
  const url = text(values['url']);
  if (url !== undefined) options.url = url;
  const template = text(values['step-url']);
  if (template !== undefined) {
    if (!template.includes(ORDINAL)) throw new AdapterUsageError(`--step-url "${template}" has no ${ORDINAL} for the step ordinal`);
    options.stepUrl = (n) => template.replaceAll(ORDINAL, String(n));
  }
  if (values['computed-durations'] === true) options.computedDurations = true;
  return options;
}

function text(value: AdapterValues[string]): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function texts(value: AdapterValues[string]): string[] | undefined {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : undefined;
}
