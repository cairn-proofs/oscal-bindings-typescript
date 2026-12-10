# Proposal

## Why

This change implements #84, part of #77. The pinned contract, release `0.11.0+oscal.1.2.3`, has the capability
reference-resolution (REF-001 to REF-016). The package cannot resolve an import, a link to a back-matter resource, or a
document link. On #84, the maintainers decided that the package offers the capability. It has three operations: resolve an import
(REF-010), resolve a link to a back-matter resource (REF-011), and resolve a document link (REF-016).

The maintainers closed the prerequisites #78 to #82. The issues #85 (profile resolution) and #86 (remote constraints)
need this change. PRR-003 resolves each import as REF-010 states, and CNS-028 resolves each document link as REF-016
states.

## What Changes

1. A new module `src/reference.ts` holds three public operations:
   1. `resolveImport` resolves one import reference of a document (REF-010). It reads the target only through a
      resolver that the caller gives (REF-001), and returns the parsed target and its base URI.
   2. `resolveLink` returns the back-matter resource that a link names (REF-011). It reads no target.
   3. `resolveDocumentLink` resolves one document link (REF-015, REF-016), as `resolveImport` does for an import.
2. The public types `Resolver`, `ResolverResult`, `ResolveOptions` and `ResolvedTarget` describe the resolver and the
   result. `src/v1/index.ts` exports the three operations and the four types.
3. The two resolve operations that read a target are asynchronous, because a resolver that reads the network in Node.js
   is asynchronous. `resolveLink` is synchronous.
4. Internal support for the rules of the capability:
   1. A strict RFC 3986 resolver of an `href` against a base URI (REF-002, REF-003), in a new module `src/uri.ts`.
   2. A parser of RFC 9535 Normalized Paths in `src/location.ts`, so that a caller names an import or a link by the
      same location form that `FailureEntry.location` uses.
   3. A parse of the bytes of a target. It selects JSON or YAML from the first byte (REF-009). It checks the allowed
      document types before the schema check (REF-004, REF-015).
   4. A strict RFC 4648 base64 decoder (REF-007), and a hash check of each `rlink` hash before the parse (REF-008).
   5. Two functions in `src/backmatter.ts` that #76 can use too: one finds a resource by its `uuid`, and one computes
      the digest of bytes.
5. `NotFoundError` and `ReadError` take an optional message, so that an error for a URI or a resource does not say
   "file". Each existing call keeps its message.
6. The conformance harness runs the corpus operations `resolve-import`, `resolve-link` and `resolve-document-link`.
   `runCase` becomes asynchronous. The 58 entries of #84 leave `test/conformance/expected-failures.json`.
7. `docs/security.md` and `docs/limits.md` state that the package reads a target only through the resolver of the
   caller, and that the parse limits apply to a target.
8. The record `openspec/traceability.json` gets one entry for each new export, and the statuses of REF-001 to REF-016,
   ERR-014 and ERR-015.

## Capabilities

### New Capabilities

None. The contract is in the store, and the binding has no local requirement. The change sets `skip_specs: true`.

### Modified Capabilities

None.

## Impact

1. New files: `src/reference.ts`, `src/uri.ts`, `test/reference.test.ts`, `test/uri.test.ts`.
2. Changed source files: `src/backmatter.ts`, `src/document.ts`, `src/errors.ts`, `src/constraints.ts`,
   `src/location.ts`, `src/parse.ts`, `src/validators.ts` and `src/v1/index.ts`.
3. Changed test files: `test/support/adapter.ts`, `test/support/runner.ts`, `test/conformance.test.ts`,
   `test/runner.test.ts`, `test/location.test.ts`, `test/backmatter.test.ts`, `test/errors.test.ts`,
   `test/constraints.test.ts`, `test/security-notes.test.ts` and `test/conformance/expected-failures.json`.
4. Changed documents: `docs/security.md`, `docs/limits.md`, `DEVELOPING.md` and `openspec/traceability.json`.
5. The package gets seven new exports. The change removes no existing export. The constructors of `NotFoundError` and
   `ReadError` get an optional argument, so each existing call compiles and behaves as before.
6. No new dependency. The package gets no file system or network access. The only new input path is the resolver that
   the caller gives.
7. REF-012 keeps the status `not-implemented`, because the package offers no resolver of its own. The same rule gave
   YML-007 its status. ERR-016 keeps the status `not-implemented` for #85.
8. When this change lands, #76 item 3 is smaller, because `resolveLink` follows a link to its resource. #85 and #86 can
   start.
