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
 * The shared model facts of profile resolution: model order, document order, the `keep` marker, the selection glob and
 * the markup property names (D7, D9, D10 and D12 of implement-profile-resolution).
 */
import type { Catalog, Control, Parameter } from "./generated/oscal.ts";
import schema from "./generated/oscal-complete-schema.json" with { type: "json" };

/** The object kinds whose members have a model order. */
export type ModelKind = "catalog" | "metadata" | "group" | "control" | "param" | "part";

// The assemblies of oscal_catalog_metaschema_RESOLVED.xml (catalog, group and control) and
// oscal_control-common_metaschema_RESOLVED.xml (metadata, parameter and part) give this order. A pin move checks it
// against the metaschema of the new release (DEVELOPING.md).
export const modelOrder: Readonly<Record<ModelKind, readonly string[]>> = {
  catalog: ["uuid", "metadata", "params", "controls", "groups", "back-matter"],
  metadata: [
    "title",
    "published",
    "last-modified",
    "version",
    "oscal-version",
    "revisions",
    "document-ids",
    "props",
    "links",
    "roles",
    "locations",
    "parties",
    "responsible-parties",
    "actions",
    "remarks",
  ],
  group: ["id", "class", "title", "params", "props", "links", "parts", "groups", "controls"],
  control: ["id", "class", "title", "params", "props", "links", "parts", "controls"],
  param: [
    "id",
    "class",
    "depends-on",
    "props",
    "links",
    "label",
    "usage",
    "constraints",
    "guidelines",
    "values",
    "select",
    "remarks",
  ],
  part: ["id", "name", "ns", "class", "title", "props", "prose", "parts", "links"],
};

export const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** The child kind of a model member, when that member holds objects with a model order. */
export function childKind(member: string): ModelKind | undefined {
  switch (member) {
    case "metadata":
      return "metadata";
    case "params":
      return "param";
    case "groups":
      return "group";
    case "controls":
      return "control";
    case "parts":
      return "part";
    default:
      return undefined;
  }
}

/** The model-order members that are present on `value`, then each other member in its insertion order. */
export function orderedMembers(kind: ModelKind, value: Record<string, unknown>): string[] {
  const first = modelOrder[kind];
  return [...first.filter((key) => Object.hasOwn(value, key)), ...Object.keys(value).filter((key) => !first.includes(key))];
}

/**
 * Each object of the catalog body in depth-first document order (PRR-045). At each object the walk follows the model
 * order of D10. The caller sees each object once, with its kind when it is one of the model kinds.
 */
export function* documentOrder(
  catalog: Catalog,
): Generator<{ value: Record<string, unknown>; kind: ModelKind | undefined }> {
  const visit = function* (
    value: Record<string, unknown>,
    kind: ModelKind | undefined,
  ): Generator<{ value: Record<string, unknown>; kind: ModelKind | undefined }> {
    yield { value, kind };
    const members = kind === undefined ? Object.keys(value) : orderedMembers(kind, value);
    for (const member of members) {
      const child = value[member];
      if (Array.isArray(child)) {
        for (const item of child) {
          if (isPlainObject(item)) yield* visit(item, childKind(member));
        }
      } else if (isPlainObject(child)) {
        yield* visit(child, childKind(member));
      }
    }
  };
  yield* visit(catalog as unknown as Record<string, unknown>, "catalog");
}

/** Whether `value` has a `prop` with name `keep` and value `always` (PRR-014, PRR-030, PRR-036). */
export function keepAlways(value: unknown): boolean {
  if (!isPlainObject(value) || !Array.isArray(value.props)) return false;
  return value.props.some(
    (prop) => isPlainObject(prop) && prop.name === "keep" && prop.value === "always",
  );
}

/**
 * Whether `id` matches `pattern` as a whole (PRR-007). `*` matches zero or more code points, `?` matches one code
 * point, and each other code point matches only itself. The two-pointer method holds one backtrack point for the last
 * `*`, so it uses no regular expression.
 */
export function globMatches(pattern: string, id: string): boolean {
  const p = Array.from(pattern);
  const text = Array.from(id);
  let pi = 0;
  let si = 0;
  let star = -1;
  let retry = 0;
  while (si < text.length) {
    if (pi < p.length && (p[pi] === "?" || p[pi] === text[si])) {
      pi++;
      si++;
    } else if (pi < p.length && p[pi] === "*") {
      star = pi++;
      retry = si;
    } else if (star !== -1) {
      pi = star + 1;
      si = ++retry;
    } else {
      return false;
    }
  }
  while (pi < p.length && p[pi] === "*") pi++;
  return pi === p.length;
}

const definitions = (schema as { definitions: Record<string, unknown> }).definitions;

/** Follows local definition references. */
function dereference(node: unknown): unknown {
  let current = node;
  const seen = new Set<unknown>();
  while (isPlainObject(current) && typeof current.$ref === "string" && current.$ref.startsWith("#/definitions/")) {
    if (seen.has(current)) break;
    seen.add(current);
    const name = current.$ref.slice("#/definitions/".length).replaceAll("~1", "/").replaceAll("~0", "~");
    current = definitions[name];
  }
  return current;
}

const markupDefinitions = new Set([
  dereference({ $ref: "#/definitions/MarkupLineDatatype" }),
  dereference({ $ref: "#/definitions/MarkupMultilineDatatype" }),
]);

/**
 * The property names whose string values hold markup, computed once from the vendored schema (D12). A property name is
 * in the set only when it is markup in each definition that names it.
 */
export const markupProperties: ReadonlySet<string> = (() => {
  const status = new Map<string, boolean>();
  const inspectProperty = (name: string, propertySchema: unknown): void => {
    const target = dereference(propertySchema);
    let markup = markupDefinitions.has(target);
    if (!markup && isPlainObject(target) && target.type === "array") {
      markup = markupDefinitions.has(dereference(target.items));
    }
    status.set(name, (status.get(name) ?? true) && markup);
  };
  const visit = (node: unknown): void => {
    if (!isPlainObject(node)) return;
    if (isPlainObject(node.properties)) {
      for (const [name, propertySchema] of Object.entries(node.properties)) inspectProperty(name, propertySchema);
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit);
      else if (isPlainObject(value)) visit(value);
    }
  };
  visit(schema);
  return new Set([...status].filter(([, markup]) => markup).map(([name]) => name));
})();

/** A control with its optional descendants, used by the selector index. */
export type ControlNode = Control;
export type ParameterNode = Parameter;