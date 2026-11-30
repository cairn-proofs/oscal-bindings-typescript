## Why

This change closes #68. Release `v0.9.0+oscal.1.2.3` of the contract applies the constraint manifest to element
validation ([ELV-005]) and to the back-matter builders ([BMB-005]). An element meets the manifest when no entry that it
can decide fails for it ([CNS-018]). #66 added the evaluator of the manifest, but only the parse operations use it.
`validateElement` and the builders check the schema only. They accept a `hash` with the algorithm `SHA-256` and 63
hexadecimal digits.

`test/conformance/expected-failures.json` lists three corpus cases of #68. The binding cannot be released while that
list has an entry.

## What Changes

1. `validateElement` returns an invalid result for an element that conforms to the schema and does not meet the manifest
   as an element of its type ([ELV-005], [CNS-018]). The result has one failure entry for each constraint failure, and
   each entry has the `id` of its manifest entry. A result for an element that does not conform to the schema has no
   constraint entry.
2. The evaluator uses the element context queries of the type ([CNS-007]). It skips each `index` and `index-has-key`
   entry. It skips each entry that has no element context queries for the type, so an element decides an
   `allowed-values` entry only with its applicable set ([CNS-009]).
3. The evaluator applies the queries of a single-or-many type to each item of a list ([CNS-023]). #68 does not list this
   task, but [CNS-018] uses the element context queries of the type, and [CNS-023] states how they apply to a list. The
   manifest gives the type `mapping-collection-mappings` the queries of its item type `mapping`. A query that starts
   with `$[0]` selects nothing when `$[0]` is the list. In the pinned manifest, each entry of that type that can fail
   also has a `$..` query, so the split changes no result of this release. A later release can add an entry with only a
   `$[0]` query. The generator marks each single-or-many type in the element-type registry, so the binding knows which
   types to split.
4. `buildHash`, `buildRlink` and `buildResource` report a `BuilderError` when their element does not meet the manifest
   ([BMB-005]). The builders call `validateElement`, so they get the check with no change of their own code.
5. **BREAKING:** some elements that were valid before now give an invalid result, and some builder inputs that gave an
   element before now give a `BuilderError`.
6. The conformance runner applies the rule of `expected-constraints` for a `validate-element` case ([corpus README]).
   The `id` values of the constraint failures in the result must equal the list, with each repeat. For a builder case,
   the runner checks only that the builder reports the validation error, as it does now. A self-test of the runner
   fails when the `id` values differ.
7. `test/conformance/expected-failures.json` loses the three entries of #68 ([VER-007]). The case
   `build-hash/algorithm-string` passes before and after the change, so the file has no entry for it.
8. `README.md`, `docs/limits.md` and `docs/security.md` state that element validation and the builders also apply the
   manifest.

## Capabilities

### New Capabilities

None. The contract is in the store. This change consumes the constraint-validation, element-validation and
backmatter-builders capabilities, and adds no requirement of its own. The change sets `skip_specs: true`.

### Modified Capabilities

None.

## Impact

1. Changed files: `src/constraints.ts`, `src/validate-element.ts`, `src/parse.ts`, `scripts/generate.ts`,
   `src/generated/element-types.ts`, `test/support/runner.ts`, `test/support/adapter.ts`, `test/runner.test.ts`,
   `test/constraints.test.ts`, `test/validate-element.test.ts`, `test/backmatter.test.ts`, `test/validators.test.ts`,
   `test/conformance/expected-failures.json`, `openspec/traceability.json`, `README.md`, `docs/limits.md` and
   `docs/security.md`.
2. No new dependency and no new public export. `ElementValidationResult.failures` and `BuilderError.failures` can hold
   entries with the field `constraint`, which `FailureEntry` already has.
3. The first call of `validateElement` for a type compiles the entries of that type. Later calls for that type use the
   compiled entries.
4. The change does not set the package version. The release notes of the next release list the break.

[BMB-005]: https://github.com/cairn-proofs/oscal-bindings-specs/blob/v0.9.0%2Boscal.1.2.3/openspec/specs/backmatter-builders/spec.md#requirement-bmb-005-a-builder-input-is-invalid-when-its-element-fails-the-constraint-manifest
[CNS-007]: https://github.com/cairn-proofs/oscal-bindings-specs/blob/v0.9.0%2Boscal.1.2.3/openspec/specs/constraint-validation/spec.md#requirement-cns-007-each-entry-selects-context-nodes-and-target-nodes
[CNS-009]: https://github.com/cairn-proofs/oscal-bindings-specs/blob/v0.9.0%2Boscal.1.2.3/openspec/specs/constraint-validation/spec.md#requirement-cns-009-an-element-decides-an-allowed-values-entry-only-with-its-applicable-set
[CNS-018]: https://github.com/cairn-proofs/oscal-bindings-specs/blob/v0.9.0%2Boscal.1.2.3/openspec/specs/constraint-validation/spec.md#requirement-cns-018-an-element-meets-the-manifest-when-no-entry-that-it-can-decide-fails
[CNS-023]: https://github.com/cairn-proofs/oscal-bindings-specs/blob/v0.9.0%2Boscal.1.2.3/openspec/specs/constraint-validation/spec.md#requirement-cns-023-the-element-queries-of-a-single-or-many-type-are-those-of-its-item-type
[ELV-005]: https://github.com/cairn-proofs/oscal-bindings-specs/blob/v0.9.0%2Boscal.1.2.3/openspec/specs/element-validation/spec.md#requirement-elv-005-element-validation-applies-the-constraints-that-the-element-can-decide
[VER-007]: https://github.com/cairn-proofs/oscal-bindings-specs/blob/v0.9.0%2Boscal.1.2.3/openspec/specs/schema-versioning/spec.md#requirement-ver-007-each-binding-keeps-its-own-expected-conformance-failures
[corpus README]: https://github.com/cairn-proofs/oscal-bindings-specs/blob/v0.9.0%2Boscal.1.2.3/corpus/1.2.3/README.md#operation-list
