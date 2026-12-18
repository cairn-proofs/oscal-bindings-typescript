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
 * Tests of the version rule in src/oscal-version.ts (PRS-025, PRS-026). A test name starts with the identifier of its
 * scenario where the test has one.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { declaredVersionOf, majorOf, otherMajor, otherMajorMessage, versionFault } from "../src/oscal-version.ts";

/** A catalog-shaped value whose metadata has the given members. */
const catalogWith = (metadata: unknown) => ({ catalog: { metadata } });

test("PRS-025.01 the major number of a value", () => {
  const cases: [string, string][] = [
    ["1.0.0-rc2", "1"],
    ["1.2", "1"],
    ["2", "2"],
    ["2.0.0-rc1", "2"],
    ["10.0.0", "10"],
    ["0.9.0", "0"],
    ["01.0.0", "1"],
    ["00", "0"],
  ];
  for (const [text, major] of cases) assert.equal(majorOf(text), major, text);
});

test("PRS-025.02 a value with no major number", () => {
  for (const text of ["abc", "", " 1.0.0", "v1", "\u0661.0.0"]) assert.equal(majorOf(text), undefined, text);
});

test("PRS-025 a long run of digits gives an exact major number", () => {
  const digits = "123456789012345678901234567890";
  assert.equal(majorOf(`${digits}.0.0`), digits);
  assert.equal(majorOf(`000${digits}.0.0`), digits);
});

test("PRS-025 declaredVersionOf reads the oscal-version of the metadata of the one root key", () => {
  assert.equal(declaredVersionOf(catalogWith({ "oscal-version": "1.2.3" })), "1.2.3");
  assert.equal(declaredVersionOf({ profile: { metadata: { "oscal-version": "2.0.0" } } }), "2.0.0");
});

test("PRS-025.03 declaredVersionOf never reads a revisions entry", () => {
  const value = catalogWith({ "oscal-version": "1.2.3", revisions: [{ "oscal-version": "2.0.0" }] });
  assert.equal(declaredVersionOf(value), "1.2.3");
  assert.equal(declaredVersionOf(catalogWith({ revisions: [{ "oscal-version": "2.0.0" }] })), undefined);
});

test("PRS-025 declaredVersionOf gives undefined and does not throw for a value that has no declared version", () => {
  const values: unknown[] = [
    catalogWith(undefined),
    catalogWith(null),
    catalogWith([]),
    catalogWith({}),
    catalogWith({ "oscal-version": 2 }),
    catalogWith({ "oscal-version": null }),
    { catalog: null },
    { catalog: [] },
    { catalog: "x" },
    { "not-a-root-key": { metadata: { "oscal-version": "2.0.0" } } },
    {
      catalog: { metadata: { "oscal-version": "1.2.3" } },
      profile: { metadata: { "oscal-version": "2.0.0" } },
    },
    {},
    [],
    null,
    undefined,
    "catalog",
    7,
  ];
  for (const value of values) assert.equal(declaredVersionOf(value), undefined, JSON.stringify(value));
});

test("PRS-026 versionFault gives one entry at the oscal-version for another major number", () => {
  for (const declared of ["2.0.0", "0.9.0", "10.0.0", "2.0.0-rc1", "2", "2 "]) {
    assert.deepEqual(versionFault("catalog", declared), {
      location: "$['catalog']['metadata']['oscal-version']",
      messages: [`the major version of the oscal-version ${declared} is not the major version of the release 1.2.3`],
    });
  }
  assert.equal(versionFault("system-security-plan", "2.0.0")?.location, "$['system-security-plan']['metadata']['oscal-version']");
});

test("PRS-026 versionFault gives no entry for the same major number, for no major number or for no value", () => {
  for (const declared of ["1.0.0", "1.1.3", "1.2.3", "1.3.0", "1.0.0-rc2", "1.0.0-milestone1", "1.2", "abc", "", undefined]) {
    assert.equal(versionFault("catalog", declared), undefined, String(declared));
  }
});

test("PRS-025 declaredVersionOf ignores a top-level key that is not a document root", () => {
  const value = {
    "not-a-root-key": { metadata: { "oscal-version": "2.0.0" } },
    catalog: { metadata: { "oscal-version": "1.2.3" } },
  };
  assert.equal(declaredVersionOf(value), "1.2.3");
});

test("PRR-041 otherMajor is true only for a declared version with another major number than the release", () => {
  for (const declared of ["2.0.0", "2.0.0-rc1"]) assert.equal(otherMajor(declared), true, declared);
  for (const declared of ["1.0.0-rc2", "abc", "01.0.0", undefined]) assert.equal(otherMajor(declared), false, String(declared));
});

test("PRR-041 otherMajorMessage gives the text of the entry of versionFault", () => {
  assert.deepEqual(versionFault("catalog", "2.0.0")?.messages, [otherMajorMessage("2.0.0")]);
});
