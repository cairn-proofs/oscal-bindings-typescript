# Tasks

Run each command in the repository root. Capture a slow command with `> tmp/<name>.log 2>&1; echo "EXIT: $?"`. Each
commit message names the issue #84 and says which checks passed.

## 1. Internal steps (#84)

- [x] 1.1 Add `src/uri.ts` with `resolveHref` as [D5](design.md#d5-a-strict-rfc-3986-resolver-in-srcurits) states.
      Use `datatypeGrammars` of `src/datatypes.ts` for the grammar checks, and throw `ReferenceResolutionError` with
      the messages of [D11](design.md#d11-error-handling). Write `test/uri.test.ts` as D15 item 1 states. Done when
      `npx tsx --test test/uri.test.ts` passes, and the test of `http:g` fails when a scratch copy uses `new URL`.
- [x] 1.2 Add `parseNormalizedPath` to `src/location.ts` as
      [D6](design.md#d6-a-reference-names-its-node-by-a-normalized-path) states. Add the tests of D15 item 2 to
      `test/location.test.ts`. Done when `npx tsx --test test/location.test.ts` passes.
- [x] 1.3 Add `findResource` and `digestHex` to `src/backmatter.ts` as
      [D7](design.md#d7-a-fragment-reference-finds-the-first-resource-with-its-uuid) and
      [D8](design.md#d8-the-first-candidate-of-a-resource-gives-the-bytes) state. Do not export them from
      `src/v1/index.ts`. Add the tests of D15 item 3 to `test/backmatter.test.ts`. Done when
      `npx tsx --test test/backmatter.test.ts` passes.
- [x] 1.4 Give `NotFoundError` and `ReadError` the optional message of
      [D3](design.md#d3-the-resolver-reports-a-category-by-the-error-class). Add tests to `test/errors.test.ts`: the
      default messages do not change, and a given message replaces them. Done when
      `npx tsx --test test/errors.test.ts test/parse.test.ts` passes.
- [x] 1.5 Let `rootKeyOf` and `parseInput` take a list of root keys, and add `parseTarget` to `src/parse.ts`, as
      [D9](design.md#d9-the-parse-of-a-target-checks-the-allowed-types-first) states. Done when
      `npx tsx --test test/parse.test.ts test/validators.test.ts` passes with no change to an existing test.
- [x] 1.6 Add `Manifest.targetPaths` and `backMatterLinkPaths` to `src/constraints.ts` as
      [D10](design.md#d10-resolvelink-asks-the-constraint-manifest-which-links-it-accepts) states. Add a test to
      `test/constraints.test.ts`: for the corpus input `documents/resolution/catalog-with-resource.json`, the set holds
      `$['catalog']['controls'][0]['links'][0]`, and for `documents/valid/system-security-plan.json` it does not hold
      the link of the case `resolve-link/ssp-link-to-component`. Done when `npx tsx --test test/constraints.test.ts`
      passes.
- [x] 1.7 Move the wrapper check of the `OscalDoc` constructor into `wrapperRootKey` in `src/document.ts`, as D4 step
      1 states. Done when `npx tsx --test test/document.test.ts` passes with no change to the test.

## 2. Operations (#84)

- [x] 2.1 Add `src/reference.ts` with the types of [D1](design.md#d1-the-public-surface) and `resolveLink`, as
      [D4](design.md#d4-the-steps-of-a-resolution) and D10 state. Give each export a TSDoc comment that cites its
      requirements and lists the errors of D11 that it throws. Done when `npm run typecheck` passes.
- [x] 2.2 Add `resolveImport` to `src/reference.ts` with these parts:
      1. The steps of D4.
      2. The import table of D6, with a comment that cites the metaschema description of each `href`.
      3. The search and the map of D7.
      4. The candidates, the hash check and the base64 decoder of D8.
      5. The resolver calls of D3, and `parseTarget` of D9.

      Done when `npm run typecheck` passes.
- [x] 2.3 Add `resolveDocumentLink` to `src/reference.ts` with the document-link row of D6. Its comment cites the
      `doc()` call of `oscal_ssp_metaschema_RESOLVED.xml`. Done when `npm run typecheck` passes.
- [x] 2.4 Write `test/reference.test.ts` as D15 item 4 states. Import the operations from `src/v1/index.ts` after task
      2.5. Done when `npx tsx --test test/reference.test.ts` passes.
- [x] 2.5 Export the three operations and the four types from `src/v1/index.ts`, in one value statement and one type
      statement from `../reference.ts`. Done when `npm run typecheck` passes. `test/traceability.test.ts` fails until
      task 4.3.

## 3. Harness (#84)

- [x] 3.1 Add the four members of [D12](design.md#d12-the-harness-runs-the-three-operations) item 1 to `Adapter` and
      to `adapter` in `test/support/adapter.ts`. Done when `npm run typecheck` passes.
- [x] 3.2 Make `runCase`, `reportsIn` and `runWithExpectation` asynchronous, and add the table resolver and the rules
      of D12 items 3 to 5 to `test/support/runner.ts`. Remove `resolve-import`, `resolve-link` and
      `resolve-document-link` from `PENDING_OPERATIONS`, and update the comment of the set. Done when
      `npm run typecheck` passes.
- [x] 3.3 Make the test function of `test/conformance.test.ts` asynchronous, as D12 item 2 states. Remove the 58
      entries with the value `#84` from `test/conformance/expected-failures.json`. Done when
      `npx tsx --test test/conformance.test.ts` passes, the 58 cases pass, and the runner skips the five cases with `yaml` set
      to `false`.
- [x] 3.4 Update `test/runner.test.ts` as D12 item 7 states. Done when `npx tsx --test test/runner.test.ts` passes, and
      each new mutation test fails when a scratch copy of the runner skips the comparison that it tests.

## 4. Documents and record (#84)

- [x] 4.1 Update `docs/security.md` as [D14](design.md#d14-documents) items 1 to 3 state. Add the tests of D15 item 5
      to `test/security-notes.test.ts`. Done when `npx tsx --test test/security-notes.test.ts` passes, and no sentence
      of `docs/security.md` says that the binding never gives an `href` to other code.
- [x] 4.2 Update `docs/limits.md` and `DEVELOPING.md` as D14 items 4 and 5 state. Done when
      `grep -n "resolve-import" DEVELOPING.md` shows the operation in the list of operations that pass, and not in the
      list of pending operations.
- [x] 4.3 Add the entries and the statuses of [D13](design.md#d13-the-record-and-the-statuses) to
      `openspec/traceability.json`. Write the corpus result with
      `OSCAL_CORPUS_RESULTS=tmp/corpus-results.json npx tsx --test test/conformance.test.ts`. Extract the pinned
      archive to a scratch directory, and run its `templates/binding/bin/check-binding.mjs` with `--contract-store`,
      `--record`, `--results tmp/corpus-results.json` and `--write`. Done when the same command without `--write`
      exits 0, `npx tsx --test test/traceability.test.ts` passes, and `badge` shows 113 expected failures.
- [x] 4.4 Run `npm run docs`. Done when TypeDoc reports no warning, and the API reference has a page for each of the
      seven new exports.

## 5. Gate (#84)

- [x] 5.1 Run `npm run check`. Done when it passes, and `git diff --stat main` lists only the files of the
      [proposal](proposal.md#impact) and this change directory.

## Workflow follow-up

- Archive the change in the pull request that implements it, as `openspec/config.yaml` requires. This change adds no
  requirement, so the ledger `openspec/spec-ids.yaml` does not change.
- The pull request closes #84.
- Comment on #76: `resolveLink` covers item 3 for the links that the manifest ties to a resource, and
  `findResource` and `digestHex` in `src/backmatter.ts` are the shared functions for items 3 and 4.
- Comment on #85 and #86 that they can start, and name `resolveImport`, `resolveDocumentLink` and the internal steps
  that they can call.
- The release notes of the next release name the three operations, the four types, and the optional message of
  `NotFoundError` and `ReadError`. The release pull request sets the version.
