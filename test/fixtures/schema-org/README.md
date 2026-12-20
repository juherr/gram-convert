# Schema.org exporter fixtures

Copied from astro-gram, where they are CC0-1.0, written by hand by Julien Herr. They hold no blog
content. At 567f1d7: `test/fixtures/<case>/` and the demo recipes of
`examples/basic/src/content/recipes/` (here `recipes/`). At a15b8b6 (#110): `quantities/` (the
recipes of `test/fixtures/quantities-site/`), `dates/` (the `dates-*` recipes of
`test/fixtures/corpus/`, one file each) and `language-list/`. The exporter's tests
(`test/unit/export/`) read them, so they stay as astro-gram has them.

`differences/` and `durations/` are this repository's own (CC0 too): each recipe in
`differences/` shows a difference from astro-gram that the parity test lists with its reason;
`durations/` holds authored, unpaired and unreadable durations. `astro-gram-a15b8b6.json` is
astro-gram's output for every entry, written by `generate-reference.ts` (run from an astro-gram
checkout); `docs/schema-org-parity.md` is the audit it supports.
