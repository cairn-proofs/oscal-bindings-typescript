# Proposal

## Why

This change implements #77. The store `cairn-proofs/oscal-bindings-specs` published contract release
`v0.11.0+oscal.1.2.3`, and this binding pins `0.9.0+oscal.1.2.3`. Each contract change of the releases 0.10.0 and
0.11.0 has its own issue in this tracker (#78 to #87). Each of those issues needs the new corpus, so the pin move is
the first step of all of them.

The release notes of 0.10.0 and 0.11.0 state that a binding that passes the 0.9.0 corpus fails the new corpus until it
makes the changes in their upgrade notes. This change does not make those changes. Each one belongs to the issue that
owns it. After this change, `npm run check` fails until those issues land, and the [design](design.md#context) lists
each failure with its owner.

## What Changes

1. The pin is release `v0.11.0+oscal.1.2.3`, with the sha256
   `a6daf77513360edb80389f087bc2589fe82486b0e8ef20f901119b404cd7a268` of #77. The change moves it in
   `scripts/spec-artifact.ts`, `spec-pin.json` and `DEVELOPING.md`.
2. The change regenerates `src/generated/`. The generated header names the new version. `constraints.json` gains the
   `remote` member of the partial `index` entry `oscal-ssp-by-component-uuid-index`.
3. Before the pin moves, the change verifies the archive as the [store README] describes, and it reads the release
   notes of 0.10.0 and 0.11.0.

## Capabilities

### New Capabilities

None. The contract is in the store. The change sets `skip_specs: true`.

### Modified Capabilities

None.

## Impact

1. Changed files: `scripts/spec-artifact.ts`, `spec-pin.json`, `DEVELOPING.md`, `src/generated/oscal.ts`,
   `src/generated/element-types.ts` and `src/generated/constraints.json`.
2. The binding code in `src/` outside `src/generated/` does not change. The JSON Schema and the naming manifest of the
   new release have the same bytes as those of the old release.
3. No new dependency.
4. Follow-up work that this change does not do: #78 (corpus runner), #79, #80, #81, #82, #83, #84, #85, #86 and #87.

[store README]: https://github.com/cairn-proofs/oscal-bindings-specs#verify-a-release
