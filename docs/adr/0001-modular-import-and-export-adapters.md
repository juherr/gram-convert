---
title: "Split the converter into modular import and export adapters around Gram"
description: "wordpress-to-gram becomes the first consumer of independently installable x-to-gram and gram-to-x adapters, with Gram as the only interchange, reached through staged, behaviour-preserving steps."
type: adr
category: architecture
tags:
  - gram
  - interoperability
  - packaging
  - upstream
status: accepted
created: 2026-12-17
updated: 2026-12-19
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
  - issue #82 (this RFC), #20, #83, #15, #18, #78, #79, #80
---

<!--
Structured MADR (https://github.com/modeled-information-format/structured-madr, v2.0.0), as
used by astro-gram's docs/adr/. See docs/adr/README.md.
-->

# ADR-0001: Split the converter into modular import and export adapters around Gram

## Status

Accepted by the maintainer on 2026-12-17 (PR #84), after one review round. Nothing below is
implemented by this ADR; the implementation follows the migration plan (milestone M5), and each
stage is reviewed on its own pull request.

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
`fast-xml-parser`, `parse5`, `yaml`) are installed together; `yaml` is imported by tests only
(`test/unit/gram/frontmatter.test.ts`, `generate-security.test.ts`), never by `src/`.

### Current coupling (measured on `main` 051b4fc)

The module graph (`src/`, 61 modules, 193 relative imports, read with dependency-cruiser) has
two kinds of coupling between the engine and its sources.

**Import edges.** Moving a type is not enough where the engine calls a source parser:

| Edge | Coupling | Cut (stage 1) |
|---|---|---|
| `gram/generate` → `html/lines` (`generateDraft(sourceHtml, …)` calls `htmlToLines`, l. 221) | runtime: the generator parses HTML | the generator takes `Line[]`; the adapter parses |
| `check/faithfulness` → `html/lines` (`htmlToLines(input.sourceHtml)`, l. 789 for links, l. 824 for segmentation) | runtime: the check re-parses the source HTML | the check takes the same `Line[]` the generator received |
| `extract/segment`, `gram/leaves-gram` → `html/lines` | type only (`Line`) | `Line` moves to the unstructured engine |
| `gram/post-meta` → `wxr/featured-image`, `wxr/privacy` | builds `PostMeta` from a WXR item | moves to the WordPress adapter |
| `extract/inventory` → `wxr/*`, `site/conventions` | statistics over a WXR document | moves to the WordPress adapter |
| `gram/generate`, `gram/frontmatter` → `site/conventions` | read `language` and `ignoredCategories` | explicit options: language pack, category choice |

**Semantic coupling.** `PostMeta` (`gram/generate.ts:34`) is WordPress data under a generic
name: a numeric `id`, local and GMT dates in WordPress's `YYYY-MM-DD HH:MM:SS` form, a featured
image with an `attachmentId`, categories and tags as WordPress terms. `gram/frontmatter.ts`
parses those dates itself (`dayOf`, `utcOf`, zero dates read as absent) and picks the first
category not ignored. `corpus/provenance` and `corpus/markdown` read the same type. Moving
`post-meta` would leave this in the engine.

`Line` itself is HTML-shaped (paragraph index, list kind, formatting marks, links and images of
a visual line). It suits unstructured text; it is the wrong input for a source that already
states its structure.

Already source-neutral: `gram/annotate`, `extract/list-items`, `gram/contradiction`,
`gram/attribution` (strings and the language pack only), `gram/toolchain`, `gram/step-text`,
`review/`, `language/`, `text/`.

### Upstream state (checked 2026-12-17, Gram 1.7.1 latest on npm)

| Capability | Upstream | Status | Local consequence |
|---|---|---|---|
| Typed compiled model, token guards | gram#339 | delivered in 1.7 (`type: "timer"` literal tags, `isUsage`, `tokenKind` in `@gram-lang/kitchen` 1.7.0) | #20 can remove the casts of `src/check/compiled.ts` |
| Compiled JSON "format 2" | gram#535 (RFC, draft v0.3) | open | exporters read the model through one accessor module |
| Schema.org `Recipe` export | gram#7 | planned in `@gram-lang/renderer`, from the compiled model; absent from 1.7.1 (`exports`: `.`, `gram.css`, `gantt.css`) | #83 is a temporary adapter with retirement criteria |
| Schema.org JSON-LD reader as a library | gram#468 | open, no maintainer answer | #15 keeps its own reader behind the same contract |
| Library importer (deterministic / AI / hybrid) | gram#471, #469, #470 | open discussion | the engines stay here until boundaries are agreed (#79) |
| Programmatic authoring, literal serialization | gram#467 | open | the shared authoring module keeps its literal handling |

### Current Limitations

1. **All or nothing install**: any use installs the WXR, HTML and YAML parsers.
2. **No public entry point**: `src/index.ts` exports only `PACKAGE_NAME`; the CLI is the only
   integration path.
3. **No export direction**: the Schema.org mapping lives in an Astro package.
4. **Casts on the compiled model** (`src/check/compiled.ts`, #20).
5. **WordPress shapes in the engine**: `PostMeta` and HTML parsing (above).

## Decision Drivers

### Primary Decision Drivers

1. **Install only what is used**, proven by installing packed artifacts outside the repository.
2. **Gram is the interchange**: the Gram source and the official compiled model are the only
   shared representation; no universal intermediate recipe model (CLAUDE.md, *Constraints to
   keep*). Each source keeps its own native input type.
3. **WordPress compatibility**: `wp2gram inventory` and `migrate`, their options, exit codes,
   config file, corpus layout, reports and resume behaviour stay byte-for-byte compatible.
4. **Upstream first**: every adapter duplicating a planned upstream capability is temporary and
   records how it retires; no parallel maintained mappers.

### Secondary Decision Drivers

1. **Ecosystem libraries over hand-written generic code** (the maintainer's preference).
2. **Never invent, report losses**, in every direction. A compiled recipe alone does not
   guarantee a lossless round trip, so none is claimed.
3. **No premature publication or rename** (#82, *Scope*).

## Considered Options

### Option 1: One package with subpath exports

**Description**: one `package.json`, subpaths in `exports`, a boundary check.

**Advantages**: smallest change; one version, one test run.

**Disadvantages**: fails primary driver 1, since installing it installs every dependency.
Optional peer dependencies would move the failure from install time to run time.

**Risk Assessment**:
- **Technical Risk**: Low. **Schedule Risk**: Low. **Ecosystem Risk**: Medium.

### Option 2: npm workspaces in this repository, one private package per adapter

**Description**: `packages/*`, each with its own `package.json` (exact pins, one shared
`package-lock.json`), depending on each other by name and exact version. Reached in stages,
after the boundaries are proven in place.

**Advantages**:
- Each package declares only its own dependencies, so an external install can prove driver 1.
- One repository keeps one CI, one review and the existing regression tests.
- npm workspaces are built into npm; `mise.toml` and the Node floor are unchanged.

**Disadvantages**:
- More manifests; Dependabot needs a directory per package.
- External consumers need emitted JavaScript (see *Build and entry points*).

**Risk Assessment**:
- **Technical Risk**: Medium. The coupling inventory above must be cut first.
- **Schedule Risk**: Medium. Seven reviewable stages.
- **Ecosystem Risk**: Low.

### Option 3: One repository per adapter

**Advantages**: strongest isolation; each repository can choose its own license.

**Disadvantages**: cross-repository changes while the contracts still move; duplicated CI and
fixtures. Premature before any adapter is published.

**Risk Assessment**:
- **Technical Risk**: Low. **Schedule Risk**: High. **Ecosystem Risk**: Medium.

### Option 4: Wait for upstream (gram#471, gram#7) and move everything there

**Advantages**: no local architecture to maintain.

**Disadvantages**: gram#471 and gram#468 have no maintainer answer; gram#7 has no date. The
WordPress adapter, privacy and corpus orchestration stay here regardless.

**Risk Assessment**:
- **Technical Risk**: Low. **Schedule Risk**: High (unbounded). **Ecosystem Risk**: Low.

## Decision Outcome

**Chosen option: Option 2**, reached in stages, with the boundaries enforced and tested inside
`src/` before any file moves to a package.

### Package map (directory names; package names are working names)

```text
                         @gram-lang/parser, kitchen, format, modules
                                         ▲
                                  ┌──────┴──────┐
                                  │    core     │ diagnostics, losses, toolchain,
                                  └──────▲──────┘ compiled-model reads (#20)
                  ┌──────────────────────┼─────────────────────────┐
           ┌──────┴───────┐                                ┌───────┴────────────┐
           │ import-core  │ SourceMetadata, frontmatter    │ export-schema-org  │
           │              │ writer, annotate, list items,  │ (#83, temporary)   │
           │              │ contradiction, review,         └────────────────────┘
           │              │ provenance, fidelity primitives
           └──▲────────▲──┘
              │        │
   ┌──────────┴───┐ ┌──┴─────────────┐
   │ import-text  │ │ import-jsonld  │ structured: Schema.org fields
   │ Line[] →     │ │ mapped, never re-inferred,
   │ segment,     │ │ structured fidelity check (#15)
   │ generate,    │ └──▲─────────────┘
   │ 23-code check│    │
   └──▲───────────┘    │
      │                │
   ┌──┴──────┐         │
   │ import- │ HTML → Line[] (parse5, entities)
   │ html    │         │
   └──▲──────┘         │
      │                │
   ┌──┴────────────────┴──┐   ┌──────────────────────────────────────┐
   │ wordpress + wp2gram  │   │ gram-convert: generic dispatcher,    │
   │ WXR, privacy, meta   │   │ core only; adapters optional, loaded │
   │ normalisation, media,│   │ when installed (import-jsonld,       │
   │ corpus, reports      │   │ export-schema-org…)                  │
   └──────────────────────┘   └──────────────────────────────────────┘
```

| Package | Owns (from today's `src/`) | Runtime dependencies | Must not depend on |
|---|---|---|---|
| `core` | `Diagnostic`, `Loss`, `SourceLocation`, result statuses; `gram/toolchain`; `check/compiled`; `composeRecipe(entry, host)`, a thin call of `loadModuleGraph` + `compileComposedGraph` that returns a `ComposedCompilationResult` or located diagnostics | `@gram-lang/parser`, `kitchen`, `format`, `modules` | any adapter, `node:fs` (the host is the caller's) |
| `import-core` | `SourceMetadata`, the frontmatter writer, `language/`, `text/`, `gram/annotate`, `extract/list-items`, `gram/contradiction`, `gram/attribution`, `gram/step-text`, `review/`, `Provenance`, the ingredient-pairing primitives of the check | `core` | HTML, WXR, filesystem, AI SDK, `Line` |
| `import-text` | `Line`, `extract/segment`, `gram/leaves-gram`, `gram/generate`, `check/faithfulness` | `import-core` | parse5, WXR, filesystem |
| `import-html` | `html/lines`, `wxr/entities` | `import-text`, `parse5`, `entities` | WXR |
| `import-jsonld` | new (#15): reader, structured mapper, structured fidelity check | `import-core` | `import-text`, WXR, Astro |
| `export-schema-org` | ported from astro-gram `src/json-ld.ts` and its helpers (#83) | `core`, `@gram-lang/kitchen`, `renderer`, `i18n`, `modules` (`finalizeComposed`, types) | Astro, import packages, filesystem |
| `wordpress` | `wxr/`, `site/`, `extract/inventory`, `gram/post-meta`, `corpus/`, `media/`, `paths`, the `wp2gram` CLI | `import-html`, `import-text`, `import-jsonld`, `fast-xml-parser` | Astro, AI SDK, `export-*` |
| `gram-convert` | the generic dispatcher and its filesystem `ModuleHost` | `core` only (composition through `core`'s `composeRecipe`); adapters are optional | `wordpress` |

`yaml` becomes a dev dependency (stage 1), since only tests read it.
Only the two CLI packages import `node:fs`. Shared code goes to `core` only when both
directions need it (diagnostics, losses, locations, toolchain); provenance and review are
import-only. Synthetic fixtures stay under `test/fixtures`, never a runtime package.

### Source-independent metadata

The import engines receive `SourceMetadata`; each adapter normalises its native data into it and
keeps the native form in its own provenance. No field gets a fabricated default: a value the
source lacks is absent, and the frontmatter writer omits the key, as today.

```ts
interface SourceMetadata {
  title?: string;
  slug?: string;                                   // already safe, chosen by the adapter
  sourceUrl?: string;                              // `source:`
  published?: { day: string; instant?: string };   // ISO 8601 day, optional UTC instant
  updated?: { day: string; instant?: string };
  category?: string;                               // display name; the choice is the adapter's
  tags?: string[];
  image?: { url: string; alt?: string | null };    // alt: undefined/null = none, '' = decorative
}
```

The language is not metadata: it comes from the `LanguagePack` of the import options and is
written as `language:`, as today. The WordPress adapter turns `post_date`/`post_date_gmt` into
`day`/`instant` with today's rules (zero dates absent, local day when GMT is unset), applies
`ignoredCategories` to pick the category, and keeps the WordPress id, term slugs, attachment id
and permalink in its provenance (`corpus/provenance`, the review file). The rules move rather
than change, so the corpus bytes do not. Stage 1 adds synthetic fixtures for a missing date, a
zero GMT date, a missing id and no featured image, and keeps the existing WordPress golden
outputs.

### Unstructured and structured import

There is no single input type for every source:

- **Unstructured** (`import-text`): `Line[]`, produced by `import-html` (and later a plain-text
  reader). Segmentation infers groups, method and outro, and the 23-code check compares the
  draft with the same `Line[]`. The generator and the check both receive `Line[]` and never
  parse HTML. The link check, which reads `Line.links`, stays here.
- **Structured** (`import-jsonld`, later Mealie, Cooklang): the reader keeps what the source
  states and maps it directly; nothing it states is re-inferred:
  - `HowToSection` → a Gram section with its `name`; `HowToStep` → one step each, its text
    annotated by `import-core` (durations, temperatures, mentions);
  - `recipeIngredient` strings → read by the language pack's ingredient-line parser. Schema.org
    has no ingredient groups, so an ingredient's quantity goes on the step mention that states
    it, else on a declaration line, and the missing grouping is a reported loss, never a guessed
    assignment;
  - `recipeYield`, ISO 8601 `prepTime`/`cookTime`/`totalTime` → frontmatter when Gram can say
    them as written, otherwise a loss; never computed;
  - source locations are JSON Pointers (`/recipeInstructions/1/itemListElement/0/text`).

  Its fidelity check runs against the structured source, not against rendered lines: every
  `recipeIngredient` paired with a usage (the shared pairing rules of `import-core`), every
  step text kept, every `HowToSection` boundary kept as a section, every yield and duration
  carried or reported. Synthetic tests prove each explicit structure is preserved or reported
  as a loss, including a section boundary the source states.

When WordPress finds recipe-plugin JSON-LD in a post, it calls `import-jsonld`, with the HTML
path as fallback (#15); the provenance records which source was used. Deferred until an export
carries such data (decision of 2026-12-19 below).

### Contracts

Library first; the CLIs are thin layers over these.

```ts
// core
type Severity = 'error' | 'warning' | 'info';
type SourceLocation =
  | { kind: 'line'; index: number }                 // a Line of an unstructured source
  | { kind: 'pointer'; pointer: string }            // JSON Pointer into a structured source
  | { kind: 'gram'; line: number; column: number }; // a Gram file, generated or exported
interface Diagnostic { code: string; severity: Severity; message: string; location?: SourceLocation }
interface Loss { what: string; reason: string; location?: SourceLocation }

// import: one entry point per source package, one result shape
function importHtml(html: string, options: ImportOptions): ImportResult;              // import-html
function importText(lines: Line[], options: ImportOptions): ImportResult;             // import-text
function importJsonLd(input: string | object, options: ImportOptions): ImportResult;  // import-jsonld
interface ImportOptions {
  language: LanguagePack;          // explicit, no default; `languagePack(code)` resolves one
  metadata?: SourceMetadata;       // what the caller knows beyond the source itself
  resolveImage?: ImageResolver;
  resolveLink?: LinkResolver;
  strategy?: ExtractionStrategy;   // default: deterministic
}
type ImportResult =
  | { status: 'failed'; diagnostics: Diagnostic[]; losses: Loss[] }
  | { status: 'converted';
      gram: string; article?: string;
      validity: 'valid' | 'invalid';                       // official toolchain
      fidelity: 'faithful' | 'unfaithful' | 'unchecked';   // the source-specific check
      review: ConversionReview; provenance: Provenance;
      diagnostics: Diagnostic[]; losses: Loss[] };
```

- `failed` is blocking: an unreadable source, or one with no recipe (today's `DraftFailure`).
  A `converted` result that is `invalid` or `unfaithful` is partial: its Gram text is kept for
  review, never silently fixed. `unchecked` only where no fidelity check exists for the source.
  Invalid source (`failed`), invalid output (`invalid`), unfaithful output (`unfaithful`) and
  unchecked fidelity stay four distinct states.
- `ExtractionStrategy`: `deterministic` is built in; an AI strategy is an interface the caller
  implements (#16, #17), whose output goes through the same validation, fidelity and loss
  checks. No package depends on an AI SDK.
- Exceptions are reserved for programming errors (an invalid option); every input problem is a
  result.

### Export contract and composed recipes

```ts
function exportSchemaOrgRecipe(recipe: ComposedCompilationResult, options: SchemaOrgOptions): ExportResult<SchemaOrgRecipe>;
type ExportResult<T> =
  | { status: 'exported'; value: T; diagnostics: Diagnostic[]; losses: Loss[] }
  | { status: 'failed'; diagnostics: Diagnostic[]; losses: Loss[] };
interface SchemaOrgOptions {
  locale?: string;
  description?: string; author?: string | string[];
  datePublished?: string; dateModified?: string;
  image?: string | string[]; url?: string;
  stepUrl?: (ordinal: number) => string;  // anchors are the site's
  computedDurations?: boolean;            // opt-in; authored durations only by default
}
```

- Input: `ComposedCompilationResult` from `@gram-lang/modules`. astro-gram's `GramRecipeData` is
  that type plus Astro data, so astro-gram passes its data unchanged. A recipe without `@use`
  goes through `finalizeComposed` from the same package. The exporter never reads files.
- Composition is the caller's: astro-gram already loads the module graph with its own confined
  `ModuleHost`; `gram-convert export` calls `core`'s `composeRecipe` with a filesystem host
  (`loadModuleGraph`, then `compileComposedGraph`, as the Gram CLI does), and reports an unresolved `@use` as a
  `failed` result with located diagnostics (exit code 1).
- The caller keeps image resolution, page and step URLs, DOM ids, `<script>` serialization and
  rich-result diagnostics (astro-gram #178).
- Helper inventory at astro-gram c107e38: `json-ld.ts` imports `@gram-lang/kitchen` (types) and
  `@gram-lang/renderer` (`formatUsageQuantity`, `joinStepTokens`), and local `date.ts`,
  `meta.ts` (`@gram-lang/i18n` `parseDuration`), `optional.ts` and `view.ts`
  (`@gram-lang/i18n`, `@gram-lang/modules` types; its `stepDomId` is Astro's and stays there,
  behind `stepUrl`). The runtime list in the table follows from it; the install test checks it.
- Parity fixtures include a composed recipe (`@use`), alternatives, optional ingredients,
  sections, locale, missing fields, dates, and authored versus computed durations (computed off
  by default).
- `failed` is for a model the mapper cannot read; a missing field is a loss, not a failure.

### Build and entry points (measured 2026-12-17)

- Node refuses to strip types inside `node_modules`: importing a packed TypeScript-only package
  from a consumer fails with `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING` (Node 22.23.5). So
  external consumers need emitted JavaScript.
- TypeScript 7.0.2's `tsc` emits JavaScript and `.d.ts` (checked on a sample). Each package
  builds with `tsc` to `dist/` (NodeNext, ES2023, declarations) before `npm pack` (`prepack`);
  `exports` give `types` and `default` from `dist/`, plus a `source` condition pointing to
  `src/`, which `tsx --conditions=source` uses inside the repository, so `wp2gram` keeps running
  from source without a build. `dist/` is not committed.
- Build order: each package's `tsconfig.json` is `composite` with `references` to the packages
  it imports, and the root `build` script is `tsc -b packages/*`, which builds dependencies
  first (checked with TypeScript 7.0.2 on two sample projects: the referenced project built
  first from a tree without `dist/`). The install test starts with that build from a clean
  checkout (`git clean -xfd packages`), so a package that only compiles against a stale
  `dist/` fails.

### Independent installation as an executable test

Measured on two sample workspaces: a packed adapter installed alone into a fresh directory with
`npm install --offline` fails, because its internal dependency is not resolvable
(`request to https://registry.npmjs.org/x-core failed`); installed together with the tarballs
of its internal closure, it succeeds (`x-core@0.0.0 deduped`).

The `install` test (stage 4, in `verify`):

1. `npm pack -w <pkg>` for the package under test and each package of its internal closure,
   computed from the manifests, into a temporary directory outside the repository.
2. A fresh project under `os.tmpdir()`, with an empty npm cache (`--cache <tmp>`), installs
   exactly those tarballs; external dependencies come from the registry at their pinned
   versions. The test asserts that no parent directory holds a `node_modules`, so nothing of
   the repository can satisfy a missing dependency.
3. It checks `npm ls --all --json`: no missing or extraneous package, and no forbidden one
   (`fast-xml-parser`, `parse5`, `astro`, `wordpress` or any AI SDK for `import-jsonld` and
   `export-schema-org`).
4. It runs a real conversion through the public entry point (`import … from '<package>'`, then
   `gram-convert` through its `bin`) on a synthetic fixture, and compares it with the library
   result in the repository.

Scenarios: `import-jsonld` with `gram-convert`; `export-schema-org` with `gram-convert`;
`wordpress` with its `wp2gram` bin on the existing fixtures.

### Two CLIs

- **`wp2gram`** stays in the `wordpress` package with its commands, options, exit codes (`0`,
  `1`, `2`), config file, reports and resume behaviour untouched.
- **`gram-convert`** (working name) is a separate package depending on `core` only. `import
  <format> <input>` and `export <format> <file.gram>` look adapters up in a static table
  (`jsonld` → `import-jsonld`, `schema-org` → `export-schema-org`) and load them with
  `import()`. Adapters are not its dependencies: the user installs the ones they want next to
  it, so npm never installs one they did not ask for. Exit codes and errors:
  - `0`: a `converted` or `exported` result, even `unfaithful` (the status is in the output),
    as `wp2gram` does;
  - `1`: unreadable input or a `failed` result;
  - `2`: invalid usage;
  - `3`: adapter not installed (`ERR_MODULE_NOT_FOUND` for that package name), with
    `{"status":"failed","diagnostics":[{"code":"adapter-missing","severity":"error","message":"…","package":"…"}],"losses":[]}`;
  - `4`: adapter installed but failing to load, or at an incompatible contract version
    (`adapter-broken`, with the load error).
  - `--json` prints the `ImportResult` / `ExportResult` on stdout; without it, Gram or JSON
    goes to stdout and diagnostics to stderr.
- Gram CLI integration, documented, with no upstream change: call the libraries, or delegate to
  an explicitly configured `gram-convert` executable speaking the `--json` contract.

### Boundary enforcement

dependency-cruiser (18.9.1) encodes the "must not depend on" column in `verify`. Measured: with
its default TypeScript parser it cruises nothing and still reports success (its `typescript`
range excludes 7.0.x); with `@swc/core` as parser it reads all 61 modules and reports the
expected `gram/post-meta → wxr` edges. Since an empty cruise passes silently, the check runs it
with `--output-type json` and fails unless `summary.totalCruised` reaches the number of `.ts`
files under `src/` (later `packages/*/src/`) and every package entry point was cruised. The
rules name the HTML edges of `gram/generate`, `check/faithfulness` and `extract/segment`
explicitly.

### Upstream retirement criteria

| Temporary adapter | Retires when | Then |
|---|---|---|
| `export-schema-org` | `@gram-lang/renderer` ships the Schema.org export (gram#7) and the ported parity tests pass against it, or every difference is reviewed and accepted | it delegates, then is removed; astro-gram #178 delegates directly |
| `import-jsonld` reader | gram#468 ships a library reader keeping `HowToSection` names | the adapter keeps only the mapping and its fidelity check |
| casts in `core` | done by gram#339 in 1.7 (#20) | `check/compiled` reads the typed model |
| compiled-model accessor | gram#535 (format 2) is released | switch in `core` only |
| `import-core`, `import-text` | gram#471 is accepted with agreed boundaries (#79) | contribute them; this repository keeps `wordpress` |

## Migration Plan

Each stage is one pull request with focused red/green tests for what it changes, gated by
`npm run verify`. Stages 1 to 4 preserve behaviour: the maintainer's acceptance run on the real
export (`WP2GRAM_WXR`) must give a byte-identical corpus (manifest hashes). Later stages list
every intended behaviour difference for review.

1. **Cut every boundary in place.** The generator and the check take `Line[]`, with no HTML
   parsing in the engine; `SourceMetadata` replaces `PostMeta` in the engine, and WordPress
   normalises it and keeps native ids in provenance; `post-meta` and `inventory` move to
   `wordpress/`; `SiteConventions` leaves `generate` and `frontmatter`. Regroup `src/` into the
   package directories of the map. Add dependency-cruiser (with `@swc/core`) and the
   non-empty-cruise check. Tests: the `wp2gram` paths on the existing fixtures (golden outputs
   unchanged), the new entry points (`importHtml`, `importText`) on the same fixtures with equal
   results, and the missing-metadata fixtures.
2. **Typed compiled model (#20).** `check/compiled` on `@gram-lang/kitchen` 1.7's types; no
   cast left, same faithfulness results.
3. **Workspaces and build.** `packages/*` with their own dependencies, `tsc -b` emit in dependency order before pack,
   the `source` condition for `tsx`, one Dependabot entry per package. `wp2gram` runs as before.
4. **External install test**, as specified above, on `wordpress` first.
5. **First exporter (#83).** Port the mapper and its parity tests (license decision of
   2026-12-19 below); compare semantic JSON with astro-gram at c107e38 and review every difference; add
   `gram-convert export schema-org` and its install scenario. astro-gram keeps its own path
   until parity and its integration tests pass (#178).
6. **Structured import (#15).** `import-jsonld` with its structured fidelity check, used
   standalone; `gram-convert import jsonld` and its install scenario. Its use by `wordpress`
   is deferred (decision of 2026-12-19 below).
7. **Second language (#18) and the M5 proof.** An English language pack, then synthetic
   bilingual (French and English) fixtures through `import-html`, `import-jsonld` and the
   exporter: equal library and CLI results; negative and ambiguous inputs (no recipe, an
   ambiguous ingredient line, a missing adapter, a broken adapter); dependency isolation by the
   install test; the WordPress real-export regression run.

## Consequences

### Positive

- Each direction is installable and testable on its own; WordPress becomes a consumer.
- Structured sources keep what they state instead of being flattened and re-guessed.
- One Schema.org mapping instead of two once astro-gram delegates (#178).

### Negative

- More manifests, a build before packing, and a slower `verify` (packing and installing).
- `docs/vision.md` describes a standalone migration tool; it needs an update when this is
  accepted.

### Neutral

- Licensing stays undecided and every package stays `private`.

## Decisions Recorded in Review (2026-12-17)

- **Repository naming**: deferred until the first independent adapter works; no rename and no
  publication now.
- **CLI**: a separate generic dispatcher; `wp2gram`'s interface stays untouched.
- **Schema.org exporter**: reuse and upstream contribution first, no parallel mappers; check
  redistribution before copying. Facts for that check: in astro-gram, `src/json-ld.ts`,
  `meta.ts`, `optional.ts`, `view.ts` and `date.ts` are GPL-3.0-or-later with a GPLv3 Section 7
  output exception, and `git log` lists one author (Julien Herr) for them and for
  `test/unit/json-ld.test.ts`; `test/fixtures/**` is CC0-1.0 (`REUSE.toml`). This repository's
  license is undecided, so the terms of the ported code are the maintainer's choice.

## Decision Recorded During Implementation (2026-12-19)

- **License of the ported exporter**: the maintainer chose to port the astro-gram mapper now
  and to decide its license at publication, with the rest of the repository. Until then the
  ported code stays in this private repository with no license file, like every package; the
  redistribution check above is the input of that decision.
- **Order**: boundaries in place, #20, workspace isolation, #83, #15, #18.
- **WordPress JSON-LD source deferred**: measured on the bodies and metadata of the two real
  WXR exports inspected (341 and 416 posts), no post body holds `application/ld+json`, a recipe-plugin shortcode or block,
  or Schema.org microdata, and no item or meta key belongs to a recipe plugin: their recipes
  are free HTML. The JSON-LD-first branch of the WordPress path would change no output and
  could not be validated on a real export, so the maintainer chose to defer it and go on to
  stage 7. The finding is bounded to those WXR bodies and metadata: it says nothing of JSON-LD
  a plugin or theme injects only into rendered pages (which a live-page or API enrichment route
  would need), nor of other exports. `import-jsonld` stays usable on its own (`gram-convert
  import jsonld`). The WordPress orchestration (priority, fallback to HTML, provenance) stays
  open in #15; its acceptance baseline is synthetic WXR fixtures (embedded JSON-LD, HTML
  fallback, malformed or unsupported JSON-LD, source selection), and a real export carrying
  structured data is an additional validation, not a prerequisite.

## More Information

- Issues: #82 (this RFC), #20, #83, #15, #18, #78, #79, #80; astro-gram #178.
- Upstream: gram#7, gram#339, gram#467, gram#468, gram#469, gram#470, gram#471, gram#535
  (https://git.gram-lang.org/gram-lang/gram).
- npm: [workspaces](https://docs.npmjs.com/cli/using-npm/workspaces/),
  [pack](https://docs.npmjs.com/cli/pack/).
