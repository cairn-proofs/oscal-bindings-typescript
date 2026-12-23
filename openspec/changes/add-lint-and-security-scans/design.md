# Design

## Context

See [proposal.md, Why](proposal.md#why). These facts shape the approach:

1. The repository pins TypeScript 7.0.2. TypeScript 7.0 has no stable programmatic compiler API. The
   `api-docs/` package uses TypeScript 6.0.3 for this reason.
2. `npm run check` is the check gate. It runs in the `build` job of `build.yml`. `build.yml` runs on
   pull requests, on pushes to `main` and on `v*` tags.
3. The `package` and `attest` jobs of `build.yml` build, sign and attach the files that
   `release.yml` and `docs.yml` publish. `release.yml` already sets `cache: false` on its
   `mise-action` step.
4. `mise.toml` pins `node`, the OpenSpec CLI and `actionlint`. `mise.lock` records a checksum for
   `linux-x64` and `macos-arm64`. Each `mise-action` step installs every tool of `mise.toml`. It
   adds `--locked`.
5. The repository allows only selected GitHub Actions. The allowed set holds `actions/checkout`,
   `jdx/mise-action`, and the upload, download, attest and Pages actions. It does not hold
   `github/codeql-action`.
6. `.npmrc` sets `save-exact=true` and `ignore-scripts=true`. Each development dependency has an
   exact version.
7. `api-docs/package-lock.json` has two moderate `minimatch` advisories, GHSA-g3hv-75wg-m249 and
   GHSA-c859-jr93-m5j4. The only fix that `npm audit` offers is a breaking downgrade of TypeDoc
   to 0.23.25.
8. Issue [#110] plans to build the release tarball once on `main` and promote it at the tag. A new
   workflow that runs on `main` pushes would add to the duplicate runs that #110 removes.

[#110]: https://github.com/cairn-proofs/oscal-bindings-typescript/issues/110

## Goals / Non-Goals

**Goals:**

1. A pull request that adds a lint finding, a known advisory or a workflow fault fails a check.
2. A release build does not depend on the result of a scan.
3. A new advisory for a dependency that no pull request touches shows within one week.

**Non-Goals:**

1. A formatter. The change sets `formatter.enabled` to `false`.
2. Type-aware lint rules. Biome does not use the TypeScript compiler.
3. SAST in the workflows. CodeQL default setup runs outside the workflow files.
4. A software bill of materials.

## Decisions

### D1: Biome is the linter, as an exact-pinned development dependency

`@biomejs/biome` 2.6.12 goes into `devDependencies`. `package-lock.json` records its integrity hash,
and `.npmrc` blocks install scripts. Biome parses TypeScript itself. The TypeScript 7.0.2 pin does
not affect it.

Alternatives:

1. `typescript-eslint`. It builds on the TypeScript compiler API, which TypeScript 7.0 does not
   offer. This design did not check its peer range, so the decision rests on item 1 of the
   context and not on that range.
2. `oxlint`. It has the same effect for this change. Biome has a second use if the repository later
   wants a formatter.

### D2: `biome.json` sets the files and two style rules, and nothing else

`biome.json` sets:

1. `files.includes` to every file, except `src/generated/`, `test/types/` and `test/consumer/`. The
   first holds generated code. The second and third hold type fixtures and consumer files that
   `tsconfig.json` excludes on purpose.
2. `formatter.enabled` and `assist.enabled` to `false`.
3. `linter.rules.style.noNonNullAssertion` and `linter.rules.style.useTemplate` to `"off"`. They
   account for 79 and 32 sites. Both are style preferences, and neither finds a defect.

All other rules stay at the Biome defaults. `npm run lint` is `biome lint --error-on-warnings`, so a
warning fails the run like an error.

The change fixes each remaining finding. These rules apply to the fixes:

1. A fix in `src/` does not change behavior. A rewrite that cannot show this gets a `biome-ignore`
   comment with the reason in place of the rewrite.
2. The 4 `noControlCharactersInRegex` findings are likely deliberate, because the code rejects
   control characters in input. Each one gets a `biome-ignore` comment with the reason unless the
   regex has an error.
3. Remove the code that each `noUnusedVariables` and `noUnusedImports` finding names.

### D3: `npm run check` runs `npm run lint`

`lint` goes after `typecheck` in the `check` script. Biome comes from `node_modules`, so a
contributor needs no other tool.

The workflow scans of D4 do not go into `check`. They need `mise` tools and, for `osv-scanner`, the
network. A contributor can run each scan by hand. `DEVELOPING.md` gives the commands.

### D4: `security.yml` is a separate workflow with two jobs

The workflow has these properties:

1. Triggers: `pull_request` to `main`, `schedule` (each Monday, 06:00 UTC) and `workflow_dispatch`.
   It does not run on `push`. A pull request run scans the tree that a squash merge puts on `main`,
   and the weekly run finds new advisories. This adds no run per merge (see item 8 of the context).
2. `permissions: contents: read`. The workflow has no other permission.
3. The `concurrency` setting cancels a superseded run of the same pull request, as `build.yml` does.
4. Each job pins `actions/checkout` and `jdx/mise-action` by the same commits as `build.yml`. The
   `mise-action` step sets `version: 2026.12.12` and `cache: false`. The workflow uses no other
   action.
5. Job `workflows` runs `actionlint` and then
   `zizmor --min-severity medium .github/workflows`, with `GH_TOKEN` set to `github.token` so the
   online audits of `zizmor` run.
6. Job `dependencies` runs
   `osv-scanner scan source -L package-lock.json -L api-docs/package-lock.json`. The command exits
   with a non-zero code when it finds an advisory.

The scans stay out of `build.yml` for two reasons. A new advisory would fail the release build of a
`v*` tag. The `main` push run would repeat the pull request scan.

### D5: `mise.toml` pins the three tools

`mise.toml` gains `aqua:zizmorcore/zizmor` 1.33.1, `aqua:google/osv-scanner` 2.8.0 and
`aqua:koalaman/shellcheck` 0.12.0. `actionlint` calls `shellcheck` for each `run:` script, and the
probe used 0.12.0. `mise lock` adds the `linux-x64` and `macos-arm64` checksums to `mise.lock`. The
local mise and the mise that CI pins are both 2026.12.12, so the lock format does not change.

Alternative: put the three tools in a `mise.security.toml` that only `security.yml` loads. This
keeps them out of the release job. It adds a second lockfile and a `MISE_ENV` setting, and the
checksum guarantee stays the same. The change does not use it. The risk table states the effect.

### D6: The workflow files get the fixes that the probe found

1. `build.yml` sets `cache: false` on its three `mise-action` steps. A step with the cache on can
   restore a poisoned cache in a job that builds a file that the workflow signs. `release.yml`
   already does this.
2. `build.yml` changes `cp -r` to `cp -R`. `shellcheck` 0.12.0 warns that `-r` behaves differently
   on different systems.
3. The Node tarball cache step of the `consumer` job stays on. The step after it checks the sha256
   of the restored file and removes a file that does not match. A poisoned entry cannot run. The
   step gets a `# zizmor: ignore[cache-poisoning]` comment that states this.

The probe ran `zizmor` with `--offline`. The first online run can report more findings. The change
fixes each one, or accepts it with a comment that states the reason.

### D7: `osv-scanner` ignores the TypeDoc advisories in `api-docs/` only, until a date

`api-docs/osv-scanner.toml` lists GHSA-g3hv-75wg-m249 and GHSA-c859-jr93-m5j4 in `IgnoredVulns`.
Each entry sets `ignoreUntil` to 2027-03-22 and gives a reason. The reason states that
`api-docs/` is a build tool that the published package does not include, and that the only fix
downgrades TypeDoc.
`osv-scanner` reads a config file from the directory of the lock file that it scans. The file
therefore ignores the two advisories for `api-docs/package-lock.json` only. After that date the job
fails again. A maintainer then checks whether a TypeDoc release fixes the advisories.

Alternative: leave `api-docs/package-lock.json` out of the scan. This hides every future advisory of
a package that builds the docs of a signed release.

### D8: Dependabot opens version updates for three ecosystems

`.github/dependabot.yml` has three `updates` entries, each with a weekly schedule:

1. `npm` in `/`.
2. `npm` in `/api-docs`. It ignores `version-update:semver-major` and `version-update:semver-minor`
   updates of `typescript`, because TypeDoc 0.28.20 supports TypeScript up to 6.0.x.
3. `github-actions` in `/`. Dependabot updates the commit SHA and the version comment of each
   pinned action.

Each entry has a `groups` entry that merges minor and patch updates into one pull request. This
keeps the number of pull requests low. A Dependabot pull request runs the same checks as any other.

## Risks / Trade-offs

1. [A new advisory fails the `dependencies` check of an unrelated pull request] → The weekly run
   shows it before most pull requests do. A maintainer fixes the dependency, or adds a dated
   ignore that states the reason, in a pull request that carries its own config.
2. [`cache: false` makes the three jobs download the toolchain on each run] → The lock gives a
   checksum for each download. The cost is a few seconds in each job.
3. [Each job that uses `mise-action`, including `release.yml`, installs `zizmor`, `osv-scanner` and
   `shellcheck`] → The release job does not run them. `mise` compares each binary with the sha256
   and the provenance in `mise.lock`. D5 names the alternative that removes this install.
4. [A lint fix in `src/` changes behavior] → The fix rules of D2, the unit tests and the
   conformance corpus in `npm run check`, and the review of `CODEOWNERS` for `src/*.ts`.
5. [`zizmor` online audits fail when the token has no access] → The job sets `GH_TOKEN` from
   `github.token`, which reads public repositories. A run from a fork has the same read access.
6. [The required checks of the ruleset do not exist before the first run] → The ruleset change
   comes after that run. Task 7.3 gives the order.

## Migration Plan

1. Merge the pull request. The change needs no data migration.
2. After the first `security.yml` run on a pull request, a maintainer adds `workflows` and
   `dependencies` to the required checks of the ruleset "main: require PR and CI".
3. Rollback: revert the pull request, and remove the two checks from the ruleset first. A revert
   leaves the repository settings of CodeQL and Dependabot alerts in place.
