# Tasks

Run each command in the repository root. Capture a slow command with `> tmp/<name>.log 2>&1; echo "EXIT: $?"`. Each
commit message names the issue #85, says which checks passed, and lists the ids of the `resolve-profile` cases that
pass at the end of the commit, as #85 asks.

**The record refresh.** A commit that changes `test/conformance/expected-failures.json` also refreshes the record,
because `test/binding-record.test.ts` compares `corpus` of the record with the list. Run these steps:

1. Write the results with `OSCAL_CORPUS_RESULTS=tmp/corpus-results.json npx tsx --test test/conformance.test.ts`.
2. Extract the pinned archive to a scratch directory. Run its `templates/binding/bin/check-binding.mjs` with
   `--contract-store`, `--record openspec/traceability.json`, `--results tmp/corpus-results.json` and `--write`.
3. Run the same command without `--write`. It must exit 0.

**The case list.** A phase task removes from `expected-failures.json` each `#85` entry whose case passes at the end of
the task. A listed case that passes fails the run, so the conformance test shows which entries to remove.

## 1. Shared code (#85)

- [x] 1.1 Add `src/uuid.ts` with `uuidV5` as [D2](design.md#d2-the-modules) states. Move the body of `uuidFromKey`
      into it, and make `src/backmatter.ts` call `uuidV5(KEY_NAMESPACE, key)`. Write `test/uuid.test.ts` as
      [D18](design.md#d18-tests) item 1 states. Done when `npx tsx --test test/uuid.test.ts test/backmatter.test.ts`
      passes with no change to `test/backmatter.test.ts`, and `grep -n "createHash(\"sha1\")" src/backmatter.ts` shows
      nothing.
- [x] 1.2 Add `src/canonical-json.ts` with `canonicalJson` as D2 states. Add the tests of D18 item 2 to
      `test/canonical-json.test.ts`. Done when `npx tsx --test test/canonical-json.test.ts` passes, and the test fails
      when a scratch copy of `canonicalJson` keeps the trailing zeros of a fraction.
- [x] 1.3 Add `resolveImportTarget`, `ImportedTarget` and the `beforeRequest` member of `ResolutionContext` to
      `src/reference.ts`, as [D4](design.md#d4-the-internal-import-step-in-srcreferencets) states. Add the `schemaOnly` member as
      D4 states (open decision), with a test that a target which fails the manifest parses. Export
      `checkedBaseUri` and `resolveOptions` for internal use. Do not export the new names from `src/v1/index.ts`. Add
      the tests of D18 item 7 to `test/reference.test.ts`. Done when `npx tsx --test test/reference.test.ts` passes,
      and the 63 `resolve-import`, `resolve-link` and `resolve-document-link` cases still pass in
      `npx tsx --test test/conformance.test.ts`.
- [x] 1.4 Commit the group. Done when `npm run check` passes.

## 2. Import phase and harness (#85)

- [x] 2.1 Add `src/profile-model.ts` with the model-order table of
      [D10](design.md#d10-alter-and-the-model-order), `documentOrder` of
      [D9](design.md#d9-document-order-and-set-parameter), the `keep` `always` test, `globMatches` of
      [D7](design.md#d7-selection-and-the-glob), and the markup set of
      [D12](design.md#d12-back-matter-and-pruning). Give the table a comment that cites the metaschema assemblies.
      Write `test/profile-model.test.ts` as D18 item 4 states, with the `globMatches` tests of D18 item 3. Done when
      `npx tsx --test test/profile-model.test.ts` passes.
- [x] 2.2 Add `src/profile-select.ts` with `ControlIndex`, `selectControls` and `withAncestors` as D7 states. Write
      `test/profile-select.test.ts` with the `selectControls` tests of D18 item 3. Done when
      `npx tsx --test test/profile-select.test.ts` passes.
- [x] 2.3 Add `src/profile-resolution.ts` with `resolveProfile` and `resolveBody`. Implement the steps of
      [D3](design.md#d3-the-steps-of-one-call), the checks of [D15](design.md#d15-input-validation), the chain of
      [D5](design.md#d5-the-import-chain) and the import phase of [D6](design.md#d6-the-import-phase). After the
      import phase, `resolveBody` throws a plain `Error` with the message `the merge phase is not implemented`. A plain
      `Error` has no category, so no case that expects a category passes by accident. Give `resolveProfile` a TSDoc
      comment that cites PRR-001 and lists the errors of [D16](design.md#d16-error-handling). Write
      `test/profile-resolution.test.ts` with the argument tests of D18 item 6 and a test of each chain rule of D5. Done
      when `npm run typecheck` and `npx tsx --test test/profile-resolution.test.ts` pass.
- [x] 2.4 Add the harness of [D19](design.md#d19-the-harness): the adapter member in `test/support/adapter.ts`, which
      imports `resolveProfile` from `src/profile-resolution.ts`, the rule in `test/support/runner.ts`, the new
      `PENDING_OPERATIONS`, and the tests of D19 item 5 in `test/runner.test.ts`. Update the comment of
      `PENDING_OPERATIONS`. Done when `npx tsx --test test/runner.test.ts` passes, and each new mutation test fails when
      a scratch copy of the runner skips the comparison that it tests.
- [x] 2.5 Apply the case list and the record refresh. Done when `npx tsx --test test/conformance.test.ts` passes, and
      the cases `resolve-profile/catalog-input`, `resolve-profile/relative-base`, `resolve-profile/self-cycle`,
      `resolve-profile/cycle-chain`, `resolve-profile/same-profile` and `resolve-profile/cycle-rlink` pass.
- [x] 2.6 Commit the group with the case ids. Done when `npm run check` passes.

## 3. Merge phase (#85)

- [x] 3.1 Add `src/profile-merge.ts` with `merge` as [D8](design.md#d8-the-merge-phase) states: the copies, the
      included forest, the loose param pool, the three structuring modes, and `custom` with D8.1. `resolveBody` calls
      it, and then throws the plain `Error` `the modify phase is not implemented`. Write `test/profile-merge.test.ts`
      with the merge tests of D18 item 5. Include a test that two imports of one catalog give two control objects that
      are not the same object. Done when `npx tsx --test test/profile-merge.test.ts` passes.
- [x] 3.2 Apply the case list and the record refresh, and commit the group with the case ids. Done when
      `npm run check` passes.

## 4. Modify phase (#85)

- [x] 4.1 Add `src/profile-modify.ts` with `modify`: the maps and `set-parameter` of D9, and `alter` with `remove`
      and `add` of D10. `resolveBody` calls it after the merge, and then throws the plain `Error`
      `the final assembly is not implemented`. Write `test/profile-modify.test.ts` with the modify tests of D18 item 5,
      including the `title` rules of D10 items 3 and 4. Done when `npx tsx --test test/profile-modify.test.ts` passes.
- [x] 4.2 Apply the case list and the record refresh, and commit the group with the case ids. Done when
      `npm run check` passes.

## 5. Final assembly (#85)

- [x] 5.1 Add `src/profile-assembly.ts` with `assemble`: the metadata and the version check of
      [D11](design.md#d11-metadata-and-versions), the back-matter and the pruning of D12, the walk of
      [D13](design.md#d13-empty-arrays-and-model-order), and the `uuid` and the schema check of
      [D14](design.md#d14-the-uuid-and-the-schema-check). Declare `RESOLVED_CATALOG_NAMESPACE` as a literal with its
      comment. `resolveBody` calls `assemble` after the modify phase and returns its result. Remove the last
      placeholder `Error`. Write `test/profile-assembly.test.ts` with the assembly tests of D18 item 5. Add the
      PRR-026.04 and input-immutability tests of D18 item 6 to `test/profile-resolution.test.ts`. Done when
      `npx tsx --test test/profile-assembly.test.ts test/profile-resolution.test.ts` passes, and
      `grep -n "is not implemented" src/profile-*.ts` shows nothing.
- [x] 5.2 Apply the case list and the record refresh. Done when `npx tsx --test test/conformance.test.ts` passes, all
      102 `resolve-profile` cases pass, and `expected-failures.json` has no entry with the value `#85`.
- [x] 5.3 Commit the group with the case ids. Done when `npm run check` passes.

## 6. Public surface, record and documents (#85)

- [x] 6.1 Export `resolveProfile` from `src/v1/index.ts` in one value statement from `../profile-resolution.ts`.
      Make `test/support/adapter.ts` import it from `src/v1/index.ts`. Add the entry and the statuses of
      [D20](design.md#d20-the-record) to `openspec/traceability.json`, and run the record refresh. Done when
      `npx tsx --test test/traceability.test.ts test/binding-record.test.ts` passes, and `badge` shows 11 expected
      failures.
- [x] 6.2 Update `docs/security.md`, `docs/limits.md` and `DEVELOPING.md` as
      [D17](design.md#d17-documents-and-the-benchmark) items 1 to 4 state. Add `resolveProfile` to the list of names in
      the test "each operation that the notes name exists" of `test/security-notes.test.ts`. Done when
      `npx tsx --test test/security-notes.test.ts` passes, and `grep -n "resolve-profile" DEVELOPING.md` shows the
      operation in the list of operations that pass, and not in the list of pending operations.
- [x] 6.3 Run `npm run docs`. Done when TypeDoc reports no warning, and the API reference has a page for
      `resolveProfile`.
- [x] 6.4 Add the benchmark group of D17 item 5 to `scripts/benchmark.ts`. Run `npm run bench`, and add the section
      of D17 item 6 to `PERFORMANCE.md`. Done when `npm run bench` exits 0 and prints the "Resolve profile" table, and
      `PERFORMANCE.md` holds its figure.
- [x] 6.5 Commit the group. Done when `npm run check` passes.

## 7. Gate (#85)

- [x] 7.1 Run `npm run check`. Done when it passes, and `git diff --stat main` lists only the files of the
      [proposal](proposal.md#impact) and this change directory.

## Workflow follow-up

- Archive the change in the pull request that implements it, as `openspec/config.yaml` requires. This change adds no
  requirement, so the ledger `openspec/spec-ids.yaml` does not change.
- The pull request closes #85.
- Comment on #77 that profile resolution is done, and that `check-remote-constraints` (#86) is the last pending
  operation.
- The contract store issues #210 (PRR-032 source group), #211 (PRR-033 order scope), #212 (PRR-023 title of an add with
  `by-id`), #213 (PRR-029 resource replacement position) and #214 (PRR-046 pruning roots) settle the readings of
  [design.md, Risks / Trade-offs](design.md#risks--trade-offs) item 1. Implementation proceeds with the recorded readings.
- Open an issue in the contract store tracker for the conflict between PRR-003 (each import resolves as REF-010 states),
  REF-009 and PRS-015 (a manifest failure is a parse error) on one side, and the corpus README (the runner checks a
  target against the schema only) on the other. This follows [D4](design.md#d4-the-internal-import-step-in-srcreferencets).
- When a reading of [design.md, Risks / Trade-offs](design.md#risks--trade-offs) item 1 is in doubt, open an issue in
  the contract store tracker. Do not change the reading in the binding without a contract decision.
- The release notes of the next release name `resolveProfile`. The release pull request sets the version.
