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
 * The final assembly of profile resolution (D11 to D14 of implement-profile-resolution): metadata and versions,
 * back-matter and pruning, empty arrays and model order, the UUID and the schema check.
 */
import { canonicalJson } from "./canonical-json.ts";
import { ResolutionError } from "./errors.ts";
import type {
  BackMatter,
  BackMatterResource,
  Catalog,
  Metadata,
  MetadataParty,
  MetadataRole,
  Parameter,
  Profile,
} from "./generated/oscal.ts";
import { OSCAL_RELEASE } from "./generated/release.ts";
import { childKind, documentOrder, isPlainObject, keepAlways, markupProperties, orderedMembers, type ModelKind } from "./profile-model.ts";
import type { MergeBody } from "./profile-merge.ts";
import { collectSelected, documentValidators, passes } from "./validators.ts";
import { uuidV5 } from "./uuid.ts";
import type { ImportedCatalog } from "./profile-resolution.ts";

/** The namespace of docs/resolved-catalog-uuid.md of the pinned archive. The derivation is not repeated in code. */
export const RESOLVED_CATALOG_NAMESPACE = "97163b2a-fc30-5474-beff-01068438979c";

/** The comparable `oscal-version` of PRR-027: three integers of ASCII digits, separated by `.`, with no leading zero. */
const COMPARABLE = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;

interface Version {
  readonly text: string;
  readonly parts: readonly [bigint, bigint, bigint];
}

/**
 * The parts of a comparable `oscal-version` (PRR-027). Returns `undefined` for each other value, also for a value that
 * is not a string. The function throws nothing. A comparable value has no leading zero, so each version has one text.
 */
function comparableOf(value: unknown): Version | undefined {
  if (typeof value !== "string") return undefined;
  const match = COMPARABLE.exec(value);
  if (match === null) return undefined;
  return { text: value, parts: [BigInt(match[1]), BigInt(match[2]), BigInt(match[3])] };
}

function compareVersions(a: Version, b: Version): number {
  for (let index = 0; index < 3; index++) {
    if (a.parts[index] !== b.parts[index]) return a.parts[index] < b.parts[index] ? -1 : 1;
  }
  return 0;
}

/**
 * The OSCAL version of the result (PRR-027). The highest comparable `oscal-version` of the profile and of the imports,
 * or the active release when that value is above the release or when no value is comparable. The function skips each
 * value that is not comparable, and throws nothing. The major check of PRR-041 runs before `assemble`.
 */
function resolvedVersion(profile: Profile, imports: readonly ImportedCatalog[]): string {
  const release = comparableOf(OSCAL_RELEASE)!;
  let highest: Version | undefined;
  for (const value of [
    profile.metadata?.["oscal-version"],
    ...imports.map((imported) => imported.catalog.metadata?.["oscal-version"]),
  ]) {
    const version = comparableOf(value);
    if (version !== undefined && (highest === undefined || compareVersions(version, highest) > 0)) highest = version;
  }
  return highest === undefined || compareVersions(highest, release) > 0 ? OSCAL_RELEASE : highest.text;
}

/** The metadata of the result (D11). */
function metadataOf(
  profile: Profile,
  imports: readonly ImportedCatalog[],
  baseUri: string | undefined,
  timestamp: string,
): Metadata {
  // A member that the profile lacks stays out of the object, so that the schema check of the result reports it as a
  // `ResolutionError`. An `undefined` value would make `canonicalJson` throw a `TypeError` before that check.
  const metadata = {} as Record<string, unknown>;
  if (profile.metadata?.title !== undefined) metadata.title = profile.metadata.title;
  metadata["last-modified"] = timestamp;
  if (profile.metadata?.version !== undefined) metadata.version = profile.metadata.version;
  metadata["oscal-version"] = resolvedVersion(profile, imports);
  if (baseUri !== undefined) {
    metadata.links = [{ rel: "source-profile", href: baseUri }];
  } else if (profile.uuid !== undefined) {
    metadata.props = [{ name: "source-profile-uuid", value: profile.uuid }];
  }
  const roles: MetadataRole[] = [];
  const parties: MetadataParty[] = [];
  for (const imported of imports) {
    for (const role of imported.catalog.metadata?.roles ?? []) {
      if (keepAlways(role)) roles.push(structuredClone(role));
    }
    for (const party of imported.catalog.metadata?.parties ?? []) {
      if (keepAlways(party)) parties.push(structuredClone(party));
    }
  }
  if (roles.length > 0) metadata.roles = roles;
  if (parties.length > 0) metadata.parties = parties;
  return metadata as unknown as Metadata;
}

interface ResourceEntry {
  resource: BackMatterResource;
  keep: boolean;
}

/** The resources of the imports and then of the profile, with the in-place replacement of D12. */
function resourcesOf(profile: Profile, imports: readonly ImportedCatalog[]): BackMatterResource[] {
  const resources: ResourceEntry[] = [];
  const indexes = new Map<string, number>();
  const add = (resource: BackMatterResource): void => {
    const keep = keepAlways(resource);
    const index = indexes.get(resource.uuid);
    if (index === undefined) {
      indexes.set(resource.uuid, resources.length);
      resources.push({ resource: structuredClone(resource), keep });
      return;
    }
    if (resources[index].keep && !keep) return;
    resources[index] = { resource: structuredClone(resource), keep };
  };
  for (const imported of imports) {
    for (const resource of imported.catalog["back-matter"]?.resources ?? []) add(resource);
  }
  for (const resource of profile["back-matter"]?.resources ?? []) add(resource);
  return resources.map((entry) => entry.resource);
}

const INSERT_PARAM = /\{\{\s*insert\s*:\s*param\s*,\s*([^\s{}]+)\s*\}\}/g;

type AssemblyBody = MergeBody & {
  metadata?: Metadata;
  "back-matter"?: BackMatter;
};
type ScanKind = ModelKind | "resource" | undefined;
type Bag = Record<string, unknown>;

type Candidate =
  | { readonly kind: "param"; readonly value: Parameter; readonly owner: Bag; kept: boolean }
  | { readonly kind: "resource"; readonly value: BackMatterResource; readonly owner: Bag; kept: boolean };

/** Prunes loose params and resources that no root references (D12). */
function prune(
  body: AssemblyBody,
  profile: Profile,
  customParams: ReadonlySet<Parameter>,
): void {
  const identifiers = new Set<string>();
  const collectIdentifiers = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(collectIdentifiers);
      return;
    }
    if (!isPlainObject(value)) return;
    if (typeof value.id === "string") identifiers.add(value.id);
    if (typeof value.uuid === "string") identifiers.add(value.uuid);
    Object.values(value).forEach(collectIdentifiers);
  };
  collectIdentifiers(body);

  // A trie of the identifiers gives the longest identifier that starts at a `#` in time that depends on the length of
  // that identifier, and not on the number of identifiers (PRR-038).
  interface TrieNode {
    readonly next: Map<string, TrieNode>;
    end: boolean;
  }
  const trie: TrieNode = { next: new Map(), end: false };
  for (const identifier of identifiers) {
    if (identifier === "") continue;
    let node = trie;
    for (let position = 0; position < identifier.length; position++) {
      const character = identifier[position];
      let child = node.next.get(character);
      if (child === undefined) {
        child = { next: new Map(), end: false };
        node.next.set(character, child);
      }
      node = child;
    }
    node.end = true;
  }
  const paramOwners: Array<{ owner: Bag; params: Parameter[] }> = [];
  if (body.params !== undefined) paramOwners.push({ owner: body as unknown as Bag, params: body.params });
  const collectGroupParams = (groups: readonly import("./generated/oscal.ts").CatalogGroup[]): void => {
    for (const group of groups) {
      if (group.params !== undefined) paramOwners.push({ owner: group as unknown as Bag, params: group.params });
      collectGroupParams(group.groups ?? []);
    }
  };
  collectGroupParams(body.groups ?? []);
  const backMatter = body["back-matter"];
  const resources = backMatter?.resources ?? [];
  const candidates = new Map<object, Candidate>();
  const byIdentifier = new Map<string, Candidate[]>();
  const addCandidate = (candidate: Candidate, id: string | undefined): void => {
    candidates.set(candidate.value, candidate);
    if (id === undefined) return;
    const list = byIdentifier.get(id) ?? [];
    list.push(candidate);
    byIdentifier.set(id, list);
  };
  for (const { owner, params } of paramOwners) {
    for (const param of params) addCandidate({ kind: "param", value: param, owner, kept: false }, param.id);
  }
  for (const resource of resources) {
    if (backMatter !== undefined) {
      addCandidate({ kind: "resource", value: resource, owner: backMatter as unknown as Bag, kept: false }, resource.uuid);
    }
  }

  const referencesIn = (value: unknown, kind: ScanKind, sink: Set<string>, property?: string): void => {
    if (typeof value === "string") {
      for (let index = value.indexOf("#"); index !== -1; index = value.indexOf("#", index + 1)) {
        let node = trie;
        let longest = -1;
        for (let position = index + 1; position < value.length; position++) {
          const child = node.next.get(value[position]);
          if (child === undefined) break;
          node = child;
          if (node.end) longest = position + 1;
        }
        if (longest !== -1) sink.add(value.slice(index + 1, longest));
      }
      if (property !== undefined && markupProperties.has(property)) {
        for (const match of value.matchAll(INSERT_PARAM)) sink.add(match[1]);
      }
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) referencesIn(item, kind, sink, property);
      return;
    }
    if (!isPlainObject(value)) return;
    for (const [key, child] of Object.entries(value)) {
      if (key === "controls" || key === "groups" || key === "back-matter") continue;
      if (key === "params" && (kind === "catalog" || kind === "group")) continue;
      referencesIn(child, childKind(key), sink, key);
    }
  };

  const queue: Array<{ value: object; kind: ScanKind; candidate?: Candidate }> = [];
  const queuedRoots = new Set<object>();
  const queuedCandidates = new Set<Candidate>();
  const enqueue = (value: object, kind: ScanKind, candidate?: Candidate): void => {
    if (candidate !== undefined) {
      if (queuedCandidates.has(candidate)) return;
      queuedCandidates.add(candidate);
    } else {
      if (queuedRoots.has(value)) return;
      queuedRoots.add(value);
    }
    queue.push({ value, kind, candidate });
  };
  const addReferences = (sink: Set<string>): void => {
    for (const identifier of sink) {
      for (const candidate of byIdentifier.get(identifier) ?? []) {
        if (!candidate.kept) enqueue(candidate.value, candidate.kind, candidate);
      }
    }
  };
  const scan = (value: object, kind: ScanKind, candidate?: Candidate): void => {
    if (candidate !== undefined) candidate.kept = true;
    const sink = new Set<string>();
    referencesIn(value, kind, sink);
    addReferences(sink);
  };

  const roots: Array<{ value: object; kind: ScanKind }> = [];
  const visitRoots = (value: unknown, kind: ScanKind): void => {
    if (Array.isArray(value)) {
      for (const item of value) visitRoots(item, kind);
      return;
    }
    if (!isPlainObject(value)) return;
    // Each control and each group is a root, and each object with keep always is a root (PRR-046). The scan of a group
    // skips its `params`, `controls` and `groups`, so a group root holds only its own links, props and parts.
    if (kind === "control" || kind === "group" || keepAlways(value)) roots.push({ value, kind });
    for (const [key, child] of Object.entries(value)) {
      if (Array.isArray(child)) {
        for (const item of child) visitRoots(item, childKind(key));
      } else {
        visitRoots(child, childKind(key));
      }
    }
  };
  visitRoots(body, "catalog");
  // The custom params are roots of their own (D12).
  for (const param of customParams) roots.push({ value: param, kind: "param" });
  // The profile's custom merge and modify members are roots (D12).
  if (isPlainObject(profile.merge) && isPlainObject(profile.merge.custom)) {
    roots.push({ value: profile.merge.custom, kind: undefined });
    // The scan of an object does not enter `groups`, so each custom group is a root of its own. Its links, parts and
    // props then count as references of the `custom` section (PRR-030 condition 2, PRR-046 condition 3).
    const addCustomGroups = (groups: unknown): void => {
      if (!Array.isArray(groups)) return;
      for (const group of groups) {
        if (!isPlainObject(group)) continue;
        roots.push({ value: group, kind: "group" });
        addCustomGroups(group.groups);
      }
    };
    addCustomGroups(profile.merge.custom.groups);
  }
  if (isPlainObject(profile.modify)) roots.push({ value: profile.modify, kind: undefined });

  // A root that is itself a candidate stays. A resource or a loose param with keep always is the common case.
  for (const root of roots) {
    const candidate = candidates.get(root.value);
    if (candidate !== undefined && (keepAlways(root.value) || customParams.has(root.value as Parameter))) {
      candidate.kept = true;
    }
  }
  // A modify section references the param that each set-parameter targets (PRR-030 condition 3).
  const firstParam = new Map<string, Parameter>();
  for (const { value, kind } of documentOrder(body as Catalog)) {
    if (kind === "param" && typeof value.id === "string" && !firstParam.has(value.id)) {
      firstParam.set(value.id, value as unknown as Parameter);
    }
  }
  if (isPlainObject(profile.modify) && Array.isArray(profile.modify["set-parameters"])) {
    for (const setting of profile.modify["set-parameters"]) {
      if (!isPlainObject(setting) || typeof setting["param-id"] !== "string") continue;
      const target = firstParam.get(setting["param-id"]);
      const candidate = target === undefined ? undefined : candidates.get(target);
      if (candidate !== undefined) candidate.kept = true;
    }
  }
  for (const root of roots) {
    const candidate = candidates.get(root.value);
    if (candidate?.kept === true) enqueue(root.value, root.kind, candidate);
    else enqueue(root.value, root.kind);
  }
  for (const candidate of candidates.values()) {
    if (candidate.kept) enqueue(candidate.value, candidate.kind, candidate);
  }

  while (queue.length > 0) {
    const next = queue.shift()!;
    scan(next.value, next.kind, next.candidate);
  }

  for (const { owner, params: ownerParams } of paramOwners) {
    const kept = ownerParams.filter((param) => candidates.get(param)?.kept === true);
    if (kept.length > 0) owner.params = kept;
    else delete owner.params;
  }
  if (backMatter !== undefined) {
    backMatter.resources = resources.filter((resource) => candidates.get(resource)?.kept === true);
    if (backMatter.resources.length === 0) delete body["back-matter"];
  }
}

/** Removes empty arrays and writes the members of each model object in model order (D13). */
function orderAndClean(value: Record<string, unknown>, kind: ModelKind): void {
  for (const [member, child] of Object.entries(value)) {
    if (Array.isArray(child)) {
      for (const item of child) {
        if (!isPlainObject(item)) continue;
        const childKindName = childKind(member);
        if (childKindName !== undefined) orderAndClean(item, childKindName);
      }
    } else if (isPlainObject(child)) {
      const childKindName = childKind(member);
      if (childKindName !== undefined) orderAndClean(child, childKindName);
    }
  }
  for (const [member, child] of Object.entries(value)) {
    if (Array.isArray(child) && child.length === 0) delete value[member];
  }
  if (kind === "catalog") {
    const backMatter = value["back-matter"];
    if (isPlainObject(backMatter)) {
      if (Array.isArray(backMatter.resources) && backMatter.resources.length === 0) delete value["back-matter"];
      else if (backMatter.resources === undefined) delete value["back-matter"];
    }
  }
  const members = orderedMembers(kind, value);
  const reordered: Record<string, unknown> = {};
  for (const member of members) reordered[member] = value[member];
  for (const key of Object.keys(value)) delete value[key];
  Object.assign(value, reordered);
}

/**
 * Builds the final catalog from the merged and modified body (D11 to D14).
 */
export function assemble(
  body: MergeBody,
  imports: readonly ImportedCatalog[],
  profile: Profile,
  baseUri: string | undefined,
  timestamp: string,
  customParams: ReadonlySet<Parameter>,
): Catalog {
  const metadata = metadataOf(profile, imports, baseUri, timestamp);
  const resources = resourcesOf(profile, imports);
  const result: AssemblyBody = {
    ...body,
    metadata,
  };
  if (resources.length > 0) result["back-matter"] = { resources };
  prune(result, profile, customParams);
  // The prune step can remove the back-matter again; keep the body shape before the UUID derivation.
  if (result["back-matter"] === undefined) delete result["back-matter"];
  const withoutUuid = result as unknown as Record<string, unknown>;
  orderAndClean(withoutUuid, "catalog");
  const uuid = uuidV5(RESOLVED_CATALOG_NAMESPACE, canonicalJson(withoutUuid));
  const catalog = { uuid, ...withoutUuid } as unknown as Catalog;
  const document = { catalog };
  if (!passes(documentValidators("catalog").failFast, document)) {
    const failures = collectSelected(documentValidators("catalog").full, document);
    throw new ResolutionError(
      `the catalog that the profile ${profile.uuid} resolves to is not valid at ${failures.length} fault(s)`,
    );
  }
  return catalog;
}
