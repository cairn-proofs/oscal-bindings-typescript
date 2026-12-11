# Design

## Context

See [proposal.md, Why](proposal.md#why). These facts shape the approach.

1. The pinned archive has CNS-014, CNS-015 and CNS-027 to CNS-030 in `openspec/specs/constraint-validation/spec.md`.
   The corpus has 11 cases of the operation `check-remote-constraints`. Each case is in
   `test/conformance/expected-failures.json` with the owner `#86`, and these are the only entries of the list.
2. The corpus README, operation 20, states the rule of a case. The runner parses the input with the generic parser.
   It calls the operation with the parsed input, `base-uri` or none, a resolver from the `resolver` table, and
   `strict`. The case
   gives `expected-category`, or `expected-constraints` as pairs of `id` and location, compared as multisets. When the
   case has `expected-requests`, the URIs that the operation gives to the resolver must be equal to it, in order. The
   case `two-links-not-found-strict` has no `expected-requests`.
3. The manifest `src/generated/constraints.json` has one partial `index` entry, `oscal-ssp-by-component-uuid-index`,
   with the index name `by-component-uuid`. Its document context query is `$['system-security-plan']`. Its `remote`
   member has one link query,
   `$[0]['system-implementation']['leveraged-authorizations'][*]['links'][?@['rel'] == 'system-security-plan']`, and
   one target query, `$[0]['control-implementation']['implemented-requirements'][*]..['by-components'][*]`. The query
   compiler of `src/constraints.ts` accepts each segment and each selector of the two queries. The manifest has one
   `index-has-key` entry of that index, `oscal-by-component-uuid-index`, with `partial` true and the key field
   `$[0]['href']` with the prefix `#`.
4. `Manifest.evaluate` in `src/constraints.ts` builds the index of each name from the `index` entries. Then it checks
   each `index-has-key` entry, and skips an entry with `partial` true. `keysOf` is a closure in `evaluate` over the
   `Doc` of the document. `Manifest.targetPaths` and `backMatterLinkPaths` show the pattern of a sub-manifest that
   compiles a filtered list of entries on the first call.
5. `Entry` in `src/constraints.ts` has no `remote` member. The JSON of the manifest holds it, and the code ignores it.
6. `resolveDocumentLink` in `src/reference.ts` checks its arguments and the base URI, finds the document link with
   `findDocumentLink`, and runs `resolveImportHref` with the allowed type `system-security-plan`. `parseTarget` parses
   a target with the schema check and the constraint manifest. `readUri` gives each failure of a resolver as a
   `NotFoundError` or a `ReadError`. `resolveOptions` and `checkedBaseUri` are exported for internal use.
7. `test/support/runner.ts` has `PENDING_OPERATIONS` with `check-remote-constraints` only. `test/runner.test.ts` has the
   test "each of the remaining operations is pending, and no other operation is". The fake adapter `conforming` of
   `test/runner.test.ts` answers each operation from the data of the case.
8. The binding writes no log, as `docs/security.md` note "Audit" states.

## Goals / Non-Goals

**Goals:**

1. The 11 cases pass, and `expected-failures.json` is empty.
2. The parse path keeps its behavior and its cost. `npm run bench` shows no change in the allocation of a parse row.
3. One index code path serves `parse` and the new operation.

**Non-Goals:**

1. Remote keys in `parse`, `isValid`, `validateElement` or a builder.
2. A cache of targets across calls.
3. A change to the shipped evaluator of the archive, or to #87.

## Decisions

### D1: The public surface

`src/remote-constraints.ts` exports one function. `src/v1/index.ts` re-exports it in one value statement.

```ts
/**
 * Checks the index-has-key entries whose index reads another document (CNS-028). The operation reads each target only
 * through `options.resolver`.
 */
export function checkRemoteConstraints(
  document: OscalDocument,
  options: ResolveOptions & { readonly strict: boolean },
): Promise<FailureEntry[]>;
```

The name is the corpus operation in camel case, as for the resolve operations. The options reuse `ResolveOptions`, so
`baseUri` and `resolver` have the meaning of REF-001 and REF-002. The intersection type adds no export, as for
`resolveProfile`.

`strict` is required. The contract gives the operation a strict flag and no default, and a required flag makes each
call state its mode.

The result is a `FailureEntry` for each failure, with `location`, `messages` and `constraint`, as `constraintEntries`
gives it for a `ParseError`. A caller then reads one shape for a constraint failure in each operation. An empty array
means no failure.

The operation is `async`, for the reason of D2 of the change `implement-reference-resolution`: a resolver in Node.js
that reads the network is asynchronous. Each failure rejects the promise. The operation never throws synchronously.

Alternative: return `{ valid, failures }` as `validateElement` does. `valid` is then `failures.length === 0` and adds
no information. Rejected.

### D2: The evaluator reads the `remote` member

`src/constraints.ts` gets these changes:

1. `Entry` gets `remote?: { link: string[]; target: string[] }`. `CEntry` gets
   `remote?: { link: Compiled[]; target: Compiled[] }`. The constructor of `Manifest` compiles each query of `remote`
   with the same compiler and the same `descKeys`, so a `..['key']` segment of a remote query gets its key index. The
   full manifest of `loadManifest` then compiles the remote queries too. A test that loads the manifest then fails when
   a pin move adds remote syntax that the compiler does not know.
2. `keysOf` moves out of `evaluate` into a module function `keysOf(doc: Doc, ce: CEntry, t: F): string[]`, with the
   same body. `evaluate` calls `keysOf(doc, ce, t)`. The keys of a local node and of a remote node then have one
   format, so a set lookup compares them.
3. `evaluate(data: Json, remote?: ReadonlyMap<string, ReadonlySet<string>>)`. The map goes from an index name to the
   keys of the remote target nodes of that index. In the case `index-has-key`, an entry with `partial` true reads
   `remote?.get(name)`. When the result is `undefined`, the entry gives no failure, as now. Otherwise each key of a
   target node fails when neither the local index nor the remote set holds it. A call with no second argument, as
   `parse` makes, runs the same steps as now.
4. `Manifest.documentLinks(data: Json): RemoteLinks[]`, with
   `interface RemoteLinks { readonly entry: number; readonly links: readonly Segment[][] }`. For each entry with
   `remote`, it runs the document context queries. Then it runs each link query on an array that holds only one
   context node (`doc.runOn`), as CNS-027 states. It removes repeats with `dedupe`, and gives the path of each link with
   `pathOf`. `entry` is the index of the entry in `entries`.
5. `Manifest.remoteKeys(entry: number, root: Json): string[]`. It builds `new Doc([root], this.descKeys)`, runs each
   target query of `remote` of the entry with `runDoc`, removes repeats, and returns `keysOf` of each target with the
   key fields of the entry. The queries start with `$[0]`, so they run on an array that holds only the value of the
   root key, as CNS-027 states.
6. `remoteManifest(): RemoteManifest`, with `interface RemoteManifest { manifest: Manifest; hasKeyIds: Set<string> }`.
   The first call builds a `Manifest` of each `index` entry and each `index-has-key` entry whose `index-name` is the
   name of an `index` entry with `remote`. `hasKeyIds` holds the `id` of each `index-has-key` entry of that list. The
   call throws an `Error` when an `index` entry of the list has an `id` of `hasKeyIds`, because the filter of D3 step 6
   then gives a wrong result. A test of the loaded manifest finds this defect at a pin move, as for the compiler.

The sub-manifest of item 6 has only the entries that the operation reports, so `evaluate` checks no other entry. The
`index` entries are in the sub-manifest, because the index of a name holds the keys of each `index` entry of that name
(CNS-014).

Alternative: a second index in `src/remote-constraints.ts`. It duplicates the key rules and the location order of
`evaluate`. #86 asks for one index. Rejected.

Alternative: return the `index-has-key` failures only, through a flag of `evaluate`. The flag adds a branch to the parse
path for one caller. The filter by `id` in D3 has no cost for `parse`. Rejected.

### D3: The steps of one call

`checkRemoteConstraints` runs these steps in order.

1. Check the arguments. `document` must pass `wrapperRootKey`, as for `resolveDocumentLink`. `options` must pass
   `resolveOptions`. `options.strict` must be a boolean. A failure is a `TypeError`.
2. Check the base URI with `checkedBaseUri` (REF-002). A base URI that is not absolute rejects with the
   `ReferenceResolutionError` of that function. This rule applies also when `strict` is false, and when the document
   has no document link (CNS-030, `relative-base-uri`). The resolver gets no call.
3. Get `remoteManifest()`, and run `documentLinks(document)`. Collect the links of each entry into one list. Remove
   repeats by their Normalized Path, and sort the list with `compareLocations` (CNS-026).
4. Resolve each link of the list in that order, one at a time (D4). Keep the outcome of each link: a resolved target or
   an `OscalError`. With `strict` true, the first `OscalError` rejects the operation with that error object, and the
   operation resolves no further link (CNS-030). With `strict` false, the operation resolves each link of the list,
   because the case `two-links-one-not-found` expects a request for each link.
5. Build the remote map. For each index name of an entry with `remote`, start with an empty set. For each entry of that
   name, and for each of its links, add `remoteKeys(entry, root)` to the set. `root` is the value of the root key of
   the target. When the outcome of a link of the name is an error, the name gets no map entry, so its index stays
   partial (CNS-030). A name with no link gets the empty set, so its index is complete (CNS-028.03).
6. Run `manifest.evaluate(document, remote)`. Keep each failure whose `id` is in `hasKeyIds`. Return
   `constraintEntries` of these failures.

A remote node only adds a key in step 5. It gets no failure of its own, and the operation runs no query on the target
except the target queries of `remote` (CNS-029). So the document links of a target get no request (CNS-029.02).

A document of another type than a system security plan has no context node, so step 3 gives no link. Step 6 then gives
no failure, because the context queries of the `index-has-key` entry select nothing. The operation returns `[]`.

The operation does not check the document against the schema. CNS-028 takes a document that conforms to the schema, as
the resolve operations do. The evaluator reads only the nodes that the queries select. A node that does not have the
JSON type of the schema selects nothing.

### D4: One link resolves as `resolveDocumentLink` does

`src/reference.ts` gets the internal export
`resolveDocumentLinkTarget(document: OscalDocument, rootKey: string, link: string, baseUri: string | undefined,
resolver: Resolver): Promise<ResolvedTarget>`. It holds the steps of `resolveDocumentLink` after the base URI check:
`findDocumentLink`, the `AccessError` for a link that does not qualify, and `resolveImportHref` with the allowed type
`system-security-plan`. `resolveDocumentLink` calls it after its checks, so its behavior does not change. `baseUri` is
the checked base URI.

Step 4 of D3 calls it with `normalizedPath(path)` of each link. The target gets the parse of `parseTarget`, with the
schema check and the constraint manifest, as REF-016 states. So a target that fails the manifest does not resolve.

One call keeps a map from the `href` string of a link to its outcome. A second link with the same `href` takes the
outcome of the first, and gives no second request and no second parse. #86 asks for one parse of a document that two
links name. The corpus has no case of two links with the same `href`. Two `href` strings that differ and resolve to one
URI get two requests. The key is the `href` string, because the same string and the same base URI give the same URI.
The map lives for one call only.

Alternative: one request for each link, with no map. Two links with the same `href` then parse one target two times.
Rejected.

### D5: Validation of the inputs

| Input | Required | Type and limits | On failure |
|---|---|---|---|
| `document` | Yes | A plain object with one root key whose value is a plain object (`wrapperRootKey`) | `TypeError` `the document is not an OSCAL document wrapper` |
| `options` | Yes | A plain object | `TypeError` `the options are not an object` |
| `options.resolver` | Yes | A function | `TypeError` `the options.resolver is not a function` |
| `options.baseUri` | No | A string that matches the production `URI` of RFC 3986 | `TypeError` for a non-string. `ReferenceResolutionError` for a string that is not absolute |
| `options.strict` | Yes | A boolean | `TypeError` `the options.strict is not a boolean` |

The resolver of the caller owns the limits on the number and the size of requests. The operation makes at most one
request for each distinct `href` of a document link. The parse of a target has the limits of `parse`.

### D6: Error handling

The binding writes no log. Each failure goes to the caller as a rejected promise. The operation retries nothing.

| Step | Condition | Mode | Result |
|---|---|---|---|
| D3.1 | An argument has the wrong JavaScript type | Each | Rejects with a `TypeError` (D5) |
| D3.2 | The base URI is not absolute | Each | Rejects with `ReferenceResolutionError`. No request |
| D3.4 | A link does not resolve: not-found, read-error, reference-error, integrity-error, access-error, parse-error or document-type mismatch | `strict` false | The link counts as not resolved. Its index stays partial. No error |
| D3.4 | The same | `strict` true | Rejects with the error of the first such link in location order, the same object that the resolution threw |
| D3.4 | The resolution throws a value that is not an `OscalError` | Each | Rejects with that value. Such a value is a defect of the binding, because `readUri` gives each failure of the resolver as a `NotFoundError` or a `ReadError` |
| D2.6 | The manifest has an `index` entry with the `id` of an `index-has-key` entry of its index | Each | Throws an `Error` that names the `id`. A test of the loaded manifest finds it at a pin move |

The errors of a resolution are the errors of `resolveDocumentLink` (D11 of the change
`implement-reference-resolution`). Their messages can hold a URI or an `href` from the document, as
`docs/security.md` note "Error text" states.

### D7: The invariants and their owners

1. The parse path does not read a remote key. `Manifest.evaluate` owns it: only a call with a second argument reads
   remote keys, and `parse`, `isValid` and the element operations pass none.
2. The operation reads a target only through the resolver. `src/reference.ts` owns it, because D4 reuses its resolution
   steps.
3. A remote node gives no failure. `src/remote-constraints.ts` owns it, because step 5 of D3 reads only keys from a
   target, and step 6 evaluates only the local document.
4. The order of requests is the order of locations. `src/remote-constraints.ts` owns it, because it sorts the links and
   resolves them one at a time.

### D8: The harness

1. `Adapter` in `test/support/adapter.ts` gets the member
   `checkRemoteConstraints(document, baseUri, resolver, strict): Promise<ConstraintFailure[]>`. It calls
   `checkRemoteConstraints` of `src/v1/index.ts`, and maps the result with `constraintFailuresOf`.
2. `runCase` gets the rule of `check-remote-constraints` as the corpus README, operation 20, states. It parses the input
   with `adapter.parse`, and builds the resolver with `tableResolver`. With `expected-category`, it checks the error
   with `reports`. Otherwise it compares the result with `expected-constraints` by `assertSamePairs`. It compares the
   requests with `expected-requests` only when the case has the field.
3. `PENDING_OPERATIONS` becomes an empty set. Its comment and `isPendingCase` stay, for an operation that a later pin
   adds.
4. `test/runner.test.ts`: the test "each of the remaining operations is pending" becomes a test that no case is
   pending. The fake adapter `conforming` gets `checkRemoteConstraints`. It calls the resolver with each URI of
   `expected-requests`, then throws when the case expects a category, and otherwise returns `expected-constraints`.
   New mutation tests fail when the runner skips the pair comparison, or the request comparison of a case that has
   `expected-requests`. One more test checks that a case with no `expected-requests` passes with any requests.
5. The 11 entries leave `expected-failures.json`, and the record refresh of `tasks.md` updates `corpus` and `badge`.

### D9: Tests

1. `test/constraints.test.ts`, with the loaded manifest and inputs of the corpus:
   1. `remoteManifest()` builds, and holds the two entries of [Context](#context) item 3.
   2. `documentLinks` of a plan with one leveraged link selects that `link` and no other node (CNS-027.01).
   3. `remoteKeys` of a leveraged plan with a `by-component` in an implemented requirement and one in a statement
      gives both keys (CNS-027.02).
   4. `evaluate` with no second argument gives no failure for a partial entry (CNS-015.02). With a map that holds the
      key, it gives no failure (CNS-015.03). With an empty set, it gives one failure at the `link`.
   5. `remoteManifest` throws for a list where an `index` entry has the `id` of an `index-has-key` entry.
2. `test/reference.test.ts` does not change. Its tests of `resolveDocumentLink` and the 6 `resolve-document-link`
   cases check that D4 keeps the behavior of the operation.
3. `test/remote-constraints.test.ts`, with a resolver that records each URI:
   1. Each `TypeError` of D5, and no request.
   2. A relative base URI rejects with `ReferenceResolutionError` for each value of `strict`, with no request.
   3. Two links with the same `href` give one request.
   4. A resolver that throws a plain `Error` gives no failure with `strict` false, and a `ReadError` with `strict`
      true.
   5. A target that fails the constraint manifest does not resolve.
   6. A document of another type gives `[]` and no request.
   7. Each `FailureEntry` has `constraint`, `location` and `messages`.
4. The conformance runner covers the scenarios of CNS-028 to CNS-030 through the 11 cases.
5. `npm run bench` with `--baseline` of a run on `main` shows no parse row that allocates more.

### D10: The record and the documents

1. `openspec/traceability.json` gets the operation `checkRemoteConstraints` with CNS-014, CNS-015, CNS-024, CNS-026,
   CNS-027, CNS-028, CNS-029, CNS-030, and the requirements of `resolveDocumentLink`: REF-001, REF-002, REF-003,
   REF-005, REF-006, REF-007, REF-008, REF-009, REF-014, REF-015, REF-016, ERR-014 and ERR-015. The statuses of CNS-015
   and CNS-027 to CNS-030 become `implemented`.
2. `docs/security.md`, note "Links in a document": `checkRemoteConstraints` gives the URI of each document link of the
   plan to the resolver, and reads no document link of a target. Item 5 of "What to do" names it. The paragraph on the
   parse of a target in the note on the size of input names it with `resolveImport` and `resolveDocumentLink`.
3. `docs/limits.md`: the nesting-depth and alias-expansion limits apply to a target of `checkRemoteConstraints`. The
   operation has no limit on the number of document links, and the resolver of the caller caps the requests.
4. `DEVELOPING.md`, section "How the binding is checked": the `check-remote-constraints` cases pass, and no operation
   is pending. The text on `PENDING_OPERATIONS` stays for a later pin.
5. `test/security-notes.test.ts`: the list of names gets `checkRemoteConstraints`.

## Risks / Trade-offs

1. [The local document gets two walks: one in `documentLinks` and one in `evaluate`.] → The cost is linear in the size
   of the plan, and the parse of each target costs more. One walk would need a new entry point in `evaluate` for one
   caller. Accept it.
2. [A target that fails the constraint manifest does not resolve, so its keys are lost, and with `strict` true the
   operation rejects.] → REF-016 parses a target with the manifest, and CNS-028 resolves each link as REF-016 states.
   The corpus targets meet the manifest. Follow the contract.
3. [The filter by `id` in D3 step 6 depends on distinct `id` values of `index` and `index-has-key` entries.] → D2 item
   6 throws at the first call, and a test calls it, so a pin move that breaks the rule fails the check gate.
4. [#87 proposes the shipped evaluator in place of the own evaluator. This change adds code to the own evaluator.] →
   The shipped evaluator has no input for remote keys. #87 must keep the `index` and `index-has-key` code, or the
   contract store must add such an input. The proposal states this in [Impact](proposal.md#impact) item 7.
