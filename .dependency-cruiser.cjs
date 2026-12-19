/**
 * The package boundaries of ADR-0001 (docs/adr/0001-modular-import-and-export-adapters.md),
 * checked by test/unit/boundaries.test.ts. The TypeScript parser of dependency-cruiser 18 does
 * not support TypeScript 7.0, so sources are read with swc. Imports between packages resolve
 * through their `source` export condition to `packages/<name>/src/index.ts`.
 */
module.exports = {
  forbidden: [
    {
      name: 'core-is-independent',
      comment: 'core depends on the official Gram packages only.',
      severity: 'error',
      from: { path: '^packages/core/' },
      to: { path: '^packages/(import-[^/]+|export-[^/]+|wordpress|gram-convert)/' },
    },
    {
      name: 'import-core-is-source-neutral',
      comment: 'Source-neutral authoring knows no Line, no HTML and no WordPress.',
      severity: 'error',
      from: { path: '^packages/import-core/' },
      to: { path: '^packages/(import-text|import-html|wordpress)/' },
    },
    {
      name: 'text-engine-parses-no-source',
      comment: 'The Line[] engine (generator, check) receives lines; it never parses HTML nor reads WordPress.',
      severity: 'error',
      from: { path: '^packages/import-text/' },
      to: { path: '^packages/(import-html|wordpress)/' },
    },
    {
      name: 'html-adapter-knows-no-wordpress',
      severity: 'error',
      from: { path: '^packages/import-html/' },
      to: { path: '^packages/wordpress/' },
    },
    {
      name: 'structured-adapter-knows-no-text',
      comment: 'A structured source maps what it states: no Line[] engine, no HTML adapter, no WordPress.',
      severity: 'error',
      from: { path: '^packages/import-jsonld/' },
      to: { path: '^packages/(import-text|import-html|wordpress)/' },
    },
    {
      name: 'exporter-knows-no-source',
      comment: 'An exporter reads the compiled model: no import package, no WordPress, no dispatcher.',
      severity: 'error',
      from: { path: '^packages/export-[^/]+/' },
      to: { path: '^packages/(import-[^/]+|wordpress|gram-convert)/' },
    },
    {
      name: 'wordpress-exports-nothing',
      comment: 'The WordPress adapter imports; exporters are not its dependencies.',
      severity: 'error',
      from: { path: '^packages/(wordpress|import-[^/]+)/' },
      to: { path: '^packages/(export-[^/]+|gram-convert)/' },
    },
    {
      name: 'dispatcher-depends-on-core-only',
      comment: 'gram-convert loads its adapters by name at run time; it imports none of them.',
      severity: 'error',
      from: { path: '^packages/gram-convert/' },
      to: { path: '^packages/(import-[^/]+|export-[^/]+|wordpress)/' },
    },
    {
      name: 'only-public-entry-points',
      comment: 'A package reaches another one through its name, never into its files.',
      severity: 'error',
      from: { path: '^packages/([^/]+)/' },
      to: { path: '^packages/', pathNot: ['^packages/$1/', '^packages/[^/]+/src/index\\.ts$'] },
    },
    {
      name: 'no-source-parser-in-the-engine',
      comment: 'HTML and XML parsers belong to their adapters.',
      severity: 'error',
      from: { path: '^packages/(core|import-core|import-text|import-jsonld|export-[^/]+|gram-convert)/' },
      to: { dependencyTypes: ['npm', 'npm-dev', 'npm-optional', 'npm-peer', 'npm-no-pkg', 'npm-unknown'], path: '(^|/)node_modules/(parse5|entities|fast-xml-parser)/' },
    },
    {
      name: 'fs-only-in-the-cli',
      comment: 'Only the two CLIs touch the filesystem; the rest receives adapters and hosts.',
      severity: 'error',
      from: { path: '^packages/', pathNot: ['^packages/wordpress/src/cli/', '^packages/gram-convert/src/'] },
      to: { dependencyTypes: ['core'], path: '^(node:)?fs(/promises)?$' },
    },
    {
      name: 'own-dependencies-only',
      comment: "Each package declares every package it imports in its own package.json, so it installs alone.",
      severity: 'error',
      from: { path: '^packages/' },
      to: { dependencyTypes: ['npm-no-pkg', 'npm-unknown', 'npm-dev', 'npm-optional', 'npm-peer'] },
    },
    {
      name: 'no-unresolvable',
      severity: 'error',
      from: { path: '^packages/' },
      to: { couldNotResolve: true },
    },
  ],
  options: {
    parser: 'swc',
    doNotFollow: { path: 'node_modules' },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: {
      conditionNames: ['source', 'import', 'default'],
      exportsFields: ['exports'],
    },
  },
};
