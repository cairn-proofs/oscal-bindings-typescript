# Design

## Context

See [proposal.md, Why](proposal.md#why). These facts shape the approach.

1. #87 is closed. The maintainers kept the evaluator of the package. So the constraint part of this change edits
   `src/constraints.ts`, and no file of `evaluator/javascript/` of the archive enters the repository.
2. Schema failures. `src/parse.ts` calls `collectSelected` of `src/validators.ts` for a document that fails the
   fail-fast check. `collectSelected` applies the nested-union selection of PRS-014 to the Ajv errors, then calls
   `toEntries`. `toEntries` is the only owner of the location rules. It appends the member name to `instancePath` for
   the keywords `required` and `additionalProperties`. It then merges the messages of one location into one entry.
   `validateElement` calls `collect`, which skips the nested-union selection.
3. `rootKeyOf` throws a `ParseError` with one entry at `location: ""` for an input with two or more root keys.
4. Constraint failures. The evaluator walks each document once and builds one frame `F` for each container. A frame
   holds its key `k` as `string | number`, so the frame chain tells an index from a member name. `pointerOf` writes a
   JSON Pointer from the chain and caches it in `F.path`. `ConstraintFailure.location` holds that pointer.
   `evaluateElement` runs the element queries on `[value]`, cuts the `/0` of the wrapper and, for a list item `i`,
   adds `/i`.
5. For `is-unique`, a `Set` of keys marks each node after the first with the same key as a failure, in the order of the
   query. For `index`, the nodes with the same key are in the order of the entries and of the query, and each node
   after the first fails.
6. The YAML reader asks `typeErrors` for the JSON Pointer of each `type` error, and uses it only to find the scalar
   that it converts. The entries of a `parseYaml` error come from the JSON pipeline (YML-005).
7. The schema uses these Ajv keywords that can fail: `type`, `enum`, `pattern`, `minItems`, `minimum`, `required`,
   `additionalProperties`, `anyOf`, `oneOf` and `datatype-grammar`. Only `required` and `additionalProperties` name a
   member in their parameters.
8. A spike on a scratch copy of `src/` checked this design. The 273 listed cases of #80 and #81 passed, and every case
   that passes today still passed. On the benchmark, each row of "Parse, valid input" stayed within 2% of allocation.
   The row `many-failures` (101 entries) of "Parse, invalid input" rose about 55% in time.

## Goals / Non-Goals

**Goals:**

1. Each entry of a `ParseError`, a `BuilderError` and an `ElementValidationResult` has a Normalized Path as its
   location, as PRS-015, PRS-021, ELV-005, ELV-006, CNS-023 and CNS-024 state.
2. One entry for each schema fault, as PRS-021 and PRS-022 state.
3. The order of CNS-026 decides which node with a repeated key gives no failure.
4. A valid document does no new work.

**Non-Goals:**

1. A new public name, a new field or a new type for `FailureEntry.location`. The type stays `string`.
2. A change to the selection logic of PRS-013 and PRS-014 in `selectedErrors`.
3. A change to the order of the entries in an error. The contract and the corpus do not fix that order.
4. A change to the version in `package.json`.

## Decisions

### D1: One module writes and compares locations

A new module `src/location.ts` holds three exports. It imports nothing.

1. `type Segment = string | number`. A string is a member name. A number is an array index.
2. `normalizedPath(segments: readonly Segment[]): string`. It writes `$`, then `[n]` for an index and `['name']` for a
   name.
3. `compareLocations(a: readonly Segment[], b: readonly Segment[]): number`. It returns a negative number when `a`
   comes first, zero for equal lists, and a positive number when `b` comes first.

The module is not exported from `src/v1/index.ts`. Both `src/validators.ts` and `src/constraints.ts` use it, so the
two kinds of failure cannot write a location in two formats.

Alternatives:

1. A Normalized Path from the JSON Pointer string. In `/a/0`, the token `0` can be an index or a member named `"0"`. The
   pointer alone cannot tell them apart. Rejected.
2. Compare the text of two Normalized Paths. The text puts `[10]` before `[2]`, and the escapes change the order of
   names. Rejected.

### D2: The escape rules of a name

`normalizedPath` escapes a name as RFC 9535, section 2.7 states:

1. U+0008, U+000C, U+000A, U+000D and U+0009 become `\b`, `\f`, `\n`, `\r` and `\t`.
2. `'` becomes `\'`, and `\` becomes `\\`.
3. Each other character from U+0000 to U+001F becomes `\u00` and two lowercase hex digits, for example `\u001f`.
4. Each other character stays as it is. This includes `"`, U+007F and each character outside the Basic Multilingual
   Plane.

A test with one regular expression, `/[\u0000-\u001f'\\]/`, runs first. A name with no match is written with no
replace call. The spike showed this fast path keeps the cost of an invalid document low. An index is written as a
decimal integer with no sign.

### D3: The order of two locations

`compareLocations` reads the two lists from the start. The first pair of segments that differ decides, as CNS-026
states:

1. Two indexes compare as numbers, so 2 comes before 10.
2. Two names compare by Unicode code point. The function finds the first code unit `i` that differs. When `i > 0`, the
   unit at `i - 1` is a high surrogate (U+D800 to U+DBFF), and the unit at `i` in `a` or in `b` is a low surrogate
   (U+DC00 to U+DFFF), it moves `i` back by one. When neither unit at `i` is a low surrogate, the shared high surrogate
   is a lone one, and `i` stays. It then returns
   `a.codePointAt(i) - b.codePointAt(i)`. A name that is a prefix of the other name comes first.
3. A list that is a prefix of the other list comes first.
4. An index comes before a name. Two nodes of one input cannot differ this way, because equal prefixes name one
   container. The rule only keeps the function total.

The `<` operator on JavaScript strings compares UTF-16 code units. It puts U+1F600 (`D83D DE00`) before U+FF5E, and
CNS-026.03 requires the reverse. `codePointAt` gives the code point of a pair, and the value of a lone surrogate. So the
rule also holds for a name with a lone surrogate, which an element value from a caller can hold. The function
allocates nothing.

Alternative: compare the UTF-8 bytes. The order is the same, but each comparison then encodes two strings. Rejected.

### D4: Schema faults in `src/validators.ts`

`toEntries(errors, root, prefix)` stays the only owner of the location rules. `collect(full, value)` and
`collectSelected(full, value, prefix = [])` pass the value that they validated as `root`.

1. **The fault of an error.** An error of `required` is the fault "member `params.missingProperty` is absent" of the
   object at `instancePath`. An error of `additionalProperties` is the fault "member `params.additionalProperty` is not
   defined" of that object. Every other error is the fault of the node at `instancePath` (PRS-021 items 1 and 4). So a
   value that fails `pattern` and `datatype-grammar` is one fault. The fault key is `instancePath` for the last group.
   For the first two groups it is `instancePath`, U+0000, a letter for the keyword, U+0000 and the member name. Each
   object of the schema sets `additionalProperties` to false. So a pointer of Ajv holds only schema property names and
   indexes, and it cannot hold U+0000.
2. **The entries.** One entry for each fault key, in the order of the first error of the fault. The messages of an
   entry are the messages of its errors, in the order of the errors. Two errors with the same fault key merge. This
   happens for one absent member that two branches of an `anyOf` require.
3. **The location.** The location is the node at `instancePath`, with no member name appended. A private function
   `pathAlong(root, pointer, prefix)` in `src/validators.ts` converts the pointer. It splits the pointer at `/`,
   decodes `~1` and then `~0` in a token that holds `~`, and walks `root`. When the current node is an array, the
   token is the index `Number(token)`. Otherwise the token is a name, and the walk moves to the own property of that
   name, or to `undefined`. The result is `prefix` followed by the segments. `normalizedPath` writes it.
4. **The message of an undefined member.** Ajv writes `must NOT have additional properties`, with no name. The
   location now names the object, so two undefined members would give two entries that a caller cannot tell apart.
   `toEntries` writes `must NOT have the additional property <name>` in place of the Ajv message. `<name>` is
   `JSON.stringify(params.additionalProperty)`. The message of `required` already names the member
   (`must have required property 'title'`), so it stays.
5. **Elements.** `validateElement` calls `collectSelected(validators.full, value, [0])` in place of `collect`. The
   prefix `[0]` makes each location start with `$[0]`, as ELV-006 and CNS-024 state. `collectSelected` applies
   PRS-014 to the element, as ELV-006 requires. The selection code already works on any validate function of the
   collecting Ajv instance, and the spike passed `element/parameter-select-out-of-set` with it. `collect` stays for
   its tests in `test/validators.test.ts`. It passes the prefix `[]`.
6. **The root.** `rootKeyOf` writes `location: "$"` for an input with two or more root keys.

`selectedErrors` and `ownerOf` keep their JSON Pointer logic, because they compare `instancePath` strings of Ajv. They
change nothing in an entry. Only `toEntries` writes a location.

Alternative: validate `[value]` for an element, so that Ajv gives the `/0` itself. The element validators are compiled
for the element node, not for an array of it. Rejected.

### D5: The YAML reader keeps its internal pointer

`typeErrors` and `convert` in `src/yaml.ts` keep the JSON Pointer of `TypeLocation`. The pointer never reaches a
caller. `convert` uses it only to find the scalar, and a string key finds an array item too. The entries of a
`parseYaml` error come from `parseInput` on the JSON text, so they get the Normalized Path with no YAML change. The
issue comment of #81 asks for a change here. This design does not make it, because no YAML entry has a location that
the JSON pipeline did not write. The tests in `test/yaml.test.ts` assert the Normalized Path of the YAML entries.

### D6: Constraint failures in `src/constraints.ts`

1. **Segments.** `F.path` becomes `Segment[]`. `pathOf(f)` replaces `pointerOf(f)`. It returns `[]` for the root, and
   otherwise `[...pathOf(f.up), f.k]`, and caches the result in `F.path`. Only a failure and a sort call it, so a
   valid document builds no path.
2. **The failure.** `ConstraintFailure` holds `path: readonly Segment[]` in place of `location: string`. The new name
   tells the list from the text of `FailureEntry.location`. `add(i, path, key)` deduplicates by
   `JSON.stringify([i, path, key ?? null])`. JSON writes `0` and `"0"` differently, so an index and a name stay apart.
   The error for an entry with no `id` writes `normalizedPath(path)`.
3. **`is-unique`.** The first loop over the targets of a context keeps the `Set` of keys. A key that is in the set
   goes into a second set `repeated`, which the loop makes on the first repeat. With no repeat, the entry is done, as
   today. With a repeat, a second loop over the targets collects the targets of each repeated key, in a
   `Map<string, F[]>`. Each list is sorted by `compareLocations(pathOf(a), pathOf(b))`. Each target after the first
   gives one failure. A target that gives one key two times appears two times in its list, and the second occurrence
   fails, as today.
4. **`index`.** After all entries ran, each key of an index with two or more nodes gets its node list sorted by the
   location of the node. Each node after the first gives one failure, with the `id` of the entry that added the node.
   A list with one node is not sorted.
5. **Other kinds.** `index-has-key`, `expect`, `matches`, `allowed-values` and `has-cardinality` keep their logic.
   They pass `pathOf(...)` in place of `pointerOf(...)`.
6. **Elements.** `evaluateElement` no longer cuts the wrapper. The path of a failure on `[value]` already starts with
   `0`. For a list item `i`, the path becomes `[0, i, ...path.slice(1)]` (CNS-023). Every failure path on a wrapper
   starts with `0`, because `runSegs` returns no node for a query of `$` alone.
7. **The text.** `constraintEntries` writes `location: normalizedPath(path)` for each failure.

Alternative for item 3: a `Map<string, F | F[]>` in the first loop. The spike measured an allocation rise of 2.1% to
2.4% on three valid rows with it. The lazy second loop gave no rise above 2%. It calls `keysOf` again for each target,
but only for an entry that already fails.

### D7: The cost gate

1. On one quiet machine, run `npm run bench -- --json tmp/base.json` on the unchanged tree, then
   `npm run bench -- --baseline tmp/base.json` on the change. Repeat the pair three times, back to back.
2. For each row, calculate the mean of the three median rises and the mean of the three "Allocated/op" rises.
3. Each row of "Parse, valid input" must have a mean allocation rise of 2% or less and a mean median rise of 10% or
   less. These are the limits at which `PERFORMANCE.md` calls a change real.
4. Each row of "Parse, invalid input" must have a mean median rise of 75% or less. The spike measured about 55% for
   `many-failures`.
5. A row above a limit stops the change. The implementer reports the numbers and does not tune further without a
   decision.

The table goes in the pull request description. `PERFORMANCE.md` does not change
([proposal.md, Impact](proposal.md#impact)).

### D8: The record

1. PRS-015, PRS-021, PRS-022, ELV-005, ELV-006, CNS-023, CNS-024 and CNS-026 get the status `implemented`. D9 of the
   archived change `2026-12-10-adopt-spec-0-11-runner-and-record` made them `not-implemented` because #80 and #81 own
   them (rule 2). No case that stays in the list cites one of them.
2. PRS-006, PRS-013, PRS-014, ERR-003, CNS-013 and CNS-014 stay `implemented`. The exception of that D9 rule 1 no
   longer applies, because no listed case has the owner #80 or #81. Their cases now pass.
3. New citations in `operations`:
   1. `parse`, `parseYaml` and `parseYamlFile`: PRS-015, PRS-021, PRS-022, CNS-024 and CNS-026.
   2. `isValid`: PRS-015.
   3. `validateElement`: ELV-005, ELV-006, CNS-023, CNS-024 and CNS-026.
   4. `FailureEntry`: PRS-021 and CNS-024.
   5. `ParseError`: PRS-015 and PRS-022.
   6. `ElementValidationResult`: ELV-005 and ELV-006.
4. The builders keep BMB-005. The typed parsers, `parseFile` and `OscalDoc` keep their entries, as they did for
   PRS-020.
5. The `corpus` member and the `badge` come from the checker with `--write`, as `DEVELOPING.md` states. The count of
   expected failures drops from 444 to 171.

### D9: Comments and documents

1. `FailureEntry` in `src/errors.ts`: `location` is "The RFC 9535 Normalized Path of the failing node. For an element,
   the path is in the array that holds only the element, so it starts with `$[0]`." The comment of the interface says
   "one entry for each fault" in place of "one entry for each failing location". `messages` holds "the messages of
   that fault". The comments of `ParseError.failures`, `BuilderError.failures` and
   `ElementValidationResult.failures` get the same words.
2. The comments of `toEntries`, `collect`, `collectSelected`, `pathOf`, `evaluateElement` and `ConstraintFailure` cite
   PRS-021, PRS-022, CNS-023, CNS-024 or CNS-026, as each applies.
3. `README.md`: the example output becomes `$['catalog']['metadata']` with the message of the absent member, and
   `$['catalog']['metadata']` with `must NOT have the additional property "oscal_version"`. The edit follows the
   README rules of the binding notes in `AGENTS.md`.
4. `docs/limits.md`: "one entry for each failing schema location" becomes "one entry for each fault of the schema".
5. `docs/security.md`, note "Size and time": "builds one failure entry for each bad location" becomes "builds one
   failure entry for each fault". Note "Error text": a location now holds only schema names and indexes, and the
   message of an undefined member holds its name. So the risk sentence says that `failures[].messages` carries keys
   and values of the input. The list "What to do" still names `failures[].location`, so the advice does not depend on
   the schema. The test of that note in `test/security-notes.test.ts` still passes, because the message holds the
   key.

## Validation and error handling

The new code has no input from a caller other than the values that already pass the existing checks. No operation
gets a new failure.

| Operation | Input | Failure | Recoverable | Caller gets | Log |
|---|---|---|---|---|---|
| `normalizedPath` | segments of a walk or a frame | none | n/a | a string | none |
| `compareLocations` | two segment lists | none (D3.4) | n/a | a number | none |
| `pathAlong` | Ajv pointer, checked value | a token past a primitive | yes: a name | segments | none |
| `toEntries` | Ajv errors | none | n/a | entries | none |
| `Manifest.evaluate` | a schema-valid value | an entry with no `id` fails | no | `Error` (D6.2) | none |

The binding writes no log. A bug in the new code can throw a `TypeError`. `parse` does not catch it, so it shows as a
programming error and not as a `ParseError`. `isValid` still returns false.

Invariant owners:

1. `src/location.ts` owns the text and the order of a location. No other module writes `$`, `['` or `[n]`.
2. `toEntries` owns the schema fault rules of PRS-021 and PRS-022, because it is the only place that sees the Ajv
   keyword and the value together.
3. `Manifest.evaluate` owns the order of CNS-013 and CNS-014, because only it sees all nodes of a key.
4. The prefix `[0]` of an element comes from the caller of `toEntries` (`validateElement`) and from the wrapper array
   of `evaluateElement`. Both know that the input is an element.

## Edge cases

1. A member named `"0"` in an object gives `['0']`. Index 0 of an array gives `[0]`.
2. A member name with `~` or `/` comes from Ajv as `~0` or `~1`. The walk decodes it. A member name with `'`, `\` or a
   control character gets the escapes of D2.
3. A member named `__proto__` that the schema does not define gives the location of its object, and the message names
   `"__proto__"`. The walk reads only own properties, so it never follows the prototype.
4. An empty member name gives `['']`.
5. Two absent members of one object give two entries with one location (PRS-022.01). One absent member that two
   `anyOf` branches require gives one entry.
6. An object that lacks a member and holds an undefined member gives two entries with one location.
7. A fault at the root of a document gives `$`. A fault at the root of an element gives `$[0]`.
8. Indexes 2 and 10 with the same key: the node at 2 gives no failure.
9. Names U+FF5E and U+1F600: U+FF5E comes first. Names `a` and `B`: `B` comes first.
10. A node inside an earlier node: `$['catalog']['controls'][0]['controls'][0]` comes before
    `$['catalog']['controls'][1]` (CNS-014.04).
11. Three `is-unique` targets with one key give two failures, at the second and the third in location order.
12. A single-or-many element that is one item, not a list, gives `$[0]...`. A list gives `$[0][i]...`.
13. A failure of `has-cardinality` at the context node of a list item `i` gives `$[0][i]`.

## Testability

1. Unit tests of `src/location.ts` in `test/location.test.ts`: each escape of D2, the fast path, an index, an empty
   name, each scenario of CNS-026, a name pair that differs after a shared high surrogate, a lone surrogate, a name pair that
   differs after a shared lone high surrogate (`\uD800A` and `\uD800B`), equal
   lists and the index-before-name rule. The tests must fail when a scratch copy compares names with `<`.
2. Tests of `toEntries` through `collect` and `collectSelected` in `test/validators.test.ts`: PRS-021.01 to .04,
   PRS-022.01, PRS-013.01, PRS-014.01, the message of an undefined member, a member named `"0"`, a name with `~`, `/`
   and `'`, and edge cases 5 and 6.
3. Tests of the evaluator in `test/constraints.test.ts`, with small manifests as the file already builds them:
   1. An `is-unique` entry whose target query `['b','a']` selects `b` before `a`. The failure is at `b`.
   2. An index whose nodes are at indexes 2 and 10. The failure is at 10.
   3. An index with a node inside an earlier node (CNS-014.04).
   4. `evaluateElement` paths `[0, 1, "x"]` for a list and `[0, "x"]` for one item.
   The tests must fail when a scratch copy keeps the query order, or sorts by the text of the location.
4. Tests in `test/validate-element.test.ts` for ELV-005.03, ELV-005.04 and ELV-006.01 to .04. Tests in
   `test/parse.test.ts` for the root `$`. Tests in `test/yaml.test.ts` and `test/backmatter.test.ts` assert the
   Normalized Path.
5. The conformance test runs the 273 cases once their entries leave the list.
6. The cost gate of D7 is a manual check with `npm run bench`.

## Risks / Trade-offs

1. [A caller parses the old pointer text] → The proposal marks the change **BREAKING**. The release notes of the next
   release state the new format. The type stays `string`, so the compiler does not warn. The README example shows the
   new text.
2. [The fault rule merges two faults of one node that a later corpus counts apart] → D4 follows PRS-021 item 1 and
   item 4. The spike passed every case of the corpus with it. A new corpus case that disagrees fails the conformance
   test.
3. [The invalid path costs more] → D7.4 sets a limit. `docs/security.md` already tells a caller to cap the entries
   that it returns.
4. [The message of an undefined member now holds input text] → `docs/security.md` already treats
   `failures[].messages` as untrusted. `JSON.stringify` escapes each control character of the name.
5. [The second loop of `is-unique` calls `keysOf` two times for each target] → It runs only for an entry that fails.

## Migration Plan

1. The change adds no export and no data. A revert of the commit is the rollback.
2. The release is a separate step. The release gate fails while `expected-failures.json` has an entry, and #84, #85 and
   #86 own 171 entries. The release that ships this change states the format change in its notes.
