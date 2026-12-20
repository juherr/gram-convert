---
title: "Publish the packages under GPL-3.0-or-later with one shared 0.x version and ranged dependencies"
description: "Every @gram-convert package is GPL-3.0-or-later, exposes only its entry point, shares one version released by Changesets, declares Gram ^1.7.1 like astro-gram and caret ranges elsewhere, and is tested on the lowest of them."
type: adr
category: packaging
tags:
  - license
  - gpl
  - versioning
  - changesets
  - npm
status: accepted
created: 2026-12-20
updated: 2026-12-20
author: Julien Herr
project: gram-convert
technologies:
  - npm-workspaces
  - changesets
  - gram
audience:
  - developers
  - contributors
  - package-consumers
related:
  - 0001-modular-import-and-export-adapters.md
  - issue #109, #108, #111, #112, #114, astro-gram#220
---

<!--
Structured MADR (https://github.com/modeled-information-format/structured-madr, v2.0.0), as
used by astro-gram's docs/adr/. See docs/adr/README.md.
-->

# ADR-0002: Publish the packages under GPL-3.0-or-later with one shared 0.x version and ranged dependencies

## Status

Accepted by the maintainer on 2026-12-20, after the merge of #116 to #119; the license
(decision 1) was his choice of the same day. Nothing is published by this ADR: `core` and
`export-schema-org` are first published as `0.1.0-next.0` in #112, through the pipeline of #111.

## Context

### Background and Problem Statement

ADR-0001 split the repository into eight workspace packages, all `private`, at version `0.0.0`,
with no license and every dependency pinned exactly. Milestone M6 publishes them on npm, starting
with `core` and `export-schema-org` for astro-gram (astro-gram#220). Before a first release,
#109 asks to settle what a consumer may rely on: the license of each package (the exporter is
ported from astro-gram), the public API, the supported Node releases, how versions move, and
which Gram releases the packages accept, aligned with astro-gram.

### Current Behavior

- Every package imports the official `@gram-lang/*` packages, which are GPL-3.0-or-later
  (`docs/research.md` §2); no package states a license.
- Each package exports one entry point (`.`, its `src/index.ts`); nothing else is reachable.
- `engines.node` is `>=22.23.4` everywhere, and CI runs the tests on that floor
  (`engines-floor`).
- Gram is pinned at `1.7.0`, every other dependency exactly; astro-gram 0.3.0 declares Gram
  `^1.7.1`. An exact pin in a library makes a consumer on another Gram install a second copy, so
  the compiled model astro-gram passes to the exporter could come from a Gram the exporter does
  not use.
- The gram-convert adapter contract is versioned by `CONVERT_CONTRACT` (ADR-0001).

## Decision Drivers

- A GPL-compatible license, since the packages import GPL code (`docs/research.md` §2).
- One Gram in a consumer's tree: the same floor as astro-gram, ranges rather than pins.
- A contract a consumer can read: what is public, what a version bump means.
- Nothing claimed that is not tested: the floor versions and the license files are checked.

## Considered Options

### Licensing

1. **Plain GPL-3.0-or-later on every package** (chosen by the maintainer, 2026-12-20).
2. GPL-3.0-or-later with astro-gram's Section 7 output exception (ADR-0005 of astro-gram) on
   every package, or only on the exporter.

### Versioning

1. **One version for all packages (Changesets `fixed` group)**.
2. Independent versions per package.

### Dependency ranges

1. **Caret ranges in the published manifests, the lockfile pinning what CI installs, and a CI
   run on the floors**.
2. Exact pins, as today.

## Decision Outcome

1. **License**: every package and the repository are `GPL-3.0-or-later`, with no exception. The
   FSF text is `LICENSE` at the root and in each package directory (npm packs a package's own
   `LICENSE`); `license` is set in every manifest. `test/unit/contracts.test.ts` checks the
   field and that each copy is the FSF text.
2. **Public API**: a package's public API is its `.` entry point and nothing else (no deep
   imports, no other `exports` key); the TypeScript declarations it publishes are part of it.
   The names each entry point exports are recorded in a snapshot
   (`test/unit/__snapshots__/contracts.test.ts.snap`): changing one changes the snapshot, and
   that change needs a changeset. `CONVERT_CONTRACT` stays the adapters' protocol version
   (ADR-0001); changing it is a breaking change of `core`.
3. **Versions**: all the `@gram-convert/*` packages share one version, bumped together by
   Changesets (`.changeset/config.json`, one `fixed` group, `access: public`). Internal
   dependencies name that exact version (ADR-0001). Before 1.0.0, a breaking change of any
   public API is a minor bump and anything else a patch bump; pre-releases use Changesets'
   `pre` mode with the `next` tag (`0.1.0-next.0`, #112). A pull request that changes what a
   package publishes (`src/`, `package.json`, `LICENSE`) adds a changeset; CI's `changeset` job
   runs `changeset status` against the base branch.
4. **Node**: `engines.node` is `>=22.23.4` in every package, as astro-gram; CI tests the floor
   (`engines-floor`) and the version of `mise.toml`.
5. **Dependencies**: published manifests declare `@gram-lang/*` as `^1.7.1`, astro-gram's
   floor, and every other runtime dependency as a caret range from the version tested today.
   The root `package-lock.json` still pins what CI and contributors install, and root
   `devDependencies` stay exact. CI's `dependencies-floor` job installs the floors without the
   lockfile (`scripts/use-dependency-floor.mjs`, through root `overrides`) and runs the tests.
   Raising a floor is a deliberate change of the contract, with a changeset.

### Generated output

Not legal advice; accepted with this ADR before the first publication (review of #117). The
packages carry no additional permission for their output. What `export-schema-org` writes holds,
besides the recipe's own content: Schema.org vocabulary terms (`@context`, `Recipe`, `HowToStep`, `HowToSection`, `Person`, property names), separators, and the labels and
quantities formatted by Gram (`@gram-lang/i18n`, `@gram-lang/renderer`: the localized `or`,
`(optional)`, units), which come under Gram's own license and exceptions. It copies no template,
markup or text of gram-convert's own that a site would then redistribute, so gram-convert claims
no rights over that output; the import adapters and `wp2gram` likewise write the source's
content into Gram. A consumer that publishes the output (astro-gram#220) states its own terms
for it; astro-gram's ADR-0005 exception covers what astro-gram itself copies, not what it takes
from this package. Should a package come to copy its own text into its output, an output
exception is decided then, in a new ADR.

### Consequences

- Good: a consumer gets a stated license, a stated API and one Gram shared with astro-gram.
- Good: the floor claimed in each manifest is installed and tested, not assumed.
- Bad: without an output exception, the JSON-LD astro-gram will take from `export-schema-org`
  (astro-gram#220) is outside the exception astro-gram's ADR-0005 grants for its own output;
  astro-gram#220 states the terms of that output (*Generated output* above).
- Bad: one shared version bumps packages that did not change.
- Neutral: the snapshot sees exported names and value kinds, not types; the install test's
  external TypeScript consumers (ADR-0001) cover the declarations.

### Confirmation

`test/unit/contracts.test.ts` (license, shared version, ranges, engines, entry point, Changesets
group, API snapshot), `test/unit/identity.test.ts` (names and repository metadata, #108), and
the CI jobs `dependencies-floor` and `changeset`.
