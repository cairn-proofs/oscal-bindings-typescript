# Design

## Context

See [the proposal](proposal.md#why) for the motivation. These facts of the code shape the design:

1. `parseInput` in `src/parse.ts` is the pipeline of `parse`, `parseFile`, `parseYaml`, `parseYamlFile` and the typed
   parsers. `parseTarget` in the same file calls it for each target of `resolveImport`, `resolveDocumentLink` and
   `checkRemoteConstraints`. `isValid` calls the internal function `read` and then the schema and constraint checks.
2. `read` runs the stages decode, `JSON.parse`, the depth limit, the scan of `checkJsonText` (PRS-020, PRS-023) and
   `rootKeyOf`. `rootKeyOf` in `src/validators.ts` throws the errors for no root key, for two root keys, and the
   `DocumentTypeMismatchError` of a typed parse.
3. `parseYaml` gives the JSON text of `yamlToJson` to `parseInput`. `parseTarget` gives JSON bytes or the JSON text of
   `yamlToJson` to `parseInput`. So `parseInput` cannot tell a YAML input from a JSON input today.
4. `resolveProfile` parses its imports with `parseTargetSchemaOnly` in `src/reference.ts`. That function does not call
   `parseInput`. `resolvedVersion` in `src/profile-assembly.ts` gives the resolution error of PRR-041 for an import of
   another major version.
5. `OSCAL_RELEASE` in `src/generated/release.ts` is the active release, `1.2.3`. `normalizedPath` in `src/location.ts`
   writes a Normalized Path.
6. The schema type of `oscal-version` is `StringDatatype`, with the pattern `^\S(.*\S)?$`. So a value such as `2 ` is a
   schema fault and also has the major number 2.
7. The runner in `test/support/runner.ts` already checks `expected-version-property` for each `parse` case. Each corpus
   case with that field is a `parse` case. The adapter stub `versionProperty: () => undefined` in
   `test/support/adapter.ts` is the only gap.
8. The record cites PRS-020 and PRS-023 on `parse`, `parseYaml`, `parseYamlFile` and `isValid`. `OscalError` cites
   ERR-010.

## Goals / Non-Goals

**Goals:**

1. One place computes the declared version, the major fault and the version property for each parse path.
2. Each error that the pipeline throws after the scan of stage 4 gets the version property when PRS-027 applies.

**Non-Goals:**

1. No change to `parseTargetSchemaOnly` or to the version rule of `resolveProfile` (#104, PRR-041).
2. No new exported name. The type of the member is written inline.
3. No change to `test/support/runner.ts`. It checks the field already (Context item 7).

## Decisions

### D1: A new module `src/oscal-version.ts` holds the version rule

The module exports three functions. They throw nothing.

1. `majorOf(text: string): bigint | undefined`. The leading ASCII digits `/^[0-9]+/` give the integer as a `bigint`.
   A text with no leading ASCII digit gives `undefined` (PRS-025). `bigint` keeps a long digit run exact, as
   `versionOf` in `src/profile-assembly.ts` does.
2. `declaredVersionOf(value: unknown): string | undefined`. When the keys of the object `value` hold exactly one key of
   `rootKeys`, the result is `value[rootKey].metadata["oscal-version"]` when that is a string. In any other case the
   result is `undefined`. A `revisions` entry is never read (PRS-025.03). The function checks each step for a plain
   object, so a value that fails the schema does not throw.
3. `versionFault(rootKey: string, declared: string | undefined): FailureEntry | undefined`. It gives an entry when
   `majorOf(declared)` is defined and is not `majorOf(OSCAL_RELEASE)`. The location is
   `normalizedPath([rootKey, "metadata", "oscal-version"])`. The one message is
   `the major version of the oscal-version <declared> is not the major version of the release <OSCAL_RELEASE>`.

A new module keeps `src/parse.ts` a pipeline of stages and gives the rule its own unit tests. The alternative, private
functions in `src/parse.ts`, makes the major-number cases testable only through a full parse.

### D2: The shape of the member `version`

`OscalError` gets `readonly version: { declared: string; active: string } | undefined`. The constructor gets a fourth
optional parameter `version`. `ParseError` gets `version` in its `options`. `DocumentTypeMismatchError` gets a third
optional parameter `version`. The member is `undefined` when the error does not carry the property. The source is
decision 1 of the decision comment of #102. The member goes on `OscalError` because ERR-010 makes a property
independent of the category. A caller tests the property with `error.version !== undefined`, as with `limit`.

The type stays inline and gets no exported alias. An alias would be a new exported name, which needs an entry in the
record (SRF-003), and decision 6.2 of #102 gives the record no new entry.

### D3: The version property is computed in `read`, after the scan

`read(input, expected, json)` gets the flag `json: boolean`. After `checkJsonText`, it computes:

1. `declared = declaredVersionOf(value)`.
2. `version = json && declared !== undefined && declared !== OSCAL_RELEASE ? { declared, active: OSCAL_RELEASE } :
   undefined`. The comparison is the exact text (PRS-027 item 2).
3. `rootKey = rootKeyOf(value, expected, version)`. `rootKeyOf` gets a third optional parameter and passes it to
   `DocumentTypeMismatchError`.

`read` returns `{ value, rootKey, declared, version }`. The three conditions of PRS-027 then hold by the order of the
stages:

1. A decode error, a `JSON.parse` error and a fault of `checkJsonText` come before step 2, so they carry no property.
2. The depth limit comes before step 2. The `alias-expansion` limit is in `yamlToJson`, and a YAML input has
   `json = false`. So no error that identifies a limit carries the property.
3. An input with no root key or with two root keys has no declared version, so its error carries no property.

The pipeline owns this invariant, not the `OscalError` constructor, because only the pipeline knows the input form.
The constructor accepts both `limit` and `version` and checks neither.

`parseInput(input, expected, json = true)` passes the flag. `parseYaml` passes `false`. `parseTarget` passes `true` for
its JSON branch and `false` for its YAML branch. `isValid` passes `true`. Its result does not depend on the flag.

### D4: The mismatch comes first and carries the property

A typed parse of a document of another type throws the `DocumentTypeMismatchError` in `rootKeyOf`, before the schema
check, as today. The error carries `version` from D3, because ERR-005 makes the mismatch a parse error, so PRS-027
applies to it. So `read` computes the version
before `rootKeyOf`, and `declaredVersionOf` finds the root key by itself.

### D5: The version entry is the first entry of the schema failure

`parseInput` runs the schema stage in this way:

1. `fault = versionFault(rootKey, declared)`.
2. When `fault` is `undefined` and `passes(failFast)` is true, the stage passes.
3. Otherwise `entries = passes(failFast) ? [] : collectSelected(full, value)`. When `fault` is defined, the result is
   `fault` and then `entries`. When an entry of `entries` has the location of `fault`, it is removed from `entries`, and
   its messages follow the message of `fault` in one entry. A value is one fault (PRS-021 item 1).
4. The stage throws `new ParseError(message, failures, { version })`. The message is
   `the <rootKey> document is not valid at <n> fault(s)`.
5. A document with a schema fault or with the version fault gets no constraint check (PRS-015). The constraint stage
   throws its `ParseError` with `{ version }` too (decision 5 of #102).

The first place comes from decision 2 of #102. The binding has no entry limit (`docs/limits.md`), so no entry is cut.

`isValid` returns false when `versionFault` gives an entry. It does not compute the entry list.

### D6: The test adapter

`versionProperty` in `test/support/adapter.ts` returns `{ declared: error.version.declared, release:
error.version.active }` for an `OscalError` with a defined `version`, and `undefined` otherwise. The corpus names the
member `release` (decision 1.2 of #102).

### D7: The record and the docs

1. `requirements` of `openspec/traceability.json` sets PRS-025, PRS-026 and PRS-027 to `implemented`.
2. The entries `parse`, `parseYaml` and `parseYamlFile` cite PRS-025, PRS-026 and PRS-027. The entry `isValid` cites
   PRS-025 and PRS-026. This is the set of entries that cites PRS-020 today (Context item 8). `OscalError` cites ERR-010
   already. No entry is added.
3. `docs/limits.md` item 3 states that an error with a limit carries no version property.
4. `docs/security.md`, note "A valid document is not an authentic document". In the Risk paragraph, change "a false
   `oscal-version`" to "a false `oscal-version` of major number 1". In item 1 of "What to do", state that a parse
   rejects an `oscal-version` whose major number is not 1, and accepts each other value, so the value stays a claim.
   `test/security-notes.test.ts` pins the claim, as its header requires. Its two tests that use `0.0.1-forged` (lines
   208 and 214) now use `1.0.0-forged`, because the major number 0 is rejected. The first test also asserts that
   `isValid` is false for a document with `2.0.0`.
5. The TSDoc of `OscalError.version`, `parse`, `parseYaml`, `isValid` and the typed parsers states the rule.
6. The binding checker with `--write` and `--results` refreshes `badge` and `corpus` (DEVELOPING.md step 7).

### Error handling

Each failure below is a `ParseError` that the operation throws, or `false` from `isValid`. None is logged, because the
binding has no logger. None is fatal to the process.

| Input | Error | Entries | `version` |
|---|---|---|---|
| JSON, major number not 1 | `ParseError` | version entry first, then schema entries | set unless text is `1.2.3` |
| JSON, major 1 or no major number, other fault | `ParseError` | schema or constraint entries | set unless text is `1.2.3` |
| JSON, typed parse of another type | `DocumentTypeMismatchError` | none | set unless text is `1.2.3` |
| JSON, no declared version | as today | as today | `undefined` |
| JSON, not JSON, repeated key, lone surrogate, depth limit | as today | none | `undefined` |
| YAML, any of the inputs above | as for JSON | as for JSON | `undefined` |
| `isValid`, major number not 1 | returns `false` | none | none |

A non-string `oscal-version` is no declared version. It is a schema fault as today and gives no version entry.

### Testability

1. Unit tests of `src/oscal-version.ts`: the values of PRS-025.01 and PRS-025.02, a long digit run, and
   `declaredVersionOf` for a `revisions` entry, a missing `metadata`, a non-string value and two root keys.
2. Unit tests in `test/parse.test.ts`: the version entry comes first with other faults, one merged entry for `2 `, no
   constraint entry with the version fault, the property on a constraint failure of a `1.2.2` document, the property on
   a typed mismatch and its absence for `1.2.3`, the absence for the depth limit, a repeated key and a lone surrogate,
   `isValid` false, and `parseFile`.
3. Unit tests in `test/yaml.test.ts`: `parseYaml` rejects `2.0.0` with the version entry and no property. A YAML target
   of `parseTarget` carries no property, and a JSON target carries it. The corpus has no YAML case (decision 4 of #102).
4. A unit test in `test/errors.test.ts`: `version` is `undefined` by default and holds the value that the constructor
   gets.
5. The conformance corpus covers PRS-025 to PRS-027, ERR-002 and ERR-010 through the five cases of #102 and the cases
   that pass today.

## Risks / Trade-offs

1. [A caller parses OSCAL 2.x documents today] → The change is marked **BREAKING** in the proposal, as the release notes
   of the contract mark it.
2. [`resolveProfile` imports skip the version rule of PRS-026] → PRR-041 requires a resolution error there, and
   `resolvedVersion` gives it. #104 owns that path.
3. [A new optional constructor parameter of `OscalError` changes a public signature] → The parameter is last and
   optional, so each existing call stays valid.
