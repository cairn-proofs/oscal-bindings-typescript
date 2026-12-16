# Proposal

## Why

This change implements #102, part of the move to `0.13.0+oscal.1.2.3` (#101). The pinned contract makes a document of
another OSCAL major version a parse error (PRS-025, PRS-026). It also adds the version property to a parse error
(PRS-027, ERR-010). Today the binding accepts a document of any `oscal-version`, and no error carries the version
property. Five corpus cases fail, and `test/conformance/expected-failures.json` lists them under #102.

## What Changes

1. **BREAKING**: each parse operation rejects a document whose declared version has another major number than the
   active release `1.2.3`. The release notes of `0.13.0+oscal.1.2.3` mark this rule as breaking. The operations are
   `parse`, `parseFile`, `parseYaml`, `parseYamlFile`, the typed parsers, `isValid`, and the parse of a target of
   `resolveImport`, `resolveDocumentLink` and `checkRemoteConstraints`. `isValid` returns false for such a document.
2. The wrong major version is a fault of the schema. It gives one entry at the location of the declared version. The
   entry is the first entry of the parse error. A document with this fault gets no constraint entry.
3. `OscalError` gets the member `version`, with the type `{ declared: string; active: string } | undefined`. It is
   `undefined` when the error does not carry the version property, as the member `limit` is today.
4. A parse error of a JSON input carries the version property when the input has no fault of PRS-020 or PRS-023, the
   parse error identifies no limit, and the declared version is not the text `1.2.3`. A parse error of a YAML input
   never carries the property.
5. A typed parser that reads a document of another type reports the document-type mismatch first, as it does today.
   That error carries the version property when the conditions of item 4 are true, because ERR-005 makes the
   mismatch a parse error, so PRS-027 applies to it.
6. The test adapter reads the member `version` and maps `active` to the corpus name `release`.
7. The five `parse/oscal-version-*` cases leave `test/conformance/expected-failures.json`.
8. `openspec/traceability.json` sets PRS-025, PRS-026 and PRS-027 to `implemented`, cites them in the entries of the
   parse operations, and gets a new `badge` and a new `corpus` member.
9. `docs/` states the version rule and the version property.

## Capabilities

### New Capabilities

None. The contract is in the store, and the binding has no local requirement. The change sets `skip_specs: true`.

### Modified Capabilities

None.

## Impact

1. Changed source: `src/parse.ts`, `src/errors.ts` and `src/validators.ts`. A new module `src/oscal-version.ts` holds
   the version rule.
2. Changed tests and data: `test/support/adapter.ts`, `test/oscal-version.test.ts` (new), `test/parse.test.ts`,
   `test/yaml.test.ts`, `test/errors.test.ts`, `test/security-notes.test.ts`, `test/conformance/expected-failures.json`
   and `openspec/traceability.json`. Changed docs: `docs/limits.md` and `docs/security.md`.
3. Public API: one new member, `OscalError.version`. The entry point exports no new name, so the record needs no new
   operation entry. The record lists exported names, not the members of a class (decision 6.2 of #102).
4. A caller that parses a document of OSCAL 0.x or 2.x now gets a `ParseError`. A caller that subclasses `OscalError`
   gets a new member.
5. Out of scope: the `resolve-profile/*` cases of #104, and the version rule of profile resolution. `resolveProfile`
   parses its imports with its own schema-only parse, and PRR-041 makes another major version of an import a
   resolution error there, not a parse error.
