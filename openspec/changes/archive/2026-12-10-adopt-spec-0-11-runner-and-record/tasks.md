# Tasks

Run each command in the repository root. Capture a slow command with `> tmp/<name>.log 2>&1; echo "EXIT: $?"`. Each
commit message names the issues #78 and #83, and says which checks passed.

## 1. Runner and adapter (#78)

- [x] 1.1 Change `Case` in `test/support/runner.ts` and the adapter as
      [D1](design.md#d1-the-runner-compares-pairs-and-the-adapter-reports-pairs) states. `expected-constraints` is
      `{ id, location }[]`, `expected-locations` is `string[]`, `constraintIds` becomes `constraintFailures` (it reads
      parse errors and builder errors), and `failureLocations` is new. Compare the pairs for the builder error cases
      too. Add the new `Case` fields of
      [D3](design.md#d3-the-runner-skips-by-yaml-and-the-five-new-operations-are-pending) item 3. Done when
      `npm run typecheck` passes.
- [x] 1.2 Apply D2 and D3: `inCategory` returns false for a category without a class, `unofferedReason` skips a case
      with `yaml: false`, and `PENDING_OPERATIONS` holds the five new operations. In `test/conformance.test.ts`, pass
      `skip` with the owner as the reason to each pending case, and call `t.diagnostic` with the owner in each other
      listed case. Update the comment of the set. Done when `npm run typecheck` passes, and a run of
      `npx tsx --test test/conformance.test.ts` prints a diagnostic line under a listed case after task 2.1.
- [x] 1.3 Update `test/runner.test.ts` and `test/validators.test.ts` as
      [D4](design.md#d4-adapter-changes-stay-in-the-harness) states. Done when
      `npx tsx --test test/runner.test.ts test/validators.test.ts` passes. Each new runner test also fails when a
      scratch copy of the runner compares ids only.
- [x] 1.4 Run `npx tsx --test test/conformance.test.ts` with `expected-failures.json` set to `{}`. Done when each
      failing case matches a rule of [D5](design.md#d5-each-failing-case-has-an-owner). Report a failing case that no
      rule covers before the change goes on.

## 2. Expected failures and corpus result (#78, #83)

- [x] 2.1 Write `test/conformance/expected-failures.json` with one entry for each case of task 1.4 and each pending case
      that the `yaml` rule does not skip. Keep the order of `cases.json`, and use the owner `#<issue>` of D5 as the
      value. Done when `npx tsx --test test/conformance.test.ts test/parse.test.ts test/document.test.ts` passes, and
      the commit message states the number of entries for each issue.
- [x] 2.2 Add the results file of [D11](design.md#d11-the-conformance-run-writes-the-corpus-result) to
      `test/conformance.test.ts`. Done when
      `OSCAL_CORPUS_RESULTS=tmp/corpus-results.json npx tsx --test test/conformance.test.ts` writes a file with an empty
      `failed` and an `expected` that equals the ids of the list.
- [x] 2.3 Update the bullet of `DEVELOPING.md` on the conformance runner that names the passing cases. Name the five
      pending operations, the skip by `yaml`, and the results file. Done when the bullet holds all three.

## 3. Archive, install and config (#83)

- [x] 3.1 Run `git config --get core.hooksPath` and note the output. Download the release asset with `SPEC_ARTIFACT_URL`
      of `scripts/spec-artifact.ts` to `vendor/oscal-bindings-specs-0.11.0+oscal.1.2.3.tar.gz`. Done when
      `shasum -a 256` of the file equals `SPEC_ARTIFACT_SHA256`.
- [x] 3.2 Extract `templates/binding/bin/install.sh` from the vendored archive and run it as
      [D6](design.md#d6-the-vendored-archive-and-the-install-script) states. Unset `core.hooksPath` if the script set
      it. Done when `openspec/traceability.json` has `"format": 2` and the old `operations`, `.githooks/pre-commit` is
      executable, and `git config --get core.hooksPath` prints what it printed in task 3.1.
- [x] 3.3 Restore the two items of [D7](design.md#d7-the-installed-config-keeps-the-line-width-of-the-binding) in
      `openspec/config.yaml`. Done when `openspec validate --all --strict` passes.
- [x] 3.4 Write the section "Binding notes" of `AGENTS.md` as
      [D8](design.md#d8-the-agent-guide-points-to-the-repository-documents) states. Done when the section names
      `npm run check`, `DEVELOPING.md` and `git config core.hooksPath .githooks`, and `grep -n "spec-pin" AGENTS.md`
      prints nothing.

## 4. Record, identifiers and sticker (#83)

- [x] 4.1 Follow the retired identifiers as [D10](design.md#d10-the-record-follows-the-retired-identifiers) states. Done
      when the search of D10 finds no citation of a retired identifier, `openspec/traceability.json` has no duplicate in
      an entry, and
      `npx tsx --test test/manifest.test.ts test/validate-element.test.ts test/validators.test.ts test/document.test.ts`
      passes.
- [x] 4.2 Give each of the 181 requirements a status with the rule of
      [D9](design.md#d9-the-statuses-follow-the-expected-failures-and-the-follow-up-issues), and remove each
      `not-implemented` requirement from `operations`. Done when `requirements` of the record has 181 keys, and no entry
      of `operations` cites a `not-implemented` requirement.
- [x] 4.3 Remove `spec-pin.json` and `test/spec-pin.test.ts`. Replace the first badge of the README with the sticker
      ([D13](design.md#d13-documents-and-ownership-files-follow-the-pin) item 1). Replace `/spec-pin.json` in
      `.github/CODEOWNERS` (D13 item 3). Done when `git ls-files spec-pin.json` prints nothing, and the first `<a>` of
      the README badge row has the URL of the sticker.
- [x] 4.4 Run the binding checker with the results file of task 2.2:
      `node <extracted archive>/templates/binding/bin/check-binding.mjs --contract-store <extracted archive> --write
      --results tmp/corpus-results.json`.
      Done when the same command without `--write` exits 0, the record has `corpus`, and `badge` reads
      `0.11.0+oscal.1.2.3 | <I>% implemented | <P>% pass (<N> expected failures)`.
- [x] 4.5 Add `test/binding-record.test.ts` with the five tests of
      [D12](design.md#d12-tests-replace-testspec-pintestts). Change the sample records of `test/traceability.test.ts` to
      format 2. Done when `npx tsx --test test/binding-record.test.ts test/traceability.test.ts` passes, and the checker
      test fails when one byte of `vendor/*.tar.gz` changes in a scratch copy.
- [x] 4.6 Update `DEVELOPING.md` as D13 item 2 states. Done when
      `grep -rn "spec-pin" DEVELOPING.md README.md AGENTS.md scripts test .github --exclude=binding-record.test.ts`
      prints no live reference.

## 5. Integration checks

- [x] 5.1 Run `npm run check > tmp/check.log 2>&1; echo "EXIT: $?"`. Done when exit 0.
- [x] 5.2 Run `npx tsx --test test/*.test.ts` and read the pass count. Done when no test fails, and no listed case
      passes.
- [x] 5.3 Commit with `git -c core.hooksPath=.githooks commit`. Done when the hook ran and passed. The commit message
      lists the requirements with the status `not-implemented`, the number of entries for each issue, and the
      identifiers that task 4.1 changed.

## Workflow follow-up

1. Archive this change on the branch of #77, in the same pull request. The pull request refers to #77, #78 and #83.
2. Report these facts to the user:
   1. The archive of 708 KB is in `vendor/`.
   2. The hook stays off until `git config core.hooksPath .githooks`.
   3. The entries of `expected-failures.json` block a release until the issues #79 to #86 remove them.
   4. Each of those issues refreshes `corpus` and `badge` with the results file and the checker.

