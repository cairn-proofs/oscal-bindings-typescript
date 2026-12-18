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

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Catalog } from "../src/generated/oscal.ts";
import schema from "../src/generated/oscal-complete-schema.json" with { type: "json" };
import { documentOrder, globMatches, keepAlways, markupProperties, modelOrder } from "../src/profile-model.ts";

const definitions = (schema as { definitions: Record<string, { properties?: Record<string, unknown>; anyOf?: Array<{ properties?: Record<string, unknown> }> }> }).definitions;
const membersOf = (name: string): Set<string> => {
  const definition = definitions[name];
  const members = new Set(Object.keys(definition.properties ?? {}));
  for (const branch of definition.anyOf ?? []) {
    for (const member of Object.keys(branch.properties ?? {})) members.add(member);
  }
  return members;
};

const schemaDefinitions = {
  catalog: "oscal-complete-oscal-catalog:catalog",
  metadata: "oscal-complete-oscal-metadata:metadata",
  group: "oscal-complete-oscal-catalog:group",
  control: "oscal-complete-oscal-catalog:control",
  param: "oscal-complete-oscal-control-common:parameter",
  part: "oscal-complete-oscal-control-common:part",
} as const;

test("each model-order row holds the member set of its schema definition", () => {
  for (const [kind, name] of Object.entries(schemaDefinitions)) {
    assert.deepEqual(new Set(modelOrder[kind as keyof typeof modelOrder]), membersOf(name), kind);
  }
});

test("documentOrder visits a loose param before a control param (PRR-045.01)", () => {
  const catalog = {
    params: [{ id: "loose" }],
    controls: [
      {
        id: "parent",
        params: [{ id: "control-param" }],
        controls: [{ id: "child", params: [{ id: "child-param" }] }],
      },
    ],
    groups: [{ id: "group", params: [{ id: "group-param" }], controls: [{ id: "grouped" }] }],
  } as unknown as Catalog;
  const params = [...documentOrder(catalog)]
    .filter((entry) => entry.kind === "param")
    .map((entry) => entry.value.id);
  assert.deepEqual(params, ["loose", "control-param", "child-param", "group-param"]);
  const controls = [...documentOrder(catalog)]
    .filter((entry) => entry.kind === "control")
    .map((entry) => entry.value.id);
  assert.deepEqual(controls, ["parent", "child", "grouped"]);
});

test("the markup set holds the markup property names, and no name is markup in one definition only", () => {
  for (const name of ["title", "prose", "remarks", "label", "usage", "choice"]) {
    assert.ok(markupProperties.has(name), name);
  }
});

test("PRR-053 the markup set holds prose and does not hold value", () => {
  assert.ok(markupProperties.has("prose"));
  assert.ok(!markupProperties.has("value"));
});

test("PRR-053 no property name is markup in some definitions of the schema and not in others", () => {
  const markupRefs = new Set(["#/definitions/MarkupLineDatatype", "#/definitions/MarkupMultilineDatatype"]);
  const definitions = (schema as { definitions: unknown }).definitions as Record<string, { $ref?: string }>;
  // A property can reach a markup datatype through an alias definition, as `remarks` does.
  const reachesMarkup = (ref: string | undefined): boolean =>
    ref !== undefined && (markupRefs.has(ref) || reachesMarkup(definitions[ref.slice("#/definitions/".length)]?.$ref));
  const isMarkup = (node: unknown): boolean => {
    const record = node as { $ref?: string; items?: { $ref?: string } };
    return [record.$ref, record.items?.$ref].some(reachesMarkup);
  };
  const statuses = new Map<string, Set<boolean>>();
  const visit = (node: unknown): void => {
    if (node === null || typeof node !== "object") return;
    const properties = (node as { properties?: unknown }).properties;
    if (properties !== null && typeof properties === "object" && !Array.isArray(properties)) {
      for (const [name, propertySchema] of Object.entries(properties)) {
        const seen = statuses.get(name) ?? new Set<boolean>();
        seen.add(isMarkup(propertySchema));
        statuses.set(name, seen);
      }
    }
    for (const value of Object.values(node)) visit(value);
  };
  visit(schema);
  const mixed = [...statuses].filter(([, seen]) => seen.size > 1).map(([name]) => name);
  assert.deepEqual(mixed, []);
  assert.ok(statuses.get("prose")?.has(true));
  assert.ok(statuses.get("remarks")?.has(true));
});

test("keepAlways reads a prop with name keep and value always", () => {
  assert.equal(keepAlways({ props: [{ name: "keep", value: "always" }] }), true);
  assert.equal(keepAlways({ props: [{ name: "keep", value: "sometimes" }] }), false);
  assert.equal(keepAlways({ props: [{ name: "keep", value: "always", ns: "https://example.org" }] }), true);
  assert.equal(keepAlways({}), false);
});

test("globMatches covers the whole id and matches code points", () => {
  assert.equal(globMatches("ac-*", "ac-1"), true);
  assert.equal(globMatches("ac-*", "ac-"), true);
  assert.equal(globMatches("ac-*", "ac-1.a"), true);
  assert.equal(globMatches("ac-*", "xac-1"), false);
  assert.equal(globMatches("ac-?", "ac-1"), true);
  assert.equal(globMatches("ac-?", "ac-12"), false);
  assert.equal(globMatches("*", "anything"), true);
  assert.equal(globMatches("*", ""), true);
  assert.equal(globMatches("", ""), true);
  assert.equal(globMatches("", "a"), false);
  assert.equal(globMatches("ac-1.(a)", "ac-1.(a)"), true);
  assert.equal(globMatches("ac-1.(a)", "ac-1xa"), false);
  assert.equal(globMatches("ac-?", "ac-\u{1f600}"), true);
  assert.equal(globMatches("a*b*c", "aXXbYYc"), true);
  assert.equal(globMatches("a*b*c", "aXXbYY"), false);
});
