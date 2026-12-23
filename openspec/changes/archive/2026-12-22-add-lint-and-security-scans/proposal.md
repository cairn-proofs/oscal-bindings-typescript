# Proposal

## Why

The build has no linter and no security scan. `npm run check` type-checks, runs the tests and checks
the generated files. Nothing checks the source for defects that the type checker accepts. Nothing
scans the dependencies for known advisories. `mise.toml` pins `actionlint`, but no script or
workflow runs it. No tool checks the workflow files for security faults, and the workflows sign and
publish the package.

A probe with the tools of this change found these results:

1. Biome 2.6.12 reports 23 errors, 12 warnings and 1 info in `src/`, `scripts/` and `test/`. This
   count excludes the generated files, `test/types/` and `test/consumer/`, and it turns off two
   style rules, `noNonNullAssertion` and `useTemplate`. Of the 23 errors, 12 are
   `noAssignInExpressions`, 4 are `noControlCharactersInRegex`, 4 are `noVoidTypeReturn`, and 3 are
   single findings of other rules.
2. `osv-scanner` 2.8.0 reports no advisory for `package-lock.json`. It reports two moderate
   advisories for `minimatch` in `api-docs/package-lock.json`. TypeDoc depends on `minimatch`, and
   the only fix that `npm audit` offers is a breaking downgrade of TypeDoc. `api-docs/` is a build
   tool and the package does not ship it.
3. `zizmor` 1.33.1 reports four `cache-poisoning` errors in `build.yml`. Three are `jdx/mise-action`
   steps with the cache on, in jobs that build the files that the workflow signs and publishes. The
   fourth is the Node tarball cache of the `consumer` job. `release.yml` already sets
   `cache: false`.
4. `actionlint` 1.7.12 with `shellcheck` 0.12.0 reports one warning, SC2336, for `cp -r` in
   `build.yml`.

## What Changes

1. Add Biome as a linter, with the formatter off. `npm run lint` runs it, and `npm run check` runs
   `npm run lint`. The change fixes the findings of the rules that stay on.
2. Add the workflow `.github/workflows/security.yml`. It has two jobs:
   1. `workflows` runs `actionlint` and `zizmor` on the workflow files.
   2. `dependencies` runs `osv-scanner` on `package-lock.json` and on `api-docs/package-lock.json`.
3. The workflow runs on pull requests, each Monday, and by hand. It does not run on `main` pushes or
   on tags. A new advisory therefore cannot stop a release build.
4. Add `zizmor`, `osv-scanner` and `shellcheck` to `mise.toml` and `mise.lock`.
5. Fix the findings of the probe in the workflow files:
   1. Set `cache: false` on the three `mise-action` steps of `build.yml`.
   2. Change `cp -r` to `cp -R` in `build.yml`.
   3. Mark the Node tarball cache as accepted, with the reason.
6. Add `api-docs/osv-scanner.toml`. It ignores the two `minimatch` advisories of `api-docs/` until a
   date, and states the reason.
7. Add `.github/dependabot.yml` for the `npm` ecosystem in `/` and `/api-docs`, and for the
   `github-actions` ecosystem.
8. Add `biome.json` and `osv-scanner.toml` to `.github/CODEOWNERS`.
9. `DEVELOPING.md` states how to run each check.
10. A maintainer makes the `workflows` and `dependencies` jobs required in the ruleset "main:
    require PR and CI". This happens after the first run of `security.yml` on a pull request. It is
    a repository setting, not a file of the change. A maintainer already turned on CodeQL default
    setup. The maintainer also turned on Dependabot alerts and Dependabot security updates.

## Capabilities

### New Capabilities

None. The change adds a linter and scans. It adds no requirement and changes no behavior of the
binding. The change sets `skip_specs: true`.

### Modified Capabilities

None.

## Impact

1. `package.json` and `package-lock.json` gain one development dependency, `@biomejs/biome`.
2. `mise.toml` and `mise.lock` gain three tools. Each job that installs the toolchain with
   `jdx/mise-action` installs them too.
3. 36 source sites in `src/`, `scripts/` and `test/` change to meet the lint rules. No change
   changes behavior. The existing tests and the conformance corpus show this.
4. `build.yml` loses the `mise` cache in three jobs. Each of those jobs downloads the toolchain on
   each run.
5. The published package does not change.
