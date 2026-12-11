# Tasks

Run each command in the repository root. Capture a slow command with `> tmp/<name>.log 2>&1; echo "EXIT: $?"`. Each
commit message names the issue #86 and says which checks passed.

**The record refresh.** A commit that changes `test/conformance/expected-failures.json` also refreshes the record,
because `test/binding-record.test.ts` compares `corpus` of the record with the list. Run these steps:

1. Write the results with `OSCAL_CORPUS_RESULTS=tmp/corpus-results.json npx tsx --test test/conformance.test.ts`.
2. Extract the pinned archive to a scratch directory. Run its `templates/binding/bin/check-binding.mjs` with
   `--contract-store`, `--record openspec/traceability.json`, `--results tmp/corpus-results.json` and `--write`.
3. Run the same command without `--write`. It must exit 0.

## 1. Evaluator (#86)

- [x] 1.1 Before the first edit of `src/`, run `npm run bench -- --json tmp/bench-base.json` on `main`. Done when the
      file exists.
- [x] 1.2 In `src/constraints.ts`, add the `remote` members of `Entry` and `CEntry`, and compile them in the constructor
      of `Manifest`, as [D2](design.md#d2-the-evaluator-reads-the-remote-member) items 1 and 2 state. Move `keysOf` to a
      module function. Done when `npx tsx --test test/constraints.test.ts` passes with no change to the test file.
- [x] 1.3 Add the second argument of `evaluate`, `documentLinks`, `remoteKeys` and `remoteManifest`, as D2 items 3 to 6
      state. Write the tests of [D9](design.md#d9-tests) item 1 in `test/constraints.test.ts`. Done when
      `npx tsx --test test/constraints.test.ts` passes, and the test of D9 item 1.4 fails when a scratch copy of
      `evaluate` ignores the remote map.
- [x] 1.4 Run `npm run bench -- --baseline tmp/bench-base.json`. Done when no parse row allocates more than on `main`.
- [ ] 1.5 Commit the group. Done when `npm run check` passes.

## 2. Operation and harness (#86)

- [ ] 2.1 In `src/reference.ts`, add `resolveDocumentLinkTarget` as [D4](design.md#d4-one-link-resolves-as-resolvedocumentlink-does)
      states, and make `resolveDocumentLink` call it. Do not export it from `src/v1/index.ts`. Done when
      `npx tsx --test test/reference.test.ts` passes with no change to the test file, and the 6
      `resolve-document-link` cases pass in `npx tsx --test test/conformance.test.ts`.
- [ ] 2.2 Add `src/remote-constraints.ts` with `checkRemoteConstraints`. Implement the steps of
      [D3](design.md#d3-the-steps-of-one-call), the checks of [D5](design.md#d5-validation-of-the-inputs) and the
      errors of [D6](design.md#d6-error-handling). Give the function a TSDoc comment that cites CNS-028 and lists the
      errors of D6. Write `test/remote-constraints.test.ts` with the tests of D9 item 3. Done when `npm run typecheck`
      and `npx tsx --test test/remote-constraints.test.ts` pass.
- [ ] 2.3 Export `checkRemoteConstraints` from `src/v1/index.ts` in one value statement from `../remote-constraints.ts`.
      Done when `npm run typecheck` passes.
- [ ] 2.4 Add the harness of [D8](design.md#d8-the-harness) items 1 to 4 in `test/support/adapter.ts`,
      `test/support/runner.ts` and `test/runner.test.ts`. Done when `npx tsx --test test/runner.test.ts` passes, and
      each new mutation test fails when a scratch copy of the runner skips the comparison that it tests.
- [ ] 2.5 Remove the 11 `#86` entries from `test/conformance/expected-failures.json`. Add the entry and the statuses of
      [D10](design.md#d10-the-record-and-the-documents) item 1 to `openspec/traceability.json`, and run the record
      refresh. Done when `npx tsx --test test/conformance.test.ts test/traceability.test.ts test/binding-record.test.ts`
      passes, the 11 `check-remote-constraints` cases pass, `expected-failures.json` is `{}`, and `badge` shows no
      expected failure.
- [ ] 2.6 Commit the group, and list the ids of the 11 cases in the message. Done when `npm run check` passes.

## 3. Documents (#86)

- [ ] 3.1 Update `docs/security.md`, `docs/limits.md` and `DEVELOPING.md` as D10 items 2 to 4 state. Add
      `checkRemoteConstraints` to the list of names in `test/security-notes.test.ts` (D10 item 5). Done when
      `npx tsx --test test/security-notes.test.ts` passes, and `grep -n "pending" DEVELOPING.md` does not name
      `check-remote-constraints`.
- [ ] 3.2 Run `npm run docs`. Done when TypeDoc reports no warning, and the API reference has a page for
      `checkRemoteConstraints`.
- [ ] 3.3 Commit the group. Done when `npm run check` passes.

## 4. Gate (#86)

- [ ] 4.1 Run `npm run check`. Done when it passes, and `git diff --stat main` lists only the files of the
      [proposal](proposal.md#impact) and this change directory.

## Workflow follow-up

- Archive the change in the pull request that implements it, as `openspec/config.yaml` requires. This change adds no
  requirement, so the ledger `openspec/spec-ids.yaml` does not change.
- The pull request closes #86.
- Comment on #77 that `check-remote-constraints` is done, and that no operation of the corpus is pending.
- Comment on #87 that the own evaluator now reads remote keys, and that the shipped evaluator has no input for them.
- The release notes of the next release name `checkRemoteConstraints`. The release pull request sets the version.
