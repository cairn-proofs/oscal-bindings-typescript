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

// The cases are a copy of scripts/check-canonical-json.ts of cairn-proofs/oscal-bindings-specs at the tag
// v0.9.0+oscal.1.2.3.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { canonicalJson } from "../src/canonical-json.ts";
import { artifactPaths, ensureSpecArtifact } from "../scripts/spec-artifact.ts";
import { canonicalize, normalizeDatetime } from "./support/canonical-json.ts";

const cases: Array<[string, () => string, string]> = [
  // RFC 8785, section 3.2.2.3 and appendix B: ECMAScript number serialization.
  ["integer from exponent", () => canonicalize("1E2"), "100"],
  ["negative zero", () => canonicalize("-0"), "0"],
  ["large exponent", () => canonicalize("1e21"), "1e+21"],
  ["small exponent", () => canonicalize("0.0000001"), "1e-7"],
  ["trailing fraction zero", () => canonicalize("0.50"), "0.5"],
  ["shortest round trip", () => canonicalize("0.1"), "0.1"],
  // RFC 8785, section 3.2.3: sort by UTF-16 code units, not by code points.
  [
    "key order by UTF-16 code units",
    () => canonicalize('{"\\ud83d\\ude00":1,"\\ufb33":2,"a":3,"B":4}'),
    '{"B":4,"a":3,"😀":1,"דּ":2}',
  ],
  [
    "nested objects sorted, arrays kept",
    () => canonicalize('{"b":[3,1,2],"a":{"d":1,"c":2}}'),
    '{"a":{"c":2,"d":1},"b":[3,1,2]}',
  ],
  ["no whitespace", () => canonicalize('{ "a" : [ 1 , 2 ] }'), '{"a":[1,2]}'],
  ["string escapes", () => canonicalize('"\\u0041\\u000a\\u001f\\""'), '"A\\n\\u001f\\""'],
  // docs/canonical-json.md, Datetimes.
  ["zero offset to Z", () => normalizeDatetime("2024-01-02T03:04:05+00:00"), "2024-01-02T03:04:05Z"],
  ["negative zero offset to Z", () => normalizeDatetime("2024-01-02T03:04:05.00000-00:00"), "2024-01-02T03:04:05Z"],
  ["trailing fraction zeros", () => normalizeDatetime("2024-01-02T03:04:05.120000Z"), "2024-01-02T03:04:05.12Z"],
  ["other offset kept", () => normalizeDatetime("2024-01-02T03:04:05.000-05:00"), "2024-01-02T03:04:05-05:00"],
  ["fraction digits kept", () => normalizeDatetime("2024-01-02T03:04:05.1234567Z"), "2024-01-02T03:04:05.1234567Z"],
  ["not a datetime", () => normalizeDatetime("private-cloud"), "private-cloud"],
  [
    "datetime key normalized",
    () => canonicalize('{"published":"2024-01-02T03:04:05.10+00:00"}'),
    '{"published":"2024-01-02T03:04:05.1Z"}',
  ],
  [
    "other key not normalized",
    () => canonicalize('{"value":"2024-01-02T03:04:05.10+00:00"}'),
    '{"value":"2024-01-02T03:04:05.10+00:00"}',
  ],
  ["port-range end is a number", () => canonicalize('{"end":443}'), '{"end":443}'],
  // SER-004: two outputs of the same document are equivalent when their canonical forms are the same bytes.
  [
    "SER-004.02: a different key order gives the same canonical form",
    () =>
      canonicalize('{"b":1,"a":{"d":2,"c":[3,{"f":4,"e":5}]}}') ===
      canonicalize('{"a":{"c":[3,{"e":5,"f":4}],"d":2},"b":1}')
        ? "equivalent"
        : "different",
    "equivalent",
  ],
  [
    "SER-004.02: a different array order gives another canonical form",
    () => (canonicalize('{"a":[1,2]}') === canonicalize('{"a":[2,1]}') ? "equivalent" : "different"),
    "different",
  ],
  [
    "SER-004.03: different whitespace gives the same canonical form",
    () =>
      canonicalize('{"a":[1,2],"b":{"c":"d e"}}') ===
      canonicalize('{\n\t"a" : [ 1,\r\n 2 ] ,\n  "b": { "c" : "d e" }\n}\n')
        ? "equivalent"
        : "different",
    "equivalent",
  ],
  [
    "SER-004.03: whitespace inside a string value is kept",
    () => (canonicalize('{"a":"d e"}') === canonicalize('{"a":"d  e"}') ? "equivalent" : "different"),
    "different",
  ],
];

for (const [name, run, want] of cases) {
  test(name, () => assert.equal(run(), want));
}

for (const [name, text] of [
  ["duplicate key", '{"a":1,"a":2}'],
  ["nested duplicate key", '{"a":{"b":1,"c":{"d":1,"d":2}}}'],
  ["not JSON", '{"a":'],
] as const) {
  test(`${name} is rejected`, () => assert.throws(() => canonicalize(text)));
}

// Duplicate-looking keys in different objects, and a key-like string value, are not duplicates.
for (const [name, text] of [
  ["same key in sibling objects", '[{"a":1},{"a":2}]'],
  ["string value equal to a key", '{"a":"a","b":"a"}'],
  ["escaped quote in a key", '{"a\\"b":1,"a":2}'],
] as const) {
  test(`${name} is accepted`, () => assert.doesNotThrow(() => canonicalize(text)));
}

const corpus = artifactPaths(await ensureSpecArtifact()).corpus;
const expectedDir = path.join(corpus, "expected");
for (const file of fs.readdirSync(expectedDir).sort()) {
  test(`corpus expected/${file} is its own canonical form`, () => {
    const bytes = fs.readFileSync(path.join(expectedDir, file));
    assert.equal(Buffer.from(canonicalize(bytes.toString("utf8")), "utf8").equals(bytes), true);
  });
  test(`canonicalJson of expected/${file} equals canonicalize`, () => {
    const text = fs.readFileSync(path.join(expectedDir, file), "utf8");
    assert.equal(canonicalJson(JSON.parse(text)), canonicalize(text));
  });
}

test("canonicalJson normalizes datetime keys", () => {
  assert.equal(
    canonicalJson({ published: "2024-01-02T03:04:05.120000+00:00", "last-modified": "2024-01-02T03:04:05Z" }),
    '{"last-modified":"2024-01-02T03:04:05Z","published":"2024-01-02T03:04:05.12Z"}',
  );
});

test("canonicalJson rejects values with no JSON form", () => {
  assert.throws(() => canonicalJson(Number.NaN), TypeError);
  assert.throws(() => canonicalJson(Number.POSITIVE_INFINITY), TypeError);
  assert.throws(() => canonicalJson(undefined), TypeError);
});
