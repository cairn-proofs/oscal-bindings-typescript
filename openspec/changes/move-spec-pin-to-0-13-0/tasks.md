# Tasks

Run each command in the repository root. Capture a slow command with `> tmp/<name>.log 2>&1; echo "EXIT: $?"`. The
scratch directory of task 1.1 holds the extracted 0.13.0 archive for the later tasks.

## 1. Verify the archive

- [x] 1.1 In a scratch directory, download `oscal-bindings-specs-0.13.0+oscal.1.2.3.tar.gz` and `SHA256SUMS` from
      release `v0.13.0+oscal.1.2.3` of `cairn-proofs/oscal-bindings-specs`. Run the checks of
      [D1](design.md#d1-the-archive-check-comes-before-the-pin-move). Extract the archive in the scratch directory.
      Done when each check passes and `shasum -a 256` of the archive prints
      `753f001dc6403294e017cae1d73bf0544cb7346fcd64e32a94968e688b89dfde`, the value in #101. Stop the change when a
      check fails.

## 2. Move the pin

- [x] 2.1 Set `SPEC_ARTIFACT_VERSION` and `SPEC_ARTIFACT_SHA256` in `scripts/spec-artifact.ts`, and `pin.sha256` in
      `openspec/traceability.json`, as [D2](design.md#d2-the-version-and-the-sha256-move-together) states. Run
      `npm run artifact`. Done when `shasum -a 256 .cache/spec-artifact/archive.tar.gz` prints the value of task 1.1.
- [x] 2.2 Run the install script as [D3](design.md#d3-one-install-run-with---openspec) states. Done when each result
      check of D3 holds, the checker reports only the 8 failures that D3 lists, and `git config --get core.hooksPath` prints the value that you noted before the run.
- [x] 2.3 Edit `openspec/config.yaml` as
      [D4](design.md#d4-openspecconfigyaml-names-the-store-and-describes-the-store-flow) states. Done when
      `git diff openspec/config.yaml` shows only the lines of D4 items 1 to 3, and `openspec list --json` exits 0.
- [x] 2.4 Give the statuses of [D5](design.md#d5-the-statuses-of-the-record). Done when
      `npx tsx --test test/traceability.test.ts` passes, and the checker of the scratch directory, run with
      `--contract-store <scratch archive root> --record openspec/traceability.json`, reports no failure of a status
      rule.

## 3. Regenerate the constraint manifest

- [x] 3.1 Run `npm run generate` as [D6](design.md#d6-the-generated-files-come-from-npm-run-generate) states. Done
      when `npm run generate:check` passes, and `git diff --stat src/generated/` shows only `oscal.ts`,
      `element-types.ts` and `constraints.json`, with the changes of D6.

## 4. List the expected failures

- [x] 4.1 Run the corpus and fill `test/conformance/expected-failures.json` as
      [D8](design.md#d8-the-list-of-expected-failures) states. Open a new issue for each failed case that matches no
      owner rule. Done when `OSCAL_CORPUS_RESULTS=tmp/corpus-results.json npx tsx --test test/conformance.test.ts`
      passes, `failed` in `tmp/corpus-results.json` is empty, and each value of the list is `#102`, `#103`, `#104` or
      the number of an issue that this task opened.
- [x] 4.2 Check CNS-017 against the corpus (#101 item 5). Done when no case that cites a CNS-017 scenario is in the
      list of task 4.1, so the status `implemented` of CNS-017 holds with Context item 9 of the design. When such a
      case is in the list, stop and report it.
- [x] 4.3 Run the test files of [D7](design.md#d7-the-tests-of-the-three-constraints) and update each test that
      expects the old result, as D7 states. Done when
      `npx tsx --test test/constraints.test.ts test/validate-element.test.ts test/remote-constraints.test.ts test/parse.test.ts test/reference.test.ts test/generate.test.ts`
      passes.

## 5. Update the documentation and the record

- [x] 5.1 Update `DEVELOPING.md` as
      [D9](design.md#d9-developingmd-states-the-new-pin-the-store-flow-the-expected-failures-and-the-provenance-check)
      states. Done when these hold:
      1. `grep -n "clone\|checkout\|0\.12\.0\|is empty" DEVELOPING.md` finds no line about the store clone, the old
         pin or an empty list of expected failures.
      2. Each command of the pin-move steps names a file or a script that exists.
      3. The section "Release" names the repository, the tagged commit and the `gh attestation verify --format json --jq`
         command of D9 item 5. Run on the tarball of the latest release, it prints both values.
- [x] 5.2 Refresh `corpus` and `badge` as [D10](design.md#d10-corpus-and-badge-come-from-the-checker) states. Done
      when the checker without `--write` and without `--results` exits 0, `badge` starts with
      `0.13.0+oscal.1.2.3 | 96% implemented`, `corpus.cases` is 572, and `git diff openspec/traceability.json` shows only `pin`, the statuses
      of D5, `corpus` and `badge`.

## 6. Check the result

- [x] 6.1 Run `npx tsx --test test/binding-record.test.ts test/traceability.test.ts test/spec-artifact.test.ts`. Done
      when it passes.
- [x] 6.2 Run `git add openspec/traceability.json`, then `OSCAL_SPECS_ARCHIVE= .githooks/pre-commit`. Done when it
      exits 1, and its message names `OSCAL_SPECS_ARCHIVE` and a URL equal to `pin.archive` of the working tree. Then run
      the hook with `OSCAL_SPECS_ARCHIVE=.cache/spec-artifact/archive.tar.gz`. Done when it exits 0.
- [x] 6.3 Run `openspec validate move-spec-pin-to-0-13-0 --strict`. Done when it passes, and its only other output is
      the info line for `skip_specs`.

## Workflow follow-up

- Archive this change on the feature branch before the pull request merges.
- The pull request refers to #101. It states that each contributor runs `npm run artifact` once after the merge, and
  that a contributor who plans runs `install.sh --openspec` once.
- Bump the package version with `npm version minor --no-git-tag-version` in the pull request that makes the release
  (#101 item 8). That pull request comes after #102, #103 and #104, because `build.yml` refuses a release tag while
  `test/conformance/expected-failures.json` has an entry.
