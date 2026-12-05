# Architecture

First draft; it will grow with the milestones of `roadmap.md`.

## Pipeline

```text
WXR export + media
  → inventory and classification   (recipes, articles, pages, media, comments)
  → extraction, by source priority (recipe plugin, JSON-LD, HTML, AI-assisted, human)
  → Gram generation                (.gram sources)
  → official validation            (@gram-lang parser, kitchen, format)
  → faithfulness check             (the recipe against its source)
  → corpus and reports             (manifest, URL mapping, migration reports)
```

Each stage records what it could not handle, so losses and ambiguities reach the reports instead
of disappearing.

## Boundaries

The intent is hexagonal:

- **Core**: works on extracted lines (`Line[]`) and on Gram's compiled model. There is no
  intermediate recipe model; Gram is the domain model, through the official packages.
- **Adapters**:
  - WXR (reading the WordPress export);
  - filesystem (media, output corpus, originals);
  - language pack (language-specific parsing of quantities, ingredients, durations);
  - site conventions (hosts, base URL, output layout, URL mapping rules).

Nothing specific to one blog lives in the core: it comes in through the language pack and the
site conventions.

## Planned layout

```text
src/
  wxr/        parse, entities, media, types, privacy
  html/       lines
  gram/       toolchain, step-text
  review/     review
  media/      plan, with host and output layout as parameters
  paths.ts    safe slugs
  cli/        inventory, then the conversion commands
```

## Provenance of the code

The first modules are ported from `carnet-de-saveurs/migration`, an earlier migration tool written
for a single blog. Only its generic parts are ported, with synthetic tests; its blog-specific
content, fixtures and URLs stay out of this repository.
