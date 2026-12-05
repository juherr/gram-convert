# wordpress-to-gram

Migrate the editorial heritage of a WordPress cooking blog into a portable Git corpus:
[Gram](https://gram-lang.org) recipes (`.gram`), Markdown/MDX articles and pages, media,
metadata, provenance, a URL mapping, a manifest and migration reports.

The converter reads a WordPress export (WXR) and the blog's media. It never invents missing
information (a quantity, a duration, a temperature, a portion count, an ingredient) and reports
every loss or ambiguity instead of dropping it silently. It depends on no site generator and no
recipe manager: the corpus it produces is meant for any Gram consumer.

## Status

Early. The repository holds the project skeleton only; no conversion is implemented yet. See
[`docs/roadmap.md`](docs/roadmap.md) for the milestones and the MVP acceptance criteria.

## Requirements

- Node.js 22.23.4 or later (the repository pins Node 26 through [mise](https://mise.jdx.dev)).
- npm.

## Commands

```bash
mise install && npm install
npm run verify      # typecheck + tests: what CI runs
npm run typecheck   # tsc --noEmit
npm test            # vitest: unit tests, plus acceptance tests when WP2GRAM_WXR is set
WP2GRAM_WXR=/path/to/export.xml npm test   # also run the acceptance tests on a real export
```

## Documentation

- [`docs/vision.md`](docs/vision.md): purpose, principles, scope and out of scope.
- [`docs/architecture.md`](docs/architecture.md): the conversion pipeline and its boundaries.
- [`docs/roadmap.md`](docs/roadmap.md): milestones, acceptance criteria, open points, backlog.
- [`docs/research.md`](docs/research.md): the Gram packages used and the licensing assessment.

## License

Undecided. The Gram packages this tool depends on are GPL-3.0-or-later (see
[`docs/research.md`](docs/research.md)); until a decision is made, the package is private and
carries no license file.
