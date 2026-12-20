# Architecture decision records

Decisions are recorded here in the Structured MADR format
(https://github.com/modeled-information-format/structured-madr, v2.0.0), the same layout as
astro-gram's `docs/adr/`: YAML front matter, then Status, Context, Decision Drivers, Considered
Options, Decision Outcome and Consequences.

- Files are named `NNNN-kebab-title.md`, numbered in order.
- A `proposed` ADR needs the maintainer's approval before it is `accepted`.
- An accepted ADR is not edited against: a new ADR supersedes it.
- State only what the repository or a cited source shows.

| ADR | Title | Status |
|---|---|---|
| [0001](0001-modular-import-and-export-adapters.md) | Split the converter into modular import and export adapters around Gram | accepted |
| [0002](0002-public-package-contracts-licensing-and-versioning.md) | Publish the packages under GPL-3.0-or-later with one shared 0.x version and ranged dependencies | accepted |
