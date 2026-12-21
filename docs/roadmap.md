# Roadmap

## Milestones

### M0 — Skeleton

Tooling (mise, TypeScript, Vitest, CI with an engines-floor job), documentation and a smoke test
proving that the official Gram packages resolve and compile.

### M1 — Port of the generic modules

Status: done.

Port the blog-independent modules of an earlier, blog-specific migration tool, with synthetic
tests only:

- `wxr/`: WXR parsing, entities, media references;
- `html/lines`: HTML to `Line[]`;
- `gram/`: the toolchain wrapper (parse, compile, format) and step text helpers;
- `review/`: review data for a converted recipe;
- `media/`: the media plan, with the host and the output layout as parameters;
- a privacy filter on outputs (post metadata allow-list, stable pseudonyms for commenters).

### M2 — Language pack, site conventions, faithfulness

Status: done.

- A `LanguagePack` port with a French pack: ingredient lines, quantities, section titles, yields,
  stopwords and stemming, duration vocabulary; typography normalised in one place.
- A `SiteConventions` port: the language, ignored categories and the expected permalink; images
  resolved through a resolver passed as a parameter.
- Behind those two ports: post segmentation and inventory, annotation, the deterministic Gram
  draft, and the faithfulness check with its 21 error codes.

### M3 — Pilot recipes and output corpus

Status: done. Design:
`docs/superpowers/specs/2026-12-06-m3-pilot-recipes-output-corpus-design.md`.

- The four pilot recipes are converted faithfully: on the real export, each is a recipe with a
  clean toolchain and zero faithfulness errors, checked by the opt-in acceptance test (#1).
- The output corpus: manifest, URL mapping, JSON and Markdown migration reports (#3).
- Image URLs resolve to the files actually acquired (`images/<file>` relative to the document,
  same names and collision suffixes as the media plan); the report lists the local references
  whose file is missing (#4).
- Dry-run mode and resumable migrations by content hashes that keep manual corrections (#9, #13).
- The `wp2gram` CLI (`inventory`, `migrate`), run from source (#6, #12); `SiteConventions` gains
  user-agent, excluded slugs and output layout, read from a JSON config file (#7).
- `PostMeta` built from a `PublishableItem` (#8); astro-gram's frontmatter conventions (#5);
  complementary metadata split between frontmatter, review file, manifest and reports (#11).
- Password-protected posts detected and left out of the corpus (#10).
- `<ul><li>` items read as list items (#24); `c. à soupe` read as a unit (#23); a hand-written
  fixture for the fourth pilot shape (#2).

### M4 — Reliable migration of the real export

Status: done. The final batch (PRs #69 to #73, for issues #56, #66, #57, #35 and the last #29
round) is merged and was validated on `main` against the real export: deterministic,
idempotent, resumable with manual edits, and no address in any output. Every recipe parses and
compiles with the official toolchain; that is technical validity only. Faithfulness is
separate: 5 recipes still carry blocking faithfulness errors, left to editorial review (see the
Backlog).
Each round of #29 triaged the faithfulness errors and review items of the whole real export,
then fixed the generic causes behind them.

- Segmentation: editorial text left as a trailing step moves to the article, and an
  undecidable closing line is reported (#26); an ordered step list is told from the ingredient
  list (#27); redundant segmentation diagnostics are dropped (#38); a list inside the steps, a
  list without a heading and a post without an ingredient group are reported as diagnostics
  (#56), kept on a resume of a hand-edited recipe (#66).
- Ingredients: alternatives of an unmeasured list line are kept (#52); the items of a split
  list line are parsed one by one (#53); the second name of an "A ou B" line is matched in the
  steps (#57).
- Corpus: an unsafe slug is reported on the item instead of stopping the run (#28); internal
  links to the source blog become corpus paths (#32); the date keys astro-gram reads are
  emitted (#31); HTML5 character references are decoded in titles and term names (#34).
- Privacy: e-mail redactions from a featured image's alt text are reported (#25), entity-encoded
  addresses are redacted in allow-listed post meta (#30), and in the category names `inventory`
  prints (#35); an address whose `@`, dots, `+` or `-` are written as character references,
  encoded once or more, is redacted in every published text without decoding it again (#71).
- Review: the migration report lists every point to decide as a review item, blocking or not,
  each with its location and a fixed sentence saying what to decide; a blocking item names the
  list line or the part of a "+" line to place (#29).

Accepted limitations of the milestone:

- A part of a "+" list line that no step states is left out of the Gram rather than guessed:
  the `ingredient-mismatch` review item names that part, and the reviewer places it. Placing it
  without a reviewer is #68 (Later).
- Gram 1.7.0 has no step alternatives (`AlternativeAST.options` holds ingredients or cookware
  only), so a list of alternative steps left among the steps (`list-in-steps`) stays text for a
  reviewer to rewrite.
- A later step mention whose stated quantity contradicts its list line stays text and is not
  reported; the check compares quantities on usages only (#76, Later).

Deferred heuristic improvements (#45, #47, #54, #55, #58) are outside this milestone: none of
them loses a quantity, an ingredient or a step. Gram is at 1.7.0 since #67: the corpus generated
from the real export is byte-identical to the one 1.6.2 generated. The upstream Gram defects met
during the migration are reported in #48 (filing upstream pending); taking their fixes is a later
Gram upgrade.

### M5 — Modular import and export adapters

Status: in progress. Design: `docs/adr/0001-modular-import-and-export-adapters.md` (accepted,
#82).

Make WordPress the first consumer of independently installable adapters, with Gram as the
interchange: cut every engine-to-source boundary in place (HTML parsing, WordPress metadata),
type the compiled model (#20), move to npm workspaces with a build and an external install
test, then the Schema.org exporter (#83), structured JSON-LD import (#15) and a second language
pack (#18) for the bilingual proof. WordPress commands, configuration, reports and resume stay
compatible.

Done: stages 1 to 4 (boundaries, typed compiled model, workspaces and build, install test).
Stage 5 (#83): `export-schema-org`, ported from astro-gram 567f1d7 (license decided at
publication, maintainer's choice of 2026-12-19), with `gram-convert export schema-org`, merged.
Stage 6 (#15): `import-jsonld` (reader, structured mapper, structured fidelity check) and
`gram-convert import jsonld`, merged. Its use by the WordPress path is deferred: the bodies
and metadata of the two WXR exports inspected hold no JSON-LD nor recipe-plugin data (ADR-0001,
2026-12-19). Stage 7 (#18), part 1: the English pack (`en`), and the `headFirst` port function
it called for (English puts the head noun last, so the core's prefix-only reading of shorter
names was French). Part 2, the M5 proof: `gram-convert import html` (the `import-html`
adapter, with its install scenario), and `test/unit/proof/m5.test.ts` on a hand-written recipe
in French and in English, as HTML and as JSON-LD (`test/fixtures/proof/`): both imports and the
export give equal library and CLI results, both sources give the same steps, the JSON-LD
ingredients, steps and yield come back after import then export, and no recipe, an ambiguous
ingredient line, a missing and a broken adapter end the same way in both languages. Remaining
for M5: the WordPress regression run on the real exports (maintainer's machine).

### M6 — npm publication and first external consumer

Publish the packages on npm and have astro-gram consume the Schema.org exporter instead of its
own copy. Phase 1, preparation: the rename (#108), public contracts, licensing and versioning
(#109), Schema.org parity with astro-gram (#110) and the release pipeline (#111). Phase 2, first
consumer: `core` and `export-schema-org` published as `0.1.0-next.0` (#112), astro-gram
consuming them (astro-gram#220) and the WordPress regression on the real exports (#113). Phase
3: the stable `0.1.0` (#114), then the import packages and the commands (#115).

#108: the repository is `juherr/gram-convert` (named `wordpress-to-gram` until 2026-12; GitHub
redirects the old URL), the root package is `gram-convert` and the packages are `@gram-convert/<directory>`, the
generic command's package being `@gram-convert/cli` (`packages/cli`). Each manifest names its
repository directory, homepage and issue tracker (`test/unit/identity.test.ts`). The `wp2gram`
and `gram-convert` commands keep their names; `--download`'s default user agent is now
`gram-convert`. The npm scope `@gram-convert` was unclaimed on 2026-12-20; the maintainer then
created the `gram-convert` npm organization and owns it (`npm org ls gram-convert`, 2026-12-20).
The packages stay `private` until their first publication (#112). ADRs and
dated design notes keep the old name, as records.

#109 (ADR-0002, accepted 2026-12-20): GPL-3.0-or-later on every package (maintainer's choice, 2026-12-20,
no output exception), one shared version through a Changesets `fixed` group, the `.` entry
point as the only public API (exported names in a snapshot), Node `>=22.23.4`, Gram `^1.7.1`
and caret ranges elsewhere, tested on their floors by CI's `dependencies-floor` job.

#110: the exporter matches astro-gram a15b8b6 on 51 recipes in six option sets
(`docs/schema-org-parity.md`), with two reviewed differences (cookware sharing an ingredient's
id, a date-time without a zone); HTML-safe serialization, `richResultGaps`, `GramSteps` ids and
the image pipeline stay in astro-gram.

#111: `.github/workflows/release.yml` publishes the non-private packages in dependency order,
with provenance, skipping on a rerun what npm already holds from the same build; it checks the
gate evidence on `main`, packs without the `source` condition, installs the tarballs and then
the published versions into fresh consumers, and attaches the tarballs, `SHA256SUMS` and a
CycloneDX SBOM to the GitHub release (README *Releasing*). Its build side is
`test/package/release.test.ts`; publishing itself first runs in #112.

#112: `core` and `export-schema-org` lose `private`; Changesets enters pre-release mode (`next`)
and every package moves to `0.1.0-next.0` (one shared version, the other six still private).
The release workflow's dry run is rehearsed on the branch before the `v0.1.0-next.0` tag.

#114: Changesets leaves pre-release mode and every package moves to `0.1.0`; `core` and
`export-schema-org` are to be published under `latest` by the `v0.1.0` tag, now that
astro-gram#221 consumed the pre-release and the corpus regression of #113 passed; astro-gram's feedback (distinct date refusals, `undefined`
options) is in. Supported API, migration and evidence: `docs/releases/0.1.0.md`. Published
2026-12-20 (release run 50689342596); astro-gram moved to `^0.1.0` (astro-gram#222).

#115: the six other packages (`import-core`, `import-text`, `import-html`, `import-jsonld`,
`wordpress` with `wp2gram`, `cli` with `gram-convert`) lose `private` and every package moves to
`0.1.1` (a patch: no API change). The release consumer (`scripts/release-consumer.ts`), on the
tarballs and then on npm, also runs both commands: `gram-convert` with each adapter next to it,
`gram-convert` alone (exit 3, `adapter-missing`) and `wp2gram` from inventory to a migrated
corpus. The first version of each new package is published with a temporary `NPM_TOKEN`, then
gets its trusted publisher (README *Releasing*).

### Later

- Recipe-plugin structured data and Schema.org JSON-LD as extraction sources of the WordPress
  path (#15, deferred): orchestration, priority, fallback to HTML and provenance, accepted on
  synthetic WXR fixtures (embedded JSON-LD, HTML fallback, malformed or unsupported JSON-LD,
  source selection), then validated on a real export carrying structured data; a live-page or
  API enrichment route if a plugin's data never reaches the WXR. `import-jsonld` already reads
  JSON-LD on its own.
- AI-assisted extraction, bound by the "never invent" rule (#16).
- Placing the part of a "+" list line that no step states, today left to the reviewer (#68).
- Reporting a later step mention that states a quantity contradicting its list line (#76).

## MVP acceptance criteria

- [x] A real WXR export can be processed.
- [x] All content is inventoried and classified.
- [x] The four pilot recipes are converted faithfully.
- [x] The Gram files pass the official validation: on the real export, every recipe passes the
  official toolchain.
- [x] Editorial content and media are kept. On the real export, `migrate --download` fetches
  every referenced medium (239, none missing, no missing image) and reruns leave the corpus
  unchanged; copying from a local uploads directory (`--media`) is unit-tested only.
- [x] WordPress ids and historical URLs are preserved (manifest, `url-map.json`, review files).
- [x] Missing information is not invented.
- [x] Losses and ambiguities are reported explicitly.
- [x] Private data is not exposed. The publishable view filters the export's private fields and
  redacts the e-mail addresses published in item text, each reported as a loss.
- [x] The corpus is directly usable by third-party tools. On the real export, astro-gram's
  corpus check builds every recipe page with no integration defect, and each page's JSON-LD
  carries `datePublished` and `dateModified`.
- [x] The conversion is documented and reproducible.
- [x] The converter works independently of the origin blog.

## Open points

- Which mechanism for AI-assisted extraction? (#17)
- Which source of truth in the future: the Git corpus or Mealie? (#22)

Settled by the M3 design: the source has no recipe plugin and its volume is measured (#14); the
complementary metadata is split by use (#11); the CLI runs from source through `tsx` (#12); a
rerun resumes by content hashes (#13).

## Backlog

- Comment filtering for publishable output: comment bodies stay in the raw document and are left
  out of the publishable view (`toPublishable`) until a filtering policy exists (#21).
- Non-Celsius temperatures: the generator assumes Celsius for a bare degree sign (#19).
- Faithfulness errors remain on 5 of the 229 recipes of the real export on `main`
  after the M4 batch: 1 `group-without-steps` (a listed ingredient the method never uses), 3
  `ingredient-mismatch` (a part of a "+" line, left unlinked because which mention it
  belongs to is never guessed, an accepted limitation tracked in #68) and 1
  `quantity-contradicts-text` (the source contradicts itself). Each is a blocking review item
  naming what to place. The non-blocking review items
  are `shared-method-ambiguous` (32), `trailing-text-ambiguous` (11), `list-in-steps` (10),
  `unresolved-internal-link` (1) and `warning-accepted` (1); the heuristics that would settle
  part of them are #45, #47, #54, #55 and #58.
- Editorial text after the last step of a recipe: closing variants, options, asides and link
  lists now move to the article, and an undecidable closing line is reported
  (`trailing-text-ambiguous`); detecting the remaining editorial lines is #45.
