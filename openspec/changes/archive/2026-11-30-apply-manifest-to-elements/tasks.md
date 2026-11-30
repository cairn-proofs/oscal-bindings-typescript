## 1. The single-or-many mark

- [x] 1.1 In `scripts/generate.ts`, add the optional field `singleOrMany` to the `ElementType` interface that the
      generator writes, and write `singleOrMany: true` on the row of each type of kind `single-or-many` (design D3).
      Run `npm run generate`. Add a test to `test/generate.test.ts` that the row of `mapping-collection-mappings` has
      `singleOrMany: true` and that the row of `mapping` has no `singleOrMany`. Verify:
      `npx tsx --test test/generate.test.ts` and `npm run generate:check` pass.

## 2. The element evaluation

- [x] 2.1 In `src/constraints.ts`, add `elementConstraintFailures(elementType, value)` with the cached manifest of each
      type (design D1), the wrapper array and the location without `/0` (design D2), and the split of a single-or-many
      list with `evaluateElement` (design D3). Add `constraintEntries(failures)` and use it in `parseInput` (design D4).
      Add the tests of design D8 item 4 to `test/constraints.test.ts`. Verify: `npm run typecheck` passes,
      `npx tsx --test test/constraints.test.ts test/parse.test.ts` passes, and the test of design D8 item 4.2 fails
      when `evaluateElement` ignores `singleOrMany`.
- [x] 2.2 In `src/validate-element.ts`, call `elementConstraintFailures` when the fail-fast schema check passes, and
      return an invalid result with the entries of `constraintEntries` when it gives a failure (design D4). Change the
      documentation comments of `ElementValidationResult.failures` and `validateElement` (design D9 item 5). Add the
      tests of design D8 item 2 to `test/validate-element.test.ts`. Verify:
      `npx tsx --test test/validate-element.test.ts` passes.

## 3. The builders

- [x] 3.1 Change the documentation comments of `src/backmatter.ts` to name the schema and the manifest (design D5).
      Change the digests of `test/backmatter.test.ts` and add the tests BMB-005.01 and BMB-005.02 (design D8 items 1
      and 3). Verify: `npx tsx --test test/backmatter.test.ts` passes, and the README example of the builders runs
      with no error.

## 4. The conformance runner

- [x] 4.1 Change `Adapter.validateElement` in `test/support/adapter.ts` to return `valid` and `constraintIds`. Add the
      `expected-constraints` step to the `validate-element` rule of `runCase` in `test/support/runner.ts`, and change
      the comment of `checkConstraints` that defers the rule to this change (design D6). Verify: `npm run typecheck`
      passes.
- [x] 4.2 Change the fake adapters and add the self-tests of design D7 to `test/runner.test.ts`. Verify:
      `npx tsx --test test/runner.test.ts` passes, and each changed answer of design D7 item 2 makes its case fail.

## 5. The expected failures

- [x] 5.1 Remove the three entries of #68 from `test/conformance/expected-failures.json`. Change the test of
      `test/validators.test.ts` to skip each case with `expected-constraints` (design D8 item 5). Verify: the file holds
      an empty object, and `npx tsx --test test/conformance.test.ts test/validators.test.ts` passes. The case
      `build-hash/algorithm-string` passes.

## 6. Documentation and traceability

- [x] 6.1 Add the requirements of design D9 item 1 to `openspec/traceability.json`. Verify:
      `npx tsx --test test/traceability.test.ts` passes.
- [x] 6.2 Update `README.md`, `docs/limits.md` and `docs/security.md` (design D9 items 2 to 4). Verify: `README.md`
      states that `validateElement` and the builders reject an element that breaks an OSCAL constraint.
      `docs/limits.md` states that an `ElementValidationResult` and a `BuilderError` have no limit on their entries.
      `docs/security.md` states that the builders check the manifest. `npx tsx --test test/security-notes.test.ts`
      passes.

## 7. Gate

- [x] 7.1 Run `npm run check`. Verify: each step passes.

## Workflow follow-up

1. Archive this change on the feature branch, then merge the pull request. The pull request closes #68.
