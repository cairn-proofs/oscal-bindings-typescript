# Proposal

## Why

This change implements #80 and #81, part of #77. The pinned contract, release `0.11.0+oscal.1.2.3`, gives the location
of each failure as an RFC 9535 Normalized Path, for example `$['catalog']['metadata']`. The binding writes a JSON
Pointer, for example `/catalog/metadata`. The contract also sets these rules, and the binding does not follow them:

1. A schema fault has the location of its failing node. For an undefined member or an absent required member, that
   node is the object, not the member (PRS-021).
2. Each schema fault gives one entry, and several entries can have the same location (PRS-022).
3. The nodes of an `is-unique` entry or an index that have the same key are in the order of their locations. The first
   node gives no failure (CNS-013, CNS-014, CNS-026). The binding uses the order of the query.
4. A schema failure of an element follows the nested-union rule of PRS-014 (ELV-006). `validateElement` does not apply
   that rule.

`test/conformance/expected-failures.json` lists 273 cases for these rules: 243 under #80 and 30 under #81. Both issues
change the public field `FailureEntry.location`, so they go in one branch and one release. A release between them would
give the field one format for schema failures and another format for constraint failures.

#87 had to be decided first, because it would replace the constraint evaluator that #80 changes. The maintainers closed
#87 and kept the evaluator of the package, for the performance reasons in the issue. So this change edits
`src/constraints.ts`. The record gets no `evaluator` member.

## What Changes

1. **BREAKING** `FailureEntry.location` is a Normalized Path in each entry of a `ParseError`, a `BuilderError` and an
   `ElementValidationResult`. The location of an element starts with `$[0]`. An item `i` of a single-or-many list
   starts with `$[0][i]` (CNS-023). The location of a document root is `$`.
2. **BREAKING** A schema fault of an undefined member or of an absent required member has the location of the object.
   Each fault gives its own entry, so two absent members of one object give two entries with one location. A value
   that fails several keywords stays one entry with several messages. The message of an undefined member names the
   member, because the location no longer names it.
3. A new module `src/location.ts` writes a Normalized Path from a list of segments and compares two locations as
   CNS-026 states. The schema check and the constraint evaluator both use it.
4. The constraint evaluator keeps each location as a list of segments, and writes the text only for a failure. For an
   `is-unique` entry and an index, it sorts the nodes with the same key by location. The first node gives no failure.
5. `validateElement` selects the nested-union branch as `parse` does. The builders use `validateElement`, so they get
   the same entries.
6. The 273 cases of #80 and #81 leave `test/conformance/expected-failures.json`.
7. `openspec/traceability.json` sets PRS-015, PRS-021, PRS-022, ELV-005, ELV-006, CNS-023, CNS-024 and CNS-026 to
   `implemented`. The entries of the operations cite them. The record gets a new `corpus` member and a new `badge`.
8. The tests that assert a JSON Pointer assert the Normalized Path. New unit tests cover `src/location.ts`, the fault
   rules and the order rules.

A valid document takes the same path as before. It writes no location and sorts nothing.

## Capabilities

### New Capabilities

None. The contract is in the store, and the binding has no local requirement. The change sets `skip_specs: true`.

### Modified Capabilities

None.

## Impact

1. New files: `src/location.ts` and `test/location.test.ts`.
2. Changed source files: `src/constraints.ts`, `src/validators.ts`, `src/validate-element.ts` and `src/errors.ts`
   (comments only).
3. Changed tests: `test/constraints.test.ts`, `test/parse.test.ts`, `test/validate-element.test.ts`,
   `test/yaml.test.ts`, `test/validators.test.ts` and `test/backmatter.test.ts`.
4. Changed documents: `README.md` (the example output of a `ParseError`), `docs/limits.md` and `docs/security.md`.
5. Changed records: `test/conformance/expected-failures.json` (444 entries become 171) and
   `openspec/traceability.json`.
6. No new export and no new public name. The type of `FailureEntry.location` stays `string`. A caller that reads the
   text of a location, or that counts the entries of one object, sees the change. The release notes of the next
   release must say that the format changed.
7. A valid parse costs the same as before. An invalid document costs more, because each entry gets a walk of the
   value. [Design D7](design.md#d7-the-cost-gate) sets the limits.
8. `PERFORMANCE.md` does not change here. It names spec artifact 0.9.0, and the last issue of #77 refreshes it.
9. Out of scope: the version in `package.json` and the release. The release gate needs an empty list of expected
   failures, and #84, #85 and #86 still own 171 entries. Also out of scope: the internal pointer of the YAML number
   conversion ([Design D5](design.md#d5-the-yaml-reader-keeps-its-internal-pointer)), and a differential test against
   the shipped evaluator.
