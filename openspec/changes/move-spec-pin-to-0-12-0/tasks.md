# Tasks

Run each command in the repository root. Capture a slow command with `> tmp/<name>.log 2>&1; echo "EXIT: $?"`. Each
commit message names the issue #88 and says which checks passed.

## 1. Verify the archive

- [x] 1.1 In a scratch directory, download `oscal-bindings-specs-0.12.0+oscal.1.2.3.tar.gz` and `SHA256SUMS` from
      release `v0.12.0+oscal.1.2.3` of `cairn-proofs/oscal-bindings-specs`. Run checks 1 to 3 of
      [Verify a release], with `--predicate-type` for check 2 (design
      [D8](design.md#d8-the-archive-check-comes-before-the-pin-move)). Run check 4 if a store clone with tags exists.
      Done when each check passes and `shasum -a 256` of the archive prints
      `1121a8555f14edf57bf565aff01e0d8e172b6578ec15c57c9bc20d515fca4f38`, the value in #88. Stop the change when a
      check fails.

## 2. Keep the verified archive in the cache

- [x] 2.1 In `scripts/spec-artifact.ts`, add `archivePath` and the archive rules of
      [D3](design.md#d3-ensurespecartifact-publishes-the-archive-with-the-directory). Update the header comment of
      the file to say that the cache keeps the verified archive. Done when `npm run typecheck` passes.
- [x] 2.2 Update `test/spec-artifact.test.ts` as [D5](design.md#d5-the-tests-read-the-url-and-the-cached-archive)
      item 4 states. Done when `npx tsx --test test/spec-artifact.test.ts` passes, and each new test fails when a
      scratch copy of `ensureSpecArtifact` skips the archive check of D3 item 2.
- [x] 2.3 Commit the group. Done when `npm run check` passes.

## 3. Move the pin

- [ ] 3.1 Set `SPEC_ARTIFACT_VERSION` and `SPEC_ARTIFACT_SHA256` in `scripts/spec-artifact.ts`, and `pin.sha256` in
      `openspec/traceability.json`, as [D1](design.md#d1-the-version-and-the-sha256-move-together) states. Run
      `npm run artifact`. Done when `shasum -a 256 .cache/spec-artifact/archive.tar.gz` prints the value of task 1.1.
- [ ] 3.2 Note the output of `git config --get core.hooksPath`. Run the install script as
      [D4](design.md#d4-the-install-script-writes-the-record-the-hook-and-the-agent-guide) items 2 to 4 state. Done
      when `pin.archive` equals `SPEC_ARTIFACT_URL`, `.githooks/pre-commit` is executable and reads
      `OSCAL_SPECS_ARCHIVE`, `AGENTS.md` above "Binding notes" equals `templates/binding/AGENTS.md` of the archive and
      the section is unchanged, `git diff openspec/config.yaml` is empty, and `git config --get core.hooksPath` prints
      the noted output.
- [ ] 3.3 Add the status of SRF-021 as D4 item 5 states. Run `npm run generate` as
      [D7](design.md#d7-the-generated-files-come-from-npm-run-generate) states. Done when `npm run generate:check`
      passes and `git diff src/generated/` shows only the two header lines.
- [ ] 3.4 Update `test/binding-record.test.ts` and `test/traceability.test.ts` as D5 items 1 to 3 state. Done when
      `npx tsx --test test/binding-record.test.ts test/traceability.test.ts` passes, and
      `grep -n "pin.archive" test/binding-record.test.ts` shows no file read of it.
- [ ] 3.5 Delete `vendor/` and the line `/vendor/` of `.github/CODEOWNERS`. Add the `[env]` section of
      [D2](design.md#d2-the-verified-archive-stays-in-the-cache-under-a-fixed-name) to `mise.toml`. Done when
      `mise env | grep OSCAL_SPECS_ARCHIVE` prints the absolute path of `.cache/spec-artifact/archive.tar.gz`, and
      `git grep -n "vendor/" -- . ':!openspec/changes' ':!DEVELOPING.md'` finds no path of the archive. Task 3.6
      checks `DEVELOPING.md`.
- [ ] 3.6 Update `DEVELOPING.md` as [D6](design.md#d6-developingmd-states-the-new-flow) states. Done when each command
      of the pin-move steps names a file or a script that exists, and `grep -n "vendor" DEVELOPING.md` finds nothing.
- [ ] 3.7 Refresh `corpus` and `badge` as D4 item 6 states. Done when the checker without `--write` and without
      `--results` exits 0, `badge` starts with `0.12.0+oscal.1.2.3`, and `git diff openspec/traceability.json` shows
      only `pin`, `SRF-021`, `corpus` and `badge`.
- [ ] 3.8 Commit the group. Done when `npm run check` passes, and the hook passes in a shell where mise sets
      `OSCAL_SPECS_ARCHIVE`.

## 4. Check the result

- [ ] 4.1 Run `OSCAL_SPECS_ARCHIVE= .githooks/pre-commit`. Done when it exits 1, and its message names
      `OSCAL_SPECS_ARCHIVE` and the URL of `pin.archive`.
- [ ] 4.2 Run `openspec validate move-spec-pin-to-0-12-0 --strict`. Done when it passes, and its only other output is
      the info line for `skip_specs`.

## Workflow follow-up

- Archive this change on the feature branch before the pull request merges.
- The pull request refers to #88. It states that each contributor runs `npm run artifact` once after the merge.
- Check out the tag `v0.12.0+oscal.1.2.3` in the registered store clone (`git -C <clone> checkout v0.12.0+oscal.1.2.3`).
  The clone is outside this repository.

[Verify a release]: https://github.com/cairn-proofs/oscal-bindings-specs#verify-a-release
