# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

gram-convert (named wordpress-to-gram until 2026-12; GitHub redirects the old URL) is a standalone
migration tool: it turns a WordPress cooking blog's export (WXR
plus media) into a portable Git corpus of [Gram](https://gram-lang.org) recipes, editorial
content, media, provenance, a URL mapping, a manifest and migration reports. `README.md` is the
user-facing reference; `docs/vision.md` holds the purpose and scope; GitHub [Issues](https://github.com/juherr/gram-convert/issues) and
[Milestones](https://github.com/juherr/gram-convert/milestones) track planned work, priorities,
acceptance criteria and completion status (do not maintain a separate roadmap file); `docs/architecture.md` describes the
pipeline; `docs/research.md` holds the research behind decisions (Gram packages, licensing);
`docs/adr/` holds the architecture decision records (Structured MADR).

## Commands

Tooling comes from `mise.toml` (Node 26); `package.json` `engines` accepts Node ≥ 22.23.4, and CI
runs the tests on that floor too.

```bash
mise install && npm install
npm run verify              # typecheck + build + all tests: what CI runs
npm run typecheck           # tsc --noEmit, on the sources of every package and the tests
npm run build               # tsc -b: each package's dist/ (JS + .d.ts), dependencies first
npm test                    # vitest: projects "unit" (test/unit), "package" (test/package) and "acceptance" (test/acceptance)
npx vitest run --project package   # clean build, built CLI, install of the packed packages (registry)
npx vitest run --project unit
npx changeset              # add a changeset (a change to what a package publishes needs one)
npx changeset status --since=origin/main   # what CI's `changeset` job checks
node scripts/release-plan.ts      # the release plan (Node runs scripts/*.ts as they are); README "Releasing"
npx vitest run test/unit/smoke.test.ts -t "part of the test name"   # a single test
WP2GRAM_WXR=/path/to/export.xml npx vitest run --project acceptance  # opt-in, real export
WP2GRAM_WXR=… WP2GRAM_PILOTS=slug-a,slug-b npx vitest run --project acceptance  # + pilot recipes
npm run wp2gram -- inventory <export.xml> [--config <file>]
npm run wp2gram -- migrate <export.xml> --out <dir> [--config <file>] [--media <dir>] [--download] [--dry-run] [--regenerate <id|slug>]...
npm run gram-convert -- export schema-org <file.gram> [--json] [--url <url>] [--step-url <template with {n}>] ...
npm run gram-convert -- import jsonld <file.json> --language fr [--source-url <url>] [--json]
npm run gram-convert -- import html <file.html> --language en [--source-url <url>] [--json]
```

There is no linter or formatter configured. The CLI runs from source through `tsx` (no build
needed); `README.md` documents its options, exit codes and config file. `WP2GRAM_PILOTS` is never
written to the repository, and the acceptance tests print counts and codes only.

## Architecture

The target pipeline is in `docs/architecture.md`: WXR parsing and inventory, extraction by source
priority, Gram generation, official validation, a faithfulness check, then the corpus and its
reports. The code is one npm workspace per package of ADR-0001 (`docs/adr/`), under `packages/`
(`@gram-convert/<name>`, all public, `core` and `export-schema-org` since #112, the others since #115, one shared version, exact between them), whose dependency
direction `npm run verify` enforces (`.dependency-cruiser.cjs`, `test/unit/boundaries.test.ts`):
`core` ← `import-core` ← `import-text` ← `import-html` ← `wordpress`, `import-core` ←
`import-jsonld` (no `import-text`, `import-html` or `wordpress`), and `core` ←
`export-schema-org`, `core` ← `gram-convert` (which loads its adapters by name at run time and
imports none; no import package or `wordpress` reaches an exporter); a package reaches another
only through its name (its `src/index.ts`) and declares in its own `package.json` every package
it imports; nothing outside `wordpress` imports WXR or the site conventions, nothing outside the two
CLIs (`packages/wordpress/src/cli/`, `packages/cli/src/`) imports `node:fs`, and
nothing in `import-*` parses HTML except `import-html`. `exports` point to `dist/` (built by
`npm run build`, `tsc -b` in dependency order, never committed) and, under the `source`
condition, to `src/`: `tsx --conditions=source`, Vitest and `npm run typecheck` read the
sources, so no build is needed to run or test, except the `package` project (`test/package/`, one
file at a time): `built.test.ts` rebuilds every package cleanly and runs the built `wp2gram` under
plain Node; `install.test.ts` is ADR-0001's install test (each package and its internal closure
packed, installed alone outside the repository with an empty cache, then used through its entry
point or bin and compared with the sources, plus, for each library, an external TypeScript consumer of
its published declarations). It guarantees an install together with the internal closure's tarballs, not of a
single tarball nor from a registry (checked at publication). The other projects never read
`dist/` (checked in `boundaries.test.ts`), since the package project rebuilds it while they run. The package list comes from the root `workspaces`
(explicit `packages/<name>` entries; `test/support/workspaces.ts`): a new package goes there, in
`build`, gets `references` matching its dependencies, and an install scenario.

- `packages/core/src/`: `result` (`Diagnostic`, `Loss`, `ExportResult`), `toolchain` (wrapper over the
  official parse, compile and format), `compose` (`composeRecipe(entry, host)`: the module graph,
  then `compileComposedGraph`, with the caller's `ModuleHost`), `adapter` (the `gram-convert`
  adapter contract, `CONVERT_CONTRACT`) and `compiled` (every read of Gram 1.7.1's compiled model,
  typed, with no type assertion);
- `packages/import-core/src/` (source-neutral): `metadata` (`SourceMetadata`, the image and link
  resolvers), `frontmatter`, `language/` (`types`: the `LanguagePack` port and its
  `LanguageVocabulary`; `index`: `languagePack(code)`; `fr/`, the French pack; `en/`, the English
  pack; `option`: the `--language` option of the import adapters; no word of either language lives outside its pack's directory), `text/` (`typography`: `normalizeTypography`, applied on both
  sides of every source-vs-Gram comparison; `edit-distance`), `annotate` (durations,
  temperatures, ingredient mentions), `list-items` (the items of a list line, each with its own
  quantity), `contradiction` (the shared quantity-contradiction rule of generator and check),
  `attribution`, `step-text`, `review` (review data for a converted recipe) and `text/markup`
  (`unsafeInGram`, `markdownLiteral`, shared by the import adapters);
- `packages/import-text/src/` (unstructured sources, on `Line[]`): `line` (the `Line` type), `segment`
  (lines to intro and ingredient groups), `leaves-gram`, `generate` (the deterministic draft:
  Gram source, article, review) and `faithfulness` (the 25-code check of a draft against its
  lines);
- `packages/import-html/src/`: `lines` (HTML to `Line[]`), `import` (`importHtml`) and `adapter`
  (`gram-convert import html`);
- `packages/import-jsonld/src/` (structured sources, no `Line[]`): `read` (`readJsonLd`: the first
  Schema.org `Recipe` of a JSON-LD document, values with their JSON Pointers, losses for what it
  cannot carry; temporary until gram#468), `duration` (`gramDuration`: ISO 8601 to a Gram
  duration, as stated), `map` (`mapJsonLdRecipe`: the Gram draft, sections and steps as stated,
  quantities on the step mention or a declaration step), `fidelity` (`checkJsonLdFidelity`: the
  structured check), `import` (`importJsonLd`) and `adapter` (`gram-convert import jsonld`);
- `packages/wordpress/src/`: `wxr/` (`parse`: WXR to the raw `WxrDocument`, refusing any DTD;
  `entities`; `media`; `featured-image`; `privacy`: `toPublishable`; `types`), `site/`
  (`conventions`: the `SiteConventions` port; `config`: the JSON config file), `post-meta`
  (`PostMeta` from a publishable item, its normalisation into `SourceMetadata`,
  `wordpressDraft`), `inventory`, `media/` (`plan`, `resolve`, `acquire`), `corpus/`
  (`classify`, `markdown`, `provenance`, `links`, `manifest`, `plan`: the pure `planCorpus`;
  `report`), `paths` (safe slugs) and `cli/` (`main`: the `wp2gram` entry point and exit codes;
  `inventory`; `migrate`: the orchestration; the `fs` and `fetch` adapters). Only
  `packages/wordpress/src/cli/` imports `node:fs` there.
- `packages/export-schema-org/src/` (ported from astro-gram 567f1d7, temporary until gram#7):
  `schema-org` (`exportSchemaOrgRecipe`: a composed recipe to a Schema.org `Recipe`, losses for
  frontmatter values it cannot publish, `SchemaOrgOptionError` for an invalid option), `meta`
  (`recipeMetadata`), `date` (`isIsoDate`) and `adapter` (`gramConvertAdapter`). Its parity with
  astro-gram is `test/unit/export/parity.test.ts`, on `test/fixtures/schema-org/` (CC0, copied
  from astro-gram) and the reference output `astro-gram-a15b8b6.json` (`docs/schema-org-parity.md`); a new difference goes in
  its `REVIEWED_DIFFERENCES` with its reason.
- `packages/cli/src/`: `main` (`gram-convert export <format> <file.gram>` and `import
  <format> <file>`, the adapter tables, generic usage checked before an adapter loads, the `--json` failure envelope, exit codes
  0 to 4), `host` (`fileHost`, the filesystem `ModuleHost`, with `paths:` aliases), `config`
  (`.gram/config.yaml`) and `cli` (the bin).

**Raw versus publishable**: `parseWxr` returns the raw, unfiltered export (logins, e-mails, IP
addresses, comment bodies, every postmeta key), which stays in memory. Anything written to an
output goes through `toPublishable` from `packages/wordpress/src/wxr/privacy.ts`, whose rules (commenter pseudonyms,
postmeta allow-list) are described in the Privacy section of `docs/architecture.md`.

TypeScript is configured for NodeNext (`tsconfig.base.json`, extended by the root
`tsconfig.json` and each package's composite `tsconfig.json`): relative imports carry the `.js` extension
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
- **Versions and ranges (ADR-0002)**: the root `devDependencies` are pinned exactly (`.npmrc` sets
  `save-exact=true`); a package's runtime dependencies are caret ranges (`@gram-lang/*` at
  `^1.7.1`, astro-gram's floor), its internal ones the exact shared version. One
  `package-lock.json` at the root is committed; edit it with `npx npm@11` (npm 10 drops the
  `libc` fields). CI's `dependencies-floor` job tests the floors.
- **License**: every package is GPL-3.0-or-later, with no exception (ADR-0002); each package
  directory carries a copy of the root `LICENSE`. Every package is public (`core` and
  `export-schema-org` since #112, the others since #115): never put `"private": true` back on one
  that npm holds.
- **Changesets**: all packages share one version (`fixed` group); a change to what a package
  publishes (`src/`, `package.json`, `LICENSE`) comes with a changeset (`npx changeset`,
  `.changeset/README.md`). A change to a package's exported names updates
  `test/unit/__snapshots__/contracts.test.ts.snap` deliberately.

## Tests

- TDD: write the failing test first, then the code.
- Unit tests (`test/unit`) run on synthetic, hand-written fixtures under `test/fixtures`.
- Acceptance tests (`test/acceptance`) run only on a real WXR export named by the `WP2GRAM_WXR`
  environment variable, and skip when it is unset. CI does not have a real export.
