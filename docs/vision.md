# Vision

## Purpose

wordpress-to-gram is a generic, reusable and standalone migration tool. It turns the editorial
heritage of a WordPress cooking blog (a WXR export plus its media) into:

- Gram recipes (`.gram` files);
- the associated Markdown/MDX content (articles, pages);
- media;
- metadata and provenance;
- a URL mapping, a manifest and migration reports;

without any silent loss of information.

The first application case is Carnet de Saveurs, a French cooking blog, but it must not shape the
architecture: anything specific to a blog comes in as a parameter, never as code in this
repository.

## Principles

- **Gram is the pivot format.** Recipes are stored as `.gram` sources; the compiled JSON is
  derived from them and can always be regenerated.
- **Independent of any consumer.** The tool depends neither on a site generator (Astro) nor on a
  recipe manager (Mealie). It stops once it has produced a portable Git corpus; consumers such as
  astro-gram (web), mealie-gram and others take it from there.
- **Source priority.** A recipe is extracted from the best source available, in this order:
  1. structured data from a recipe plugin;
  2. Schema.org `Recipe` JSON-LD;
  3. deterministic HTML extraction;
  4. AI-assisted extraction;
  5. human validation.
- **Never invent.** Neither the converter nor an AI model fills in missing information: a
  quantity, a duration, a temperature, a portion count or an ingredient absent from the source
  stays absent and is reported.
- **Valid is not faithful.** A recipe that passes Gram's validation is syntactically valid; it is
  faithful only once its content has been checked against the source. The corpus keeps both
  statuses apart.
- **Re-conversion stays possible.** The raw WXR and the original HTML of every post stay
  available, so any item can be converted again with a better extractor.

## What must be preserved

- **Recipes**: ingredients, quantities and units, portions, steps, durations and temperatures,
  cookware, multiple preparations and the dependencies between them.
- **Editorial content**: introductions, anecdotes, tips, photos, historical comments, links,
  credits, institutional pages.
- **Cross-cutting metadata**: WordPress id, historical URL, slug, author, dates, taxonomies,
  status, provenance.

## Output corpus

An illustrative layout (not final):

```text
output/
  recipes/              *.gram
  articles/
  pages/
  assets/
  comments/             filtered before any publication
  originals/            raw HTML of each post, for re-conversion
  manifest.json
  url-mapping.json
  migration-report.json
  migration-report.md
```

## Expected capabilities

- A command-line interface.
- A dry-run mode.
- Reproducible conversions: the same input and options give the same output.
- Resumable migrations that never overwrite manual corrections.

## Pilot corpus

Four recipes exercise the hard cases first:

| Recipe | What it exercises |
|---|---|
| Brookie (priority) | two preparations (brownie and cookie), pan size, links, comments |
| Chicken croquettes | an intermediate preparation, portions, several cooking methods |
| Quiche with peas and fresh goat cheese | a savoury recipe with an editorial story |
| Red berry tart | pastry, editorial content |

## Technical constraints

- Reuse the official `@gram-lang` TypeScript packages (`parser`, `kitchen`, `format`, `cli`;
  `analyzer` and `scheduler` only when justified).
- Never reimplement a Gram parser, and never invent a generic intermediate model without first
  demonstrating the limits of the existing one.
- Pin dependency versions.
- Test conversions in CI.

## Out of scope

| Concern | Owner |
|---|---|
| HTML rendering and interactive components | astro-gram |
| Site generation and final SEO | the destination site (Carnet de Saveurs for the first case) |
| Mealie import and export | mealie-gram |
| Cooklang conversion | cooklang-gram |
| Recipe federation | gram-federation |
| Menus and shopping | Mealie / Mealist |
| Bidirectional synchronisation | later |
