# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

wordpress-to-gram is a standalone migration tool: it turns a WordPress cooking blog's export (WXR
plus media) into a portable Git corpus of [Gram](https://gram-lang.org) recipes, editorial
content, media, provenance, a URL mapping, a manifest and migration reports. `README.md` is the
user-facing reference; `docs/vision.md` holds the purpose and scope; `docs/roadmap.md` tracks
milestones, the MVP acceptance checklist and open points; `docs/architecture.md` describes the
pipeline; `docs/research.md` holds the research behind decisions (Gram packages, licensing).

## Commands

Tooling comes from `mise.toml` (Node 26); `package.json` `engines` accepts Node ≥ 22.23.4, and CI
runs the tests on that floor too.

```bash
mise install && npm install
npm run verify              # typecheck + all tests: what CI runs
npm run typecheck           # tsc --noEmit
npm test                    # vitest: projects "unit" (test/unit) and "acceptance" (test/acceptance)
npx vitest run --project unit
npx vitest run test/unit/smoke.test.ts -t "part of the test name"   # a single test
WP2GRAM_WXR=/path/to/export.xml npx vitest run --project acceptance  # opt-in, real export
```

There is no linter or formatter configured. Development runs TypeScript directly through `tsx`;
how the CLI is distributed (build step or not) is an open point of the roadmap.

## Architecture

The target pipeline is in `docs/architecture.md`: WXR parsing and inventory, extraction by source
priority, Gram generation, official validation, a faithfulness check, then the corpus and its
reports. The modules of milestones M1 and M2, ported from an earlier, blog-specific migration tool
and parameterised on the way in, are in place:

- `src/wxr/`: `parse` (WXR to the raw `WxrDocument`, refusing any DTD), `entities` (HTML entity
  decoding), `media` (media references of a post), `privacy` (`toPublishable`), `types`;
- `src/html/lines.ts`: post HTML to `Line[]`;
- `src/language/`: `types` (the `LanguagePack` port and its `LanguageVocabulary`) and `fr/`, the
  French pack; no French word lives outside `src/language/fr/`;
- `src/text/`: `typography` (`normalizeTypography`, applied on both sides of every source-vs-Gram
  comparison) and `edit-distance`;
- `src/site/conventions.ts`: the `SiteConventions` port (language, ignored categories, permalink);
- `src/extract/`: `segment` (post lines to intro and ingredient groups) and `inventory`;
- `src/gram/`: `toolchain` (wrapper over the official parse, compile and format), `step-text`,
  `annotate` (durations, temperatures, ingredient mentions) and `generate` (the deterministic
  draft: Gram source, article, review);
- `src/check/`: `faithfulness` (the 21-code check of a draft against its source) and `compiled`
  (every cast read of Gram 1.6.2's compiled model);
- `src/review/review.ts`: review data for a converted recipe;
- `src/media/plan.ts`: the media plan, with site hosts, base URL and output layout as options;
- `src/paths.ts`: safe slugs.

The CLI (`src/cli/`) is still to come.

**Raw versus publishable**: `parseWxr` returns the raw, unfiltered export (logins, e-mails, IP
addresses, comment bodies, every postmeta key), which stays in memory. Anything written to an
output goes through `toPublishable` from `src/wxr/privacy.ts`, whose rules (commenter pseudonyms,
postmeta allow-list) are described in the Privacy section of `docs/architecture.md`.

TypeScript is configured for NodeNext: relative imports carry the `.js` extension
(`import { x } from './wxr/parse.js'`), and `verbatimModuleSyntax` requires `import type` for
type-only imports.

## Constraints to keep

- **No Gram parser of our own**: parsing, compilation, formatting and validation stay in the
  official `@gram-lang/*` packages.
- **No intermediate recipe model**: modules work on extracted lines (`Line[]`) and on Gram's
  compiled model. Introducing another model requires demonstrating the limits of the existing one.
- **Never invent data**: a quantity, duration, temperature, portion count or ingredient missing
  from the source stays missing and is reported. This holds for AI-assisted extraction too.
  A syntactically valid recipe is not a faithful one: keep the two statuses distinct.
- **Nothing blog-specific in this repository**: no content, text, URLs, fixtures or code tied to a
  particular blog (including the first application case). Blog-specific behaviour goes through
  parameters (site conventions, language packs); fixtures are written by hand.
- **Privacy of outputs**: author logins, commenter identities, comment bodies and post metadata
  must not reach a publishable output unfiltered. Real exports and `output/` are gitignored and
  never committed.
- **Exact pinned versions**: dependencies are pinned without ranges (`.npmrc` sets
  `save-exact=true`); `package-lock.json` is committed.
- Licensing is undecided (Gram is GPL-3.0-or-later): the package stays `private`, with no license
  file.

## Tests

- TDD: write the failing test first, then the code.
- Unit tests (`test/unit`) run on synthetic, hand-written fixtures under `test/fixtures`.
- Acceptance tests (`test/acceptance`) run only on a real WXR export named by the `WP2GRAM_WXR`
  environment variable, and skip when it is unset. CI does not have a real export.
