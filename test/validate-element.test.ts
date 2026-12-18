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
import { LimitExceededError, OscalError, ParseError, UnknownElementTypeError } from "../src/errors.ts";
import { supportedElementTypes, validateElement } from "../src/validate-element.ts";

test("supportedElementTypes returns a sorted list of kebab-case names that holds back-matter (ELV-002)", () => {
  const names = supportedElementTypes();
  assert.ok(names.length > 0);
  assert.deepEqual(names, [...names].sort());
  for (const name of names) assert.match(name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.ok(names.includes("back-matter"));
  assert.equal(supportedElementTypes(), names);
});

test("an invalid element gives one entry for each fault of its object (ELV-001, ELV-006)", () => {
  const result = validateElement("observation", {});
  assert.equal(result.valid, false);
  assert.ok(result.failures.length >= 2);
  for (const failure of result.failures) assert.equal(failure.location, "$[0]");
  assert.ok(result.failures.some((f) => f.messages.includes("must have required property 'uuid'")));
  assert.ok(result.failures.some((f) => f.messages.includes("must have required property 'description'")));
});

test("ELV-006.01 a parameter-selection failure has the location of its failing node", () => {
  const result = validateElement("parameter-selection", { "how-many": "seven" });
  assert.equal(result.valid, false);
  assert.deepEqual(result.failures.map((f) => f.location), ["$[0]['how-many']"]);
});

test("ELV-006.02 an absent required member has the location of the observation", () => {
  const value = { uuid: "8807eb6e-0c05-43bc-8438-799739615e34", description: "d", methods: ["TEST"] };
  const result = validateElement("observation", value);
  assert.equal(result.valid, false);
  assert.deepEqual(result.failures, [
    { location: "$[0]", messages: ["must have required property 'collected'"] },
  ]);
});

test("ELV-006.03 an empty resource list has the location of the list", () => {
  const result = validateElement("back-matter", { resources: [] });
  assert.equal(result.valid, false);
  assert.deepEqual(result.failures.map((f) => f.location), ["$[0]['resources']"]);
});

test("ELV-006.04 validateElement selects the nested-union branch of a parameter", () => {
  const result = validateElement("parameter", { id: "param-1", select: { "how-many": "seven" } });
  assert.equal(result.valid, false);
  assert.deepEqual(result.failures.map((f) => f.location), ["$[0]['select']['how-many']"]);
});

test("an unknown element type throws an UnknownElementTypeError that names the type (ELV-003, ERR-008)", () => {
  assert.throws(
    () => validateElement("no-such-type", {}),
    (e) =>
      e instanceof UnknownElementTypeError &&
      e instanceof OscalError &&
      e.category === "unknown-element-type" &&
      e.elementType === "no-such-type" &&
      e.message.includes("no-such-type"),
  );
});

test("ERR-011.01 a value deeper than 250 levels is a limit-exceeded error that names the limit", () => {
  let deep: unknown = {};
  for (let i = 0; i < 300; i++) deep = [deep];
  assert.throws(
    () => validateElement("observation", deep),
    (e) =>
      e instanceof LimitExceededError &&
      e.category === "limit-exceeded" &&
      e.limit === "nesting-depth" &&
      /limit of 250/.test(e.message),
  );
  const loop: Record<string, unknown> = {};
  loop.self = loop;
  assert.throws(
    () => validateElement("observation", loop),
    (e) => e instanceof LimitExceededError && e.limit === "nesting-depth",
  );
});

test("ERR-011.02 the limit-exceeded error is not a parse error", () => {
  let deep: unknown = {};
  for (let i = 0; i < 300; i++) deep = [deep];
  assert.throws(
    () => validateElement("observation", deep),
    (e) => e instanceof OscalError && !(e instanceof ParseError),
  );
});

test("ELV-005.01 and ELV-005.03 a hash with 63 hexadecimal digits for SHA-256 gives one entry with the constraint and its location", () => {
  const result = validateElement("hash", { algorithm: "SHA-256", value: "a".repeat(63) });
  assert.equal(result.valid, false);
  assert.equal(result.failures.length, 1);
  assert.equal(result.failures[0]?.constraint, "oscal-check-hash-length-SHA2-3-256");
  assert.equal(result.failures[0]?.location, "$[0]['value']");
  assert.deepEqual(validateElement("hash", { algorithm: "SHA-256", value: "a".repeat(64) }), { valid: true, failures: [] });
});

test("ELV-005.04 a single-or-many element gives the location in the array of the item", () => {
  const resource = { type: "catalog", href: "https://example.com/source-catalog.json" };
  const target = { type: "catalog", href: "https://example.com/target-catalog.json" };
  const map = (uuid: string) => ({
    uuid,
    relationship: "equivalent-to",
    sources: [{ type: "control", "id-ref": "ac-1" }],
    targets: [{ type: "control", "id-ref": "pr.aa-01" }],
  });
  const value = [
    {
      uuid: "55555555-5555-4555-8555-555555555555",
      "source-resource": resource,
      "target-resource": target,
      maps: [map("77777777-7777-4777-8777-777777777777")],
    },
    {
      uuid: "66666666-6666-4666-8666-666666666666",
      "source-resource": resource,
      "target-resource": target,
      maps: [map("88888888-8888-4888-8888-888888888888")],
      props: [{ name: "bogus", value: "x" }],
    },
  ];
  const result = validateElement("mapping-collection-mappings", value);
  assert.equal(result.valid, false);
  assert.deepEqual(result.failures, [
    {
      location: "$[0][1]['props'][0]['name']",
      messages: ["the constraint oscal-metadata-prop-name-values fails"],
      constraint: "oscal-metadata-prop-name-values",
    },
  ]);
});

test("ELV-005.02 a responsible-party with a party that it does not hold is valid (CNS-018.01)", () => {
  const element = { "role-id": "admin", "party-uuids": ["11111111-1111-4111-8111-111111111111"] };
  assert.deepEqual(validateElement("responsible-party", element), { valid: true, failures: [] });
});

test("CNS-018 a property named sort-id with no ns is valid", () => {
  assert.deepEqual(validateElement("property", { name: "sort-id", value: "x" }), { valid: true, failures: [] });
});

test("an element that fails the schema and breaks a manifest entry gives no entry with a constraint", () => {
  const result = validateElement("hash", { algorithm: "SHA-256", value: "abc", extra: 1 });
  assert.equal(result.valid, false);
  assert.ok(result.failures.length > 0);
  for (const entry of result.failures) assert.equal(entry.constraint, undefined);
});

test("ELV-006 a single-or-many element that is a list gives no fault of the unselected object branch", () => {
  const result = validateElement("mapping-collection-mappings", [{ uuid: "x" }, {}]);
  assert.equal(result.valid, false);
  const locations = result.failures.map((entry) => entry.location);
  assert.ok(locations.length > 0);
  assert.ok(!locations.includes("$[0]"), `no entry at the array itself: ${locations.join(", ")}`);
  assert.ok(locations.every((location) => location.startsWith("$[0][")));
});

test("ELV-006 a single-or-many element that is one item gives no fault of the unselected array branch", () => {
  const result = validateElement("mapping-collection-mappings", { uuid: "x" });
  assert.equal(result.valid, false);
  for (const entry of result.failures) assert.ok(!entry.messages.some((m) => m === "must be array" || m.includes("anyOf")));
});

test("ELV-006 a single-or-many element that is neither an object nor an array keeps its type fault", () => {
  const result = validateElement("mapping-collection-mappings", "x");
  assert.equal(result.valid, false);
  assert.ok(result.failures.length > 0);
  assert.ok(result.failures.every((entry) => entry.location === "$[0]"));
});
