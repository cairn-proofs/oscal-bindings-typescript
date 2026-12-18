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
 * Profile resolution (PRR-001 to PRR-053). `resolveProfile` resolves a parsed profile and each import to one catalog.
 * The only input path is the resolver that the caller gives.
 */
import { datatypeGrammars } from "./datatypes.ts";
import { wrapperRootKey } from "./document.ts";
import { AccessError, ResolutionError } from "./errors.ts";
import type {
  Catalog,
  CatalogDocument,
  CatalogGroup,
  Control,
  ControlCommonSelectControlById,
  Import,
  OscalDocument,
  Profile,
  ProfileDocument,
} from "./generated/oscal.ts";
import schema from "./generated/oscal-complete-schema.json" with { type: "json" };
import { normalizedPath } from "./location.ts";
import { declaredVersionOf, otherMajor, otherMajorMessage } from "./oscal-version.ts";
import { isPlainObject } from "./profile-model.ts";
import { merge, looseParamPool } from "./profile-merge.ts";
import { modify } from "./profile-modify.ts";
import { assemble } from "./profile-assembly.ts";
import {
  buildControlIndex,
  selectControls,
  selectExcluded,
  withAncestors,
} from "./profile-select.ts";
import {
  checkedBaseUri,
  resolveImportTarget,
  resolveOptions,
  type ImportedTarget,
  type ResolveOptions,
  type Resolver,
} from "./reference.ts";

/** One profile on the import chain (D5). */
export interface ChainEntry {
  readonly uuid: string;
  readonly uris: readonly string[];
}

/** The context that each nested profile shares with the first call. */
export interface ResolutionContext {
  readonly resolver: Resolver;
  readonly timestamp: string;
}

/** One imported catalog after the import phase (D6). */
export interface ImportedCatalog {
  /** The body of the imported catalog or of the resolved catalog. Read only. */
  readonly catalog: Catalog;
  /** The source controls that the import includes, by object identity. */
  readonly included: ReadonlySet<Control>;
  /** The parent of each control and group of `catalog`. The parent of a top-level item is `catalog`. */
  readonly parents: ReadonlyMap<Control | CatalogGroup, Control | CatalogGroup | Catalog>;
}

const dateTimeWithTimezonePattern = (schema.definitions as Record<string, { pattern?: string }>)
  .DateTimeWithTimezoneDatatype.pattern;
const dateTimeWithTimezone = new RegExp(dateTimeWithTimezonePattern as string);

/** A match covers the whole value. JavaScript `$` also matches before a final line terminator, so the length is checked. */
function matchesWhole(pattern: RegExp, value: string): boolean {
  const match = pattern.exec(value);
  return match !== null && match[0] === value;
}

/** A timestamp matches the date-time grammar and the schema pattern of `DateTimeWithTimezoneDatatype` (D15). */
function isTimestamp(value: string): boolean {
  // The grammar uses `$`, which also matches before a final line terminator. A datetime holds no line terminator.
  return !/[\r\n]/.test(value) && datatypeGrammars["date-time"](value) && matchesWhole(dateTimeWithTimezone, value);
}

/** Checks the profile wrapper and returns its root key (D15). */
function profileRootKey(profile: unknown): string {
  try {
    return wrapperRootKey(profile);
  } catch {
    throw new TypeError("the profile is not an OSCAL document wrapper");
  }
}

/** Checks the options, the timestamp and the base URI (D3 steps 1 and 2). */
function argumentsOf(
  profile: unknown,
  options: unknown,
): { rootKey: string; baseUri: string | undefined; resolver: Resolver; timestamp: string } {
  const rootKey = profileRootKey(profile);
  const { baseUri, resolver } = resolveOptions(options);
  const timestamp = (options as Record<string, unknown>).timestamp;
  if (
    typeof timestamp !== "string" ||
    !isTimestamp(timestamp)
  ) {
    throw new TypeError("the options.timestamp is not a date-time with a timezone");
  }
  return { rootKey, baseUri: checkedBaseUri(baseUri), resolver, timestamp };
}

/** Returns the import selection, treating a member with the wrong JSON type as absent (D15). */
function selectionOf(entry: Import): {
  all: boolean;
  selectors: readonly ControlCommonSelectControlById[];
  excluded: readonly ControlCommonSelectControlById[];
} {
  const record = entry as unknown as Record<string, unknown>;
  return {
    all: isPlainObject(record["include-all"]),
    selectors: Array.isArray(record["include-controls"])
      ? (record["include-controls"].filter(isPlainObject) as ControlCommonSelectControlById[])
      : [],
    excluded: Array.isArray(record["exclude-controls"])
      ? (record["exclude-controls"].filter(isPlainObject) as ControlCommonSelectControlById[])
      : [],
  };
}

/** Resolves one profile body to one catalog body (D3). */
export async function resolveBody(
  profile: Profile,
  baseUri: string | undefined,
  chain: ChainEntry[],
  context: ResolutionContext,
): Promise<Catalog> {
  const imports: ImportedCatalog[] = [];
  const entries = Array.isArray(profile.imports) ? profile.imports : [];

  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index];
    if (!isPlainObject(entry)) continue;
    const href = typeof entry.href === "string" ? entry.href : undefined;
    if (href === undefined) continue;
    const reference = normalizedPath(["profile", "imports", index, "href"]);
    const beforeRequest = (uri: string): void => {
      if (chain.some((item) => item.uris.includes(uri))) {
        throw new ResolutionError(
          `the import ${href} of the profile ${profile.uuid} requests ${uri}, which the import chain holds`,
        );
      }
    };
    const target: ImportedTarget = await resolveImportTarget(
      { profile } as ProfileDocument,
      reference,
      baseUri,
      context.resolver,
      beforeRequest,
    );
    const targetRoot = wrapperRootKey(target.document);
    if (targetRoot === "catalog") {
      const catalog = (target.document as CatalogDocument).catalog;
      const controlIndex = buildControlIndex(catalog);
      const selection = selectionOf(entry);
      const selected = selectControls(controlIndex, selection, selection.excluded);
      const excluded = selectExcluded(controlIndex, selection.excluded);
      imports.push({
        catalog,
        included: withAncestors(selected, excluded, controlIndex.parents),
        parents: controlIndex.allParents,
      });
      continue;
    }

    const nested = (target.document as ProfileDocument).profile;
    const uuid = typeof nested.uuid === "string" ? nested.uuid : "";
    const retrievalUris = [target.requestUri, target.retrievalUri].filter(
      (uri): uri is string => typeof uri === "string",
    );
    if (chain.some((item) => item.uuid === uuid)) {
      const at = target.retrievalUri ?? target.requestUri ?? target.baseUri ?? "an embedded resource";
      throw new ResolutionError(`the profile ${uuid} at ${at} is already on the import chain`);
    }
    const onChain = retrievalUris.find((uri) => chain.some((item) => item.uris.includes(uri)));
    if (onChain !== undefined) {
      throw new ResolutionError(`the profile ${uuid} at ${onChain} is already on the import chain`);
    }
    chain.push({ uuid, uris: retrievalUris });
    try {
      const catalog = await resolveBody(nested, target.baseUri, chain, context);
      const controlIndex = buildControlIndex(catalog);
      const selection = selectionOf(entry);
      const selected = selectControls(controlIndex, selection, selection.excluded);
      const excluded = selectExcluded(controlIndex, selection.excluded);
      imports.push({
        catalog,
        included: withAncestors(selected, excluded, controlIndex.parents),
        parents: controlIndex.allParents,
      });
    } finally {
      chain.pop();
    }
  }

  const { body, customParams } = merge(imports, profile.merge, looseParamPool(imports));
  const modified = modify(body, profile.modify);
  return assemble(modified, imports, profile, baseUri, context.timestamp, customParams);
}

/**
 * Resolves a profile to a catalog (PRR-001). The operation reads each import only through `options.resolver`.
 * `options.timestamp` gives `metadata.last-modified` of the result (PRR-028).
 *
 * It rejects with a `TypeError` for an argument of the wrong type or form (PRR-001.03), an `AccessError` when the
 * document is not a profile (PRR-001.02), the error of the import step (`AccessError`, `ReferenceResolutionError`,
 * `NotFoundError`, `ReadError`, `IntegrityError`, `ParseError` or `DocumentTypeMismatchError`), a
 * `ResolutionError` for an import cycle, for an `oscal-version` of the profile or of an import with another major
 * number than the active release, or for a result that fails the catalog schema (PRR-002, PRR-031, PRR-040 to
 * PRR-042), or the error of the resolver. The major number check of the profile runs before the first import. For an
 * import it runs after the limits of PRS-010, the repeated key scan and the lone surrogate scan, so an import that
 * fails the schema gives a `ResolutionError` when its `oscal-version` has another major number (PRR-041). An
 * `oscal-version` that is not three integers of ASCII digits with no leading zero takes no part in the version of the
 * result (PRR-027). That alone is not an error, but the major number check still applies, so `2.0.0-rc1` gives a
 * `ResolutionError`.
 */
export async function resolveProfile(
  profile: OscalDocument,
  options: ResolveOptions & { readonly timestamp: string },
): Promise<CatalogDocument> {
  const { rootKey, baseUri, resolver, timestamp } = argumentsOf(profile, options);
  if (rootKey !== "profile") {
    throw new AccessError(rootKey, `resolveProfile takes a profile, but the document is a ${rootKey}`);
  }
  const body = (profile as ProfileDocument).profile;
  const declared = declaredVersionOf(profile);
  if (otherMajor(declared)) throw new ResolutionError(otherMajorMessage(declared!));
  const chain: ChainEntry[] = [
    {
      uuid: typeof body.uuid === "string" ? body.uuid : "",
      uris: baseUri === undefined ? [] : [baseUri],
    },
  ];
  const catalog = await resolveBody(body, baseUri, chain, { resolver, timestamp });
  return { catalog };
}
