# Proposal

## Why

This change implements #86, part of #77. The pinned contract, release `0.11.0+oscal.1.2.3`, has an operation that
checks the `index-has-key` entries whose index reads another document (CNS-027 to CNS-030). The package checks only
the document that it gets. So a `provided-by` link that names a `by-component` of a leveraged system security plan
never gets a check.

On #86, the maintainers decided that the package offers the operation, because the package offers reference
resolution (#84). The prerequisites #80, #82 and #84 are closed. `check-remote-constraints` is the last pending
operation of the corpus. Its 11 cases are the last entries of `test/conformance/expected-failures.json`, and a release
cannot have a listed case.

## What Changes

1. A new public operation `checkRemoteConstraints` takes a document, a base URI or none, a resolver and a `strict`
   flag (CNS-028). It resolves each document link that the `remote` link queries of the manifest select, as
   `resolveDocumentLink` does (REF-016). It adds the keys of the remote target nodes to the index, and returns the
   failures of the `index-has-key` entries of that index (CNS-015).
2. A remote node adds its key and gives no other result. The operation does not read a document link of a resolved
   target (CNS-029).
3. A document link that does not resolve leaves its index partial, and the operation returns no failure of that index.
   With `strict` set, the operation rejects with the error of the first link that does not resolve. A base URI that is
   not absolute is always a reference error (CNS-030).
4. The evaluator in `src/constraints.ts` reads the `remote` member of a partial `index` entry (CNS-027). The operation
   uses the existing index code, with the remote keys added. It does not build a second index.
5. `parse`, `isValid` and the element operations take no resolver, and keep the partial index. Their behavior does not
   change.
6. The conformance harness runs the corpus operation `check-remote-constraints`. No operation stays pending, and
   `test/conformance/expected-failures.json` becomes empty.
7. The record `openspec/traceability.json` gets one entry for the new export, and the statuses of CNS-015 and CNS-027
   to CNS-030. CNS-014 keeps the status `implemented`.
8. `docs/security.md`, `docs/limits.md` and `DEVELOPING.md` name the new operation.

## Capabilities

### New Capabilities

None. The contract is in the store, and the binding has no local requirement. The change sets `skip_specs: true`.

### Modified Capabilities

None.

## Impact

1. New files: `src/remote-constraints.ts` and `test/remote-constraints.test.ts`.
2. Changed source files: `src/constraints.ts`, `src/reference.ts` and `src/v1/index.ts`.
3. Changed test files: `test/constraints.test.ts`, `test/support/adapter.ts`, `test/support/runner.ts`, `test/runner.test.ts`, `test/security-notes.test.ts` and
   `test/conformance/expected-failures.json`.
4. Changed documents: `docs/security.md`, `docs/limits.md`, `DEVELOPING.md` and `openspec/traceability.json`.
5. The package gets one new export. The change removes no export, and changes no existing signature.
6. No new dependency. The package reads a target only through the resolver that the caller gives.
7. The own evaluator of the constraint manifest gets more code for the `index` and `index-has-key` kinds. The shipped
   evaluator of the archive has no input for remote keys. So #87, which proposes to use the shipped evaluator, must
   keep this code.
8. When this change lands, the badge shows no expected failure, and the release gate of `DEVELOPING.md` can pass.
