# Tasks

Run each command in the repository root. Capture a slow command with `> tmp/<name>.log 2>&1; echo "EXIT: $?"`. Each
commit message names the issue #82 and says which checks passed.

## 1. Categories and classes (#82)

- [x] 1.1 Add `"reference-error"`, `"integrity-error"` and `"resolution-error"` to `ErrorCategory` in `src/errors.ts`.
      Add `ReferenceResolutionError`, `IntegrityError` and `ResolutionError` as
      [D1](design.md#d1-the-class-names) and [D2](design.md#d2-the-constructors-take-a-message-only) state. Each class
      extends `OscalError` and has a one-line comment that cites its requirement (ERR-014, ERR-015, ERR-016). Done when
      `npm run typecheck` passes.
- [x] 1.2 Export the three classes from `src/v1/index.ts`, in the existing `errors.ts` export statement. Done when
      `npm run typecheck` passes.
- [x] 1.3 Write `test/errors.test.ts` as [D5](design.md#d5-the-test-file-checks-classes-not-scenarios) states. Import
      the classes from `src/v1/index.ts`. Done when `npx tsx --test test/errors.test.ts` passes, and each test fails
      when a scratch copy of its class passes another category to `OscalError`.

## 2. Record and adapter (#82)

- [x] 2.1 Add the three entries of [D3](design.md#d3-the-new-classes-cite-err-009-in-the-record) to
      `openspec/traceability.json`, after the entry `AccessError`. Set the status of `ERR-001` to `implemented`, and
      keep `ERR-014` to `ERR-016` at `not-implemented`. Run the binding checker of the pinned archive with `--write`
      to refresh `badge`. Done when `npx tsx --test test/traceability.test.ts` and `npm run pack:check` pass and the
      checker reports no failure.
- [x] 2.2 Add the three entries of [D4](design.md#d4-the-adapter-maps-the-three-categories) to `categoryClasses` in
      `test/support/adapter.ts`, and rewrite the comment in `inCategory` as D4 states. Done when
      `npx tsx --test test/conformance.test.ts` passes with no change to `test/conformance/expected-failures.json`.

## 3. Gate (#82)

- [x] 3.1 Run `npm run check`. Done when it passes, and `git diff --stat` lists only the files of the
      [proposal](proposal.md#impact) and this change directory. The `corpus` member of the record does not change.

## Workflow follow-up

- Archive the change in the pull request that implements it, as `openspec/config.yaml` requires. This change adds no
  requirement, so the ledger `openspec/spec-ids.yaml` does not change.
- #84 and #85 set the statuses of ERR-014, ERR-015 and ERR-016 and add the citations to the three entries.
