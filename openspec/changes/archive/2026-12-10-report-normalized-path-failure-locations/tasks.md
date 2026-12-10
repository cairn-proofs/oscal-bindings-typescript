# Tasks

Run each command in the repository root. Capture a slow command with `> tmp/<name>.log 2>&1; echo "EXIT: $?"`. Each
commit message names the issue (#80 or #81) and says which checks passed. Groups 3 and 4 follow the order of the
issues: #80 first, then #81, in this branch and with no release between them.

## 1. Baseline (#80, #81)

- [x] 1.1 Run `npm run bench -- --json tmp/base.json` on the unchanged tree, for the cost gate of
      [D7](design.md#d7-the-cost-gate). Run `npx tsx --test test/conformance.test.ts`. Check that
      `test/conformance/expected-failures.json` lists 243 cases under #80 and 30 cases under #81, 444 in total. Done
      when `tmp/base.json` exists and the conformance test passes.

## 2. The location module (#80)

- [x] 2.1 Write `src/location.ts` with `Segment`, `normalizedPath` and `compareLocations`, as
      [D1](design.md#d1-one-module-writes-and-compares-locations), [D2](design.md#d2-the-escape-rules-of-a-name) and
      [D3](design.md#d3-the-order-of-two-locations) state. Do not export it from `src/v1/index.ts`. Done when
      `npm run typecheck` passes.
- [x] 2.2 Write `test/location.test.ts` as [Testability 1](design.md#testability) states. Done when
      `npx tsx --test test/location.test.ts` passes, and the tests fail when a scratch copy of `compareLocations`
      compares names with `<`, or compares two indexes as text.

## 3. Constraint failures (#80)

- [x] 3.1 In `src/constraints.ts`, replace `pointerOf` with `pathOf`, rename `ConstraintFailure.location` to `path`,
      and write the text in `constraintEntries`, as [D6](design.md#d6-constraint-failures-in-srcconstraintsts) items
      1, 2, 5, 6 and 7 state. Remove `withoutWrapper`. Update the comments of `pathOf`, `ConstraintFailure` and
      `evaluateElement`, and the comment of `FailureEntry.location` in `src/errors.ts`, as
      [D9](design.md#d9-comments-and-documents) items 1 and 2 state. Done when `npm run typecheck` passes.
- [x] 3.2 Sort the nodes with the same key of `is-unique` and `index` by location, as D6 items 3 and 4 state. Done
      when `npm run typecheck` passes. The order tests of task 3.3 verify the behavior.
- [x] 3.3 Update `test/constraints.test.ts` and the constraint tests of `test/validate-element.test.ts` to assert the
      Normalized Path and the path lists. Add the tests of [Testability 3](design.md#testability) and the tests of
      ELV-005.03 and ELV-005.04. Done when `npx tsx --test test/constraints.test.ts test/validate-element.test.ts`
      passes, and the order tests fail when a scratch copy keeps the query order or sorts by the text of the location.
- [x] 3.4 Remove the 243 entries of #80 from `test/conformance/expected-failures.json`. Done when
      `npx tsx --test test/conformance.test.ts` passes and the file has 201 entries.

## 4. Schema failures (#81)

- [x] 4.1 In `src/validators.ts`, change `toEntries`, `collect` and `collectSelected`, add `pathAlong`, and change
      `rootKeyOf`, as [D4](design.md#d4-schema-faults-in-srcvalidatorsts) states. In `src/validate-element.ts`, call
      `collectSelected(validators.full, value, [0])` (D4.5). Do not change `selectedErrors`, `ownerOf` or
      `src/yaml.ts` ([D5](design.md#d5-the-yaml-reader-keeps-its-internal-pointer)). Update the comments of D9 items
      1 and 2 for the fault rules. Done when `npm run typecheck` passes.
- [x] 4.2 Update the tests that assert a JSON Pointer in `test/validators.test.ts`, `test/parse.test.ts`,
      `test/yaml.test.ts`, `test/validate-element.test.ts` and `test/backmatter.test.ts`. Add the tests of
      [Testability 2 and 4](design.md#testability) for PRS-021, PRS-022, ELV-006, the root `$` and the
      [edge cases](design.md#edge-cases) 1 to 7. Done when `npm run test` passes, except the conformance cases of
      task 4.3 and `test/binding-record.test.ts`. That test compares `corpus.expected` of the record with
      `expected-failures.json`, and the record changes in task 5.1. Make no commit before task 5.1.
- [x] 4.3 Remove the 30 entries of #81 from `test/conformance/expected-failures.json`. Done when
      `npx tsx --test test/conformance.test.ts` passes and the file has 171 entries.
- [x] 4.4 Update `README.md`, `docs/limits.md` and `docs/security.md` as D9 items 3 to 5 state. Run the README example
      on a scratch file and compare its output with the README text. Done when the output matches and
      `npx tsx --test test/security-notes.test.ts` passes.

## 5. Record (#80, #81)

- [x] 5.1 Update `openspec/traceability.json` as [D8](design.md#d8-the-record) states. Write the corpus result with
      `OSCAL_CORPUS_RESULTS=tmp/corpus-results.json npx tsx --test test/conformance.test.ts`. Extract the pinned
      archive to a scratch directory. Run its `templates/binding/bin/check-binding.mjs` with `--contract-store`,
      `--record`, `--results tmp/corpus-results.json` and `--write`, as `DEVELOPING.md` states, to refresh `corpus`
      and `badge`. Done when the checker reports no failure, `npx tsx --test test/traceability.test.ts` passes, and
      the `badge` shows 171 expected failures.

## 6. Gate (#80, #81)

- [x] 6.1 Run three back-to-back baseline/after pairs on one quiet machine, as D7 states. Re-capture the
      unchanged-tree baseline for each pair. Put the table in the pull request description. Done when each row meets
      the limits of D7. When a row does not, stop and report the numbers.
- [x] 6.2 Run `npm run check`. Done when it passes, and `git diff --stat main` lists only the files of the
      [proposal](proposal.md#impact) and this change directory. `PERFORMANCE.md` and `package.json` are not in the
      list.

## Workflow follow-up

- Archive the change in the pull request that implements it, as `openspec/config.yaml` requires. This change adds no
  requirement, so the ledger `openspec/spec-ids.yaml` does not change.
- The pull request closes #80 and #81.
- The release notes of the next release state that `FailureEntry.location` is a Normalized Path, and that a schema
  fault of a member has the location of its object. The release pull request sets the version.
- The last issue of #77 refreshes `PERFORMANCE.md`.
