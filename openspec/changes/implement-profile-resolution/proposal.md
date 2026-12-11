# Proposal

## Why

This change implements #85, part of #77. The pinned contract, release `0.11.0+oscal.1.2.3`, has the capability
profile-resolution (PRR-001 to PRR-050). The package cannot resolve a profile to a catalog. On #84, the maintainers
decided that the package offers reference resolution, so #85 stays open, and the package offers profile resolution.
#84 and #82 are closed. PRR-003 resolves each import as REF-010 states, and the resolution errors use the category of
ERR-016 from #82.

## What Changes

1. A new public operation `resolveProfile` resolves a profile to a catalog (PRR-001). It takes the parsed profile and
   one options object with a base URI or none, a resolver, and a timestamp. It is asynchronous, as `resolveImport` is.
   It returns the resolved catalog document.
2. The operation runs the four phases of the contract in this order:
   1. The import phase: `include-all`, `include-controls` and `exclude-controls` with `with-ids`, `matching` and
      `with-child-controls`, the pool of loose params, and the cycle checks (PRR-003 to PRR-011, PRR-031, PRR-040,
      PRR-042, PRR-043).
   2. The merge phase: `keep`, `flat`, `as-is`, `custom` and `insert-controls` (PRR-012 to PRR-017, PRR-032, PRR-033,
      PRR-044, PRR-047).
   3. The modify phase: `set-parameter`, and `alter` with `add` and `remove` (PRR-018 to PRR-025, PRR-034, PRR-039,
      PRR-045, PRR-048, PRR-049).
   4. The final assembly: metadata, back-matter, pruning, the `uuid` and the schema check (PRR-002, PRR-026 to
      PRR-030, PRR-035 to PRR-038, PRR-041, PRR-046, PRR-050).
3. Internal support that other modules share:
   1. A UUID version 5 function that takes the namespace as an argument, in a new module `src/uuid.ts`.
      `src/backmatter.ts` calls it with its own namespace.
   2. A run-time canonical JSON form (`docs/canonical-json.md` of the pinned archive) in a new module
      `src/canonical-json.ts`. The test helper `test/support/canonical-json.ts` stays a separate copy, and a test
      compares the two on each corpus `expected` file.
   3. `src/reference.ts` gives the profile resolution an internal step that resolves one import, tells the caller
      each URI before the resolver call, and returns the retrieval URI of the target.
4. The conformance harness runs the corpus operation `resolve-profile`. The 102 entries of #85 leave
   `test/conformance/expected-failures.json`.
5. `docs/security.md` and `docs/limits.md` state how the operation uses the resolver and the parse limits.
   `PERFORMANCE.md` gets the time of one resolution of the NIST example of the corpus.
6. The record `openspec/traceability.json` gets one entry for `resolveProfile`, and the statuses of PRR-001 to PRR-050
   and ERR-016.

## Capabilities

### New Capabilities

None. The contract is in the store, and the binding has no local requirement. The change sets `skip_specs: true`.

### Modified Capabilities

None.

## Impact

1. New files: `src/uuid.ts`, `src/canonical-json.ts`, `src/profile-select.ts`, `src/profile-resolution.ts`,
   `src/profile-merge.ts`, `src/profile-modify.ts`, `src/profile-assembly.ts`, `src/profile-model.ts`, and a test file for each of them except `src/canonical-json.ts`,
   whose test file `test/canonical-json.test.ts` exists and changes.
2. Changed source files: `src/backmatter.ts`, `src/reference.ts` and `src/v1/index.ts`.
3. Changed test files: `test/support/adapter.ts`, `test/support/runner.ts`, `test/runner.test.ts`,
   `test/canonical-json.test.ts`, `test/reference.test.ts`, `test/security-notes.test.ts` and
   `test/conformance/expected-failures.json`.
4. Changed documents and scripts: `docs/security.md`, `docs/limits.md`, `DEVELOPING.md`, `PERFORMANCE.md`,
   `scripts/benchmark.ts` and `openspec/traceability.json`.
5. The package gets one new export. The change removes no export and changes no existing signature.
6. No new dependency. The package gets no file system or network access. The only input path is the resolver that the
   caller gives.
7. When this change lands, the badge shows 11 expected failures, which are the cases of #86.
