// Copyright 2026 Always August, LLC
// SPDX-License-Identifier: Apache-2.0
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

/**
 * Reference resolution (REF-001 to REF-016). The three operations follow an import, a back-matter link and a document
 * link. They read a target only through the resolver that the caller gives (REF-001), and they never read a file or the
 * network themselves.
 */
import { digestHex, findResource } from "./backmatter.ts";
import { backMatterLinkPaths } from "./constraints.ts";
import { datatypeGrammars } from "./datatypes.ts";
import { wrapperRootKey } from "./document.ts";
import {
  AccessError,
  IntegrityError,
  NotFoundError,
  OscalError,
  ParseError,
  ReadError,
  ReferenceResolutionError,
  ResolutionError,
} from "./errors.ts";
import type { BackMatterResource, OscalDocument } from "./generated/oscal.ts";
import { checkJsonText } from "./json-text.ts";
import { normalizedPath, parseNormalizedPath, type Segment } from "./location.ts";
import { declaredVersionOf, otherMajor, otherMajorMessage, versionPropertyOf } from "./oscal-version.ts";
import { parseTarget } from "./parse.ts";
import { decodeText } from "./text.ts";
import { resolveHref } from "./uri.ts";
import {
  collectSelected,
  depthLimitMessage,
  documentValidators,
  exceedsDepthLimit,
  passes,
  rootKeyOf,
} from "./validators.ts";
import { yamlToJson } from "./yaml.ts";

/** What a resolver gives for one URI (REF-001). */
export interface ResolverResult {
  readonly bytes: Uint8Array;
  /** The URI that the resolver read the bytes from, for example after a redirect. */
  readonly retrievalUri: string;
}

/**
 * Takes an absolute URI with no fragment (REF-001). Throws a `NotFoundError` or a `ReadError` for a URI that it cannot
 * read. The operation awaits a result that is a promise.
 */
export type Resolver = (uri: string) => ResolverResult | Promise<ResolverResult>;

/** The arguments of a resolve operation that reads a target. */
export interface ResolveOptions {
  /** The base URI of the document. Omit it when the document has none (REF-002). */
  readonly baseUri?: string;
  readonly resolver: Resolver;
}

/** The parsed target of a resolve operation, and the base URI of the target (REF-010, REF-016). */
export interface ResolvedTarget {
  readonly document: OscalDocument;
  /** The base URI of the target, or undefined when it has none. */
  readonly baseUri: string | undefined;
}

/**
 * An imported target (D4 of implement-profile-resolution). It adds the URI that the operation gave to the resolver
 * and the retrieval URI that the resolver gave, or `undefined` for a base64 target.
 */
export interface ImportedTarget extends ResolvedTarget {
  readonly retrievalUri: string | undefined;
  readonly requestUri: string | undefined;
}

/** An import row of the metaschema (REF-004). A `null` pattern item is an array index. */
interface ImportRow {
  readonly rootKey: string;
  readonly pattern: readonly (string | null)[];
  readonly allowed: readonly string[];
}

// Each row cites the description of the `href` flag of its assembly in the vendored metaschema. A pin move checks the
// table against the metaschema of the new release (DEVELOPING.md).
const importRows: readonly ImportRow[] = [
  // oscal_profile_metaschema_RESOLVED.xml, import/href: "the base catalog or profile".
  { rootKey: "profile", pattern: ["profile", "imports", null, "href"], allowed: ["catalog", "profile"] },
  // oscal_ssp_metaschema_RESOLVED.xml, import-profile/href: "the profile or catalog".
  {
    rootKey: "system-security-plan",
    pattern: ["system-security-plan", "import-profile", "href"],
    allowed: ["profile", "catalog"],
  },
  // oscal_assessment-common_metaschema_RESOLVED.xml, import-ssp/href: "the system security plan".
  {
    rootKey: "assessment-plan",
    pattern: ["assessment-plan", "import-ssp", "href"],
    allowed: ["system-security-plan"],
  },
  // oscal_assessment-common_metaschema_RESOLVED.xml, import-ssp/href: "the system security plan".
  {
    rootKey: "plan-of-action-and-milestones",
    pattern: ["plan-of-action-and-milestones", "import-ssp", "href"],
    allowed: ["system-security-plan"],
  },
  // oscal_assessment-results_metaschema_RESOLVED.xml, import-ap/href: "the assessment plan".
  {
    rootKey: "assessment-results",
    pattern: ["assessment-results", "import-ap", "href"],
    allowed: ["assessment-plan"],
  },
  // oscal_component_metaschema_RESOLVED.xml, import-component-definition/href: "a resource that defines a set of
  // components and/or capabilities", which REF-004 reads as a component definition.
  {
    rootKey: "component-definition",
    pattern: ["component-definition", "import-component-definitions", null, "href"],
    allowed: ["component-definition"],
  },
];

// oscal_ssp_metaschema_RESOLVED.xml: doc(system-implementation/leveraged-authorization/
// link[@rel='system-security-plan']/@href)/system-security-plan (REF-015).
const documentLinkPattern: readonly (string | null)[] = [
  "system-security-plan",
  "system-implementation",
  "leveraged-authorizations",
  null,
  "links",
  null,
];

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** Checks the `document` argument with the check of the `OscalDoc` constructor (D4 step 1). */
export function documentRootKey(document: unknown): string {
  try {
    return wrapperRootKey(document);
  } catch {
    throw new TypeError("the document is not an OSCAL document wrapper");
  }
}

/** Checks the `options` argument (D4 step 1). */
export function resolveOptions(options: unknown): { baseUri: string | undefined; resolver: Resolver } {
  if (!isPlainObject(options)) throw new TypeError("the options are not an object");
  if (typeof options.resolver !== "function") throw new TypeError("the options.resolver is not a function");
  if (options.baseUri !== undefined && typeof options.baseUri !== "string") {
    throw new TypeError("the options.baseUri is not a string");
  }
  return { baseUri: options.baseUri, resolver: options.resolver as Resolver };
}

/** Checks a base URI against the production `URI` of RFC 3986 and removes its fragment (REF-002). */
export function checkedBaseUri(baseUri: string | undefined): string | undefined {
  if (baseUri === undefined) return undefined;
  if (!datatypeGrammars.uri(baseUri)) {
    throw new ReferenceResolutionError(`the base URI ${baseUri} is not an absolute URI`);
  }
  const fragment = baseUri.indexOf("#");
  return fragment === -1 ? baseUri : baseUri.slice(0, fragment);
}

/** The node that the segments select from the wrapper, or `undefined` when a segment selects nothing (D6). */
export function nodeAt(document: unknown, segments: readonly Segment[]): unknown {
  let node: unknown = document;
  for (const segment of segments) {
    if (typeof segment === "number") {
      if (!Array.isArray(node) || segment < 0 || segment >= node.length) return undefined;
      node = node[segment];
    } else {
      if (!isPlainObject(node) || !Object.hasOwn(node, segment)) return undefined;
      node = node[segment];
    }
  }
  return node;
}

/** Matches a pattern of a table. Returns the index of a `null` item, or `undefined` when a row does not match. */
function matchPattern(
  pattern: readonly (string | null)[],
  segments: readonly Segment[],
): { index: number | undefined } | undefined {
  if (pattern.length !== segments.length) return undefined;
  let index: number | undefined;
  for (let i = 0; i < pattern.length; i++) {
    const expected = pattern[i];
    const actual = segments[i];
    if (expected === null) {
      if (typeof actual !== "number") return undefined;
      index = actual;
    } else if (actual !== expected) return undefined;
  }
  return { index };
}

interface ImportReference {
  readonly row: ImportRow;
  readonly index: number | undefined;
  readonly href: string;
}

/** Finds the import `href` that `reference` names, when the table accepts it (D6). */
function findImport(document: OscalDocument, rootKey: string, reference: string): ImportReference | undefined {
  const segments = parseNormalizedPath(reference);
  if (segments === undefined) return undefined;
  for (const row of importRows) {
    if (row.rootKey !== rootKey) continue;
    const match = matchPattern(row.pattern, segments);
    if (match === undefined) continue;
    const href = nodeAt(document, segments);
    if (typeof href !== "string") return undefined;
    return { row, index: match.index, href };
  }
  return undefined;
}

/** Finds the document link that `link` names (D6, REF-015). */
function findDocumentLink(
  document: OscalDocument,
  rootKey: string,
  link: string,
): { href: string } | undefined {
  if (rootKey !== "system-security-plan") return undefined;
  const segments = parseNormalizedPath(link);
  if (segments === undefined || matchPattern(documentLinkPattern, segments) === undefined) return undefined;
  const node = nodeAt(document, segments);
  if (!isPlainObject(node) || node.rel !== "system-security-plan" || typeof node.href !== "string") return undefined;
  return { href: node.href };
}

/** The bytes that REF-009 skips before it reads the first byte of a target. */
const skippedBeforeTarget = new Set([0x20, 0x09, 0x0a, 0x0d]);

/**
 * Parses a target with the schema check only, as the corpus runner does for an import of `resolveProfile` (D4 of
 * implement-profile-resolution). The steps are the steps of `parseTarget`, without the constraint manifest and without
 * the version fault of PRS-026. A parse error carries the version property as in `parseTarget` (PRS-027).
 *
 * A parsed value whose declared `oscal-version` has another major number than the active release gives a
 * `ResolutionError` (PRR-041), and not a `ParseError`. The check runs after the depth limit, the repeated key scan
 * and the lone surrogate scan, so a failure of one of those stays a `ParseError`. It runs before the root key check
 * and the schema check, so the failure of those for such a value is a `ResolutionError` too. A text that no parse
 * reads gives a `ParseError`, because it has no declared version. Only `resolveImportTarget` calls this function.
 */
function parseTargetSchemaOnly(bytes: Uint8Array, allowed: readonly string[]): OscalDocument {
  let start = 0;
  for (;;) {
    if (bytes[start] === 0xef && bytes[start + 1] === 0xbb && bytes[start + 2] === 0xbf) start += 3;
    else if (skippedBeforeTarget.has(bytes[start])) start++;
    else break;
  }
  const parseSchema = (input: string | Uint8Array, json: boolean): unknown => {
    const text = decodeText(input);
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch (error) {
      throw new ParseError(`the input is not valid JSON: ${(error as Error).message}`);
    }
    if (exceedsDepthLimit(value)) throw new ParseError(depthLimitMessage, [], { limit: "nesting-depth" });
    checkJsonText(text);
    const declared = declaredVersionOf(value);
    if (otherMajor(declared)) throw new ResolutionError(otherMajorMessage(declared!));
    const version = versionPropertyOf(declared, json);
    const rootKey = rootKeyOf(value, allowed, version);
    if (!passes(documentValidators(rootKey).failFast, value)) {
      const failures = collectSelected(documentValidators(rootKey).full, value);
      throw new ParseError(`the ${rootKey} document is not valid at ${failures.length} fault(s)`, failures, { version });
    }
    return value;
  };
  // The YAML parse gets all the bytes, so that the indentation and the line and column of an error stay as the target
  // has them, as in parseTarget.
  const json = bytes[start] === 0x7b;
  return parseSchema(json ? bytes.subarray(start) : yamlToJson(bytes), json) as OscalDocument;
}

/** The four outcomes of a resolver call (D3). */
async function readUri(resolver: Resolver, uri: string): Promise<ResolverResult> {
  let result: unknown;
  try {
    result = await resolver(uri);
  } catch (error) {
    if (error instanceof OscalError && (error.category === "not-found" || error.category === "read-error")) {
      throw error;
    }
    throw new ReadError(uri, { cause: error, message: `the resolver failed for ${uri}` });
  }
  if (
    !isPlainObject(result) ||
    !(result.bytes instanceof Uint8Array) ||
    typeof result.retrievalUri !== "string"
  ) {
    throw new ReadError(uri, { message: `the resolver gave no bytes and retrieval URI for ${uri}` });
  }
  const { bytes, retrievalUri } = result as unknown as ResolverResult;
  if (!datatypeGrammars.uri(retrievalUri)) {
    throw new ReadError(uri, {
      message: `the resolver gave the retrieval URI ${retrievalUri} for ${uri}, which is not an absolute URI`,
    });
  }
  return { bytes, retrievalUri };
}

/** The kind of a media type (REF-014). Parameters and the case of the letters do not matter. */
function mediaKind(mediaType: string | undefined): "none" | "json" | "yaml" | "other" {
  if (mediaType === undefined) return "none";
  const end = mediaType.indexOf(";");
  const value = (end === -1 ? mediaType : mediaType.slice(0, end))
    .replace(/^[ \t]+|[ \t]+$/g, "")
    .toLowerCase();
  if (value === "application/json" || value.endsWith("+json")) return "json";
  if (value === "application/yaml" || value.endsWith("+yaml")) return "yaml";
  return "other";
}

type Candidate =
  | { readonly kind: "rlink"; readonly href: string; readonly rlink: Record<string, unknown> }
  | { readonly kind: "base64"; readonly value: string };

/** The candidates of a resource in the order of REF-006: JSON and no media type, then YAML, then base64. */
function candidatesOf(resource: BackMatterResource): Candidate[] {
  const record = resource as unknown as Record<string, unknown>;
  const rlinks = Array.isArray(record.rlinks) ? record.rlinks.filter(isPlainObject) : [];
  const kindOf = (rlink: Record<string, unknown>): ReturnType<typeof mediaKind> =>
    mediaKind(typeof rlink["media-type"] === "string" ? rlink["media-type"] : undefined);
  const candidates: Candidate[] = [];
  for (const rlink of rlinks) {
    if (typeof rlink.href !== "string") continue;
    const kind = kindOf(rlink);
    if (kind === "none" || kind === "json") candidates.push({ kind: "rlink", href: rlink.href, rlink });
  }
  for (const rlink of rlinks) {
    if (typeof rlink.href === "string" && kindOf(rlink) === "yaml") {
      candidates.push({ kind: "rlink", href: rlink.href, rlink });
    }
  }
  const base64 = record.base64;
  if (isPlainObject(base64) && typeof base64.value === "string") {
    const kind = mediaKind(typeof base64["media-type"] === "string" ? base64["media-type"] : undefined);
    if (kind !== "other") candidates.push({ kind: "base64", value: base64.value });
  }
  return candidates;
}

const base64Alphabet = /^[A-Za-z0-9+/]*$/;

/** The last characters that a value with two pad characters, and a value with one, can end in (pad bits of zero). */
const lastBeforeTwoPads = "AQgw";
const lastBeforeOnePad = "AEIMQUYcgkosw048";

/**
 * Whether `value` is the strict RFC 4648, Section 4, base64 text, with its padding and with pad bits of zero. The check
 * is a scan with no repeated group, so a long value cannot overflow the stack of the regular expression engine.
 */
function isStrictBase64(value: string): boolean {
  if (value.length % 4 !== 0) return false;
  let end = value.length;
  while (end > 0 && value[end - 1] === "=" && value.length - end < 2) end--;
  if (!base64Alphabet.test(value.slice(0, end))) return false;
  const pads = value.length - end;
  if (pads === 2) return lastBeforeTwoPads.includes(value[end - 1]);
  if (pads === 1) return lastBeforeOnePad.includes(value[end - 1]);
  return true;
}

/** Decodes the strict RFC 4648, Section 4, base64 of a `base64` object (REF-007). */
function decodeBase64(uuid: string, value: string): Uint8Array {
  if (!isStrictBase64(value)) {
    throw new ReferenceResolutionError(`the base64 value of the resource ${uuid} is not valid`);
  }
  return Buffer.from(value, "base64");
}

/** Checks each supported hash of an rlink before the parse (REF-008). */
function checkHashes(rlink: Record<string, unknown>, uri: string, bytes: Uint8Array): void {
  const hashes = rlink.hashes;
  if (!Array.isArray(hashes)) return;
  for (const hash of hashes) {
    if (!isPlainObject(hash) || typeof hash.algorithm !== "string" || typeof hash.value !== "string") continue;
    const digest = digestHex(hash.algorithm, bytes);
    if (digest === undefined) continue;
    if (digest !== hash.value.toLowerCase()) {
      throw new IntegrityError(`the ${hash.algorithm} hash of ${uri} does not match`);
    }
  }
}

export interface ResolutionContext {
  readonly resolver: Resolver;
  readonly baseUri: string | undefined;
  /** The earlier import index to its target, for one call of `resolveImport` (REF-013). */
  readonly earlier: Map<number, Promise<ResolvedTarget>>;
  /** Runs with each URI directly before the resolver call (PRR-042). */
  readonly beforeRequest: (uri: string) => void;
  /** When true, the target gets the schema check only. */
  readonly schemaOnly: boolean;
}

/** Parses the bytes of a target and returns the target, its base URI, and the request and retrieval URIs (REF-009, REF-010). */
function targetOf(
  bytes: Uint8Array,
  baseUri: string | undefined,
  allowed: readonly string[],
  context: ResolutionContext,
  retrievalUri: string | undefined,
  requestUri: string | undefined,
): ImportedTarget {
  const document = context.schemaOnly ? parseTargetSchemaOnly(bytes, allowed) : parseTarget(bytes, allowed);
  return { document, baseUri, retrievalUri, requestUri };
}

/** Reads the first candidate of a resource (REF-006 to REF-008). */
async function readResource(
  resource: BackMatterResource,
  uuid: string,
  baseUri: string | undefined,
  allowed: readonly string[],
  context: ResolutionContext,
): Promise<ImportedTarget> {
  const candidates = candidatesOf(resource);
  if (candidates.length === 0) {
    throw new ReferenceResolutionError(`the resource ${uuid} has no JSON or YAML content`);
  }
  const candidate = candidates[0];
  if (candidate.kind === "base64") {
    return targetOf(decodeBase64(uuid, candidate.value), baseUri, allowed, context, undefined, undefined);
  }
  const uri = resolveHref(baseUri, candidate.href);
  context.beforeRequest(uri);
  const { bytes, retrievalUri } = await readUri(context.resolver, uri);
  checkHashes(candidate.rlink, uri, bytes);
  return targetOf(bytes, retrievalUri, allowed, context, retrievalUri, uri);
}

/** Finds a fragment resource and reads it (REF-005, REF-013). */
async function resolveFragment(
  document: OscalDocument,
  rootKey: string,
  row: ImportRow,
  index: number | undefined,
  href: string,
  context: ResolutionContext,
): Promise<ImportedTarget> {
  const uuid = href.slice(1);
  const local = findResource(document, uuid);
  if (local !== undefined) return readResource(local, uuid, context.baseUri, row.allowed, context);
  if (row.rootKey === "component-definition" && index !== undefined) {
    for (let earlier = 0; earlier < index; earlier++) {
      const target = await resolveEarlierImport(document, rootKey, earlier, context);
      const resource = findResource(target.document, uuid);
      if (resource !== undefined) return readResource(resource, uuid, target.baseUri, row.allowed, context);
    }
  }
  throw new NotFoundError(href, `no back-matter resource has the uuid ${uuid}`);
}

/** Resolves an `import-component-definition` at an index, once per call of `resolveImport` (REF-013). */
function resolveEarlierImport(
  document: OscalDocument,
  rootKey: string,
  index: number,
  context: ResolutionContext,
): Promise<ResolvedTarget> {
  const cached = context.earlier.get(index);
  if (cached !== undefined) return cached;
  const row = importRows.find((candidate) => candidate.rootKey === "component-definition")!;
  const promise = (async () => {
    const href = nodeAt(document, ["component-definition", "import-component-definitions", index, "href"]);
    if (typeof href !== "string") {
      throw new AccessError(rootKey, `no import-component-definition at index ${index}`);
    }
    return resolveImportHref(document, rootKey, row, index, href, context);
  })();
  context.earlier.set(index, promise);
  return promise;
}

/** Runs steps 4 to 6 of D4 for an import `href`. */
async function resolveImportHref(
  document: OscalDocument,
  rootKey: string,
  row: ImportRow,
  index: number | undefined,
  href: string,
  context: ResolutionContext,
): Promise<ImportedTarget> {
  if (href.startsWith("#")) return resolveFragment(document, rootKey, row, index, href, context);
  const uri = resolveHref(context.baseUri, href);
  context.beforeRequest(uri);
  const { bytes, retrievalUri } = await readUri(context.resolver, uri);
  return targetOf(bytes, retrievalUri, row.allowed, context, retrievalUri, uri);
}

/**
 * Resolves one import reference of a document (REF-010). `reference` is the Normalized Path of the `href` of the
 * import. The operation reads the target only through `options.resolver`, and returns the parsed target and its base
 * URI. It throws an `AccessError` for a reference that names no import, a `ReferenceResolutionError` for a URI or a
 * base64 value that is not valid, a `NotFoundError` for a fragment that names no resource, a `ReadError` for a failure
 * of the resolver, an `IntegrityError` for a hash that differs, and a `ParseError` for a target that is not an OSCAL
 * document of an allowed type (D11).
 */
export async function resolveImport(
  document: OscalDocument,
  reference: string,
  options: ResolveOptions,
): Promise<ResolvedTarget> {
  const rootKey = documentRootKey(document);
  if (typeof reference !== "string") throw new TypeError("the reference is not a string");
  const { baseUri, resolver } = resolveOptions(options);
  const base = checkedBaseUri(baseUri);
  const found = findImport(document, rootKey, reference);
  if (found === undefined) {
    throw new AccessError(rootKey, `${reference} names no import reference of the ${rootKey} document`);
  }
  const context: ResolutionContext = {
    resolver,
    baseUri: base,
    earlier: new Map(),
    beforeRequest: () => {},
    schemaOnly: false,
  };
  const target = await resolveImportHref(document, rootKey, found.row, found.index, found.href, context);
  return { document: target.document, baseUri: target.baseUri };
}

/**
 * Resolves one import of a profile for profile resolution (D4 of implement-profile-resolution). `baseUri` is already
 * checked. The function calls `beforeRequest` with each URI directly before the resolver call, and it returns the
 * request and retrieval URIs. The target gets the schema check only, as the corpus runner does.
 */
export async function resolveImportTarget(
  document: OscalDocument,
  reference: string,
  baseUri: string | undefined,
  resolver: Resolver,
  beforeRequest: (uri: string) => void,
): Promise<ImportedTarget> {
  const rootKey = documentRootKey(document);
  if (typeof reference !== "string") throw new TypeError("the reference is not a string");
  const found = findImport(document, rootKey, reference);
  if (found === undefined) {
    throw new AccessError(rootKey, `${reference} names no import reference of the ${rootKey} document`);
  }
  const context: ResolutionContext = { resolver, baseUri, earlier: new Map(), beforeRequest, schemaOnly: true };
  return resolveImportHref(document, rootKey, found.row, found.index, found.href, context);
}

/**
 * Resolves one `link` to a back-matter resource of a document, and reads no target (REF-011). `link` is the Normalized
 * Path of the `link` object. The operation returns the resource object of the document. It throws an `AccessError` for
 * a link that the constraint manifest does not tie to a back-matter resource, and a `NotFoundError` for an `href` that
 * names no resource (D11).
 */
export function resolveLink(document: OscalDocument, link: string): BackMatterResource {
  const rootKey = documentRootKey(document);
  if (typeof link !== "string") throw new TypeError("the link is not a string");
  const segments = parseNormalizedPath(link);
  const node = segments === undefined ? undefined : nodeAt(document, segments);
  if (
    segments === undefined ||
    !isPlainObject(node) ||
    typeof node.href !== "string" ||
    !backMatterLinkPaths(document).has(normalizedPath(segments))
  ) {
    throw new AccessError(rootKey, `${link} names no link to a back-matter resource of the ${rootKey} document`);
  }
  const uuid = node.href.slice(1);
  const resource = findResource(document, uuid);
  if (resource === undefined) {
    throw new NotFoundError(node.href, `no back-matter resource has the uuid ${uuid}`);
  }
  return resource;
}

/**
 * Resolves one document link after the caller has checked the base URI (D4). `baseUri` is the checked base URI.
 */
export async function resolveDocumentLinkTarget(
  document: OscalDocument,
  rootKey: string,
  link: string,
  baseUri: string | undefined,
  resolver: Resolver,
): Promise<ResolvedTarget> {
  const found = findDocumentLink(document, rootKey, link);
  if (found === undefined) {
    throw new AccessError(rootKey, `${link} names no document link of the ${rootKey} document`);
  }
  const row: ImportRow = {
    rootKey: "system-security-plan",
    pattern: documentLinkPattern,
    allowed: ["system-security-plan"],
  };
  const context: ResolutionContext = {
    resolver,
    baseUri,
    earlier: new Map(),
    beforeRequest: () => {},
    schemaOnly: false,
  };
  return resolveImportHref(document, rootKey, row, undefined, found.href, context);
}

/**
 * Resolves one document link of a system security plan (REF-016). `link` is the Normalized Path of the `link` object
 * with the `rel` `system-security-plan` of a leveraged authorization. The operation reads the target only through
 * `options.resolver`, and returns the parsed target and its base URI. It throws the errors of `resolveImport`, and an
 * `AccessError` for a link that is not a document link (D11). The base URI check comes first (REF-016.05).
 */
export async function resolveDocumentLink(
  document: OscalDocument,
  link: string,
  options: ResolveOptions,
): Promise<ResolvedTarget> {
  const rootKey = documentRootKey(document);
  if (typeof link !== "string") throw new TypeError("the link is not a string");
  const { baseUri, resolver } = resolveOptions(options);
  const base = checkedBaseUri(baseUri);
  return resolveDocumentLinkTarget(document, rootKey, link, base, resolver);
}
