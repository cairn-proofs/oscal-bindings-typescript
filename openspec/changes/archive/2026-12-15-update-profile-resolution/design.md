# Design

## Context

See [the proposal](proposal.md#why) for the motivation. These facts of the code and of the corpus shape the design:

1. The seven listed cases fail for these reasons, from a run of each case without the list:
   1. `custom-two-sources` (PRR-032.03): `customGroup` in `src/profile-merge.ts` copies only the first included group
      with the `id`, because `sourceFor` uses `find`.
   2. `nested-order` (PRR-033.05): `insertInto` sorts only its top-level controls. `build` keeps the nested controls in
      `keep` order.
   3. `prune-group` (PRR-046.04): `visitRoots` in `prune` of `src/profile-assembly.ts` makes each control a root, and a
      group only when it has `keep` `always`.
   4. `title-param` (PRR-052.02): `addInside` in `src/profile-modify.ts` gives the `title` to a param. The result then
      fails the catalog schema, and the operation rejects with a `ResolutionError`.
   5. `title-after` (PRR-052.03): `addBeside` gives the `title` to the parent of the target.
   6. `version-bad` (PRR-027.04): `versionOf` in `src/profile-assembly.ts` throws a `ResolutionError` for each value
      that is not `MAJOR.MINOR.PATCH`.
   7. `major-schema-fault` (PRR-041.04): `parseTargetSchemaOnly` in `src/reference.ts` throws the `ParseError` of the
      schema check. The major check is in `resolvedVersion`, which runs after all imports.
2. The corpus cases of PRR-003, PRR-029, PRR-038 and PRR-051 pass today. PRR-053 has no corpus case (item 2.3). The code meets each of them:
   1. PRR-003: `resolveImportTarget` sets `schemaOnly: true`, so `parseTargetSchemaOnly` does no constraint check.
   2. PRR-029: `resourcesOf` replaces a resource at the index of the earlier resource.
   3. PRR-038 and PRR-053: `referencesIn` reads an insert marker only in a member of `markupProperties`.
      `markupProperties` holds each name whose schema type is `MarkupLine` or `MarkupMultiline`. The corpus case
      `resolve-profile/marker-prop` cites PRR-038.04. No corpus case cites PRR-053. The existing test of
      `test/profile-model.test.ts` named "no name is markup in one definition only" asserts only that six names are in
      `markupProperties`. It does not test a name of mixed status, and it does not test `value`. Task 5.2 adds the
      tests (D9).
   4. PRR-051: `modify` builds `firstParam` before it applies any `alter`, and applies all `set-parameters` first. So a
      `set-parameter` cannot find a param that an `alter` adds, and a `remove` sees the params as the
      `set-parameters` leave them.
3. `src/oscal-version.ts` (#102) exports `declaredVersionOf`, `majorOf` and `versionFault`. `versionFault(rootKey,
   declared)` gives an entry when the declared version has a major number that is not the major number of `1.2.3`.
4. `parseTargetSchemaOnly` runs these stages: decode, `JSON.parse`, the depth limit, `checkJsonText` (repeated key and
   lone surrogate), `rootKeyOf` (no root key, two root keys, type mismatch), and the schema check. A YAML target first
   goes through `yamlToJson`, which applies the `alias-expansion` limit. Only `resolveImportTarget` uses this function.
5. The archives of 0.12.0 and 0.13.0 have the same bytes in `metaschema/` and `schemas/` (Context item 1 of
   `move-spec-pin-to-0-13-0`). The test "each model-order row holds the member set of its schema definition" passes on
   the 0.13.0 pin.

## Goals / Non-Goals

**Goals:**

1. Each `resolve-profile` corpus case passes, and `test/conformance/expected-failures.json` is `{}`.
2. Each fix changes the functions that Context item 1 names, and D2 adds the major check to `resolveProfile`. No module
   is added.

**Non-Goals:**

1. No code change for PRR-003, PRR-029, PRR-038, PRR-051 and PRR-053 (Context item 2). Source: Work item 1 of #104
   asks for a code change where the code does not meet the item. The passing corpus cases show that the code meets
   PRR-003, PRR-029, PRR-038 and PRR-051. For PRR-053 the tests of D9 show it.
2. No new unit test for PRR-003, PRR-029, PRR-038 and PRR-051. Source: the corpus cases of Context item 2 test them,
   and the project rule asks for the smallest change. PRR-053 has no corpus case, so D9 adds its tests.
3. No change to `resolveImport`. Source: item 3 of #104.
4. No change to `docs/`. No file of `docs/` states the version rule or the title rule of profile resolution.
5. No new release and no change to `package.json`. The pin move (#101) puts the release in a later pull request.

## Decisions

### D1: The comparable versions of PRR-027

`src/profile-assembly.ts` replaces `VERSION`, `versionOf` and `resolvedVersion`:

1. `COMPARABLE = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/`. It holds only ASCII digits, so `\d` is not
   used.
2. `comparableOf(value: unknown): Version | undefined` gives the three parts as `bigint` for a string that matches
   `COMPARABLE`. It gives `undefined` for each other value, also for a value that is not a string. It throws nothing.
3. `resolvedVersion(profile, imports)` reads the `oscal-version` of the profile and of each import, keeps the
   comparable values, and takes the highest by `compareVersions`. It returns `OSCAL_RELEASE` when no value is
   comparable or when the highest is above `OSCAL_RELEASE`. Otherwise it returns the text of the highest. It throws
   nothing.

The major check leaves `resolvedVersion` (D2). A value with no leading zero has one text for each version. So two
equal versions have the same text, and the result does not depend on which one is first.

### D2: The major check of PRR-041 runs before the parse error and before the imports

`src/oscal-version.ts` gets two exports, and `versionFault` uses them, so the rule and its text stay in one place:

1. `otherMajor(declared: string | undefined): boolean` is true when `declared` is defined, has a major number, and
   that number is not the major number of `OSCAL_RELEASE`.
2. `otherMajorMessage(declared: string): string` gives `the major version of the oscal-version <declared> is not the
   major version of the release <OSCAL_RELEASE>`, the text that `versionFault` writes today.

`versionFault` is not used here, because it needs a root key to write a location, and a `ResolutionError` carries no
location. The check has two places. Each computes `declared = declaredVersionOf(value)` on the wrapper, and throws
`new ResolutionError(otherMajorMessage(declared))` when `otherMajor(declared)` is true:

1. `parseTargetSchemaOnly` in `src/reference.ts`, after `checkJsonText` and before `rootKeyOf`. This covers each
   imported catalog and each imported profile, also a nested one.
2. `resolveProfile` in `src/profile-resolution.ts`, after `argumentsOf` and the `AccessError` for a document that is
   not a profile, and before `resolveBody`. `value` is the profile argument.

The order follows from PRR-041. The rule excepts a limit of PRS-010, a repeated key (PRS-020) and a lone surrogate
(PRS-023), so those stages come first. The depth limit, `alias-expansion` and `checkJsonText` all run before the check.
The other parse failures come after the check, or have no declared version:

1. A type mismatch (ERR-005) and a schema fault come after the check.
2. No root key and two root keys give no declared version.
3. A failure of `JSON.parse` or of the YAML syntax leaves no value, so no declared version exists. The same holds
   for YML-002 (a text that is not one YAML document), YML-003 (two keys with the same text) and YML-009 (an alias with
   no anchor), and for a mapping key that is not a scalar (`reject` in `src/yaml.ts`). The `ParseError` stays for each.
   PRR-041 does not list these cases as exceptions. This is a gap of the contract, which this binding cannot meet.
   Task 8.1 opens a contract-store issue, and this binding does not work around the contract (`AGENTS.md`, "Where a
   change goes", item 2).

The check of the profile argument comes before the imports, because PRR-041 requires the resolution error for such a
profile. A check after the imports would report the error of a failing import instead.

The pipeline owns the invariant "each document of the resolution has the major number of the release". `assemble`
then needs no major check, because each value that reaches it passed one of the two places.

**Alternative:** keep the check in `resolvedVersion` and map a `ParseError` of an import to a `ResolutionError` in
`resolveBody`. Rejected: `resolveBody` would parse the bytes a second time to find the declared version, and the
profile argument would still get its check after the imports.

### D3: A custom group copies each included group with its `id` (PRR-032)

In `customGroup` of `src/profile-merge.ts`, `sourceFor` becomes `sourcesFor`. It returns each entry of
`sourceGroups` with `appears` true and the `id` of the custom group. `sourceGroups` is in import order and then in
document order, so the result has the copy order of PRR-032. For each source, in that order:

1. A string `title` replaces `output.title`, and a string `class` replaces `output.class`. So the last source with
   the member gives it, and a source with no `class` keeps the `class` of an earlier source.
2. Each param goes through `placeParam` and into `parentParams`, after the own params and the params of the earlier
   sources.
3. The `props`, `links` and `parts` follow the items that `output` has.

The `appears` test stays the test of an included group, as PRR-014 and PRR-015 use it today.

### D4: The order of the nested selected controls (PRR-033)

In `insertInto`, `build` applies `ordered(..., order)` to the children of each node too. `order` is the `order` of the
`insert-controls`. `Array.prototype.sort` is stable (ECMAScript 2019), so controls with equal `id` values keep their
`keep` order, also in `descending`, because the comparator only changes its sign.

### D5: Each group of the result is a root of pruning (PRR-046)

In `visitRoots` of `prune`, the condition becomes `kind === "control" || kind === "group" || keepAlways(value)`.
`referencesIn` already skips `controls` and `groups` of each object, and skips `params` of a group. So a group root
holds only its own `id`, `class`, `title`, `props`, `links` and `parts`, as PRR-046 states. The custom group roots of
the profile stay. They are the references of the `custom` section (PRR-046 condition 3).

### D6: The title of an add with a `by-id` (PRR-052)

1. `addBeside` does not call `setTitle`.
2. `addInside` calls `setTitle(target, add)` only when `childKind(found.key)` is defined and `modelOrder` of that kind
   holds `title`. That is true for a `part` and a nested control, and false for a param. A prop and a link have no
   kind, so they get no `title`.
3. `addToControl`, the add with no `by-id`, does not change. PRR-021 covers it.

The model table of `src/profile-model.ts` is the source of "the model of the target has a `title`", because the test
of Context item 5 ties it to the schema.

### D7: The record, the list and the model-order check

1. `requirements` of `openspec/traceability.json` sets PRR-051, PRR-052 and PRR-053 to `implemented`.
2. The entry `resolveProfile` cites PRR-051, PRR-052 and PRR-053, after PRR-050 and before ERR-016. The checker
   rejects a citation of a requirement that is not `implemented` (SRF-016.03), so items 1 and 2 go in one edit.
3. `test/conformance/expected-failures.json` becomes `{}`.
4. The corpus result and the badge come from step 7 of the pin move in `DEVELOPING.md`.
5. The model-order check of step 9 of the pin move in `DEVELOPING.md` (Work item 3 of #104) ran during this design,
   on the metaschema of the 0.13.0 store. The rows `catalog`, `group`, `control`, `param` and `part` have the order
   of the assemblies in `oscal_catalog_metaschema_RESOLVED.xml` and `oscal_control-common_metaschema_RESOLVED.xml`.
   The JSON name of `parameter-selection` is `select`. The `metadata` assembly is in
   `oscal_metadata_metaschema_RESOLVED.xml`, and `metaschema/` did not change from 0.12.0 (Context item 5). So the
   table does not change. The pull request states this result.

### D8: The TSDoc

1. The header of `src/profile-resolution.ts` names PRR-001 to PRR-053.
2. The TSDoc of `resolveProfile` states the `ResolutionError` for an `oscal-version` of another major number, also when
   an import fails the schema (PRR-041). It removes "an `oscal-version` that cannot resolve".
3. The header comment of `parseTargetSchemaOnly` states the major check of D2.

### D9: The tests of PRR-053

PRR-053 has no corpus case, so two tests in `test/profile-model.test.ts` pin it: `markupProperties` has `prose` and
not `value`, and a test derives from the vendored schema that no property name has mixed status. No code changes. The
status `implemented` of D7 item 1 rests on these tests.

### Error handling

Each failure is a rejection of `resolveProfile`. None is logged, because the binding has no logger. None is fatal to
the process.

| Input | Today | After the change |
|---|---|---|
| `oscal-version` not comparable, major 1 or no major | `ResolutionError` | no error, value skipped |
| profile `oscal-version` of another major | `ResolutionError` after the imports | `ResolutionError` before the imports |
| import of another major, valid schema | `ResolutionError` after the imports | `ResolutionError` at the import |
| import of another major, schema fault or type mismatch | `ParseError` | `ResolutionError` |
| import of another major, depth limit, `alias-expansion`, repeated key, lone surrogate | `ParseError` | `ParseError` |
| import that is not JSON or not YAML, or with YML-002, YML-003, YML-009 or a non-scalar key | `ParseError` | `ParseError` (contract gap, task 8.1) |
| `add` with `by-id` and `title` on a param, or with `before` or `after` | schema `ResolutionError`, or a changed parent | `title` ignored |

### Testability

Each fix is in a pure function that the test files call through `merge`, `modify`, `assemble` or `resolveProfile`.

1. `test/profile-assembly.test.ts`: the test "a malformed version and a different major give a ResolutionError"
   becomes a test of PRR-027: `1.2`, `1.02.0`, `1.0.0-rc2` and `abc` are skipped, no comparable value gives `1.2.3`,
   `1.1.10` is above `1.1.9`, and `assemble` throws nothing for any of them. A new test covers PRR-046.04 and
   PRR-046.05 with an `as-is` body.
2. `test/profile-merge.test.ts`: a test of PRR-032.03 with two imports, and a test of PRR-033.05 and of a nested
   `descending` order.
3. `test/profile-modify.test.ts`: the test "add with by-id before and after ... titles the parent" asserts that no
   `title` changes. A new test covers PRR-052.02 for a param target.
4. `test/profile-resolution.test.ts` gets these tests. The PRS-027 test of the file keeps `1.2.2`, so it does not
   change.
   1. PRR-041.03: a profile with `2.0.0-rc1`.
   2. PRR-041.04: an import with `2.0.0` and a member that the schema does not define.
   3. A type mismatch of `2.0.0`.
   4. A repeated key in an import of `2.0.0`. It stays a `ParseError`.
   5. A profile of `2.0.0`. The resolver gets no call.
   6. PRR-041.05: an import of `2.0.0` over the `nesting-depth` limit gives a `ParseError` that names the limit.
   7. A YAML import of `2.0.0` over the `alias-expansion` limit gives a `ParseError` that names the limit.
   8. An import of `2.0.0` with a lone surrogate escape gives a `ParseError` (PRS-023).
   9. A YAML import of `2.0.0` with a member that the schema does not define gives a `ResolutionError`.
5. `test/profile-model.test.ts` (D9): `markupProperties` has `prose` and not `value`, and no property name is markup in
   some definitions and not in others.
6. `test/oscal-version.test.ts`: `otherMajor` for `2.0.0`, `2.0.0-rc1`, `1.0.0-rc2`, `abc`, `01.0.0` and `undefined`,
   and `otherMajorMessage` gives the text that `versionFault` gives.
7. The conformance corpus covers each case of Context items 1 and 2.

## Risks / Trade-offs

1. [A caller expects a `ResolutionError` for an `oscal-version` such as `1.0.0-rc2`] → The proposal marks the change
   **BREAKING**, as the release notes of the contract mark it.
2. [A caller tests a schema fault of an OSCAL 2.x import as a `ParseError`] → The proposal states the new category in
   [Impact](proposal.md#impact) item 4. PRR-041 requires it.
3. [`parseTargetSchemaOnly` now throws a `ResolutionError`, a category that a parse function does not throw
   elsewhere] → Only `resolveImportTarget` calls it (Context item 4), and the header comment states it (D8 item 3).
