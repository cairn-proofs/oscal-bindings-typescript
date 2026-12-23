# Tasks

## 1. Linter

- [x] 1.1 Add `@biomejs/biome` 2.6.12 as an exact-pinned development dependency with
  `npm install --save-dev --save-exact @biomejs/biome@2.6.12`. Create `biome.json` and the script
  `"lint": "biome lint --error-on-warnings"` per
  [design D2](design.md#d2-biomejson-sets-the-files-and-two-style-rules-and-nothing-else). Verify
  that `npm run lint` runs and reports findings only in `src/`, `scripts/` and `test/`. Verify that
  `package-lock.json` records the integrity hash of the package.
- [x] 1.2 Fix the findings in `src/` per the fix rules of D2. Verify that `npm run lint` reports no
  finding in `src/`, and that `npm test` passes, including the conformance corpus.
- [x] 1.3 Fix the findings in `scripts/` and `test/`. Verify that `npm run lint` exits with code 0.
  Verify that `npm test` passes.
- [x] 1.4 Put `npm run lint` after `npm run typecheck` in the `check` script, per
  [design D3](design.md#d3-npm-run-check-runs-npm-run-lint). Verify that `npm run check` passes. Verify
  that it fails when a file in `src/` has an unused import.

## 2. Toolchain

- [x] 2.1 Add `aqua:zizmorcore/zizmor` 1.33.1, `aqua:google/osv-scanner` 2.8.0 and
  `aqua:koalaman/shellcheck` 0.12.0 to `mise.toml`. Run `mise lock` so `mise.lock` records the
  `linux-x64` and `macos-arm64` checksums. Verify that `git diff mise.lock` shows no change to
  `lockfile_version`, and that `mise install --locked` then `zizmor --version`,
  `osv-scanner --version` and `shellcheck --version` print the pinned versions. If the release
  age rule of mise hides a pinned version, use the newest version that mise accepts and state it in
  design D5.

## 3. Workflow fixes

- [x] 3.1 In `.github/workflows/build.yml`, set `cache: false` on the three `jdx/mise-action` steps
  and change `cp -r` to `cp -R`. Add the `# zizmor: ignore[cache-poisoning]` comment with its
  reason to the `actions/cache` step of the `consumer` job, per
  [design D6](design.md#d6-the-workflow-files-get-the-fixes-that-the-probe-found). Verify that
  `actionlint` passes. Verify that `zizmor --min-severity medium .github/workflows`, run with
  `GH_TOKEN` set from `gh auth token`, reports no finding. Fix or accept, with a stated reason, each
  finding that the online audits add.

## 4. Scans

- [x] 4.1 Create `api-docs/osv-scanner.toml` per
  [design D7](design.md#d7-osv-scanner-ignores-the-typedoc-advisories-in-api-docs-only-until-a-date).
  Verify that
  `osv-scanner scan source -L package-lock.json -L api-docs/package-lock.json` exits with code 0.
  Verify that it exits with code 1 and names both advisories when the file is absent.
- [x] 4.2 Create `.github/workflows/security.yml` per
  [design D4](design.md#d4-securityyml-is-a-separate-workflow-with-two-jobs). Verify that `actionlint`
  and `zizmor --min-severity medium` report no finding on it. Verify that a commit pins each action.
  Verify that the workflow has no `push` trigger.

## 5. Dependabot

- [x] 5.1 Create `.github/dependabot.yml` per
  [design D8](design.md#d8-dependabot-opens-version-updates-for-three-ecosystems). Verify that the
  file parses as YAML and that its three `directory` and `package-ecosystem` pairs match the design.
  Task 7.1 verifies that GitHub accepts the file.

## 6. Documentation and ownership

- [x] 6.1 Add `/biome.json` to the first group of `.github/CODEOWNERS`. Verify that
  `gh api repos/cairn-proofs/oscal-bindings-typescript/codeowners/errors` reports no error for the
  file.
- [x] 6.2 In `DEVELOPING.md`, add a section that states the commands of `npm run lint`,
  `actionlint`, `zizmor` and `osv-scanner`, what `security.yml` runs and when, and how to add a
  dated ignore to `api-docs/osv-scanner.toml`. Replace the sentence "Run `actionlint` after a change
  to a file in `.github/workflows/`" with the new commands. Verify that each command runs as
  written from the repository root.

## 7. Pull request and settings

- [x] 7.1 Open the pull request. Verify that the `build` job, the three `consumer` legs, and the
  `workflows` and `dependencies` jobs of `security.yml` pass. Verify that `.github/dependabot.yml`
  is valid against the SchemaStore schema `dependabot-2.0.json`. Dependabot reads its file from the
  default branch only. The Dependabot page of the repository (Insights, Dependency graph,
  Dependabot) therefore shows the three update entries only after the merge.
- [x] 7.2 Open two draft pull requests from the branch of 7.1, with `main` as the base so that the
  workflows run. The first adds a step to the `workflows` job that puts the pull request title in a
  `run` script. The second deletes `api-docs/osv-scanner.toml`. Verify that
  the first turns only `workflows` red, that the second turns only `dependencies` red, and that
  `build` stays green in both. Close both drafts without a merge.
- [x] 7.3 After 7.1 and 7.2, a maintainer makes `workflows` and `dependencies` required in the
  ruleset "main: require PR and CI". Verify with
  `gh api repos/cairn-proofs/oscal-bindings-typescript/rulesets` that the ruleset requires both
  `workflows` and `dependencies`. Verify that the pull request of 7.1 shows both as required.
