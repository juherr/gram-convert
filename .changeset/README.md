# Changesets

Every pull request that changes what a package publishes (its `src/`, its `package.json` or its
`LICENSE`) adds a changeset: `npx changeset`, then pick the bump and describe the change for the
package's users. Tests, fixtures and documentation need none.

All the `@gram-convert/*` packages share one version (`fixed` in `config.json`, ADR-0002), so a
bump of one package bumps them all. Before 1.0.0, a breaking change is a `minor` bump and
everything else a `patch` bump.

`npx changeset status --since=origin/main` lists the packages a branch changed and the bump they
will get; the CI `changeset` job runs it on pull requests.
