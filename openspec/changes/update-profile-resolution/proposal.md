# Proposal

## Why

This change implements #104, part of the move to `0.13.0+oscal.1.2.3` (#101). The pinned contract changes eight
requirements of profile resolution and adds PRR-051, PRR-052 and PRR-053. Seven `resolve-profile` corpus cases fail
today, and `test/conformance/expected-failures.json` lists them under #104. The change is one change, not two. The
user chose one change in the explore session of #104, and that answers the open point of the issue.

## What Changes

1. **BREAKING** (PRR-027): `resolveProfile` compares only the `oscal-version` values that are three integers of ASCII
   digits, separated by `.`, with no leading zero. It skips each other value with no error. When no value is
   comparable, the result has the active release `1.2.3`. Today the operation rejects such a value with a
   `ResolutionError`. The release notes of `0.13.0+oscal.1.2.3` mark the rule as breaking.
2. PRR-041: when the `oscal-version` of the profile or of an import has another major number than the active release,
   the operation rejects with a `ResolutionError`. This holds also when the parse of the import fails for another
   reason than a limit, a repeated key or a lone surrogate. Today such an import gives a `ParseError`. The major
   number is the major number of the version rule of #102.
3. PRR-032: a custom group copies the members of each included group with its `id`, in import order and then in
   document order. Today it copies only the first such group.
4. PRR-033: `ascending` and `descending` also sort the selected controls that are nested in each selected control.
5. PRR-046: each group of the result is a root of pruning, as each control is today.
6. PRR-052: the `title` of an `add` with a `by-id` changes only the target, and only for `starting` and `ending`. The
   operation ignores it for a target whose model has no `title`, and for `before` and `after`. Today the `title` goes
   to a param, which then fails the catalog schema, or to the parent of the target.
7. PRR-003, PRR-029, PRR-038, PRR-051 and PRR-053: the code meets them already, so the code does not change for them.
   Corpus cases pass today for all but PRR-053. Two tests in `test/profile-model.test.ts` pin PRR-053.
8. `openspec/traceability.json` sets PRR-051, PRR-052 and PRR-053 to `implemented`, cites them in the entry
   `resolveProfile`, and gets a new `corpus` member and a new `badge`.
9. The seven `resolve-profile` entries leave `test/conformance/expected-failures.json`. The list is then empty.
10. The model-order table of `src/profile-model.ts` gets the check of step 9 of the pin move in `DEVELOPING.md`.

## Capabilities

### New Capabilities

None. The contract is in the store, and the binding has no local requirement. The change sets `skip_specs: true`.

### Modified Capabilities

None.

## Impact

1. Changed source: `src/profile-assembly.ts`, `src/profile-merge.ts`, `src/profile-modify.ts`,
   `src/profile-resolution.ts`, `src/reference.ts` and `src/oscal-version.ts`.
2. Changed tests and data: `test/profile-assembly.test.ts`, `test/profile-merge.test.ts`,
   `test/profile-modify.test.ts`, `test/profile-resolution.test.ts`, `test/profile-model.test.ts`, `test/oscal-version.test.ts`,
   `test/conformance/expected-failures.json` and `openspec/traceability.json`.
3. Public API: no new name, and no signature change. The results and the errors of `resolveProfile` change as items 1
   to 6 state.
4. A caller that resolves a profile with an `oscal-version` such as `1.0.0-rc2` now gets a catalog, not a
   `ResolutionError`. A caller that resolves a profile with an import of OSCAL 2.x that fails the schema now gets a
   `ResolutionError`, not a `ParseError`.
5. `resolveImport` does not change. REF-009 and REF-010 do not change, so it keeps the schema and constraint check.
