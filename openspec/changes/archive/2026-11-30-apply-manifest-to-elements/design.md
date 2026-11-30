## Context

See [proposal.md, Why](proposal.md#why). These facts shape the approach:

1. `validateElement` in `src/validate-element.ts` runs these stages: unknown type, depth limit, fail-fast schema check.
   When the schema check fails, it collects the schema failures. When the schema check passes, it returns a valid
   result.
2. The builders in `src/backmatter.ts` call `validateElement` and throw a `BuilderError` with the failures of an invalid
   result.
3. `Manifest` in `src/constraints.ts` compiles a list of entries and evaluates them on a value. It reads the context
   queries from `context.document` of each entry. It runs each context query from the root of the value. Entries with
   the same context queries share one list of context nodes, and the grouping of design D5 of #66 keys on them.
4. Each entry of `constraints.json` also has `context.elements`, which maps an element type to its element context
   queries ([CNS-007]). The queries run on an array that holds only the element, for example `$[0]['algorithm']` for
   `hash`. 171 element types have queries. Each of them is in the element-type registry.
5. The store leaves out the element context queries of an `allowed-values` entry for a type when an element of that type
   cannot decide the entry ([CNS-009]). For example, the closed entry on `property` that lists `marking` has no queries
   for `property`. The binding thus needs no rule of its own for [CNS-009].
6. `MappingCollectionMappings` is the only type of kind `single-or-many`. Its item type is `Mapping`. The manifest gives
   `mapping-collection-mappings` the queries of `mapping`. Each entry of that type that can fail also has a `$..` query,
   for example `["$..['props'][*]","$[0]['props'][*]"]`. Each entry with only `$[0]` queries cannot fail: it has no
   `id`, or it has `allow-other` true. `src/generated/element-types.ts` has no field for the kind of a type.
7. `parseInput` in `src/parse.ts` maps each `ConstraintFailure` to a `FailureEntry` with the message
   `the constraint <id> fails` and the field `constraint`.
8. `Adapter.validateElement` in `test/support/adapter.ts` returns only a boolean.
9. `test/backmatter.test.ts` builds hashes with the value `abc`. For `SHA-256` and `SHA-512`, the hash-length entries
   reject that value.
10. `test/constraints.test.ts` compiles the document context queries, the target queries, the key queries and the test
    queries of each entry. It does not compile the element context queries.
11. `test/validators.test.ts` has the test "each validator of a corpus element gives the validity result of its case".
    It runs only the schema validator on each `validate-element` case with `expected-valid` that
    `expected-failures.json` does not list.

A probe on the current code checked the approach of D1 and D2. With the entries of `hash`, a `hash` with `SHA-256` and
63 hexadecimal digits gives `oscal-check-hash-length-SHA2-3-256` at `/0/value`. A resource with two equal rlinks gives
`oscal-unique-resource-rlink-href`. A `responsible-party` with a party that it does not hold gives no failure
([CNS-018.01]). A `property` with the name `sort-id` gives no failure ([CNS-009.01]).

## Goals / Non-Goals

**Goals:**

1. `npm run check` passes with no #68 entry in `expected-failures.json`.
2. A call of `validateElement` for a type compiles the entries of that type at most once.

**Non-Goals:**

1. A change of the evaluator rules. The kinds of entries, the locations and the deduplication stay as #66 made them.

## Decisions

### D1: One compiled manifest for each element type

`src/constraints.ts` exports `elementConstraintFailures(elementType, value)`. On the first call for a type, it makes the
entry list of the type and compiles it with `new Manifest(...)`. A `Map` keeps the compiled manifest of each type. The
entry list of a type holds a copy of each entry that has `context.elements[type]` and is not of the kind `index` or
`index-has-key` ([CNS-018]). The copy has `context.document` set to the element context queries. A type with no entry
gets an empty list, and its evaluation gives no failure.

**Why:** `Manifest` then runs unchanged, with its grouping and its deduplication. An entry with no queries for the
type does not apply, which is the rule of [CNS-007] and [CNS-009].

**Alternative:** give `Manifest` a function that selects the context queries of an entry. It changes the constructor
and the key of the grouping, and it gives the same result. A compile of all 171 types on the first call costs time
that a caller of one type does not need.

### D2: The element is the only item of the input array

`elementConstraintFailures` evaluates `[value]`. Each location then starts with `/0`. The function removes that
prefix, so the location is a JSON Pointer from the root of the element, as `FailureEntry` states. A failure of a
`has-cardinality` entry whose context node is the element has the location `""`.

**Why:** [CNS-007] runs the element context queries on an array that holds only the element, and [CNS-024] gives
the location in that array.

### D3: Each item of a single-or-many list is one element

The generator adds `singleOrMany: true` to the registry row of each type of kind `single-or-many`. When the row has it
and the value is an array, `elementConstraintFailures` evaluates each item as in D2, on an array that holds only the
item ([CNS-023]). The location of a failure of item `i` is `/i` followed by the location in the item. A single item
that is not in a list is one element, as in D2.

The split is a function of its own, `evaluateElement(manifest, singleOrMany, value)`, which
`elementConstraintFailures` calls with the compiled manifest of the type. A test can then give it a `Manifest` of
entries that the test makes.

**Why:** the queries of the item type start at the item. A query that starts with `$[0]` selects nothing when `$[0]` is
the list. The pinned manifest cannot show the split through `validateElement` (Context item 6), so only a test with its
own entries can fail when the split is absent.

**Alternative:** treat each array value as a list of items. It depends on the fact that no other type of the release
has an array as its element, and a later release can make that fact false.

### D4: The constraint check runs after the schema check

`validateElement` calls `elementConstraintFailures` when the fail-fast schema check passes. When the function gives
one or more failures, the result is invalid, and it has one failure entry for each constraint failure ([ELV-005]). When
the schema check fails, the result has the schema failures only. `src/constraints.ts` exports
`constraintEntries(failures)`, which maps each `ConstraintFailure` to a `FailureEntry`. `parseInput` and
`validateElement` both use it, so a constraint failure has the same form in a `ParseError`, an
`ElementValidationResult` and a `BuilderError`.

**Why:** the manifest queries assume the shape that the schema allows, and [ELV-005] gives no constraint failure for
an element that does not conform to the schema. An entry that cannot fail has no `id` ([CNS-021]). The evaluator
throws when such an entry fails, so it must not run on a value that the schema rejects.

### D5: The builders do not change

The builders get [BMB-005] from `validateElement`. Their code and their documentation comments state that the schema
decides which input is invalid. The comments change to name the schema and the manifest.

### D6: The conformance rule of `expected-constraints` for an element

`Adapter.validateElement` returns `{ valid: boolean; constraintIds: string[] }`. `constraintIds` holds the
`constraint` of each failure entry that has one. The `validate-element` rule of `runCase` checks `valid` as before.
When the case has `expected-constraints`, the sorted `constraintIds` must equal the sorted list, with each repeat. The
builder rules do not change. They already check only that the builder reports the error category of the case.

The [corpus README] makes an exception for a result that identifies a limit of [ELV-004]. No result of this binding
identifies a limit. The depth limit throws a `LimitExceededError`, and the binding has no limit on failures
(`docs/limits.md`). The rule thus has no limit branch.

**Why:** one call gives both answers, so the runner calls `validateElement` once for each case.

### D7: Self-tests of the runner

`test/runner.test.ts` changes as follows:

1. The conforming fake adapter returns `{ valid: expected-valid, constraintIds: expected-constraints or [] }`. The fakes
   that return a wrong validity return the same object with the other `valid`.
2. The case `element/hash-wrong-length` fails when `constraintIds` has one `id` less, and when it has one `id` more.

### D8: Tests of the binding

1. `test/backmatter.test.ts` uses digests of the length that the algorithm needs: 64 hexadecimal digits for `SHA-256`
   and 128 for `SHA-512`. `SHA-999` keeps the value `abc`, because no entry checks the length for that algorithm.
2. `test/validate-element.test.ts` adds these tests:
   1. ELV-005.01: the `hash` of [ELV-005] gives an invalid result with one entry. The entry has the `constraint`
      `oscal-check-hash-length-SHA2-3-256` and the location `/value`.
   2. ELV-005.02: a `responsible-party` with a party that it does not hold gives a valid result.
   3. A `property` with the name `sort-id` and no `ns` gives a valid result ([CNS-009.01]).
   4. An element that fails the schema and also breaks a manifest entry gives no entry with `constraint`.
3. `test/backmatter.test.ts` adds BMB-005.01 and BMB-005.02 as in [BMB-005]. Each gives a `BuilderError` whose failures
   have the `constraint` of the corpus case.
4. `test/constraints.test.ts` adds these tests:
   1. Each key of `context.elements` is an element type of the registry, and the element manifest of each type compiles.
      A later release with element query syntax that the compiler does not know then fails this test, and not a call
      of `validateElement`.
   2. `evaluateElement` with a `Manifest` of one `matches` entry, whose only context query is `$[0]['x']`, gives a
      failure at `/1/x` for the list `[{ x: "ok" }, { x: "bad" }]` when `singleOrMany` is true ([CNS-023]). The same
      list gives no failure when `singleOrMany` is false, so the test fails when the split is absent.
5. The test of `test/validators.test.ts` in Context item 11 skips each case with `expected-constraints`. The schema
   validator cannot decide such a case, and `element/hash-wrong-length` conforms to the schema with `expected-valid`
   false.

### D9: Documentation and traceability

1. `openspec/traceability.json` adds `ELV-005`, `CNS-007`, `CNS-009`, `CNS-018`, `CNS-023` and `CNS-024` to
   `validateElement`, and `BMB-005` to `buildHash`, `buildRlink` and `buildResource`.
2. `README.md` states that `validateElement` and the builders also reject an element that breaks an OSCAL constraint.
3. `docs/limits.md` states that an `ElementValidationResult` and a `BuilderError` have no limit on their failure
   entries, with one entry for each constraint failure, as it states for a `ParseError`.
4. `docs/security.md`, in "Check what you build or change", states that the builders check the manifest too.
5. The documentation comments of `ElementValidationResult.failures` and of `validateElement` state that a constraint
   failure has its own entry, so several entries can have the same location.

## Risks / Trade-offs

1. [A caller gets an invalid result or a `BuilderError` for an element that passed before] → The change is
   **BREAKING**, and the release notes say so.
2. [The corpus has one `validate-element` case and two builder cases with `expected-constraints`] → The store checks the
   element queries against its reference evaluator. D8 item 4.2 covers the split of a single-or-many list, which no
   corpus case covers.
3. [The first call for a type compiles its entries] → The compile is a fraction of the compile of the whole manifest,
   which #66 measured. Later calls use the cached manifest.

[BMB-005]: https://github.com/cairn-proofs/oscal-bindings-specs/blob/v0.9.0%2Boscal.1.2.3/openspec/specs/backmatter-builders/spec.md#requirement-bmb-005-a-builder-input-is-invalid-when-its-element-fails-the-constraint-manifest
[CNS-007]: https://github.com/cairn-proofs/oscal-bindings-specs/blob/v0.9.0%2Boscal.1.2.3/openspec/specs/constraint-validation/spec.md#requirement-cns-007-each-entry-selects-context-nodes-and-target-nodes
[CNS-009]: https://github.com/cairn-proofs/oscal-bindings-specs/blob/v0.9.0%2Boscal.1.2.3/openspec/specs/constraint-validation/spec.md#requirement-cns-009-an-element-decides-an-allowed-values-entry-only-with-its-applicable-set
[CNS-009.01]: https://github.com/cairn-proofs/oscal-bindings-specs/blob/v0.9.0%2Boscal.1.2.3/openspec/specs/constraint-validation/spec.md#requirement-cns-009-an-element-decides-an-allowed-values-entry-only-with-its-applicable-set
[CNS-018]: https://github.com/cairn-proofs/oscal-bindings-specs/blob/v0.9.0%2Boscal.1.2.3/openspec/specs/constraint-validation/spec.md#requirement-cns-018-an-element-meets-the-manifest-when-no-entry-that-it-can-decide-fails
[CNS-018.01]: https://github.com/cairn-proofs/oscal-bindings-specs/blob/v0.9.0%2Boscal.1.2.3/openspec/specs/constraint-validation/spec.md#requirement-cns-018-an-element-meets-the-manifest-when-no-entry-that-it-can-decide-fails
[CNS-021]: https://github.com/cairn-proofs/oscal-bindings-specs/blob/v0.9.0%2Boscal.1.2.3/openspec/specs/constraint-validation/spec.md#requirement-cns-021-an-entry-is-reportable-unless-it-cannot-fail
[CNS-023]: https://github.com/cairn-proofs/oscal-bindings-specs/blob/v0.9.0%2Boscal.1.2.3/openspec/specs/constraint-validation/spec.md#requirement-cns-023-the-element-queries-of-a-single-or-many-type-are-those-of-its-item-type
[CNS-024]: https://github.com/cairn-proofs/oscal-bindings-specs/blob/v0.9.0%2Boscal.1.2.3/openspec/specs/constraint-validation/spec.md#requirement-cns-024-the-location-of-a-node-says-when-two-selections-are-the-same-node
[ELV-004]: https://github.com/cairn-proofs/oscal-bindings-specs/blob/v0.9.0%2Boscal.1.2.3/openspec/specs/element-validation/spec.md#requirement-elv-004-a-binding-can-limit-the-resources-that-element-validation-uses
[ELV-005]: https://github.com/cairn-proofs/oscal-bindings-specs/blob/v0.9.0%2Boscal.1.2.3/openspec/specs/element-validation/spec.md#requirement-elv-005-element-validation-applies-the-constraints-that-the-element-can-decide
[corpus README]: https://github.com/cairn-proofs/oscal-bindings-specs/blob/v0.9.0%2Boscal.1.2.3/corpus/1.2.3/README.md#operation-list
