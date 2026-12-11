# Proposal

## Why

This change implements #88. The store `cairn-proofs/oscal-bindings-specs` published contract release
`v0.12.0+oscal.1.2.3`. This binding pins `0.11.0+oscal.1.2.3` (`openspec/traceability.json` and
`scripts/spec-artifact.ts`). The text of #88 names `0.9.0+oscal.1.2.3`, but that text is stale: #90 moved the pin to
0.11.0.

The [release notes of 0.12.0] add SRF-021: `pin.archive` of the traceability record is the `https` URL of the release
asset, and a file path is not valid. The install script and the pre-commit hook of the release read the archive file
from `--archive` or from `OSCAL_SPECS_ARCHIVE`, and the hook has no default path. The record of this binding holds the
path `vendor/oscal-bindings-specs-0.11.0+oscal.1.2.3.tar.gz`, so it does not conform to the schema of the new release.

The corpus, the JSON Schema, the naming manifest, the constraint manifest and the shipped evaluator of 0.12.0 have the
same bytes as those of 0.11.0. The binding code does not change.

## What Changes

1. The pin is release `v0.12.0+oscal.1.2.3`, with the sha256
   `1121a8555f14edf57bf565aff01e0d8e172b6578ec15c57c9bc20d515fca4f38` of #88. Before the pin moves, the change verifies
   the archive as the [store README] describes.
2. `pin.archive` of the record is the URL of the release asset. The install script of 0.12.0 writes it. The record
   gives SRF-021 the status `implemented`, and the binding checker refreshes `badge`.
3. **BREAKING** for contributors: the repository no longer holds the archive. The change deletes `vendor/` and its line
   in `.github/CODEOWNERS`. `npm run artifact` (`ensureSpecArtifact` of `scripts/spec-artifact.ts`) keeps the verified
   archive at `.cache/spec-artifact/archive.tar.gz`. `mise.toml` sets `OSCAL_SPECS_ARCHIVE` to that file for the hook
   and the install script. A contributor runs `npm run artifact` once before the first commit.
4. The pre-commit hook, `AGENTS.md` and `openspec/config.yaml` come from the templates of 0.12.0, through the install
   script. `openspec/config.yaml` keeps the entries of this binding.
5. The tests that read `pin.archive` as a file path read the URL and the cached archive.
6. `DEVELOPING.md` states the new pin, the cached archive, `OSCAL_SPECS_ARCHIVE`, and the new pin-move steps.
7. `npm run generate` writes the new version into the header line of two generated files.

## Capabilities

### New Capabilities

None. The contract is in the store. The change sets `skip_specs: true`.

### Modified Capabilities

None.

## Impact

1. Changed files: `scripts/spec-artifact.ts`, `mise.toml`, `openspec/traceability.json`, `openspec/config.yaml` (no net
   change), `.githooks/pre-commit`, `AGENTS.md`, `.github/CODEOWNERS`, `DEVELOPING.md`, `test/spec-artifact.test.ts`,
   `test/binding-record.test.ts`, `test/traceability.test.ts`, `src/generated/oscal.ts` and
   `src/generated/element-types.ts`.
2. Deleted files: `vendor/oscal-bindings-specs-0.11.0+oscal.1.2.3.tar.gz`.
3. The code in `src/` outside `src/generated/` does not change. `test/conformance/expected-failures.json` stays empty.
4. No new dependency. No CI workflow commits, so no workflow needs `OSCAL_SPECS_ARCHIVE`.
5. A commit without `OSCAL_SPECS_ARCHIVE` in the environment fails in the hook. The hook message names the variable.

[release notes of 0.12.0]: https://github.com/cairn-proofs/oscal-bindings-specs/releases/tag/v0.12.0%2Boscal.1.2.3
[store README]: https://github.com/cairn-proofs/oscal-bindings-specs#verify-a-release
