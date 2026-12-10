# Design

## Context

See [proposal.md, Why](proposal.md#why). These facts shape the approach.

1. The pinned archive has the spec `openspec/specs/reference-resolution/spec.md` with REF-001 to REF-016. The corpus has
   63 cases of the operations `resolve-import` (52), `resolve-link` (5) and `resolve-document-link` (6). Five cases
   have `yaml` set to `false`, and the runner skips them because the binding offers YAML. The other 58 cases are in
   `test/conformance/expected-failures.json` with the owner `#84`.
2. The corpus README gives the rules of the three operations. A case names the import or the link by the Normalized
   Path of the `href` of the import, or of the `link` object (`reference`). A case gives a resolver table, a base URI
   or none, and the URIs that the operation must give to the resolver, in order (`expected-requests`).
3. The parse pipeline is in `src/parse.ts`. `parseInput(input, expected?)` decodes the text, reads the JSON, checks the
   depth, scans for repeated keys, finds the root key, and checks the schema and the constraint manifest.
   `rootKeyOf(value, expected)` in `src/validators.ts` throws `DocumentTypeMismatchError` before the schema check when
   the root key is not `expected`. `parseYaml` is `parseInput(yamlToJson(input))`.
4. `src/datatypes.ts` has the RFC 3986 grammars of the productions `URI` and `URI-reference` as
   `datatypeGrammars.uri` and `datatypeGrammars["uri-reference"]`.
5. `src/location.ts` writes a Normalized Path from segments (`normalizedPath`). It has no parser.
6. `src/constraints.ts` compiles the constraint manifest. The manifest has four `index-has-key` entries with the
   `index-name` `index-back-matter-resource`. Their targets are the `link` objects whose `href` starts with `#`, for
   these `rel` values and locations: `reference` at each `links` array, `privacy-impact-assessment` at
   `system-information`, and `diagram` at a diagram.
7. The manifest has no entry for a `doc()` call. The vendored metaschema has one `doc()` call on a `link`, in
   `oscal_ssp_metaschema_RESOLVED.xml`: `doc(system-implementation/leveraged-authorization/link[@rel='system-security-plan']/@href)/system-security-plan/...`.
   The other `doc()` call reads `import-ssp/@href`, which is an import and not a link.
8. The metaschema names the allowed document types of each import in prose, in the description of the `href` flag. A
   generator cannot read them.
9. `NotFoundError(path)` has the message `file not found: <path>`. `ReadError(path, { cause })` has the message
   `cannot read the file: <path>`.
10. `test/support/runner.ts` runs each case synchronously. `runCase`, `reportsIn` and `runWithExpectation` return
    `void`. `PENDING_OPERATIONS` holds the five resolve and remote operations. `test/runner.test.ts` checks the runner
    with a fake adapter (`conforming`) that answers from the data of each case.
11. `docs/security.md`, note "Links in a document", states that the binding never fetches an `href`.
    `test/security-notes.test.ts` checks that no file in `src/` uses the network.

## Goals / Non-Goals

**Goals:**

1. The 58 cases of #84 pass, and `expected-failures.json` has no entry for them.
2. The package reads a target only through the resolver of the caller.
3. #85 and #86 can call the internal steps of this change, and need no second resolver.

**Non-Goals:**

1. A resolver that the package offers (REF-012).
2. Profile resolution (#85) and remote constraints (#86).
3. The registry and the link builder of #76.
4. A cache of targets across calls.

## Decisions

### D1: The public surface

`src/reference.ts` exports these names. `src/v1/index.ts` re-exports them in one value statement and one type
statement.

```ts
/** What a resolver gives for one URI (REF-001). */
export interface ResolverResult {
  readonly bytes: Uint8Array;
  /** The URI that the resolver read the bytes from, for example after a redirect. */
  readonly retrievalUri: string;
}
/** Takes an absolute URI with no fragment. Throws a NotFoundError or a ReadError for a URI that it cannot read. */
export type Resolver = (uri: string) => ResolverResult | Promise<ResolverResult>;
export interface ResolveOptions {
  /** The base URI of the document. Omit it when the document has none (REF-002). */
  readonly baseUri?: string;
  readonly resolver: Resolver;
}
export interface ResolvedTarget {
  readonly document: OscalDocument;
  /** The base URI of the target, or undefined when it has none (REF-010). */
  readonly baseUri: string | undefined;
}
export function resolveImport(document: OscalDocument, reference: string, options: ResolveOptions): Promise<ResolvedTarget>;
export function resolveLink(document: OscalDocument, link: string): BackMatterResource;
export function resolveDocumentLink(document: OscalDocument, link: string, options: ResolveOptions): Promise<ResolvedTarget>;
```

The names follow the corpus operations in camel case. `reference` is the Normalized Path of the `href` of the import, and
`link` is the Normalized Path of the `link` object, as the corpus gives them. `resolveLink` returns the resource object
of the document and not a copy, as the getters of `OscalDoc` do.

Alternative: one `resolve(document, location, options)` for the three operations. REF-010, REF-011 and REF-016 are
three operations with different inputs and results, and SRF-003 wants one record entry for each. Rejected.

### D2: The resolve operations are asynchronous

`resolveImport` and `resolveDocumentLink` are `async` functions. A resolver can return a value or a promise, and the
operation awaits each call. A resolver in Node.js that reads the network or a file without blocking is asynchronous. A
synchronous resolver type would force the caller to block the event loop. Each failure of these operations rejects the
promise. They never throw synchronously. `resolveLink` reads no target, so it is synchronous and throws.

The operation calls the resolver one time at a time, and waits for each call to end. The order of the calls is then the
order of the steps in D4, which `expected-requests` checks.

Alternative: a synchronous resolver. It cannot read the network in Node.js. Rejected.

### D3: The resolver reports a category by the error class

A resolver reports the not-found category with a `NotFoundError` and the read-error category with a `ReadError`. These
are the classes of ERR-006 and ERR-012, so a caller tests for them with `instanceof` as for `parseFile`. The operation
handles each outcome of a resolver call as follows:

1. The resolver throws, or its promise rejects, with an `OscalError` of the category `not-found` or `read-error`. The
   operation rejects with that same error object (REF-001).
2. The resolver throws or rejects with any other value. The operation rejects with a new `ReadError` whose `path` is the
   URI and whose `cause` is that value (REF-001).
3. The resolver returns a value that is not an object with a `Uint8Array` in `bytes` and a string in `retrievalUri`.
   The operation rejects with a `ReadError` for the URI.
4. The `retrievalUri` does not match the production `URI` of RFC 3986. The operation rejects with a `ReadError` for the
   URI (REF-010 item 1).

Alternative: the resolver returns a result object `{ category }` for a failure. The caller then has two ways to fail,
because a resolver can still throw. Rejected.

`NotFoundError` and `ReadError` get an optional message, so that an error for a URI does not say "file":

1. `new NotFoundError(path, message?)`. The default message stays `file not found: <path>`.
2. `new ReadError(path, options?)`, with `options` of the type `{ cause?: unknown; message?: string }`. The default
   message stays `cannot read the file: <path>`. `options` becomes optional because the checks of items 3 and 4 have
   no cause.

Each existing call keeps its arguments and its message. The new messages are in [D11](#d11-error-handling).

### D4: The steps of a resolution

`resolveImport` runs these steps in order. The first step that fails ends the operation.

1. Check the arguments. `document` must pass the check of the `OscalDoc` constructor: a plain object with one root
   key whose value is a plain object. `src/document.ts` moves that check into the internal function
   `wrapperRootKey(value): string`, which returns the root key or throws the same `TypeError`. The constructor and
   `src/reference.ts` both call it. `reference` must be a string. `options` must be an object with a function in
   `resolver`, and `baseUri` must be a string or absent. A failure is a `TypeError`.
2. Check the base URI (REF-002). A given `baseUri` must match the production `URI`, else `ReferenceResolutionError`.
   Remove its fragment.
3. Find the import (D6). A `reference` that names no import `href` of the document is an `AccessError`.
4. When the `href` starts with `#`, find the resource (D7) and read its first candidate (D8). Otherwise, resolve the
   `href` against the base URI (D5), call the resolver with the result (D3), and take the retrieval URI as the base URI
   of the target.
5. Parse the bytes, and check the document type (D9).
6. Return the parsed target and its base URI.

`resolveDocumentLink` runs the same steps. Step 3 finds a document link (D6) in place of an import. So a `link` that
is not a document link gives an `AccessError` only after the base URI check (REF-016, REF-016.05).

`resolveLink` runs step 1 without `options`. Then it finds a link that the manifest ties to a back-matter resource
(D10). Then it finds the resource in the back-matter of the document (D7, item 1 only), and returns it.

### D5: A strict RFC 3986 resolver in `src/uri.ts`

`src/uri.ts` exports `resolveHref(base: string | undefined, href: string): string`. The function implements RFC 3986,
Section 5.2:

1. `href` must match the production `URI-reference` (`datatypeGrammars["uri-reference"]`). A parsed document always
   meets this rule (PRS-017), so only a document that the caller built can fail it. A failure is a
   `ReferenceResolutionError`.
2. The function splits the base and the reference with the regular expression of Appendix B. The grammar check of item
   1 and of step 2 of D4 comes first, so the split sees only valid input.
3. It transforms the reference by Section 5.2.2 with the strict rule. A reference with a scheme keeps its scheme, its
   authority and its query, and gets `remove_dot_segments` on its path. So `http:catalog.json` stays as written
   (REF-003.08).
4. A reference with no scheme and no base is a `ReferenceResolutionError` (REF-003.03).
5. It merges paths by Section 5.2.3 and removes dot segments by Section 5.2.4. Surplus `..` segments stop at the root
   (REF-003.07).
6. It writes the result by Section 5.3, with no fragment (REF-003.04). It changes no other character, so the case of a
   host and each percent-encoding stay as written (REF-003.06).

Alternative: `new URL(href, base)`. The WHATWG parser lowercases the host, and reads `http:catalog.json` as a relative
reference for a base with the scheme `http`. REF-003.06 and REF-003.08 need the opposite. Rejected.

The same function resolves an `href` of an import, of a document link and of an `rlink`. An `rlink` `href` that starts
with `#` is not a fragment reference. It resolves to the base URI with no fragment (REF-007.05).

### D6: A reference names its node by a Normalized Path

`src/location.ts` gets `parseNormalizedPath(text: string): Segment[] | undefined`. It reads the grammar of RFC 9535,
Section 2.7: `$`, then each segment as `['name']` or `[index]`. A name uses only the escapes that `normalizedPath`
writes. An index is `0` or a digit 1 to 9 followed by digits. Each other text gives `undefined`. For each segment list,
`parseNormalizedPath(normalizedPath(segments))` gives the same segments.

The operation walks the segments from the wrapper. A name selects an own member of a plain object. An index selects an
item of an array. A segment that selects nothing ends the walk with no node.

An import reference qualifies when its segments, its root key and its node match one row of this table, and the node is
a string. `i` is any index.

| Root key | Segments of the `href` | Allowed document types (REF-004) |
|---|---|---|
| `profile` | `profile`, `imports`, `i`, `href` | catalog, profile |
| `system-security-plan` | `system-security-plan`, `import-profile`, `href` | profile, catalog |
| `assessment-plan` | `assessment-plan`, `import-ssp`, `href` | system-security-plan |
| `plan-of-action-and-milestones` | `plan-of-action-and-milestones`, `import-ssp`, `href` | system-security-plan |
| `assessment-results` | `assessment-results`, `import-ap`, `href` | assessment-plan |
| `component-definition` | `component-definition`, `import-component-definitions`, `i`, `href` | component-definition |

A document link qualifies when its segments are `system-security-plan`, `system-implementation`,
`leveraged-authorizations`, `i`, `links`, `j`, its node is a plain object, its `rel` is `system-security-plan`, and its
`href` is a string. Its allowed document type is system-security-plan (REF-015).

A `reference` that does not parse, that names no node, or that does not qualify, is an `AccessError` whose
`documentType` is the root key. REF-011 and REF-016 state this category for a link that does not qualify. The design
uses the same category for an import, so that the three operations have one rule for a location that they do not
accept.

Alternative: take a segment array, or the import object, in place of a path. The corpus gives a Normalized Path, and
`FailureEntry.location` is a Normalized Path, so a caller can pass a location from a parse error. An object gives no
index, and REF-005 item 2 needs the index of the import. Rejected.

### D7: A fragment reference finds the first resource with its `uuid`

`src/backmatter.ts` gets the internal function `findResource(document: OscalDocument, uuid: string)`. It returns the
first item of `back-matter.resources` of the body whose `uuid` is the same string as `uuid`, or `undefined`. The
comparison is character for character, so case counts (REF-005.05).

For a fragment reference, the `uuid` is the text after the `#`. The search has two parts (REF-005, REF-013):

1. The back-matter of the document that holds the `href`. A match resolves with the base URI of that document.
2. Only for an `import-component-definition` at index `i`: the back-matter of the target of each import `0` to `i - 1`,
   in that order. The operation resolves an earlier import only when the search reaches it, with the same base URI and
   resolver, as `resolveImport` does. The first match stops the search, and the resource resolves with the base URI of
   that target. An error of an earlier import rejects the resolution with that error (REF-013.02).

One call of `resolveImport` keeps a map from import index to the promise of its target. An earlier import that two
searches reach resolves once (REF-013.04). The map lives for one call only. An earlier import that is itself a fragment
reference searches only the imports before it, so the search has no cycle.

No match is a `NotFoundError` whose `path` is the `href` (REF-005, REF-011). The resolver gets no call
(REF-005.02).

### D8: The first candidate of a resource gives the bytes

`src/reference.ts` has the internal function `mediaKind(mediaType: string | undefined)`. It gives `"none"` for an
absent media type, `"json"` or `"yaml"` by REF-014, and `"other"` for each other value. It removes the parameters at
the first `;`, trims spaces and tabs, and compares in lowercase.

The candidates of a resource are, in this order (REF-006):

1. Each `rlink` with a string `href` whose kind is `none` or `json`, in document order.
2. Each `rlink` with a string `href` whose kind is `yaml`, in document order. The binding offers YAML (YML-001).
3. The `base64` object, when its `value` is a string and its kind is `none`, `json` or `yaml`.

No candidate is a `ReferenceResolutionError`, and the resolver gets no call (REF-006.02). The operation reads only the
first candidate. A failure of the first candidate ends the operation (REF-006.03).

For an `rlink`, the operation resolves its `href` against the base URI of the resource (D5), and calls the resolver.
Then it checks each `hash` of the `rlink` before the parse (REF-008). `src/backmatter.ts` gets the internal function
`digestHex(algorithm: string, bytes: Uint8Array): string | undefined`. It uses `createHash` of `node:crypto` for each
algorithm of the OSCAL `HashAlgorithm` values: `SHA-224`, `SHA-256`, `SHA-384`, `SHA-512`, `SHA3-224`, `SHA3-256`,
`SHA3-384` and `SHA3-512`. It returns `undefined` for another value, and the operation skips that hash. A digest that
differs from the `value` in lowercase is an `IntegrityError` (REF-008.03). The base URI of the target is the retrieval
URI.

Alternative: check SHA-256 only. The corpus tests only SHA-256, but an `rlink` that has only a SHA-512 hash then gets no
check. The eight algorithms cost one map. Chosen: the eight.

For a `base64` object, the internal function `decodeBase64(value: string): Uint8Array` accepts only the alphabet of
RFC 4648, Section 4, in groups of four, with `=` padding, and with zero pad bits. The pattern is
`^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/][AQgw]==|[A-Za-z0-9+/]{2}[AEIMQUYcgkosw048]=)?$`. Other text is a
`ReferenceResolutionError` (REF-007.03, REF-007.04). `Buffer.from(value, "base64")` decodes the accepted text. The
resolver gets no call. The base URI of the target is the base URI of the resource (REF-010 item 2, REF-013).

### D9: The parse of a target checks the allowed types first

`src/parse.ts` gets the internal function `parseTarget(bytes: Uint8Array, allowed: readonly string[]): OscalDocument`.

1. It skips each leading UTF-8 byte order mark (`EF BB BF`), space, tab, line feed and carriage return. When the next
   byte is `{`, it runs `parseInput(bytes, allowed)`. Otherwise it runs `parseInput(yamlToJson(bytes), allowed)`
   (REF-009). Bytes with no other byte read as YAML, and the YAML pipeline reports the parse error.
2. `parseInput` and `rootKeyOf` take `expected?: string | readonly string[]`. A root key that is not in the list is a
   `DocumentTypeMismatchError`, thrown before the schema check, as for a typed parser. The first constructor argument
   is the list joined with ` or `, so the message names each allowed type, for example
   `expected a catalog or profile document, but the root key is system-security-plan` (REF-004.06).

Each target gets one parse. A typed parser keeps its argument of one string and its message.

Alternative: the generic `parse`, then a root-key check. A target of the wrong type that also fails the schema then
gives a parse error and not the mismatch. The typed parsers already check the root key first. Rejected.

### D10: `resolveLink` asks the constraint manifest which links it accepts

REF-011 accepts a `link` at a location that an `index-has-key` entry of the manifest selects for the index
`index-back-matter-resource`. `src/constraints.ts` gets:

1. A method `Manifest.targetPaths(data): Segment[][]`. It runs the document context queries and the target queries of
   each entry, with the existing `Doc`, `dedupe` and `pathOf`, and returns the path of each target. It does not
   evaluate a constraint.
2. An internal function `backMatterLinkPaths(value: unknown): Set<string>`. It compiles, on the first call, a
   `Manifest` of the `index-has-key` entries with that `index-name`, and returns the Normalized Path of each target of
   `value`.

`resolveLink` accepts the `link` when the set holds `normalizedPath` of its segments, and its node is a plain object
with a string `href`. The target query of each entry requires an `href` that starts with `#`, so a `link` to another
document is an `AccessError` (REF-011.04). The `uuid` is the text after the `#`.

Alternative: a fixed table of `rel` values and locations, as for document links in D6. The manifest is the shipped data
that REF-011 names, and a pin move can change it. A query of the manifest follows the change with no edit. Rejected.

The tables of D6 stay fixed. The metaschema states the allowed types in prose, and the manifest has no `doc()` entry
([Context](#context) items 7 and 8). A comment at each table cites its source in the metaschema. A pin move
checks the tables against the metaschema of the new release, and `DEVELOPING.md` states this step.

### D11: Error handling

The binding writes no log, as `docs/security.md` note "Audit" states. Each failure goes to the caller. No failure is
recoverable inside the operation, because REF-006 reads only the first candidate. The caller can call the operation
again.

| Step | Condition | Error | `path` or `documentType` | Message |
|---|---|---|---|---|
| D4.1 | An argument has the wrong JavaScript type | `TypeError` | | Names the argument |
| D4.2 | `baseUri` does not match `URI` | `ReferenceResolutionError` | | `the base URI <b> is not an absolute URI` |
| D4.3 | `reference` or `link` does not qualify | `AccessError` | root key | `<ref> names no import reference of the <root> document`, or `... no document link ...`, or `... no link to a back-matter resource ...` |
| D5 | The `href` does not match `URI-reference` | `ReferenceResolutionError` | | `the href <h> is not a URI reference` |
| D5 | A relative `href` and no base URI | `ReferenceResolutionError` | | `the href <h> is relative, and the document has no base URI` |
| D7 | No resource has the `uuid` | `NotFoundError` | the `href` | `no back-matter resource has the uuid <u>` |
| D8 | The resource has no candidate | `ReferenceResolutionError` | | `the resource <u> has no JSON or YAML content` |
| D8 | A `base64` value is not strict base64 | `ReferenceResolutionError` | | `the base64 value of the resource <u> is not valid` |
| D3.1 | The resolver reports not-found or read-error | The error of the resolver | as the resolver set it | as the resolver set it |
| D3.2 | The resolver fails in another way | `ReadError`, `cause` set | the URI | `the resolver failed for <uri>` |
| D3.3 | The resolver result has the wrong shape | `ReadError` | the URI | `the resolver gave no bytes and retrieval URI for <uri>` |
| D3.4 | The retrieval URI does not match `URI` | `ReadError` | the URI | `the resolver gave the retrieval URI <r> for <uri>, which is not an absolute URI` |
| D8 | A digest differs | `IntegrityError` | | `the <alg> hash of <uri> does not match` |
| D9 | The bytes are not a valid document | `ParseError`, as `parse` and `parseYaml` give it | | as `parse` gives it |
| D9 | The root key is not allowed | `DocumentTypeMismatchError` | | names each allowed type |

Treat the message of each error that holds text of the document or of the resolver as untrusted text, as `docs/security.md`
note "Error text" states.

The operations read only the nodes that the steps need, and they do not check the document against the schema. A node
that does not have the JSON type of the schema counts as absent. For example, a `resources` member that is not an array
holds no resource. A parsed document always has the types of the schema.

### D12: The harness runs the three operations

1. `Adapter` in `test/support/adapter.ts` gets four members:
   1. `resolveImport(document, reference, baseUri, resolver)` and `resolveDocumentLink(...)`, each returning
      `Promise<{ document: unknown; baseUri: string | undefined }>`.
   2. `resolveLink(document, reference): unknown`.
   3. `resolverError(category: "not-found" | "read-error", uri: string): unknown`. It returns a `NotFoundError` or a
      `ReadError` for the URI, so the runner can make the error of a table entry without a class of the binding.
2. `runCase`, `reportsIn` and `runWithExpectation` in `test/support/runner.ts` become `async` and return
   `Promise<void>`. Each existing rule awaits `reports`. `test/conformance.test.ts` gives `test` an `async` function
   that awaits `runWithExpectation`.
3. The runner builds the resolver of a case from `resolver`. The resolver appends each URI to a list. An entry with
   `input` gives the bytes of that corpus file, and `retrieval-uri` or the URI. An entry with `category` throws
   `adapter.resolverError`. A URI that is not in the table throws `adapter.resolverError("not-found", uri)`.
4. The rule of `resolve-import` and `resolve-document-link` parses the input with `adapter.parse`. It calls the
   operation with `reference`, `base-uri` and the resolver. With `expected-category`, it checks the error as
   `reportsIn` does. Otherwise it compares the canonical form of `adapter.serialize(result.document)` with `expected`,
   and `result.baseUri ?? null` with `expected-base-uri`. In each case it compares the list of URIs with
   `expected-requests`.
5. The rule of `resolve-link` parses the input, calls `adapter.resolveLink`, and checks `expected-category` or compares
   the canonical form of the result with `expected-element`.
6. `PENDING_OPERATIONS` keeps `resolve-profile` and `check-remote-constraints`. The 58 entries of `#84` leave
   `expected-failures.json`.
7. `test/runner.test.ts` awaits each `runCase` and uses `assert.rejects` in place of `assert.throws` for a call of
   `runCase`. The fake adapter `conforming` gets the four members: a fake resolve operation calls the resolver with each
   URI of `expected-requests`, ignores its result, and then fails or returns the marker document with
   `expected-base-uri`. New tests change one answer and expect the case to fail: one request fewer, the requests in
   another order, another base URI, another target, and another resource for `resolve-link`. A test checks the table
   resolver: the bytes of `input`, the `retrieval-uri`, the error of a `category` entry, and not-found for a URI that is
   not in the table. The test "each of the five new operations is pending" changes to the two pending operations.

Alternative: keep `runCase` synchronous, and add a second, asynchronous runner for the resolve operations. The rules of
#85 and #86 are also asynchronous, so two runners would stay. Rejected.

### D13: The record and the statuses

`openspec/traceability.json` gets these entries:

| Name | Requirements |
|---|---|
| `resolveImport` | REF-001 to REF-010, REF-013, REF-014, ERR-014, ERR-015 |
| `resolveLink` | REF-005, REF-011 |
| `resolveDocumentLink` | REF-001, REF-002, REF-003, REF-005 to REF-009, REF-014, REF-015, REF-016, ERR-014, ERR-015 |
| `Resolver` | REF-001 |
| `ResolverResult` | REF-001, REF-010 |
| `ResolveOptions` | REF-001, REF-002 |
| `ResolvedTarget` | REF-010, REF-016 |

The entry `ReferenceResolutionError` cites ERR-009 and ERR-014. The entry `IntegrityError` cites ERR-009 and ERR-015.
REF-001 to REF-011, REF-013 to REF-016, ERR-014 and ERR-015 get the status `implemented`. REF-012 keeps
`not-implemented`, because the package offers no resolver, as YML-007 keeps it for the typed YAML parsers that the
package does not offer. ERR-016 keeps `not-implemented` for #85. The binding checker refreshes `corpus` and `badge` from
the results file.

### D14: Documents

1. `docs/security.md`, note "Links in a document": the binding does not fetch an `href` itself. `resolveImport` and
   `resolveDocumentLink` give an absolute URI that comes from the document to the resolver of the caller, and read a
   target only through it. The list "What to do" gets an item: apply items 1 and 2 in the resolver, throw a `ReadError`
   for a refused URI, and cap the size of the bytes.
2. `docs/security.md`, note "Size and time": the two operations parse the bytes of a target as `parse` does, and a
   `base64` value has no size limit.
3. `docs/security.md`, note "Error text": `NotFoundError.path` and `ReadError.path` can hold a URI or an `href` of the
   document, and `ReadError.cause` can hold the error of the resolver.
4. `docs/limits.md`: the nesting-depth and alias-expansion limits apply to the parse of a target of `resolveImport` and
   `resolveDocumentLink`.
5. `DEVELOPING.md`, section "How the binding is checked": the three operations pass, and two operations stay pending. The
   pin-move list gets a step: check the tables of D6 against the metaschema of the new release.

### D15: Tests

1. `test/uri.test.ts` (unit): each normal and abnormal example of RFC 3986, Section 5.4, with the base
   `http://a/b/c/d;p?q` and the strict result `g:h` and `http:g`. Also the REF-003 scenarios, a relative `href` with no
   base, and an `href` that is not a URI reference.
2. `test/location.test.ts` (unit): `parseNormalizedPath` gives the segments back for each path that `normalizedPath`
   writes, including each escape, and gives `undefined` for a path with double quotes, a leading zero, a negative index,
   a wildcard, or text after the last `]`.
3. `test/backmatter.test.ts` (unit): `findResource` returns the first match and is case-sensitive. `digestHex` gives
   the known digest of `abc` for each of the eight algorithms and `undefined` for `MD5`.
4. `test/reference.test.ts` (unit, with in-memory documents and resolvers):
   1. `mediaKind`, `decodeBase64` and the first-byte selection of `parseTarget`, at each boundary of D8 and D9.
   2. The `TypeError` of each argument rule, as a rejected promise for the two asynchronous operations.
   3. The `AccessError` of a path that does not parse, names no node, or does not qualify.
   4. The four outcomes of D3: the same error object passes through, a `TypeError` of the resolver becomes a
      `ReadError` with that `cause`, a result with no `bytes` is a `ReadError`, and a synchronous resolver works.
   5. A SHA-512 hash that differs is an `IntegrityError`, and a hash with the algorithm `MD5` gets no check.
   6. The message of a mismatch names each allowed type (REF-004.02, REF-004.06, REF-015.02).
   7. `resolveLink` returns the same object as the resource in the document.
5. `test/security-notes.test.ts`: `src/reference.ts` and `src/uri.ts` import no `node:fs`. A `file:` `href` goes to the
   resolver as written, and the bytes of the target are the bytes that the resolver gave.
6. The corpus (integration): the 58 cases through the harness of D12.

## Risks / Trade-offs

1. [A pin move adds an import kind or a `doc()` link] → The tables of D6 do not follow it. `DEVELOPING.md` makes the
   check of the tables a step of each pin move. A new corpus case of the new release fails until the tables change.
2. [A resolver of the caller reads any URI that a document holds] → The binding cannot decide which URIs are safe.
   `docs/security.md` tells the caller to refuse URIs in the resolver.
3. [The asynchronous `runCase` changes many call sites of `test/runner.test.ts`] → The change is mechanical. A missed
   `await` leaves a rejected promise with no handler, and Node.js then fails the test file. Task 3.4 checks that each
   mutation test still fails its case.
4. [`DocumentTypeMismatchError` takes a joined list as its first argument] → The constructor uses the argument only in
   its message, and the class has no field for it. No caller can see the difference.
