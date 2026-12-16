# Tasks

Run each command in the repository root. Each commit message names the issue #102.

## 1. The version rule (#102)

- [x] 1.1 Write `src/oscal-version.ts` with `majorOf`, `declaredVersionOf` and `versionFault` as
      [D1](design.md#d1-a-new-module-srcoscal-versionts-holds-the-version-rule) states. Do not export the module from
      `src/v1/index.ts`. Done when `npm run typecheck` passes.
- [x] 1.2 Write `test/oscal-version.test.ts` as [Testability 1](design.md#testability) states. Done when
      `npx tsx --test test/oscal-version.test.ts` passes.

## 2. The member `version` (#102)

- [x] 2.1 In `src/errors.ts`, add the member `version` and the constructor parameters of
      [D2](design.md#d2-the-shape-of-the-member-version), with TSDoc that names ERR-010 and PRS-027. Add the test of
      [Testability 4](design.md#testability) to `test/errors.test.ts`. Done when `npm run typecheck` and
      `npx tsx --test test/errors.test.ts` pass.

## 3. The pipeline (#102)

- [x] 3.1 In `src/validators.ts`, give `rootKeyOf` the optional parameter `version` and pass it to
      `DocumentTypeMismatchError` ([D3](design.md#d3-the-version-property-is-computed-in-read-after-the-scan)). Done
      when `npm run typecheck` passes.
- [x] 3.2 In `src/parse.ts`, add the flag `json` to `read` and `parseInput`, compute `declared` and `version` as D3
      states, and run the schema and constraint stages as
      [D5](design.md#d5-the-version-entry-is-the-first-entry-of-the-schema-failure) states. Pass `false` from
      `parseYaml` and from the YAML branch of `parseTarget`. Make `isValid` return false for a version fault. Update the
      stage list in the file header and the TSDoc of `parse`, `parseYaml`, `isValid` and the typed parsers. Done when
      `npm run typecheck` passes.
- [x] 3.3 Add the tests of [Testability 2](design.md#testability) to `test/parse.test.ts`, with the typed mismatch of
      [D4](design.md#d4-the-mismatch-comes-first-and-carries-the-property). Done when
      `npx tsx --test test/parse.test.ts` passes.
- [x] 3.4 Add the tests of [Testability 3](design.md#testability) to `test/yaml.test.ts`. Done when
      `npx tsx --test test/yaml.test.ts` passes.

## 4. Corpus, record and docs (#102)

- [x] 4.1 Replace the stub `versionProperty` in `test/support/adapter.ts` as
      [D6](design.md#d6-the-test-adapter) states. Remove the five `parse/oscal-version-*` entries from
      `test/conformance/expected-failures.json`. Done when `npx tsx --test test/conformance.test.ts` passes and the file
      lists only the seven entries of #104.
- [x] 4.2 Update `docs/limits.md`, `docs/security.md` and `test/security-notes.test.ts` as
      [D7](design.md#d7-the-record-and-the-docs) items 3 and 4 state. Done when
      `npx tsx --test test/security-notes.test.ts` passes with the value `1.0.0-forged` and the assertion for `2.0.0`.
- [x] 4.3 Update `openspec/traceability.json` as D7 items 1 and 2 state. Write the corpus result with
      `OSCAL_CORPUS_RESULTS=tmp/corpus-results.json npx tsx --test test/conformance.test.ts`. Run the binding checker
      of the pinned archive with `--results tmp/corpus-results.json` and `--write`, as `DEVELOPING.md` step 7 states.
      Done when the checker reports no failure, `npx tsx --test test/traceability.test.ts` passes, and the `badge`
      shows 7 expected failures.
- [x] 4.4 Check that `git status --short` lists only the files of the [proposal](proposal.md#impact), the new files of
      tasks 1.1 and 1.2, and this change directory. Done when no other file is in the list.

## 5. Check the result (#102)

- [x] 5.1 Run `npm run check`. Done when it exits 0.
- [x] 5.2 Run `git add openspec/traceability.json`, then `OSCAL_SPECS_ARCHIVE=.cache/spec-artifact/archive.tar.gz
      .githooks/pre-commit`. Done when it exits 0.
- [x] 5.3 Run `openspec validate implement-version-rule --strict`. Done when it passes, and its only other output is
      the info line for `skip_specs`.

## Workflow follow-up

- Archive this change on the feature branch before the pull request merges.
- The pull request refers to #102 and #101.
