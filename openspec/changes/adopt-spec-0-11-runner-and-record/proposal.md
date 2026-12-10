# Proposal

## Why

This change implements #78 and #83. The change `move-spec-pin-to-v0-11-0` (#77) moved the pin to release
`v0.11.0+oscal.1.2.3`, and it left `npm run check` red: 483 tests fail. Two groups of those failures belong to #78 and
#83. The corpus runner reads the case shape of 0.9.0, and the traceability record has format 1 where the pinned archive
requires format 2.

The two issues belong together for two reasons. First, #78 lists each case that this binding does not pass yet, with
the issue that removes it. That list turns the gate green on the new pin. Second, #83 moves the record, the pin and the
tooling to the templates of the pinned archive. It needs the follow-up issues of #78 to decide which requirements are
`not-implemented`. The pull request of #77 cannot merge to `main` with a red gate, so the three issues land in one
pull request.

## What Changes

1. The corpus runner reads the 0.10.0 and 0.11.0 case shapes:
   1. `expected-constraints` is a list of objects with `id` and `location`. The runner compares the pairs as a
      multiset, for the cases of `parse`, `validate-element` and the builders.
   2. `expected-locations` is a new list. The runner compares it with the locations of the schema failures of a
      `parse` or `validate-element` case as a multiset.
   3. The runner reads the new fields `reference`, `base-uri`, `resolver`, `yaml`, `expected-base-uri`,
      `expected-requests`, `timestamp` and `strict`. It skips a case whose `yaml` field does not match what the
      package offers.
      The adapter gets no function for the five new operations, because the binding has no code for them. The issues
      that implement them add the functions.
   4. The five new operations `resolve-import`, `resolve-link`, `resolve-document-link`, `resolve-profile` and
      `check-remote-constraints` are pending operations. The runner reports their cases as not run, with the owner
      issue as the reason, and `test/conformance/expected-failures.json` lists them.
2. `test/conformance/expected-failures.json` lists every other case that the binding fails on the new corpus. The
   value of each entry is the issue that removes the case.
3. The binding adopts the templates of the pinned archive:
   1. The archive `oscal-bindings-specs-0.11.0+oscal.1.2.3.tar.gz` is in `vendor/`.
   2. The install script of the archive writes `openspec/config.yaml`, `openspec/spec-ids.yaml`, `AGENTS.md` and
      `.githooks/pre-commit`, and it moves `openspec/traceability.json` to format 2.
   3. The record gives one status to each of the 181 requirements of the index, and it holds the sha256 of the
      archive in `pin`. It also holds `corpus`: the number of cases, the failed cases and the expected failures of the
      last run. The binding checker writes `badge`.
   4. The change removes `spec-pin.json`. The README shows the sticker of `docs/sticker.md` and not the badge of
      `spec-pin.json`.
4. Each citation of an identifier that the ledger of the archive retired follows the ledger. A citation takes the
   identifier of `replaced_by`. The change drops a citation when `replaced_by` is an identifier of the contract
   store, or when the ledger gives none.
5. The conformance test writes the corpus result to a file when `OSCAL_CORPUS_RESULTS` names one. Tests of the new pin,
   the sticker and the corpus result, and a test that runs the binding checker of the archive, replace
   `test/spec-pin.test.ts`. `test/traceability.test.ts` and `DEVELOPING.md` follow the format 2 record.

## Capabilities

### New Capabilities

None. The contract is in the store, and the binding has no local requirement. The change sets `skip_specs: true`.

### Modified Capabilities

None.

## Impact

1. New files: `vendor/oscal-bindings-specs-0.11.0+oscal.1.2.3.tar.gz` (about 708 KB), `.githooks/pre-commit`,
   `openspec/spec-ids.yaml` and `AGENTS.md`.
2. Changed files: `openspec/config.yaml`, `openspec/traceability.json`, `test/support/runner.ts`,
   `test/support/adapter.ts`, `test/conformance.test.ts`, `test/conformance/expected-failures.json`,
   `test/runner.test.ts`, `test/validators.test.ts`, `test/traceability.test.ts`, `README.md`, `DEVELOPING.md` and
   `.github/CODEOWNERS`. The retired identifiers also change comments and test names in `scripts/`, `src/` and
   `test/`.
3. Removed files: `spec-pin.json` and `test/spec-pin.test.ts`.
4. No change to the behavior of `src/`. Only comments there follow the retired identifiers. The follow-up issues #79
   to #82 and #84 to #87 still own all binding behavior of 0.10.0 and 0.11.0.
5. After this change, `npm run check` passes and `expected-failures.json` is not empty. The release job of
   `.github/workflows/build.yml` fails on a tag while the list has an entry, so no release happens until the follow-up
   issues remove the entries.
6. Out of scope: the evaluator of the archive (#87), and any behavior that the follow-up issues own.
