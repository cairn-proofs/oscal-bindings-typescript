# Tasks

Run each command in the repository root. Capture a slow command with `> tmp/<name>.log 2>&1; echo "EXIT: $?"`. Each
commit message names the issue #79 and says which checks passed.

## 1. Baseline (#79)

- [x] 1.1 Run `npm run bench -- --json tmp/base.json` on the unchanged tree, for the cost gate of
      [D6](design.md#d6-the-cost-gate). Run `npx tsx --test test/conformance.test.ts`. Check that
      `test/conformance/expected-failures.json` lists these four cases and that they fail as expected:
      `parse/duplicate-key`, `parse/duplicate-key-escaped`, `parse/lone-high-surrogate` and
      `parse/lone-low-surrogate`. Done when `tmp/base.json` exists and the conformance test passes.

## 2. The scan (#79)

- [x] 2.1 Write `src/json-text.ts` with `checkJsonText(text: string): void` as [D3](design.md#d3-the-scan) and
      [D4](design.md#d4-the-error) state. Use a loop with its own stack, with no recursion. Do not export the module
      from `src/v1/index.ts`. Done when `npm run typecheck` passes.
- [x] 2.2 Write `test/json-text.test.ts` as [Testability 1](design.md#testability) states. Cover each edge case of the
      [design](design.md#edge-cases). Cover the two messages of D4 with their offsets and the depth limit error of the
      scan for a dropped deep member. Cover the acceptance of each valid corpus document and the fixed-seed differential
      test. Done when `npx tsx --test test/json-text.test.ts` passes. The tests must fail when a scratch copy of the scan
      drops the surrogate flag. They must also fail when the copy drops the key decode or shares one key store between
      all objects.

## 3. The pipeline (#79)

- [x] 3.1 In `src/parse.ts`, make `decodeJson` return the text and the value, and add the scan to `read` between the
      depth check and `rootKeyOf` as [D2](design.md#d2-the-scan-runs-after-jsonparse-and-the-depth-check) states.
      Update the stage list in the file header and the comments of `read`, `parse` and `isValid` as
      [D8](design.md#d8-comments) states, and the comment of `ParseError` in `src/errors.ts`. Done when
      `npm run typecheck` passes and `npx tsx --test test/parse.test.ts test/yaml.test.ts` still passes.
- [x] 3.2 Add the pipeline tests of [Testability 2](design.md#testability) to `test/parse.test.ts`. Each finding gets a
      test for `parse` with text, `parse` with bytes, `parseFile`, `parseCatalog` and `isValid`. Add two tests of an
      input of 300 levels with a repeated key, which must give `limit: "nesting-depth"`. In the first, the deep member
      is the one that `JSON.parse` keeps. In the second, the deep member is the dropped one and a duplicate key comes
      before it. Add the test of an input with a
      repeated key and a schema fault, which must give no entries. Done when `npx tsx --test test/parse.test.ts`
      passes. This task drops the stage-order check: the scan throws the same nesting-depth error, so the two stage orders
      cannot be told apart.
- [x] 3.3 Add the YAML tests of [D5](design.md#d5-yaml-input-needs-no-code-change) to `test/yaml.test.ts`. A
      double-quoted `"\ud800"` gives a `ParseError` with no limit. A double-quoted `"\ud83d\ude00"` parses to U+1F600.
      A repeated key still gives the message of the YAML reader. Done when `npx tsx --test test/yaml.test.ts` passes.

## 4. Corpus and record (#79)

- [x] 4.1 Remove the four entries of #79 from `test/conformance/expected-failures.json`. Done when
      `npx tsx --test test/conformance.test.ts test/parse.test.ts` passes, and the file has 444 entries.
- [x] 4.2 Update `openspec/traceability.json` as [D7](design.md#d7-the-record) states. Write the corpus result with
      `OSCAL_CORPUS_RESULTS=tmp/corpus-results.json npx tsx --test test/conformance.test.ts`. Extract the pinned archive
      to a scratch directory. Run its `templates/binding/bin/check-binding.mjs` with `--contract-store`, `--record`,
      `--results tmp/corpus-results.json` and `--write`, as `DEVELOPING.md` states, to refresh `corpus` and `badge`.
      Done when the checker reports no failure, `npx tsx --test test/traceability.test.ts` passes, and the `badge`
      shows 444 expected failures.

## 5. Gate (#79)

- [x] 5.1 Run three back-to-back baseline/after pairs on one quiet machine. Re-capture the unchanged-tree baseline for
      each pair. Compare the rows of "Parse, valid input" with the gate of D6. Put the table in the pull request
      description. Done when the mean median rise of each row is 25 percent or less and the mean "Allocated/op" rise is
      12 percent or less. When a row rises more, stop and report the numbers.
- [x] 5.2 Run `npm run check`. Done when it passes, and `git diff --stat` lists only the files of the
      [proposal](proposal.md#impact) and this change directory. `PERFORMANCE.md` is not in the list.

## Workflow follow-up

- Archive the change in the pull request that implements it, as `openspec/config.yaml` requires. This change adds no
  requirement, so the ledger `openspec/spec-ids.yaml` does not change.
- #84 starts after this change lands, so that its resolved targets get the checks.
- The last issue of #77 refreshes `PERFORMANCE.md`.
