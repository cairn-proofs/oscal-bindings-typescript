# Tasks

Run each command in the repository root. Each commit message names the issue #104.

## 1. The oscal-version of the result (PRR-027, #104)

- [x] 1.1 In `src/profile-assembly.ts`, replace `VERSION`, `versionOf` and `resolvedVersion` as
      [D1](design.md#d1-the-comparable-versions-of-prr-027) states, and remove the two major checks of
      `resolvedVersion`. Replace the test "a malformed version and a different major give a ResolutionError" in
      `test/profile-assembly.test.ts` with the PRR-027 test of [Testability](design.md#testability) item 1. Done when
      `npm run typecheck` and `npx tsx --test test/profile-assembly.test.ts` pass.

## 2. The major check (PRR-041, #104)

- [x] 2.1 In `src/oscal-version.ts`, add `otherMajor` and `otherMajorMessage`, and make `versionFault` use them, as
      [D2](design.md#d2-the-major-check-of-prr-041-runs-before-the-parse-error-and-before-the-imports) states. Add the
      tests of Testability item 5 to `test/oscal-version.test.ts`. Done when `npx tsx --test test/oscal-version.test.ts`
      and `npx tsx --test test/parse.test.ts` pass.
- [x] 2.2 In `src/reference.ts`, add the check to `parseTargetSchemaOnly` after `checkJsonText` and before `rootKeyOf`,
      and update its header comment (D8 item 3). In `src/profile-resolution.ts`, add the check of the profile argument
      before `resolveBody`, and update the header and the TSDoc of `resolveProfile` (D8 items 1 and 2). Add the tests of
      Testability item 4 (including the limit, YAML and surrogate tests) to `test/profile-resolution.test.ts`. Done when `npm run typecheck`,
      `npx tsx --test test/profile-resolution.test.ts` and `npx tsx --test test/reference.test.ts` pass.

## 3. Merge (PRR-032, PRR-033, #104)

- [x] 3.1 In `src/profile-merge.ts`, replace `sourceFor` with `sourcesFor` and copy each source as
      [D3](design.md#d3-a-custom-group-copies-each-included-group-with-its-id-prr-032) states. Sort the children in
      `build` of `insertInto` as [D4](design.md#d4-the-order-of-the-nested-selected-controls-prr-033) states. Add the
      tests of Testability item 2 to `test/profile-merge.test.ts`. Done when `npx tsx --test test/profile-merge.test.ts`
      passes.

## 4. Modify (PRR-052, #104)

- [x] 4.1 In `src/profile-modify.ts`, change `addBeside` and `addInside` as
      [D6](design.md#d6-the-title-of-an-add-with-a-by-id-prr-052) states. Update the before-and-after test and add the
      param test of Testability item 3 in `test/profile-modify.test.ts`. Done when
      `npx tsx --test test/profile-modify.test.ts` passes.

## 5. Pruning (PRR-046, #104)

- [x] 5.1 In `prune` of `src/profile-assembly.ts`, make each group a root as
      [D5](design.md#d5-each-group-of-the-result-is-a-root-of-pruning-prr-046) states. Add the PRR-046.04 and PRR-046.05
      test of Testability item 1 to `test/profile-assembly.test.ts`. Done when
      `npx tsx --test test/profile-assembly.test.ts` passes.

- [x] 5.2 Add the two tests of [Testability](design.md#testability) item 5 (D9) to `test/profile-model.test.ts`. Done when
      `npx tsx --test test/profile-model.test.ts` passes.

## 6. Corpus and record (#104)

- [x] 6.1 Set `test/conformance/expected-failures.json` to `{}`
      ([D7](design.md#d7-the-record-the-list-and-the-model-order-check) item 3). Done when
      `OSCAL_CORPUS_RESULTS=tmp/corpus-results.json npx tsx --test test/conformance.test.ts` passes, and `failed` and
      `expected` in `tmp/corpus-results.json` are empty.
- [x] 6.2 Update `openspec/traceability.json` as D7 items 1 and 2 state. Run the binding checker of the pinned store
      (`templates/binding/bin/check-binding.mjs` in the root that `openspec store list --json` gives for
      `oscal-bindings-specs-0-13-0-oscal-1-2-3`) with `--contract-store <that root>`,
      `--record openspec/traceability.json`, `--results tmp/corpus-results.json` and `--write`, as step 7 of the pin
      move in `DEVELOPING.md` states. Done when the checker reports no failure,
      `npx tsx --test test/traceability.test.ts` passes, and the `badge` shows no expected failure.
- [x] 6.3 Check that `git status --short` lists only the files of the [proposal](proposal.md#impact) and this change
      directory. Done when no other file is in the list.

## 7. Check the result (#104)

- [x] 7.0 Run `npm run check`. Done when it exits 0.
- [x] 7.1 Run `git add openspec/traceability.json`, then `OSCAL_SPECS_ARCHIVE=.cache/spec-artifact/archive.tar.gz
      .githooks/pre-commit`. Done when it exits 0.
- [x] 7.2 Run `openspec validate update-profile-resolution --strict`. Done when it passes, and its only other output is
      the info line for `skip_specs`.

## 8. Contract gap (#104)

- [x] 8.1 Open an issue in the contract-store tracker (https://github.com/cairn-proofs/oscal-bindings-specs/issues).
      It states that PRR-041 does not list YML-002, YML-003, YML-009 and a non-scalar mapping key as exceptions, and
      asks that the contract either lists them or states that the rule needs a parsed value. It also states that the
      corpus has no case for PRR-053. Done when the issue exists, and the pull request text links it.

## Workflow follow-up

- Archive this change on the feature branch before the pull request merges.
- The pull request refers to #104 and #101, and states the model-order result of D7 item 5.
