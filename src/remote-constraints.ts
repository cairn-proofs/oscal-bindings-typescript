/**
 * Remote constraint validation (CNS-027 to CNS-030). The operation resolves the document links of a system security
 * plan through the resolver of the caller, adds the keys of the remote target nodes to the index, and checks the
 * index-has-key entries of that index.
 */
import { constraintEntries, loadManifest } from "./constraints.ts";
import { wrapperRootKey } from "./document.ts";
import { type FailureEntry, OscalError } from "./errors.ts";
import type { OscalDocument } from "./generated/oscal.ts";
import { compareLocations, normalizedPath, type Segment } from "./location.ts";
import {
  checkedBaseUri,
  resolveDocumentLinkTarget,
  resolveOptions,
  type ResolvedTarget,
  type ResolveOptions,
  type Resolver,
} from "./reference.ts";

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** Checks the document argument with the check of the resolve operations (D5). */
function documentRootKey(document: unknown): string {
  try {
    return wrapperRootKey(document);
  } catch {
    throw new TypeError("the document is not an OSCAL document wrapper");
  }
}

/** The node that a Normalized Path selects, or `undefined` when a segment selects nothing. */
function nodeAt(document: unknown, path: readonly Segment[]): unknown {
  let node = document;
  for (const segment of path) {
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

/** The `href` of the link at `path`, or `undefined` when the node has no string `href`. */
function linkHref(document: unknown, path: readonly Segment[]): string | undefined {
  const node = nodeAt(document, path);
  return isPlainObject(node) && typeof node.href === "string" ? node.href : undefined;
}

/** The value of the root key of a target wrapper. */
function rootValue(document: OscalDocument): unknown {
  return (document as unknown as Record<string, unknown>)[wrapperRootKey(document)];
}

/**
 * Checks the index-has-key entries whose index reads another document (CNS-028). The operation resolves each document
 * link that the `remote` queries of the manifest select, as `resolveDocumentLink` does (REF-016), and reads a target
 * only through `options.resolver`. A remote node adds its key and gives no other result (CNS-029).
 *
 * The operation rejects with these errors (D6):
 *
 * 1. A `TypeError` when `document`, `options`, `options.resolver`, `options.baseUri` or `options.strict` has the wrong
 *    JavaScript type.
 * 2. A `ReferenceResolutionError` when `options.baseUri` is not absolute, in each mode of `strict`.
 * 3. The first `OscalError` of a link in location order when `strict` is true. The error is the same object that the
 *    resolution threw: a not-found, read-error, reference-error, integrity-error, access-error, parse-error or
 *    document-type-mismatch error. When `strict` is false, an unresolved link leaves its index partial and gives no
 *    error.
 * 4. A value that is not an `OscalError` and that resolution throws, in each mode of `strict`.
 * 5. An `Error` when an `index` entry of the remote manifest has the `id` of an `index-has-key` entry.
 *
 * @param document The OSCAL document wrapper to check.
 * @param options The base URI, the resolver, and the required strict flag.
 * @returns One `FailureEntry` for each failure of a remote index-has-key entry.
 */
export async function checkRemoteConstraints(
  document: OscalDocument,
  options: ResolveOptions & { readonly strict: boolean },
): Promise<FailureEntry[]> {
  // D3 step 1: check the arguments.
  const rootKey = documentRootKey(document);
  const { baseUri, resolver } = resolveOptions(options);
  if (typeof options.strict !== "boolean") throw new TypeError("the options.strict is not a boolean");
  // D3 step 2: the base URI check applies also when strict is false, and when no link exists.
  const base = checkedBaseUri(baseUri);
  // D3 step 3: collect the links of each remote entry, remove repeats, and sort them by location.
  const { manifest, hasKeyIds } = loadManifest().remoteManifest();
  const documentLinks = manifest.documentLinks(document);
  const links = new Map<string, { readonly entry: number; readonly path: readonly Segment[] }>();
  for (const { entry, links: paths } of documentLinks) {
    for (const path of paths) {
      const normalized = normalizedPath(path);
      if (!links.has(normalized)) links.set(normalized, { entry, path });
    }
  }
  const ordered = [...links.entries()]
    .map(([normalized, link]) => ({ normalized, ...link }))
    .sort((a, b) => compareLocations(a.path, b.path));

  // D3 step 4: resolve each link in location order, one at a time. One href gives one request and one parse.
  const resolutions = new Map<string, Promise<ResolvedTarget>>();
  const outcomes = new Map<string, { readonly target?: ResolvedTarget; readonly error?: OscalError }>();
  for (const link of ordered) {
    const href = linkHref(document, link.path);
    let resolution = href === undefined ? undefined : resolutions.get(href);
    if (resolution === undefined) {
      resolution = resolveDocumentLinkTarget(document, rootKey, link.normalized, base, resolver);
      if (href !== undefined) resolutions.set(href, resolution);
    }
    try {
      outcomes.set(link.normalized, { target: await resolution });
    } catch (error) {
      if (!(error instanceof OscalError)) throw error;
      if (options.strict) throw error;
      outcomes.set(link.normalized, { error });
    }
  }

  // D3 step 5: add the remote keys to the index. A failed link leaves its index partial.
  const remote = new Map<string, Set<string>>();
  const partial = new Set<string>();
  for (const { entry } of documentLinks) {
    const name = manifest.entries[entry].e["index-name"]!;
    if (!remote.has(name)) remote.set(name, new Set());
  }
  for (const link of ordered) {
    const name = manifest.entries[link.entry].e["index-name"]!;
    if (partial.has(name)) continue;
    const outcome = outcomes.get(link.normalized)!;
    if (outcome.error !== undefined) {
      partial.add(name);
      remote.delete(name);
      continue;
    }
    for (const key of manifest.remoteKeys(link.entry, rootValue(outcome.target!.document))) {
      remote.get(name)!.add(key);
    }
  }

  // D3 step 6: evaluate the local document with the remote keys and report only the remote index-has-key entries.
  const failures = manifest.evaluate(document, remote).filter((failure) => hasKeyIds.has(failure.id));
  return constraintEntries(failures);
}