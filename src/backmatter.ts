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
 * Back-matter builders (design.md D1 to D3). Each builder makes an element from its arguments, validates the element
 * against its element type, and returns it. The schema and the constraint manifest decide which input is invalid
 * (BMB-005). Two rules of `buildResource` are the exception, because the key is not a field of the element: an empty
 * key is invalid, and a key with a `uuid` is invalid (BMB-004).
 */
import { createHash, randomUUID } from "node:crypto";
import { BuilderError } from "./errors.ts";
import type {
  BackMatterResource,
  BackMatterResourceRlink,
  Hash,
  HashAlgorithm,
  OscalDocument,
} from "./generated/oscal.ts";
import { uuidV5 } from "./uuid.ts";
import { validateElement } from "./validate-element.ts";
import { rootKeys } from "./validators.ts";

/** The optional inputs of `buildRlink`. */
export type RlinkOptions = Pick<BackMatterResourceRlink, "media-type" | "hashes">;

/** The optional inputs of `buildResource`. The `key` gives the `uuid` of the resource (BMB-004). It is not a field. */
export type ResourceOptions = Partial<
  Pick<BackMatterResource, "uuid" | "title" | "description" | "rlinks" | "document-ids">
> & { key?: string };

/** The namespace of the UUID version 5 that a key gives (BMB-004). */
const KEY_NAMESPACE = "3942257f-e1cf-5e06-9c6f-eeb97ecabe77";

/** Copies each field whose value is not `undefined`, so that an omitted optional input is absent from the result. */
function defined(fields: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
}

/**
 * Validates the element against the schema and the constraint manifest of its type, and throws a `BuilderError` that
 * carries the failures when it is not valid.
 */
function validated<T>(elementType: string, element: Record<string, unknown>): T {
  const result = validateElement(elementType, element);
  if (!result.valid) throw new BuilderError(`invalid ${elementType} element`, result.failures);
  return element as T;
}

/** Gives the `uuid` of a resource: from the key, from the caller, or a new one (BMB-003, BMB-004). */
function resourceUuid(options: ResourceOptions): string {
  const { key, uuid } = options;
  if (key !== undefined && uuid !== undefined) throw new BuilderError("a key and a uuid are both given");
  if (key === "") throw new BuilderError("the key is empty");
  if (key !== undefined) return uuidV5(KEY_NAMESPACE, key);
  return uuid ?? randomUUID();
}

/** Builds a hash element (BMB-001). The algorithm is SHA-256 when the caller omits it. */
export function buildHash(value: string, algorithm: HashAlgorithm = "SHA-256"): Hash {
  return validated<Hash>("hash", { algorithm, value });
}

/** Builds an rlink element (BMB-002). An omitted option is absent from the result. */
export function buildRlink(href: string, options: RlinkOptions = {}): BackMatterResourceRlink {
  return validated<BackMatterResourceRlink>(
    "back-matter-resource-rlink",
    defined({ href, "media-type": options["media-type"], hashes: options.hashes }),
  );
}

/**
 * Builds a back-matter resource (BMB-003, BMB-004). An omitted option is absent from the result. When the caller gives a
 * `key`, the `uuid` is the UUID version 5 of the key, so the same key gives the same `uuid`. When the caller gives no
 * `key` and no `uuid`, the builder generates a new `uuid` for each call. A `key` with a `uuid`, and an empty `key`, throw
 * a `BuilderError`. The result has no `key` field.
 */
export function buildResource(options: ResourceOptions = {}): BackMatterResource {
  return validated<BackMatterResource>(
    "back-matter-resource",
    defined({
      uuid: resourceUuid(options),
      title: options.title,
      description: options.description,
      rlinks: options.rlinks,
      "document-ids": options["document-ids"],
    }),
  );
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * The first resource of the back-matter of `document` whose `uuid` is `uuid`, character for character (REF-005), or
 * `undefined`. A node whose JSON type is not the type of the schema counts as absent.
 */
export function findResource(document: OscalDocument, uuid: string): BackMatterResource | undefined {
  if (!isPlainObject(document)) return undefined;
  const wrapper = document as unknown as Record<string, unknown>;
  const rootKey = Object.keys(wrapper).find((key) => rootKeys.includes(key));
  if (rootKey === undefined) return undefined;
  const body = wrapper[rootKey];
  if (!isPlainObject(body)) return undefined;
  const backMatter = body["back-matter"];
  if (!isPlainObject(backMatter)) return undefined;
  const resources = backMatter.resources;
  if (!Array.isArray(resources)) return undefined;
  return resources.find(
    (resource): resource is BackMatterResource => isPlainObject(resource) && resource.uuid === uuid,
  );
}

/** The Node.js name of each algorithm of the OSCAL `HashAlgorithm` values (REF-008). */
const hashAlgorithms: Readonly<Record<string, string>> = {
  "SHA-224": "sha224",
  "SHA-256": "sha256",
  "SHA-384": "sha384",
  "SHA-512": "sha512",
  "SHA3-224": "sha3-224",
  "SHA3-256": "sha3-256",
  "SHA3-384": "sha3-384",
  "SHA3-512": "sha3-512",
};

/** The lowercase hexadecimal digest of `bytes` for an OSCAL `HashAlgorithm`, or `undefined` for another algorithm. */
export function digestHex(algorithm: string, bytes: Uint8Array): string | undefined {
  if (!Object.hasOwn(hashAlgorithms, algorithm)) return undefined;
  const name = hashAlgorithms[algorithm];
  return createHash(name).update(bytes).digest("hex");
}
