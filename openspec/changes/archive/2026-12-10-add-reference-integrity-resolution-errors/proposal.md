# Proposal

## Why

This change implements #82, part of #77. The pinned contract, release `0.11.0+oscal.1.2.3`, lists eleven error
categories in ERR-001. `ErrorCategory` in `src/errors.ts` has eight of them. The categories `reference-error`,
`integrity-error` and `resolution-error` are missing, and so is a class for each. The issues #84, #85 and #86 each raise
one of these categories, so they need the categories and the classes first.

## What Changes

1. `ErrorCategory` gains the values `"reference-error"`, `"integrity-error"` and `"resolution-error"`. The corpus of the
   pinned archive uses these three strings in its `expected-category` fields.
2. `src/errors.ts` gains one class for each new category: `ReferenceResolutionError`, `IntegrityError` and
   `ResolutionError`. Each class extends `OscalError` directly, because ERR-014, ERR-015 and ERR-016 give the three
   categories no parent category. The class for the reference-error category does not use the name `ReferenceError`,
   because that name is a JavaScript global.
3. `src/v1/index.ts` exports the three classes. The package has no type-only subpath, so this is the only entry point to
   change.
4. `openspec/traceability.json` gets one operation entry for each new class, as SRF-003 and the surface test of
   `test/traceability.test.ts` require.
5. The adapter of the conformance runner maps the three corpus categories to the new classes.
6. A new test file checks each class.

## Capabilities

### New Capabilities

None. The contract is in the store, and the binding has no local requirement. The change sets `skip_specs: true`.

### Modified Capabilities

None.

## Impact

1. Changed files: `src/errors.ts`, `src/v1/index.ts`, `openspec/traceability.json` (the three entries, the status of
   ERR-001 and the `badge`) and `test/support/adapter.ts`.
2. New file: `test/errors.test.ts`.
3. The package gets three new exports. No existing export changes.
4. No operation raises the new errors yet. The issues #84, #85 and #86 add those operations. The requirement ERR-001
   gets the status `implemented`, because the binding then has all eleven categories. The requirements ERR-014 to
   ERR-016 keep the status `not-implemented`, and #84 and #85 set their status.
5. `test/conformance/expected-failures.json` does not change. The cases of the three categories stay listed under their
   owner issues.
6. Out of scope: the operations that raise the categories, and fields on the new classes beyond `category` and
   `message`.
