# gram-convert

Convert recipes to and from [Gram](https://gram-lang.org), and migrate a WordPress cooking blog
to Gram. The repository was named `wordpress-to-gram` until 2026-12; GitHub redirects the old
URL. It holds the `@gram-convert/*` packages (the core, import and export adapters, the WordPress
migration) and two commands: `gram-convert`, the generic converter, and `wp2gram`, the WordPress
migration.

`wp2gram` migrates the editorial heritage of a WordPress cooking blog into a portable Git corpus:
[Gram](https://gram-lang.org) recipes (`.gram`), Markdown/MDX articles and pages, media,
metadata, provenance, a URL mapping, a manifest and migration reports.

The converter reads a WordPress export (WXR) and the blog's media. It never invents missing
information (a quantity, a duration, a temperature, a portion count, an ingredient) and reports
every loss or ambiguity instead of dropping it silently. It depends on no site generator and no
recipe manager: the corpus it produces is meant for any Gram consumer.

## Status

Early. The `wp2gram` command inventories an export and migrates it to a corpus, and
`gram-convert` converts one recipe to or from Gram; both are on npm (`@gram-convert/wordpress`,
`@gram-convert/cli`, since 0.1.1) and run from source in this repository.

The initial WordPress migration has been validated on a real export: all 229 recipes passed
Gram's parse and compile checks, while five required editorial fidelity review. This is not a
claim of perfect semantic fidelity. See [migration acceptance and audit #29](https://github.com/juherr/gram-convert/issues/29)
and [modularization regression #113](https://github.com/juherr/gram-convert/issues/113) for the
recorded evidence. Known fidelity gaps are tracked in the issue tracker.

[GitHub Issues](https://github.com/juherr/gram-convert/issues) and
[Milestones](https://github.com/juherr/gram-convert/milestones) are the single source of truth
for planned work, priorities, acceptance criteria for changes and completion status.

## Requirements

- Node.js 22.23.4 or later (the repository pins Node 26 through [mise](https://mise.jdx.dev)).
- npm.

## Commands

```bash
mise install && npm install
npm run verify      # typecheck + build + tests: what CI runs
npm run typecheck   # tsc --noEmit
npm run build       # tsc -b: each workspace package's dist/, dependencies first
npm test            # vitest: unit and package tests, plus acceptance tests when WP2GRAM_WXR is set
npx vitest run --project package   # the built and packed packages (needs the npm registry)
WP2GRAM_WXR=/path/to/export.xml npm test   # also run the acceptance tests on a real export
WP2GRAM_WXR=/path/to/export.xml WP2GRAM_PILOTS=slug-a,slug-b npm test   # and check pilot recipes
```

`WP2GRAM_PILOTS` names recipes by their file slug, comma-separated. Keep it out of the repository:
the acceptance tests print counts and codes only, never the content of the export.

## Usage

`wp2gram` runs from source through `tsx` (`--conditions=source`); no build is needed. The built
command (`npm run build`, then `node packages/wordpress/dist/cli/main.js`) behaves the same, which
`test/package/built.test.ts` checks after a clean build.

The code is split into npm workspace packages under `packages/` (ADR-0001), all published on
npm as `@gram-convert/<directory>` with provenance (README *Releasing*). Outside this repository:

```bash
npm install --global @gram-convert/wordpress          # the wp2gram command
npx --package @gram-convert/wordpress wp2gram inventory <export.xml>
npm install --global @gram-convert/cli @gram-convert/import-html   # gram-convert, with the adapters
                                                      # it should load (import-jsonld, export-schema-org)
```

`gram-convert` depends on no adapter: it loads those installed next to it (the same
`node_modules`, or the same global prefix) and names the package to install, with exit code 3,
when one is missing. Install it where `gram-convert` is: with `--global` for a global
`gram-convert`, since a local install is not on its resolution path. `test/package/install.test.ts` installs each package's `npm pack` tarball,
with those of the workspace packages it depends on, outside the repository on every run; the
release then installs every published package back from npm and runs both commands
(`scripts/release-consumer.ts`).

```bash
npm run wp2gram -- inventory <export.xml> [--config <file>]
npm run wp2gram -- migrate <export.xml> --out <dir> [--config <file>] [--media <dir>] [--download]
                           [--dry-run] [--regenerate <id|slug>]...
```

- `inventory` prints a JSON inventory of the export: items per type and status, categories
  (e-mail addresses in their names redacted), published and draft posts, comments, media and
  permalinks.
- `migrate` writes the corpus to `--out` and prints the report totals.
  - `--media <dir>`: a local copy of `wp-content/uploads`; images are copied from it.
  - `--download`: fetch the images not found locally from the site, one at a time, with the
    configured user-agent and a 30 s timeout per file. Without `--media` or `--download`, no
    image is copied and the documents keep the remote URLs (images already in the corpus are
    reused).
  - `--dry-run`: print the status and path of each item and the totals; nothing is written.
  - `--regenerate <id|slug>` (repeatable): rewrite an item even if its files were edited by hand.

Exit codes: `0` when the run completes, even with faithfulness errors or excluded items (they are
in the report); `1` on an unreadable export, an invalid config or manifest, or a failed write; `2` on invalid
usage.

### gram-convert

`gram-convert` (package `gram-convert`, ADR-0001) is the generic conversion command. Its first
format exports a Gram recipe, with its `@use` modules, as a Schema.org `Recipe` (JSON-LD):

```bash
npm run gram-convert -- export schema-org <file.gram> [--json] [--locale <lang>] [--url <url>]
                        [--step-url <template with {n}>] [--image <url>]... [--author <name>]...
                        [--description <text>] [--date-published <iso>] [--date-modified <iso>]
                        [--computed-durations]
```

Only what the recipe states is published, plus what the options supply; anything of the recipe
that does not reach the JSON-LD (a frontmatter value it cannot read or has no property for, a
comment, a timer name, a preparation, the amount of a preparation reference, section titles of a
flat step list…) is reported as a loss
on stderr. Dates need a zone (`Z` or `±hh:mm`) unless they are a bare date. `--json` prints the
whole result (`status`, `value`, `diagnostics`, `losses`) on stdout, and on any failure (usage,
missing or broken adapter, unexpected error) an envelope of the same shape with `status:
"failed"` and one diagnostic. `@use` paths resolve under the project root (the nearest folder
holding a `.gram` entry, else the file's folder), with the `paths:` aliases of its
`.gram/config.yaml`. Adapters are separate packages, loaded when installed next to
`gram-convert`: `@gram-convert/export-schema-org` for `schema-org`,
`@gram-convert/import-jsonld` for `jsonld`, `@gram-convert/import-html` for `html`.

Exit codes: `0` exported; `1` unreadable input or failed export (an unresolved `@use`, an
invalid `.gram/config.yaml`, a Gram diagnostic of severity `error` such as an undefined
reference); `2` invalid usage, an invalid option value included, checked before the adapter
loads for the generic arguments; `3` adapter not installed; `4` adapter broken
(fails to load or speaks another contract version).

Its import format reads the first Schema.org `Recipe` of a JSON-LD document (a `.json` file
holding the JSON-LD, at its root, in an array or in a `@graph`) and prints the Gram recipe:

```bash
npm run gram-convert -- import jsonld <file.json> --language <code> [--source-url <url>] [--json]
```

`--language` is required: it names the language pack that reads the ingredient lines and step
texts (`en` or `fr`). Each `HowToSection` becomes a Gram section with its name and each step one
Gram step; each `recipeIngredient` takes its quantity on the step mention that names it, or on a
declaration step at the start of the recipe when no step names it (Schema.org has no ingredient
groups: that placement is reported as a loss). `recipeYield` is written as `portions` (a whole
number) or `makes`, ISO 8601 durations as `prep_time`, `cook_time` and `total_time` (`PT1H30M`
as `1 h 30 min`); `name`, `description`, `recipeCategory`, `recipeCuisine`, `keywords` (as
tags), `author`, `image`, `datePublished`, `dateModified` and `url` go to the frontmatter. Tips
and steps Gram cannot hold as text (a URL, Gram-reserved characters) go to the article, which
only `--json` prints. Everything else the recipe states is a loss, located by its JSON Pointer.
stderr gives the two statuses (`valid` or `invalid` for the official toolchain, `faithful` or
`unfaithful` for the structured fidelity check) and the losses. Exit codes as for `export`; `0`
for a converted recipe, whatever its statuses.

The `html` import format reads an HTML fragment holding one recipe (a post body, an article)
with the same deterministic engine as `wp2gram`, and prints the Gram recipe:

```bash
npm run gram-convert -- import html <file.html> --language <code> [--source-url <url>] [--json]
```

`--language` is required as for `jsonld`. The fragment becomes text lines (headings, paragraphs,
list items), from which the engine drafts the recipe and then checks the draft against the same
lines (`faithful` or `unfaithful`, with the faithfulness codes as diagnostics). Ingredient lines
it could read only partly (`possible-list`, `no-quantity`…) are `info` diagnostics, located by
their text line (`(text line 3)`, counted from 1). The introduction and what is not part of the
recipe go to the article, which only `--json` prints. `1` when the fragment holds no recipe
(no ingredient group); other exit codes as for `export`.

### Library use

Every adapter is a library first; `gram-convert` is a thin command over the same entry points,
and its `--json` output is their result. An import adapter needs `import-core` (the language
packs) and its own package; the export needs `core` and `export-schema-org`. None of them needs
WordPress, Astro or an AI provider. The example is a fragment of an ES module (top-level
`await`), with `html` holding the fragment to import and the imports listed after it:

```ts
const imported = importHtml(html, { language: languagePack('en') });
if (imported.status !== 'converted') throw new Error(JSON.stringify(imported.diagnostics));
if (imported.fidelity !== 'faithful') throw new Error(`unfaithful: ${JSON.stringify(imported.diagnostics)}`);

const composed = await composeRecipe('/cake.gram', createMemoryHost({ '/cake.gram': imported.gram }));
if (composed.status !== 'composed') throw new Error(JSON.stringify(composed.diagnostics));

const exported = exportSchemaOrgRecipe(composed.recipe, { url: 'https://example.com/cake/' });
if (exported.status !== 'exported') throw new Error(JSON.stringify(exported.diagnostics));
```

`importHtml` comes from `@gram-convert/import-html` (`importJsonLd` from
`@gram-convert/import-jsonld` takes the same options), `languagePack` from
`@gram-convert/import-core`, `composeRecipe` from `@gram-convert/core` (with any
`ModuleHost`: `createMemoryHost` of `@gram-lang/modules` here, a filesystem host to resolve
`@use` files) and `exportSchemaOrgRecipe` from `@gram-convert/export-schema-org`.
`test/unit/proof/library-use.test.ts` runs this example as written.

### Gram CLI integration

The Gram CLI needs no change to use these adapters. A tool built on it has two paths:

- **call the libraries**, as above, in the same process: the results are typed (`ImportResult`,
  `ExportResult`) and nothing is spawned;
- **delegate to `gram-convert`**, an executable it is explicitly configured with (its path, never
  looked up implicitly), run with `--json`: stdout is then always one JSON object, the result or
  the `failed` envelope (`status`, `diagnostics`, `losses`), and the exit code says which (`0`
  converted or exported, `1` failed, `2` invalid usage, `3` adapter not installed with an
  `adapter-missing` diagnostic naming the package to install, `4` adapter broken). A missing
  adapter is thus a result to show, not a crash; installing that package next to
  `gram-convert` is the fix.

### Config file

`--config` takes a JSON file. Without it, the language is French and the site host comes from the
export.

| Key | Default | Meaning |
|---|---|---|
| `language` | required | language pack code (`en`, `fr`) |
| `ignoredCategories` | `["uncategorized"]` | category slugs left out of the generated categories |
| `excludedSlugs` | `[]` | WordPress slugs left out of the corpus (counted in the report) |
| `userAgent` | `"gram-convert"` | user-agent of `--download` |
| `outputLayout` | see below | directory names: `recipes`, `articles`, `pages`, `images`, `reports` |
| `siteHosts` | the export's host | hosts whose images belong to the site |

### Corpus

```text
<out>/
  manifest.json             every written item and media file, with the SHA-256 of each file
  url-map.json              historical URL to corpus path, per WordPress id
  recipes/<slug>.gram       the recipe
  recipes/<slug>.md         its editorial article, when it has one
  recipes/<slug>.review.json  review declarations and WordPress provenance
  recipes/images/<file>
  articles/<slug>.md        published posts that are not recipes
  articles/images/<file>
  pages/<slug>.md           published pages
  pages/images/<file>
  reports/migration.json    per item: status, toolchain, faithfulness codes, losses, missing images;
                            the review items
  reports/migration.md
```

Only published content reaches the corpus; drafts, private and password-protected posts are
counted in the report, nothing more. A published item whose slug is not safe as a file name
(anything but lowercase ASCII letters and digits separated by single hyphens) is left out too:
it is counted under `unsafeSlugs` and gets an `unsafe-slug` diagnostic, and the run carries on.
A rerun keeps any item whose files were edited by hand (`kept (manual)`) and never overwrites a
file it did not write (`kept (unrecorded)`).

A body link to another published post or page of the blog is written as the relative path of
that item's main document, as `url-map.json` records it (`../recipes/<slug>.gram` from an
article, for instance), so the corpus links to itself without any site routing. Links are
compared without their scheme, trailing slash or percent-encoding, on the hosts the export
names (its channel link, its site URL and the items' own links). A fragment is kept toward a
`.md` and dropped toward a `.gram`. A query string is compared too: a link with one resolves
only when it is a corpus item's own link, as on a site with plain permalinks (`/?p=<id>`). A
link to the blog that matches no corpus item (a draft, an excluded item, an unknown path, any
other query string) is left as it is and reported; uploads are left to the media pipeline, and
links to other sites are untouched. Uploads are those below the export's site URL, or below its
channel link when the site URL is empty or invalid; with neither, a link to an upload is
reported as `unknown`.

A relative link (`/x/`, `../x/`, `x/`, `//host/x/`) is read against the linking post's own
link (the channel link when the post has none), then treated as the absolute URL it stands for:
rewritten to a corpus path when it matches an item; otherwise written as that absolute URL,
since a relative link would point inside the corpus, and reported when it is on the blog. The
report shows it as the post wrote it. A link to an anchor of the same post (`#x`) is not
written, as before.

### Migration report

`reports/migration.json` holds the totals, the excluded counts by reason, the renamed and
orphaned items, one entry per written item, the media and the dropped meta keys;
`reports/migration.md` renders the same content. Facts about an item that are neither
faithfulness errors nor losses are **diagnostics**: `{ "wpId": 123, "code": "unsafe-slug" }`,
with an optional `detail` that never holds private data. They are listed in `diagnostics`,
sorted by WordPress id, then code, then detail, counted in `totals` as `diagnostic:<code>`, and
rendered in the Diagnostics section of the Markdown report.

| Code | Meaning |
|---|---|
| `unsafe-slug` | a published item left out because its slug is not safe as a file name; the slug is not repeated |
| `unresolved-internal-link` | a link of the item to the blog with no corpus target, kept unchanged; `detail` is the reason (`excluded` when it matches an item left out of the corpus, `unknown` otherwise), a space, then the link as the post shows it |
| `ambiguous-internal-link` | a link of the item to the blog matching several corpus items (their own links differ only by a trailing slash, the scheme or a `www.` alias), kept unchanged: none is picked; `detail` is the link as the post shows it |
| `link-fragment-dropped` | a link of the item to a recipe whose `#fragment` was dropped, since a Gram recipe has no anchors (no anchor is invented); `detail` is the link as the post shows it |
| `trailing-text-ambiguous` | a recipe's closing line reads neither as a step nor as editorial text, so it stays a step; the detail gives its place (`method line 9 of 9`), never its text |
| `list-kind-ambiguous` | an ordered list right after a recipe's ingredient list has lines that read as steps, but not enough to be read as the method, so it stays in the ingredients; the detail gives the number of its lines kept in the ingredients, nested sub-lists included, and its group (`ordered list of 3 lines after ingredient group 1`), never its text |
| `list-in-steps` | a list left among a recipe's steps (neither its ingredient list nor an ordered list read as the method), kept as steps; the detail gives its number of lines, its group and its place in the method (`list of 2 lines in the steps of ingredient group 1, method lines 3-4 of 5`), never its text |
| `list-without-heading` | a list before any heading of a recipe, read as its ingredient list; the detail gives its number of lines (`list of 2 lines before any heading, read as ingredient group 1`), never its text |

The generator's diagnostics (`trailing-text-ambiguous`, `list-kind-ambiguous`, `list-in-steps`,
`list-without-heading`) are also recorded in the recipe's review file, under `review.diagnostics`:
`[{ "code", "detail" }]`, the list always written, empty included. Each one is **open** until
the reviewer adds a non-empty `"resolution"` string to it by hand (the reason it needs no further
action). A kept (manual) item reports the diagnostics its review file records, never what the run
would generate: the open ones as above, the resolved ones only on the item. A review file whose
list is missing (written before the field existed, or the file is unreadable) or unreadable (not
a list, an entry without a string `code` and `detail` or with a non-string `resolution`, a code
that is no generator diagnostic) is never read as everything resolved: the diagnostics are
recomputed from the source, all open, and their detail ends with
` (recomputed: the review file records no diagnostics)` or
` (recomputed: the diagnostics of the review file are unreadable)`. Nothing is written to the
kept file. `--regenerate` rewrites the review, so its diagnostics start afresh, all open: a
resolution is not carried over, since a diagnostic's place may shift between two drafts.

Each recipe entry of `items` lists its generator diagnostics, when it has any, under
`diagnostics`: `{ "code", "detail", "status": "open" }`, or `"status": "resolved"` with the
reviewer's `"resolution"`. When any is resolved, the Diagnostics section of the Markdown report
adds the open and resolved counts and a table of the resolved ones with their resolution
(reviewer text from the review file, printed as an accepted warning's reason is). The first run
after an upgrade that adds this field rewrites every untouched review file once, with the field.

`reviewItems` turns those findings into a reviewer's to-do list, one entry per faithfulness
error, per item failure, per open diagnostic and per shared-method ambiguity:
`{ "wpId", "code", "location", "clarify", "blocking" }`. A faithfulness error is `blocking`
and located by its source line and detail; a diagnostic is not, and is located by its detail.
Every item in error has at least one blocking entry. Besides its faithfulness errors, a kept
(manual) item checked from disk gets one per cause of its error, located by that cause:
`file-missing` (a document or the review file is gone), `review-unreadable` (the review file
does not parse or has no `review` object), `check-failed` (the faithfulness check threw on
the files); an error no such cause names is one `item-error`. A generated recipe in which the
segmentation finds no ingredient list gets a blocking `no-ingredient-group`; classification
reads such a post as an article, so it is a safeguard, not an expected item. A recipe the official toolchain
rejects also gets `toolchain-failed`, located by the parse error, even next to its
`gram-parse-error`: the two are reported as distinct causes.
A `shared-method-ambiguous` item is not blocking either: one per list line that a method
shared by every ingredient list names ambiguously, as the generated review records it
(`interpretations`), located by that list line. Like the generator's diagnostics, it stays
listed for a kept (manual) item: it is read from the review file on disk, ignoring any entry
without a string `source` and `as`. `clarify` is a fixed English sentence per code
saying what the reviewer must decide. Items are sorted by WordPress id, blocking first, then
code, and rendered in the Review items section of the Markdown report (WP id, file slug, code,
blocking, where, what to clarify); `location` holds only what the report or the item's review
already shows. The reports are rewritten on every run, so the list always reflects the current
files.

A Gram `DAY_OVERFLOW` warning (a long rest pushing a working day back) is schedule advice, not a
reading error: the generated review accepts it in `acceptedWarnings` with its reason, so it
raises no `gram-warning`. Every other Gram warning still does. Each warning a review accepts,
as generated or as kept on disk (entries without a string `code` and `reason` are ignored),
stays visible as a non-blocking `warning-accepted` review item located by its code and reason.

## Releasing

The `@gram-convert/*` packages share one version (Changesets, ADR-0002) and are published by
`.github/workflows/release.yml` (#111): only the packages whose manifest is not `private`, in
dependency order, each with npm provenance, then a GitHub release with the exact tarballs,
their `SHA256SUMS` and a CycloneDX SBOM. Packages were made public in phases: `core` and
`export-schema-org` first (#112, stable in 0.1.0), the six others in 0.1.1 (#115).

`0.1.0` is the first stable version of `core` and `export-schema-org` (#114,
`docs/releases/0.1.0.md`: supported API, migration from `0.1.0-next.0`, evidence). A stable
version is published under the `latest` dist-tag; a pre-release (`npx changeset pre enter next`,
then `npx changeset version`: `-next.N`) under `next`, until `npx changeset pre exit`.

Once, before the first publication (maintainer):

1. Make the repository public: npm generates provenance only from a public repository.
2. Create the `npm` environment with a required reviewer and deployments limited to `v*` tags,
   and a tag ruleset reserving `v*` tags to the maintainer.
3. For the first version of each package, set an `NPM_TOKEN` secret (a granular token that can
   publish `@gram-convert/*`): npm configures a trusted publisher only for a package that
   exists. After it, for each package, set its trusted publisher
   (`npm trust github <package> --file release.yml --repo juherr/gram-convert --env npm
   --allow-publish`, or the package settings on npmjs.com), then delete the secret and revoke
   the token.

Each release:

1. Remove `"private": true` from the packages to publish, if they are new.
2. `npx changeset version` (after `npx changeset pre enter next` for a `-next.N` pre-release),
   then `npx npm@11 install` to update the lockfile, in a pull request merged once CI passes.
3. Rehearse: run the Release workflow by hand (`dry-run` ticked) on `main`.
4. Tag the merged commit `v<version>` and push the tag: the workflow checks that the commit is in the
   history of `main` and that CI passed there, publishes, installs every package back from npm
   (`npm audit signatures` included) and creates the GitHub release.

After the publication, `verify-registry` waits (up to 20 minutes) until npm's package document
lists every version: npm processes a new package for a few minutes before serving it (about five
for the first version of `export-schema-org`, #112).

Before each package, the publish job reads npm's package document
(`scripts/release-registry.ts`): it publishes a version npm confirms absent (npm's own 404, or a
document without that version), skips one npm holds with this build's integrity, and stops on
anything else: another integrity (npm never accepts a version twice: publish a new version
instead) or an unknown registry state (a network error, 401, 403, 429 or 5xx after three tries,
an unreadable answer), which it never takes for an absent version.

A failed run is rerun with "Re-run failed jobs": the build job is not run again, so the publish
job compares npm's integrity with the very tarballs it received. "Re-run all jobs" or a new run
rebuilds and repacks them; two clean builds, from different paths and file times, gave
byte-identical tarballs (measured 2026-12-20 on core and export-schema-org), but a toolchain
change (Node or npm) can change the bytes, which then shows as a conflict and stops the run
rather than publishing.

## Documentation

- [`docs/vision.md`](docs/vision.md): purpose, principles, scope and out of scope.
- [`docs/architecture.md`](docs/architecture.md): the conversion pipeline and its boundaries.
- [Issues](https://github.com/juherr/gram-convert/issues) and [Milestones](https://github.com/juherr/gram-convert/milestones): planned work, priorities, acceptance and progress.
- [`docs/research.md`](docs/research.md): the Gram packages used and the licensing assessment.

## License

GPL-3.0-or-later ([`LICENSE`](LICENSE)), like the Gram packages it depends on, for every
`@gram-convert/*` package ([ADR-0002](docs/adr/0002-public-package-contracts-licensing-and-versioning.md)).
The corpus and the files it produces from your content are program output; see
[`docs/research.md`](docs/research.md) §2.
