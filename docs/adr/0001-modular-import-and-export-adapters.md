---
title: "Split the converter into modular import and export adapters around Gram"
description: "wordpress-to-gram becomes the first consumer of independently installable x-to-gram and gram-to-x adapters, with the Gram source and the official compiled model as the only interchange boundary, reached through staged, behaviour-preserving steps."
type: adr
category: architecture
tags:
  - gram
  - interoperability
  - packaging
  - upstream
status: proposed
created: 2026-12-17
updated: 2026-12-17
author: Julien Herr
project: wordpress-to-gram
technologies:
  - gram
  - typescript
  - npm-workspaces
audience:
  - developers
  - contributors
related:
  - issue #82 (this RFC), #20, #83, #15, #78, #79, #80
---

<!--
Structured MADR (https://github.com/modeled-information-format/structured-madr, v2.0.0), as
used by astro-gram's docs/adr/. See docs/adr/README.md.
-->

# ADR-0001: Split the converter into modular import and export adapters around Gram

## Status

Proposed. It needs the maintainer's approval (#82); nothing below is implemented by this ADR.

## Context

### Background and Problem Statement

The WordPress migration of the first application case is done (milestone M4). What it built is
mostly not about WordPress: a deterministic, language-parameterised reader of recipe prose, a
Gram generator that never invents data, and a faithfulness check that keeps syntactic validity
and fidelity apart. #82 asks to make WordPress the first consumer of conversion adapters that
can be used on their own, in both directions:

- **import** (`x-to-gram`): WordPress WXR today; Schema.org JSON-LD next (#15); Mealie and
  Cooklang later;
- **export** (`gram-to-x`): Schema.org `Recipe` first (#83), today maintained in astro-gram
  (`src/json-ld.ts`).

The stated requirement is strict: *a user importing JSON-LD should never need WordPress, Astro
or an AI provider installed.* The current repository cannot meet it: it is one private package
whose seven runtime dependencies (`@gram-lang/format`, `kitchen`, `parser`, `entities`,
`fast-xml-parser`, `parse5`, `yaml`) are installed together.

### Current state (measured on `main` 051b4fc, 2026-12-17)

The module graph (`src/`, 61 modules, 193 relative imports, read with dependency-cruiser) is
already close to the target. The engine (`extract/segment`, `extract/list-items`, `gram/*`,
`check/*`, `review/`, `language/`, `text/`) works on `Line[]` and on Gram's compiled model, and
only three edges tie it to WordPress or to the site:

| Edge | Why it is WordPress-specific | Cut |
|---|---|---|
| `gram/post-meta` → `wxr/featured-image`, `wxr/privacy` | builds `PostMeta` from a publishable WXR item | move to the WordPress adapter; the engine receives the metadata |
| `extract/inventory` → `wxr/*`, `site/conventions` | statistics over a WXR document | move to the WordPress adapter |
| `gram/generate`, `gram/frontmatter` → `site/conventions` | read only `language` and `ignoredCategories` | pass the `LanguagePack` and the category choice as explicit options |

`html/lines` (parse5, entities) is a source adapter, not engine: HTML to `Line[]`. `Line` is the
import-side interchange and moves with the engine.

### Upstream state (checked 2026-12-17, Gram 1.7.1 latest on npm)

| Capability | Upstream | Status | Local consequence |
|---|---|---|---|
| Typed compiled model, token guards | gram#339 | delivered in 1.7 (`type: "timer"` literal tags, `isUsage`, `tokenKind` in `@gram-lang/kitchen` 1.7.0) | #20 can remove the casts of `src/check/compiled.ts` |
| Compiled JSON "format 2" | gram#535 (RFC, draft v0.3) | open | exporters read the model through one accessor module, so a format switch is one change |
| Schema.org `Recipe` export | gram#7 | the maintainer plans it in `@gram-lang/renderer`, from the compiled model; absent from 1.7.1 (`exports`: `.`, `gram.css`, `gantt.css`) | #83 is a temporary adapter with retirement criteria |
| Schema.org JSON-LD reader as a library | gram#468 | open, no maintainer answer | #15 keeps its own reader behind the same contract |
| Library importer (deterministic / AI / hybrid) | gram#471, #469, #470 | open discussion | the engine stays here until boundaries are agreed (#79) |
| Programmatic authoring, literal serialization | gram#467 | open | `gram/generate` keeps its literal handling |

### Current Limitations

1. **All or nothing install**: any use installs the WXR, HTML and YAML parsers.
2. **No public entry point**: `src/index.ts` exports only `PACKAGE_NAME`; the CLI is the only
   integration path.
3. **No export direction**: the Schema.org mapping lives in an Astro package, so a non-Astro
   consumer re-implements it or installs Astro.
4. **Casts on the compiled model** (`src/check/compiled.ts`, #20), written against 1.6.2's types.

## Decision Drivers

### Primary Decision Drivers

1. **Install only what is used**: an import or export adapter is installable without WordPress,
   Astro or an AI SDK, proven by a clean-install test, not by convention.
2. **Gram is the interchange**: the Gram source and the official compiled model are the only
   shared representation; no intermediate recipe model (CLAUDE.md, *Constraints to keep*).
   Import adapters produce `Line[]` plus source metadata for the engine, which produces Gram.
3. **WordPress compatibility**: `wp2gram inventory` and `migrate`, their options, exit codes,
   config file, corpus layout, reports and resume behaviour stay byte-for-byte compatible; the
   existing unit tests and the opt-in acceptance run on the real export are the gate.
4. **Upstream first**: every adapter that duplicates a planned upstream capability is temporary
   and records how it retires.

### Secondary Decision Drivers

1. **Ecosystem libraries over hand-written generic code** (the maintainer's preference).
2. **Never invent, report losses**: every direction reports what it could not carry. A compiled
   recipe alone does not guarantee a lossless round trip, so none is claimed.
3. **No premature publication**: package names, a repository rename and npm publication are
   separate decisions (#82, *Scope*).

## Considered Options

### Option 1: One package with subpath exports

**Description**: keep one `package.json`, expose `./import/jsonld`, `./export/schema-org`,
`./wordpress`… in `exports`, and enforce the dependency direction with a boundary check.

**Advantages**:
- Smallest change; one version, one lockfile, one test run.

**Disadvantages**:
- Fails primary driver 1: installing it installs every dependency, WordPress parsers included.
  Optional peer dependencies would move the failure from install time to run time.

**Risk Assessment**:
- **Technical Risk**: Low.
- **Schedule Risk**: Low.
- **Ecosystem Risk**: Medium. Consumers pay for dependencies they never load.

### Option 2: npm workspaces in this repository, one private package per adapter

**Description**: `packages/*`, each with its own `package.json` (exact pins, shared
`package-lock.json`), depending on each other by workspace name. Reached in stages, after the
boundaries are proven in place.

**Advantages**:
- Each package declares only its own dependencies, so a clean install proves driver 1.
- One repository keeps one CI, one review and the existing regression tests.
- npm workspaces are built into npm (no extra tool); `mise.toml` and the Node floor are unchanged.

**Disadvantages**:
- More `package.json` files to keep in step; Dependabot needs a directory per package.
- Sources run through `tsx` today; an outside consumer of a TypeScript-source package needs
  `tsx` or a build, which only matters at publication (a separate decision).

**Risk Assessment**:
- **Technical Risk**: Low. The graph already has only three edges to cut.
- **Schedule Risk**: Medium. Five to six reviewable steps.
- **Ecosystem Risk**: Low.

### Option 3: One repository per adapter

**Advantages**:
- Strongest isolation; each repository can choose its own license.

**Disadvantages**:
- Cross-repository changes for every contract change while the contracts are still moving;
  duplicated CI and fixtures. Premature before any adapter is published.

**Risk Assessment**:
- **Technical Risk**: Low. **Schedule Risk**: High. **Ecosystem Risk**: Medium.

### Option 4: Wait for upstream (gram#471, gram#7) and move everything there

**Advantages**:
- No local architecture to maintain.

**Disadvantages**:
- gram#471 and gram#468 have no maintainer answer yet; gram#7 has no date. The WordPress
  adapter, privacy and corpus orchestration would stay here regardless (gram#471 leaves them to
  the caller).

**Risk Assessment**:
- **Technical Risk**: Low. **Schedule Risk**: High (unbounded). **Ecosystem Risk**: Low.

## Decision Outcome

**Chosen option: Option 2**, reached in stages, with the boundaries enforced and tested inside
`src/` before any file moves to a package.

### Package map (directory names; package names are working names)

```text
                      @gram-lang/parser, kitchen, format
                                    ▲
                               ┌────┴────┐
                               │  core   │  diagnostics, losses, toolchain, compiled-model reads (#20)
                               └────┬────┘
              ┌─────────────────────┼──────────────────────┐
        ┌─────┴──────┐                              ┌──────┴────────────┐
        │ import-    │  Line[] → Gram: language     │ export-schema-org │  compiled → Schema.org Recipe (#83)
        │ engine     │  packs, segment, annotate,   └──────▲────────────┘
        │            │  generate, faithfulness            │
        └─▲────▲─────┘                                    │
          │    │                                          │
 ┌────────┴┐ ┌─┴───────────┐                              │
 │ import- │ │ import-     │  JSON-LD → Line[] + meta (#15)│
 │ html    │ │ jsonld      │                              │
 └──▲──────┘ └──▲──────────┘                              │
    │           │                                         │
 ┌──┴───────────┴──┐                                      │
 │   wordpress     │  WXR, privacy, inventory, classify,  │
 │                 │  media, corpus, reports, resume      │
 └──────▲──────────┘                                      │
        │                                                 │
 ┌──────┴─────────────────────────────────────────────────┴──┐
 │ cli: `wp2gram` (unchanged) and a thin `import`/`export`    │
 │ dispatcher that loads only installed adapters             │
 └───────────────────────────────────────────────────────────┘
```

| Package | Owns (from today's `src/`) | Runtime dependencies | Must not depend on |
|---|---|---|---|
| `core` | `Diagnostic`, `Loss`, `ConversionStatus`; `gram/toolchain`; `check/compiled` | `@gram-lang/parser`, `kitchen`, `format` | any adapter |
| `import-engine` | `Line` type, `language/`, `text/`, `extract/segment`, `extract/list-items`, `gram/` (minus `post-meta`), `check/faithfulness`, `review/` | `core`, `yaml` | HTML, WXR, filesystem, AI SDK |
| `import-html` | `html/lines`, `wxr/entities` | `import-engine`, `parse5`, `entities` | WXR |
| `import-jsonld` | new (#15) | `import-engine` (+ `import-html` only for HTML in text fields) | WXR, Astro |
| `export-schema-org` | ported from astro-gram `src/json-ld.ts` (#83) | `core` | Astro, import packages |
| `wordpress` | `wxr/`, `site/`, `extract/inventory`, `gram/post-meta`, `corpus/`, `media/`, `paths` | `import-engine`, `import-html`, `import-jsonld`, `fast-xml-parser` | Astro, AI SDK |
| `cli` | `cli/` | the adapters it dispatches to | — |

Only `cli` imports `node:fs` (unchanged rule). Shared code goes to `core` only when both
directions need it: diagnostics and losses do; provenance, review declarations and the language
packs are import-only and stay in `import-engine`. Synthetic fixtures stay under `test/fixtures`
as a dev-only resource, never a runtime package.

### Contracts

Library first; the CLI is a thin layer over these.

```ts
// core
interface Diagnostic { code: string; severity: 'error' | 'warning' | 'info'; message: string; location?: SourceLocation }
interface Loss { what: string; reason: string; location?: SourceLocation }   // never silently dropped
interface ConversionStatus { toolchain: 'valid' | 'invalid'; fidelity: 'faithful' | 'unfaithful' | 'unchecked' }

// import: every source adapter ends in the same engine call
interface ImportResult {
  gram: string | null;            // null with a blocking diagnostic, never a guessed recipe
  article?: string;               // editorial text moved out of the recipe
  review: ConversionReview;       // declared rewrites and interpretations (today's review)
  provenance: Provenance;         // source ids, URLs, original text where needed
  diagnostics: Diagnostic[]; losses: Loss[]; status: ConversionStatus;
}
// ExtractionStrategy: 'deterministic' built in; an AI strategy is an interface the caller
// implements (#16, #17), bound by the same never-invent check. No AI SDK dependency anywhere.

// export: from the official compiled model, plain data out, explicit site-owned options
interface ExportResult<T> { value: T; diagnostics: Diagnostic[]; losses: Loss[] }
function exportSchemaOrgRecipe(compiled: Compiled, options: SchemaOrgOptions): ExportResult<SchemaOrgRecipe>
```

Image resolution, page URLs, step anchors and `<script>` serialization stay with the site
(astro-gram #178); the exporter receives description, author and dates explicitly, and computed
Gram durations only on opt-in.

### CLI composition

- `wp2gram inventory` / `migrate` keep their commands, options and exit codes (`0`, `1`, `2`).
- A thin dispatcher (`import <format> <input>`, `export <format> <file.gram>`) knows adapters by
  a static table of package names and loads them with `import()`. A missing adapter is exit code
  `3` with a diagnostic naming the package to install; `--json` prints `ImportResult` /
  `ExportResult` as machine-readable output.
- Two documented integration paths for the Gram CLI, with no upstream change for the proof:
  call the library, or delegate to an explicitly configured executable that speaks the `--json`
  contract.

### Boundary enforcement

`dependency-cruiser` (18.9.1) encodes the "must not depend on" column as rules in `npm run
verify`. Measured on `main`: with its default TypeScript parser it cruises nothing (its
`typescript` range excludes 7.0.x), and with `@swc/core` as parser it reads all 61 modules and
already reports the expected `gram/post-meta → wxr` violations. After the split, a clean-install
test packs each package, installs it into an empty directory and fails if `npm ls --all` holds a
forbidden package (`fast-xml-parser` or `astro` for `import-jsonld`; `astro`, `parse5` or
`fast-xml-parser` for `export-schema-org`; an AI SDK anywhere).

### Upstream retirement criteria

| Temporary adapter | Retires when | Then |
|---|---|---|
| `export-schema-org` | `@gram-lang/renderer` ships the Schema.org export (gram#7) and the ported golden tests pass against it, or every difference is reviewed and accepted | the package delegates, then is removed; astro-gram #178 delegates directly |
| `import-jsonld` reader | gram#468 ships a library reader keeping `HowToSection` names | the adapter keeps only the `Line[]` mapping |
| casts in `core` | done by gram#339 in 1.7 (#20) | `check/compiled` reads the typed model |
| compiled-model accessor | gram#535 (format 2) is released | switch in `core` only |
| `import-engine` | gram#471 is accepted with agreed boundaries (#79) | contribute the engine; this repository keeps `wordpress` |

## Migration Plan

Each stage is one pull request, behaviour-preserving unless stated, gated by `npm run verify`,
plus the acceptance run on the real export (`WP2GRAM_WXR`, run locally by the maintainer) for
stages that touch the WordPress path. The corpus produced on the real export must stay
identical (manifest hashes) through stages 1 to 3.

1. **Cut the edges in place.** Move `gram/post-meta` and `extract/inventory` to a `wordpress/`
   directory, replace the `SiteConventions` parameter of `generate` and `frontmatter` with the
   language pack and the category choice, move `Line` to the engine. Regroup `src/` into
   `core/`, `import/engine/`, `import/html/`, `wordpress/`, `cli/`. Add dependency-cruiser
   (with `@swc/core`) and its rules to `verify`.
2. **Typed compiled model (#20).** Rewrite `check/compiled` on `@gram-lang/kitchen` 1.7's
   types; no cast left, same faithfulness results.
3. **Workspaces.** Move the directories to `packages/*` with their own dependencies; add the
   clean-install test and one Dependabot entry per package. `wp2gram` runs as before.
4. **First exporter (#83).** Check redistribution of astro-gram's `json-ld.ts` and its fixtures
   (GPL-3.0-or-later there, undecided here), port it with its golden tests, compare semantic
   JSON with astro-gram at c107e38 and review every difference; add `export schema-org` to the
   dispatcher. astro-gram keeps its own path until parity is proven (#178).
5. **JSON-LD import (#15).** `import-jsonld`, used both standalone and by `wordpress` when a
   post carries recipe-plugin JSON-LD; `import jsonld` in the dispatcher.
6. **Proof.** Synthetic fixtures run through library and CLI with equal results; JSON-LD import
   in an install without `wordpress`, Schema.org export without Astro; installed graph
   inspected. Bilingual import fixtures need a second language pack (#18); until then the
   bilingual proof covers export (locale) and the English JSON-LD reader.

## Consequences

### Positive

- Each direction is installable and testable on its own; the WordPress tool becomes a consumer.
- One Schema.org mapping instead of two once astro-gram delegates (#178).
- Upstream contributions (#80) have a clean unit to offer.

### Negative

- More manifests and Dependabot entries; workspace moves touch every import path once.
- `docs/vision.md` describes a standalone migration tool; it needs an update when this is
  accepted.

### Neutral

- Licensing stays undecided and every package stays `private`.

## Open Questions for the Maintainer

1. Package scope and names (working names above), and whether the repository is renamed.
2. One dispatcher binary next to `wp2gram`, or new subcommands of `wp2gram`.
3. Whether the Schema.org exporter's code may come from astro-gram under its current license.

## More Information

- Issues: #82 (this RFC), #20, #83, #15, #78, #79, #80; astro-gram #178.
- Upstream: gram#7, gram#339, gram#467, gram#468, gram#469, gram#470, gram#471, gram#535
  (https://git.gram-lang.org/gram-lang/gram).
