# Proposal

## Why

This change implements #101. The store `cairn-proofs/oscal-bindings-specs` published contract release
`v0.13.0+oscal.1.2.3`. This binding pins `0.12.0+oscal.1.2.3` (`openspec/traceability.json` and
`scripts/spec-artifact.ts`).

The [upgrade notes of 0.13.0] give five steps. #101 does steps 1, 2 and 4, the manifest part of step 3, and the
optional items of step 5. The behavior changes of step 3 belong to #102 (PRS-025 to PRS-027), #103 (REF-009) and #104
(the PRR changes). Until those issues land, the corpus cases of those changes fail, and this binding lists them as
expected failures.

## What Changes

1. The pin is release `v0.13.0+oscal.1.2.3`, with the sha256
   `753f001dc6403294e017cae1d73bf0544cb7346fcd64e32a94968e688b89dfde` of #101. Before the pin moves, the change
   verifies the archive as the [store README] describes.
2. The install script of 0.13.0 runs once, with `--openspec`. It writes `pin.archive`, the pre-commit hook and the
   contract store block of `AGENTS.md`. It registers the pinned archive as the OpenSpec store
   `oscal-bindings-specs-0-13-0-oscal-1-2-3`.
3. The `references` entry of `openspec/config.yaml` names that store id, in place of the `remote` clone entry. The
   comments of the file stop describing a config that the store generates and a clone checkout. Those comments become
   false with 0.13.0, because the archive holds no config template and the reference reads a store, not a clone.
4. The record gives a status to each new requirement. SRF-022 is `implemented`. PRS-025, PRS-026, PRS-027, PRR-051,
   PRR-052 and PRR-053 are `not-implemented`.
5. The record gives `not-offered` to REF-012, SRF-020 and YML-007. The binding offers no resolver, keeps its own
   evaluator, and offers no typed YAML parsers.
6. `npm run generate` copies the constraint manifest of 0.13.0 into `src/generated/`. The rule becomes looser:
   `parse` and `isValid` accept a `#<uuid>` link to an existing component in `depends-on`, `uses-service` and
   `validation` of `system-implementation` components. Each test that expects the old result changes.
7. `test/conformance/expected-failures.json` lists each corpus case that fails. Each entry names the issue that fixes
   it: the issue that owns it (#102 to #104), or a new issue for a failure that none of them owns.
8. `DEVELOPING.md` states the new pin and the expected failures. Its pin-move steps lose the config restore and the
   clone checkout. It states how a consumer checks the provenance of a release, with its repository and tagged commit
   (SRF-022).

The implemented share of `badge` is not 100% after this change, in contrast to #101 item 6. Item 2 of #101 keeps six
statuses `not-implemented`, and SRF-017 counts them. The share reaches 100% when #102 and #104 land.

## Capabilities

### New Capabilities

None. The contract is in the store, and this binding has no binding-local spec. The change sets `skip_specs: true`
(source: the same choice of `move-spec-pin-to-0-12-0`).

### Modified Capabilities

None.

## Impact

1. Changed files: `scripts/spec-artifact.ts`, `openspec/traceability.json`, `openspec/config.yaml`,
   `.githooks/pre-commit`, `AGENTS.md`, `src/generated/constraints.json`, `src/generated/oscal.ts`,
   `src/generated/element-types.ts`, `test/conformance/expected-failures.json`, `DEVELOPING.md`, and each test that
   expects the old result of the three constraints.
2. The code in `src/` outside `src/generated/` does not change.
3. The package version does not change. #101 item 8 puts the bump in the pull request that makes the release. This
   pull request cannot make a release, because `build.yml` refuses a tag while `expected-failures.json` has an entry.
4. A new directory outside the repository: `~/openspec/oscal-bindings-specs-0-13-0-oscal-1-2-3`, the registered store.
   OpenSpec reads it for planning only. A machine without the store can still build, test and commit.
5. No new dependency. No CI workflow changes.

[upgrade notes of 0.13.0]: https://github.com/cairn-proofs/oscal-bindings-specs/releases/tag/v0.13.0%2Boscal.1.2.3
[store README]: https://github.com/cairn-proofs/oscal-bindings-specs#verify-a-release
