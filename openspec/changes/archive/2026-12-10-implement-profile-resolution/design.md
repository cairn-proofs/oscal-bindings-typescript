# Design

## Context

See [proposal.md, Why](proposal.md#why). These facts shape the approach.

1. The pinned archive has the spec `openspec/specs/profile-resolution/spec.md` with PRR-001 to PRR-050. The corpus has
   102 `resolve-profile` cases. Each case is in `test/conformance/expected-failures.json` with the owner `#85`. No case
   has a `yaml` field. The case `resolve-profile/source-prop` has no `base-uri`. Ten cases have an
   `expected-category`: eight `resolution-error`, one `access-error` and one `reference-error`.
2. The corpus README, item 19, gives the rule of the operation. The runner parses the input with the generic parser and
   calls the operation with `base-uri` or none, the table resolver of `resolve-import`, and `timestamp`. It compares the
   canonical form of the result with `expected`, and the resolver calls with `expected-requests`.
3. In the corpus, the order of the resolver calls fixes two facts:
   1. A profile that imports one catalog twice calls the resolver twice (`resolve-profile/two-imports`). The operation
      keeps no cache of targets.
   2. The version checks come after the import phase. In `resolve-profile/major`, the profile has the `oscal-version`
      `2.0.0`, and the resolver call still occurs.
4. `src/reference.ts` resolves one import (REF-010). The internal function `resolveImportHref` calls the resolver in
   two places: for an `href` that is not a fragment, and for the first `rlink` of a resource (`readResource`). The
   result `ResolvedTarget` gives the base URI of the target. For a `base64` target, that base URI is the base URI of
   the resource, which is not a retrieval URI.
5. `parseTarget` in `src/parse.ts` checks each target against the schema and the constraint manifest. The corpus README
   says the runner checks a target against the schema only, and 90 of the 102 `resolve-profile` cases have a resolver
   target that fails the manifest. So `resolveProfile` parses its imports with the schema check only (D4).
6. `uuidFromKey` in `src/backmatter.ts` holds the UUID version 5 code, with the namespace `KEY_NAMESPACE` built in.
7. The only canonical JSON code is `test/support/canonical-json.ts`, a copy from the contract store tag
   `v0.9.0+oscal.1.2.3`. It reads JSON text.
8. The vendored schema `src/generated/oscal-complete-schema.json` lists the members of each definition in model order.
   The definitions of `group` and `parameter` use `anyOf` with two branches, because each has a choice. So the order
   of their members cannot come from one `properties` list.
9. `test/security-notes.test.ts` scans each top-level file of `src/` for file system and network access. It does not
   read subdirectories.
10. `ResolutionError` (ERR-016) exists in `src/errors.ts` and is exported. ERR-016 and PRR-001 to PRR-050 have the
    status `not-implemented` in the record.

## Goals / Non-Goals

**Goals:**

1. The 102 `resolve-profile` cases pass, and `expected-failures.json` has no entry for them.
2. The operation changes no object of the profile argument, and no object that the resolver gave.
3. One resolution of the NIST example of the corpus has a measured time in `PERFORMANCE.md`.

**Non-Goals:**

1. Remote constraints (#86).
2. A resolver that the package offers (REF-012).
3. A cache of targets across imports or across calls.
4. A limit on the number of imports or on the length of an import chain. The resolver of the caller sets such limits
   ([D17](#d17-documents-and-the-benchmark)).

## Decisions

### D1: The public surface

`src/profile-resolution.ts` exports one function. `src/v1/index.ts` re-exports it in one value statement.

```ts
/**
 * Resolves a profile to a catalog (PRR-001). The operation reads each import only through `options.resolver`.
 * `options.timestamp` gives `metadata.last-modified` of the result (PRR-028).
 */
export function resolveProfile(
  profile: OscalDocument,
  options: ResolveOptions & { readonly timestamp: string },
): Promise<CatalogDocument>;
```

The options reuse `ResolveOptions` of `src/reference.ts`, so `baseUri` and `resolver` have the meaning of REF-001 and
REF-002. The intersection type adds no export, so the record gets one entry.

Alternative: a new exported type `ResolveProfileOptions`. It adds an export and a record entry, and gives no new
information. Rejected.

The operation is `async`, for the reason of D2 of the change `implement-reference-resolution`: a resolver in Node.js
can be asynchronous. Each failure rejects the promise. The function never throws synchronously. The operation calls the
resolver one call at a time, in the order of the steps below, so `expected-requests` can check the order.

### D2: The modules

All the new modules are top-level files of `src/`, so the scan of `test/security-notes.test.ts` covers them
([Context](#context) item 9). Each phase is one module, so each phase is one commit, as #85 asks.

| Module | Holds | Exports (internal) |
|---|---|---|
| `src/uuid.ts` | UUID version 5 (RFC 9562, Section 5.5) | `uuidV5(namespace, name)` |
| `src/canonical-json.ts` | The canonical form of `docs/canonical-json.md` for a value | `canonicalJson(value)` |
| `src/profile-model.ts` | The model-order table, document order, the `keep` `always` test, the glob matcher | see D7, D10 |
| `src/profile-select.ts` | The selectors of an import and of an `insert-controls` | see D7 |
| `src/profile-resolution.ts` | `resolveProfile`, the argument checks, the import chain, the import phase | `resolveProfile` |
| `src/profile-merge.ts` | The merge phase | `merge(...)` |
| `src/profile-modify.ts` | The modify phase | `modify(...)` |
| `src/profile-assembly.ts` | Metadata, versions, back-matter, pruning, empty arrays, model order, `uuid`, schema check | `assemble(...)` |

`src/uuid.ts`:

```ts
/** The lowercase UUID version 5 of `name` (UTF-8) in `namespace` (RFC 9562, Section 5.5). */
export function uuidV5(namespace: string, name: string): string;
```

It holds the body of `uuidFromKey`: SHA-1 over the 16 namespace bytes and the UTF-8 name, the version and variant bits,
and the hyphenated form. `src/backmatter.ts` removes `uuidFromKey` and calls `uuidV5(KEY_NAMESPACE, key)`.
`src/profile-assembly.ts` declares `const RESOLVED_CATALOG_NAMESPACE = "97163b2a-fc30-5474-beff-01068438979c"` as a
literal, with a comment that cites `docs/resolved-catalog-uuid.md` of the pinned archive. No code derives it.

`src/canonical-json.ts`:

```ts
/** The canonical form of a JSON value as a string (docs/canonical-json.md, Rules, steps 2 and 3). */
export function canonicalJson(value: unknown): string;
```

It takes a value and not text, because the operation holds a value. A value has no duplicate key, so step 1 of the
rules does not apply. The function implements the datetime keys, the datetime normalization and the JCS serialization
with the same rules as `serialize` and `normalizeDatetime` of the test helper. It throws a `TypeError` for a number that
is not finite and for a value with no JSON form. The operation never builds such a value. The test helper does not
import it, and it does not import the test helper ([D18](#d18-tests) item 2).

### D3: The steps of one call

`resolveProfile` runs these steps. The first step that fails ends the call.

1. Check the arguments ([D15](#d15-input-validation)). A failure is a `TypeError`.
2. Check the base URI with `checkedBaseUri` of `src/reference.ts` (REF-002, PRR-001.03). It is now exported for
   internal use. A failure is a `ReferenceResolutionError`, and the resolver gets no call.
3. Check the root key with `wrapperRootKey` of `src/document.ts`. A root key that is not `profile` is an
   `AccessError` (PRR-001.02), as `OscalDoc.assessmentPeriod` reports a document type that it does not support.
4. Resolve the profile with the internal function `resolveBody` (D4), with a chain that holds the first profile (D5).
5. Return `{ catalog }`.

`resolveBody(profile, baseUri, chain, context)` resolves one profile body to one catalog body. It runs the four phases:

1. The import phase (D6): one `ImportedCatalog` for each import, in document order.
2. The merge phase (D8): a new catalog body with `params`, `controls` and `groups`.
3. The modify phase (D9, D10): it changes the new catalog body in place.
4. The final assembly (D11 to D14): metadata, back-matter, pruning, empty arrays, model order, `uuid`, schema check.

A nested profile goes through `resolveBody` too, with the same `timestamp` and resolver. So a nested resolution is a
full resolution, with its own pruning and its own schema check (PRR-002.03).

### D4: The internal import step in `src/reference.ts`

The profile resolution needs two facts that `resolveImport` does not give: each URI before the resolver call
(PRR-042), and the retrieval URI of the target (PRR-040). `src/reference.ts` gets this internal export:

```ts
export interface ImportedTarget extends ResolvedTarget {
  /** The retrieval URI that the resolver gave, or undefined for a base64 target. */
  readonly retrievalUri: string | undefined;
  /** The URI that the operation gave to the resolver, or undefined for a base64 target. */
  readonly requestUri: string | undefined;
}
export function resolveImportTarget(
  document: OscalDocument,
  reference: string,
  baseUri: string | undefined,
  resolver: Resolver,
  beforeRequest: (uri: string) => void,
): Promise<ImportedTarget>;
```

1. `baseUri` is already checked. The function runs steps 3 to 6 of D4 of `implement-reference-resolution`.
2. `ResolutionContext` gets the member `beforeRequest`. `resolveImportHref` and `readResource` call it with the URI
   directly before `readUri`. An error that it throws ends the resolution, and the resolver gets no call.
3. `resolveImport` calls the same code with a `beforeRequest` that does nothing, and returns only `document` and
   `baseUri`. Its behavior does not change.

The profile resolution calls `resolveImportTarget` with the reference `normalizedPath(["profile", "imports", i,
"href"])`. The allowed types are catalog and profile (REF-004, PRR-003). Each error of the step passes through with no
change: `AccessError`, `ReferenceResolutionError`, `NotFoundError`, `ReadError`, `IntegrityError`, `ParseError` and
`DocumentTypeMismatchError`.

**Schema-only imports.** The imports of `resolveProfile` parse with the schema check only, as the corpus README
requires for `resolve-profile`. The `ResolutionContext` gets the member `schemaOnly`. `targetOf` calls a schema-only
variant of `parseTarget` when it is set. `resolveImportTarget` sets it, and `resolveImport` does not, so `resolveImport`
keeps its behavior. PRR-003, REF-009 and PRS-015 conflict with the corpus here. The contract store issue #215 asks for
a rule in the contract. Alternative: a separate internal parse function for profile resolution. Rejected as the larger
change.

Alternative: copy the import code into the profile resolution. #85 forbids a copy, and two copies of REF-010 can drift.
Rejected.

### D5: The import chain

A chain entry is `{ uuid: string; uris: string[] }`. `uris` holds the request URI and the retrieval URI of the entry
when they exist. The chain is an array that `resolveBody` pushes to and pops from (PRR-031).

1. The first entry has the `uuid` of the profile argument. Its `uris` hold the checked base URI, when the caller gives
   one. `checkedBaseUri` already removed the fragment.
2. For each import, the `beforeRequest` callback throws a `ResolutionError` when the URI is in the `uris` of an entry
   (PRR-042). The resolver then gets no call. This covers the `href` of an `rlink` too (PRR-042.02).
3. When the target is a profile, the operation throws a `ResolutionError` in two cases: its `uuid` is the `uuid` of an
   entry, or its retrieval URI is in the `uris` of an entry (PRR-040). Otherwise it pushes
   `{ uuid, uris: [requestUri, retrievalUri] }` without the undefined items. Then it calls `resolveBody` with the base
   URI of the target. It pops the entry in a `finally` block.
4. A catalog target gets no entry (PRR-031).

A `base64` target has no request URI and no retrieval URI. So an embedded profile is circular only by its `uuid`
(PRR-040.02).

### D6: The import phase

The import phase gives one `ImportedCatalog` for each import, in document order:

```ts
interface ImportedCatalog {
  /** The body of the imported catalog or of the resolved catalog. Read only. */
  readonly catalog: Catalog;
  /** The source controls that the import includes, by object identity. */
  readonly included: ReadonlySet<Control>;
  /** The parent of each control and group of `catalog`. The parent of a top-level item is `catalog`. */
  readonly parents: ReadonlyMap<Control | Group, Control | Group | Catalog>;
}
```

1. A catalog target gives its body. A profile target gives the body that `resolveBody` returns for it.
2. One depth-first walk of the body builds `parents`, the ids index of D7, and the list of controls in document order.
   The walk follows the model order of D10.
3. The selection of D7 gives `included`.

The phase copies nothing and changes nothing. The merge phase copies each object that it puts in the result. So two
imports of one catalog, or two locations of one control, never share an object (PRR-002.01, PRR-047.02).

Alternative: a deep copy of each target before the selection. The NIST SP 800-53 catalog is several MB, and most of
its controls are not included. Rejected.

### D7: Selection and the glob

`src/profile-select.ts` exports:

```ts
/** The controls of a selection, by identity (PRR-005 to PRR-010). */
export function selectControls(
  index: ControlIndex,
  include: { all: boolean; selectors: readonly SelectControlById[] },
  exclude: readonly SelectControlById[],
): Set<Control>;
```

`ControlIndex` holds `byId: Map<string, Control[]>`, the controls in document order, and a function that gives the
descendant controls of a control. The `Map` is built once for each import, so a `with-ids` entry costs one lookup.

1. `include-all` selects each control (PRR-005).
2. A `with-ids` entry selects each control whose `id` equals the entry (PRR-006). Two controls with one `id` are both
   selected.
3. A `matching` entry selects each control whose `id` matches its `pattern` (PRR-007). An entry with no `pattern`
   selects no control.
4. `with-child-controls` `yes` adds each descendant of each control that the entry selects. `no` or no value adds no
   descendant (PRR-008).
5. The result is the included set minus the excluded set (PRR-009, PRR-010).
6. For the import phase only, the function `withAncestors(selected, excluded, parents)` adds each ancestor control of
   each selected control, unless the excluded set holds that ancestor (PRR-010.03). An `insert-controls` does not add
   ancestors (PRR-016).

The glob matcher `globMatches(pattern, id)` in `src/profile-model.ts` uses no `RegExp`. It works on code points, with
the two-pointer method and one backtrack point for the last `*`. `*` matches zero or more code points, `?` matches one,
and each other code point matches only itself. The match covers the whole `id`. So `ac-1.(a)` matches only that text.

Alternative: a `RegExp` from the glob. Each other character then needs an escape, and an escape that the code forgets
gives a wrong match. The matcher is about 20 lines. Chosen: the matcher.

### D8: The merge phase

`src/profile-merge.ts` exports `merge(imports, profileMerge, pool)`. It builds a new catalog body from copies.

**Copies.** `copyControl(source, children)` gives a new control. Each member of the source except `controls` is a
`structuredClone`. `controls` holds the `children` that the merge built, and is absent when there are none.
`copyGroup(source, children)` does the same for a group, without `groups` and `controls`. So a control that is not
included never appears in the result (PRR-043).

**The included forest.** For each import, each included control attaches to its nearest included ancestor control. A
control with no included ancestor control is a root of the forest. The order is the document order of the import, and
the imports come in document order. Each node records its import.

**The loose param pool (PRR-011).** The pool holds each loose param of each import, in import order and then in
document order. A loose param is a `param` of a catalog body or of a group. Each entry holds the source param and a
flag `placed`.

**Structuring.** The merge reads `merge` of the profile:

1. No `merge`, no `as-is`, `as-is` `false`, or `flat`: `controls` holds the roots of the forest, each with its included
   descendants nested (PRR-013, PRR-014.03, PRR-017). The result has no group.
2. `as-is` `true`: a group appears when it holds an included control, holds a group that appears, or has a `prop` with
   name `keep` and value `always` (PRR-014). Each root of the forest attaches to its nearest group that appears, or to
   the catalog body. A group that appears keeps `id`, `class`, `title`, `params`, `props`, `links` and `parts`. Its
   params come from the pool, and the merge sets their `placed` flag. Two groups with one `id` from two imports stay
   two groups (PRR-044).
3. `custom` (D8.1).

After the structuring, each pool entry that is not `placed` goes to `params` of the catalog body, as a copy, in pool
order (PRR-011). `combine` has no effect (PRR-012). No merge mode removes a control with an `id` that another control
has (PRR-012).

**D8.1 custom.** Each `group` of `custom` gives a new group with its `id`, `class`, `title`, `params`, `props`,
`links`, `parts` and nested groups, as copies (PRR-015). Each `insert-controls` of a group, or of `custom` itself, gives
controls in `controls` of that group, or of the catalog body.

1. When an included group has the `id` of the custom group, the merge copies its `title`, `class`, `params`, `props`,
   `links` and `parts` into the custom group (PRR-032). The `title` and `class` of the included group replace those of
   the custom group. The items of each array come after the items of the custom group. "Included group" means a group
   that appears by the `as-is` rule of item 2. When more than one included group has the `id`, the first in import
   order and then in document order is the source. The copied params come from the pool, and the merge sets their
   `placed` flag.
2. An `insert-controls` selects from the nodes of the forest with `selectControls` (PRR-016). It adds no ancestor. A
   selector that matches no node adds nothing.
3. Each selected node attaches to its nearest selected ancestor node, or is a top-level item of the location
   (PRR-047.01). A node that two `insert-controls` select gives a new copy at each location (PRR-047.02).
4. `order` `keep` or no `order` keeps forest order. `ascending` and `descending` sort the top-level items of the
   location by `id`, by Unicode code point (PRR-033). The comparator compares the arrays of code points, so U+FF21 comes
   before U+1D400 (PRR-033.04). The sort is stable. Nested items keep forest order.
5. An included control that no `insert-controls` selects is not in the result (PRR-012, PRR-016).
6. The result holds no group that `custom` does not declare (PRR-015).

The merge also returns, for D12, the set of params that a custom group holds, by identity.

### D9: Document order and set-parameter

`src/profile-model.ts` gives `documentOrder(catalog)`, a generator over each object of the catalog body in depth-first
order. At each object, it visits the members in the model order of D10 (PRR-045). The modify phase builds these maps
once, after the merge:

1. `firstParam: Map<string, Parameter>`: for each `id`, the first param in document order, among the loose params and
   the params of the controls and groups (PRR-018).
2. `firstControl: Map<string, Control>`: for each `id`, the first control in document order (PRR-020).

The modify phase applies the `set-parameters` first, in document order, and then the `alters`. This is the model order
of `modify`. A `set-parameter` adds no param and an `alter` adds or removes no control, so the maps stay correct.

A `set-parameter` whose `param-id` is not in `firstParam` has no effect (PRR-018.02). Otherwise (PRR-019):

1. For `class`, `depends-on`, `label`, `usage`, `values` and `select`, the target member becomes a copy of the member
   of the `set-parameter`.
2. `props`, `links`, `constraints` and `guidelines` append copies to the array of the target. The array is created
   when the target has none. A `prop` with a `uuid` that a `prop` of the target has removes that `prop` first. A `link`
   removes nothing.
3. A `set-parameter` that gives `values` to a param with `select` keeps both. The schema check of D14 then reports
   the `ResolutionError` (PRR-002.02).

### D10: Alter, and the model order

**Model order.** `src/profile-model.ts` holds one fixed table with the members of each object kind in model order:

| Kind | Members |
|---|---|
| catalog | `uuid`, `metadata`, `params`, `controls`, `groups`, `back-matter` |
| metadata | `title`, `published`, `last-modified`, `version`, `oscal-version`, `revisions`, `document-ids`, `props`, `links`, `roles`, `locations`, `parties`, `responsible-parties`, `actions`, `remarks` |
| group | `id`, `class`, `title`, `params`, `props`, `links`, `parts`, `groups`, `controls` |
| control | `id`, `class`, `title`, `params`, `props`, `links`, `parts`, `controls` |
| param | `id`, `class`, `depends-on`, `props`, `links`, `label`, `usage`, `constraints`, `guidelines`, `values`, `select`, `remarks` |
| part | `id`, `name`, `ns`, `class`, `title`, `props`, `prose`, `parts`, `links` |

A comment cites the assemblies of `oscal_catalog_metaschema_RESOLVED.xml` and
`oscal_control-common_metaschema_RESOLVED.xml`.
A unit test checks that each row holds the member set of its schema definition, with the members of both `anyOf`
branches ([Context](#context) item 8). A pin move checks the order against the metaschema of the new release
(`DEVELOPING.md`).

Alternative: read the order from the schema at run time. The `anyOf` branches of `group` and `parameter` put `values`
before `remarks` and `select` after it, so a merge of the branches gives a wrong order. Rejected.

**The alter target.** An `alter` applies to `firstControl.get(control-id)`. No match means no effect (PRR-020,
PRR-024). The alters apply in document order. In one alter, each `remove` applies before each `add` (PRR-039).

**remove (PRR-025, PRR-049).** The walk visits each object in `params`, `props`, `links` and `parts` of the control,
and in `props`, `links` and `parts` of each visited param and part, at any depth. It does not enter `controls`. The
item name of an object is the singular form of its array key: `param`, `prop`, `link` or `part`. An object matches when
it meets each criterion that the `remove` has:

1. `by-id` equals `id`. `by-name` equals `name`. `by-class` equals `class`. `by-item-name` equals the item name.
2. `by-ns` applies only to a `part` or a `prop`. It equals `ns`, or `http://csrc.nist.gov/ns/oscal` when the object has
   no `ns`.

A `remove` with no criterion matches nothing. The walk removes each match from its array. A match that holds another
match removes both.

**add (PRR-021 to PRR-023, PRR-034, PRR-048).** The contents of an `add` are its `title`, `params`, `props`, `links` and
`parts`. Each content item is a copy.

1. No `by-id`. A `title` replaces the title of the control. For `starting` and `before`, each array of contents goes
   before the items of the same array of the control. For `ending`, `after` and no `position`, each goes after them.
2. With `by-id`, the target is the first object with that `id` in document order inside the control. It can be a
   param, a part at any depth, a nested control, or an object in a nested control. The control itself is not a
   target. No target means no effect (PRR-023.02).
3. `starting` and `ending` put each array of contents into the array of the same key in the target, before or after
   its items. The array is created when the target has none (PRR-034). A `title` replaces the title of the target.
4. `before` and `after` put the contents of the kind of the target directly before or after the target in its parent
   array. They put the contents of each other kind in the array of that kind in the parent: `before` at the start,
   `after` at the end (PRR-048). A `title` replaces the title of the parent.
5. Contents that the target kind cannot hold, for example a `param` in a `part`, make a catalog that fails the schema.
   D14 reports it.

The rules for a `title` in items 3 and 4 are an assumption. The contract states the `title` rule only for an `add`
with no `by-id`. Item 3 applies the same replacement to the target, and item 4 applies it to the object that holds the
contents.

### D11: Metadata and versions

`src/profile-assembly.ts` builds the metadata with exactly these members (PRR-028):

1. `title` and `version` from the profile.
2. `last-modified`, the `timestamp` of the caller, as it is.
3. `oscal-version` (below).
4. With a base URI: `links` with one item `{ rel: "source-profile", href: <checked base URI> }`. With no base URI:
   `props` with one item `{ name: "source-profile-uuid", value: <uuid of the profile> }` (PRR-035).
5. `roles` and `parties`: copies of each role and party with a `prop` of name `keep` and value `always`, from the
   metadata of each imported or resolved catalog, in import order and then in document order (PRR-036). A member with
   no item is absent.

The version check reads the `oscal-version` of the profile and of the body of each `ImportedCatalog`. For a profile
import, that is the resolved catalog, which already went through this check. Each value must match
`^[0-9]+\.[0-9]+\.[0-9]+$`. The parts compare as `BigInt` values. The check throws a `ResolutionError` in these cases:

1. A value does not match the pattern (PRR-027.04).
2. Two values have different majors, or a value has a major other than the major of `OSCAL_RELEASE` (PRR-041).

Otherwise the result is the highest value. When it is above `OSCAL_RELEASE`, the result is `OSCAL_RELEASE`
(PRR-027.02). The check runs at the start of the final assembly, after the import phase ([Context](#context) item 3).

### D12: Back-matter and pruning

**Back-matter (PRR-029).** The list starts with copies of the resources of each imported or resolved catalog, in import
order, and then the resources of the profile. A resource with the `uuid` of an earlier item replaces that item at its
position. The replacement does not occur when the earlier item has `keep` `always` and the later one does not.

**References (PRR-038).** The function `referencesIn(value, sink)` reads each string in the subtree of `value`:

1. Each `#` starts a reference. The text after the `#` names the longest identifier that it starts with. The
   identifiers are each `id` and each `uuid` of an object of the result before pruning. A `Set` holds them, and the
   function tries the lengths from the longest identifier down to 1.
2. In the string value of a markup member, each insert marker names its `id`. The pattern is
   `/\{\{\s*insert\s*:\s*param\s*,\s*([^\s{}]+)\s*\}\}/g`. The markup members are the property names whose schema type
   is `MarkupLineDatatype` or `MarkupMultilineDatatype`, after each `$ref`. `src/profile-model.ts` computes the set once
   from the vendored schema.

**Pruning (PRR-030, PRR-046, PRR-050).** The candidates are the loose params of the result and the resources. A
worklist finds the candidates that stay:

1. The roots are: each control of the result, each object with `keep` `always`, the `merge.custom` and `modify` members
   of the profile, and each param of a custom group (D8).
2. A scan of a root or a candidate reads its strings, as `referencesIn` states. It does not enter `controls`, `groups`,
   the `params` of a catalog or a group, or `back-matter`. Each of these holds roots or candidates of its own.
3. Each candidate that a scan names stays, and goes on the worklist (PRR-046, item 5).
4. Each candidate that does not stay is removed from its array.

So two unused objects that reference each other both go (PRR-046.01), and a param of a custom group keeps the resource
that its link names (PRR-046.02). A `prop`, a part, a role or a party is never a candidate (PRR-050.01).

Each control of the result is a root, because each control in the result is there by an import inclusion or by an
`insert-controls`. This reads condition 2 of PRR-046 as "the import included it", which includes the ancestors that
PRR-010 adds. A group is a root only when it has `keep` `always`.

### D13: Empty arrays and model order

One walk of the result does these two things at each object of a kind of D10:

1. It removes each member whose value is an empty array, and `back-matter` when it has no `resources` (PRR-037). A
   valid input has no empty array, because the schema gives each array a minimum of one item. So the walk removes only
   the arrays that the operation emptied.
2. It writes the members again in model order. A member that the table does not name stays after them, in its order.

`canonicalJson` sorts the keys, so item 2 has no effect on the conformance comparison. It makes the output of
`serialize` follow the model order (PRR-022).

### D14: The uuid and the schema check

1. The `uuid` is `uuidV5(RESOLVED_CATALOG_NAMESPACE, canonicalJson(body))`, where `body` is the catalog body without
   `uuid` (PRR-026). The uuid becomes the first member.
2. The schema check is `passes(documentValidators("catalog").failFast, { catalog: body })`. A failure is a
   `ResolutionError` (PRR-002). The check does not apply the constraint manifest. The check runs once for each
   `resolveBody`, so once for the result and once for each nested resolved catalog. An imported catalog got its schema check
   in the schema-only parse of D4 ([Context](#context) item 5), so it gets no second check.

### D15: Input validation

| Input | Required | Rule | Failure |
|---|---|---|---|
| `profile` | yes | A document wrapper, as `wrapperRootKey` checks | `TypeError` |
| `profile` root key | yes | `profile` | `AccessError` with `documentType` set to the root key |
| `options` | yes | A plain object | `TypeError` |
| `options.resolver` | yes | A function | `TypeError` |
| `options.baseUri` | no | A string, then the production `URI` of RFC 3986 | `TypeError`, then `ReferenceResolutionError` |
| `options.timestamp` | yes | A string that matches `datatypeGrammars["date-time"]` and the pattern of `DateTimeWithTimezoneDatatype` of the vendored schema | `TypeError` |

The first three type checks reuse `resolveOptions` of `src/reference.ts`, which is now exported for internal use. The
timestamp has no contract category, because the contract states only its type. A wrong argument is a `TypeError`, as
for each other argument of the package.

The operation does not check the profile against the schema, as the resolve operations of #84 do not check their
document. A parsed profile is valid. A node of a profile that does not have the JSON type of the schema counts as
absent. A catalog that such a profile gives fails the schema check of D14.

**Invariants and their owners.**

1. The operation changes no input object. The merge phase owns it, because it is the only phase that reads source
   objects and writes result objects. Each item that it puts in the result is a copy. The modify phase and the final
   assembly change only the result.
2. The order of resolver calls is the order of the steps. `resolveBody` owns it, because it awaits each import before
   the next one, and a nested profile before the next import.
3. The result conforms to the schema. D14 owns it, because only a check of the whole result can see a fault that a
   phase cannot see, such as `values` with `select`.

### D16: Error handling

The binding writes no log, as `docs/security.md` note "Audit" states. Each failure goes to the caller as a rejected
promise. No failure is recoverable inside the operation, and no step tries again.

| Step | Condition | Error | Message |
|---|---|---|---|
| D3.1 | An argument has the wrong type or form | `TypeError` | Names the argument |
| D3.2 | `baseUri` does not match `URI` | `ReferenceResolutionError` | As `resolveImport` gives it |
| D3.3 | The root key is not `profile` | `AccessError` | `resolveProfile takes a profile, but the document is a <root>` |
| D4 | An import step fails | The error of the step, with no change | As the step gives it |
| D5.2 | A URI is on the chain | `ResolutionError` | `the import <href> of the profile <uuid> requests <uri>, which the import chain holds` |
| D5.3 | A profile `uuid` or retrieval URI is on the chain | `ResolutionError` | `the profile <uuid> at <uri> is already on the import chain` |
| D11 | A version is not `MAJOR.MINOR.PATCH` | `ResolutionError` | `the oscal-version <v> is not MAJOR.MINOR.PATCH` |
| D11 | A major differs | `ResolutionError` | `the oscal-version <v> has another major version than <w>` |
| D14 | The catalog fails the schema | `ResolutionError` | `the catalog that the profile <uuid> resolves to is not valid at <n> fault(s)` |

`<n>` comes from `collectSelected(documentValidators("catalog").full, ...)`. The `ResolutionError` does not carry the
entries, because its constructor takes only a message. Each message that holds a URI, an `href` or a version holds text
of a document or of the resolver. `docs/security.md` note "Error text" covers it (D17).

### D17: Documents and the benchmark

1. `docs/security.md`, note "Links in a document": `resolveProfile` gives each import URI of the profile, and of each
   profile that it imports, to the resolver of the caller. Item 5 of "What to do" names `resolveProfile` too, and adds
   a cap on the number of requests of one call. A chain of distinct profiles has no other limit.
2. `docs/security.md`, note "Error text": the message of a `ResolutionError` can hold a URI, an `href` or a version
   from a document.
3. `docs/limits.md`: the nesting-depth and alias-expansion limits apply to each import target of `resolveProfile`.
   The operation has no limit on the number of imports or on the length of the import chain.
4. `DEVELOPING.md`, section "How the binding is checked": the `resolve-profile` cases pass, and one operation,
   `check-remote-constraints`, stays pending. The pin-move list gets a step: check the model-order table of D10
   against the metaschema of the new release.
5. `scripts/benchmark.ts` gets the group "Resolve profile" with two cases. Both resolve the corpus profile
   `documents/resolution/profile-nist-sp800-53-rev5-low-baseline.json`, with a resolver that gives one catalog for the
   catalog URI. The first case gives the full NIST SP 800-53 rev5 catalog of usnistgov/oscal-content (10 MB), at the
   commit that the profile names. The script downloads it into `.cache/nist-oscal-content/` on the first run, and
   checks its sha256 on each run. The second case gives `documents/valid/catalog.json`, which includes no control, as
   the case `resolve-import/nist-rev5-low-baseline` does, and shows the fixed cost. The timestamp is
   `2026-01-02T00:00:00Z`. Before the timing, the check of each case asserts that the result has the root key
   `catalog`, and that it holds the control `ac-1` only for the full catalog. The group uses an asynchronous form of
   `measure` that awaits each call. The renderer writes the group as a table with the columns of "Parse, invalid
   input".
6. `PERFORMANCE.md` gets the section "Resolve profile" with the figures of one run, a note on the stand-in row, and
   the Node version, the machine and the spec artifact of that run. The other sections do not change.

### D18: Tests

1. `test/uuid.test.ts` (unit): the UUID version 5 of `www.example.com` in the DNS namespace of RFC 9562 is
   `2ed6657d-e927-568b-95e1-2665a8aea6a2`. The namespace of `docs/resolved-catalog-uuid.md` is the UUID version 5 of
   its URL in the URL namespace. The existing `test/backmatter.test.ts` key tests pass with no change.
2. `test/canonical-json.test.ts` (unit): for each JSON file under `corpus/1.2.3/expected/` of the pinned archive,
   `canonicalJson(JSON.parse(text))` equals `canonicalize(text)` of the test helper. Each datetime example of
   `docs/canonical-json.md` gives its canonical form.
3. `test/profile-select.test.ts` (unit): `globMatches` with `ac-*`, `ac-?`, `*`, the empty pattern, `ac-1.(a)`, and a
   code point above U+FFFF for `?`. `selectControls` for each scenario of PRR-005 to PRR-010.
4. `test/profile-model.test.ts` (unit): each row of the model-order table holds the member set of its schema
   definition. `documentOrder` visits a loose param before a control param (PRR-045.01). The markup set holds `title`,
   `prose`, `remarks`, `label`, `usage` and `choice`, and no property name is markup in one definition and not in
   another.
5. `test/profile-merge.test.ts`, `test/profile-modify.test.ts` and `test/profile-assembly.test.ts` (unit, with
   in-memory catalogs) test the scenarios of each phase. They also test these rules:
   1. The code point order of PRR-033.04.
   2. The `title` rules of D10 items 3 and 4.
   3. The version rules of D11, with `BigInt` parts.
   4. The in-place replacement of D12, and the empty arrays of D13.
6. `test/profile-resolution.test.ts` (unit, with in-memory resolvers) tests these rules:
   1. Each rule of D15 gives its `TypeError` as a rejected promise.
   2. The profile and the resolver results stay deep-equal to a `structuredClone` that the test makes before the call.
   3. The scenario PRR-026.04 gives `5baeecf4-8287-5d31-8cdf-cba771b23982`.
   4. A synchronous resolver works.
7. `test/reference.test.ts`: `resolveImportTarget` gives the request URI and the retrieval URI, gives `undefined` for
   both for a `base64` target, and makes no resolver call when `beforeRequest` throws.
8. Conformance (integration): the 102 cases through the harness of D19.

### D19: The harness

1. `Adapter` in `test/support/adapter.ts` gets this member:

   ```ts
   resolveProfile(
     document: unknown,
     baseUri: string | undefined,
     resolver: unknown,
     timestamp: string,
   ): Promise<unknown>;
   ```

2. The rule `resolve-profile` in `runCase` parses the input with `adapter.parse` and builds `tableResolver`. It calls
   the operation with `base-uri`, the resolver and `timestamp`. With `expected-category`, it checks the error as
   `reportsIn` does. Otherwise it compares the canonical form of `adapter.serialize(result.catalog)` with `expected`. The `expected` files of this
   operation hold the bare catalog body, with no `catalog` wrapper key. In each
   case it compares the requests with `expected-requests`.
3. The README says that the runner checks the result against the schema only. The comparison of item 2 covers that
   check, because the contract store checks each `expected` file against the schema. The runner adds no second check.
4. `PENDING_OPERATIONS` holds only `check-remote-constraints`. The 102 entries with the value `#85` leave
   `expected-failures.json`.
5. `test/runner.test.ts`: the fake adapter `conforming` gets `resolveProfile`. It calls the resolver with each URI of
   `expected-requests`, and then fails with the category or returns the parsed `expected` file. New tests change one
   answer and expect the case to fail: one request fewer, and another catalog. The pending-operations test names one
   operation.

### D20: The record

`openspec/traceability.json` gets the entry `resolveProfile` with PRR-001 to PRR-050 and ERR-016. The entry
`ResolutionError` cites ERR-009 and ERR-016, as `ReferenceResolutionError` cites ERR-009 and ERR-014. PRR-001 to PRR-050
and ERR-016 get the status `implemented`. The binding checker refreshes `corpus` and `badge` from the results file.

## Risks / Trade-offs

1. [The corpus does not test each reading of the contract.] The contract text allows these readings, and the corpus
   does not decide them:
   1. D8.1 item 1: the first included group is the source of a custom group (contract issue #210).
   2. D8.1 item 4: the `order` sorts only the top-level items of a location (#211).
   3. D10 items 3 and 4: the `title` of an add with `by-id` (#212).
   4. D12: the in-place replacement of a resource (#213), and the roots of pruning (#214, and #216 for a group that the result keeps).

   → Each reading is in one function with a unit test. A contract issue in the store tracker can settle a reading. A
   change of reading then changes one function.
2. [Large catalogs.] A resolution of the NIST SP 800-53 catalog walks several MB. → The import phase copies nothing,
   the indexes are `Map` objects built once for each import, and only included content is copied. The benchmark of D17
   gives the figure, from a resolution of the full catalog.
3. [A long chain of distinct profiles.] A hostile resolver can give profiles without end. → `docs/security.md` tells
   the caller to cap the requests in the resolver (D17).
4. [Two canonical JSON copies.] `src/canonical-json.ts` and the test helper can drift. → The test of D18 item 2
   compares them on each corpus `expected` file.
5. [The model-order table is fixed.] A new OSCAL release can add a member. → The unit test of D18 item 4 fails when
   the member set changes, and `DEVELOPING.md` adds the order check to the pin-move steps.

## Migration Plan

No migration. The change adds one export and changes no existing behavior. A rollback reverts the pull request.
