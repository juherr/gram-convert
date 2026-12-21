# @gram-convert/core

## 0.1.1

### Patch Changes

- Every `@gram-convert/*` package is now on npm (#115): `import-core`, `import-text`,
  `import-html`, `import-jsonld`, `wordpress` (the `wp2gram` command) and `cli` (the `gram-convert`
  command, which loads the adapters installed next to it: `npm install @gram-convert/cli
  @gram-convert/import-html`) join `core` and `export-schema-org`. No API changes.

## 0.1.0

### Minor Changes

- b2b0b91: `@gram-convert/core` and `@gram-convert/export-schema-org` are published to npm, first as the
  `0.1.0-next.0` pre-release under the `next` dist-tag (#112). The other packages stay private.
- 84e88f2: First public contract of the `@gram-convert/*` packages: GPL-3.0-or-later, one shared 0.x
  version, Gram `^1.7.1` and caret ranges on the other runtime dependencies, Node 22.23.4 or later,
  and the `.` entry point as each package's only public API.

## 0.1.0-next.0

### Minor Changes

- `@gram-convert/core` and `@gram-convert/export-schema-org` are published to npm, first as the
  `0.1.0-next.0` pre-release under the `next` dist-tag (#112). The other packages stay private.
- 84e88f2: First public contract of the `@gram-convert/*` packages: GPL-3.0-or-later, one shared 0.x
  version, Gram `^1.7.1` and caret ranges on the other runtime dependencies, Node 22.23.4 or later,
  and the `.` entry point as each package's only public API.
