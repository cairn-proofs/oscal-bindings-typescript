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
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { ParseError } from "../src/errors.ts";
import { checkJsonText } from "../src/json-text.ts";
import { artifactPaths, ensureSpecArtifact } from "../scripts/spec-artifact.ts";
import { loadCorpus, withoutExpectedFailures } from "./support/runner.ts";

const paths = artifactPaths(await ensureSpecArtifact());
const validCases = withoutExpectedFailures(loadCorpus(paths.corpus).cases).filter((c) => c.operation === "round-trip");

/** The error of a scan, which must throw. */
function scanError(text: string): ParseError {
  try {
    checkJsonText(text);
  } catch (error) {
    assert.ok(error instanceof ParseError, `expected a ParseError, got ${String(error)}`);
    return error;
  }
  return assert.fail("the scan did not throw");
}

function assertFinding(text: string, message: string): void {
  const error = scanError(text);
  assert.equal(error.message, message);
  assert.deepEqual(error.failures, []);
  assert.equal(error.limit, undefined);
}

const duplicateAt = (offset: number) => `the JSON object has the same key two times, at character ${offset}`;
const surrogateAt = (offset: number) => `the JSON string has a lone surrogate escape, at character ${offset}`;
const wrapped = (arrays: number, leaf: string) => `${"[".repeat(arrays)}${leaf}${"]".repeat(arrays)}`;

test("PRS-020 a repeated key gives the opening quote of the second key", () => {
  assertFinding('{"a":1,"a":2}', duplicateAt(7));
  assertFinding('{"a":1,"\\u0061":2}', duplicateAt(7));
  assertFinding('{"a\\"b":1,"a\\"b":2}', duplicateAt(10));
  assertFinding('{"\\ud83d\\ude00":1,"😀":2}', duplicateAt(18));
  assertFinding('{"__proto__":1,"__proto__":2}', duplicateAt(15));
});

test("the same key in a sibling object, an array element, or a parent is not a repeat", () => {
  for (const text of ['{"a":{"x":1},"b":{"x":2}}', '[{"x":1},{"x":2}]', '{"x":{"x":1}}', '{"a":1}']) {
    assert.doesNotThrow(() => checkJsonText(text), text);
  }
  assertFinding('{"":1,"":2}', duplicateAt(6));
});

test("an empty key, object, array, and string are valid", () => {
  for (const text of ['{"":1}', "{}", "[]", '{"x":""}', '[""]']) {
    assert.doesNotThrow(() => checkJsonText(text), text);
  }
});

test("the key store accepts 20 distinct keys and finds a repeat after it becomes a Set", () => {
  const keys = Array.from({ length: 20 }, (_, i) => `"k${i}":${i}`);
  assert.doesNotThrow(() => checkJsonText(`{${keys.join(",")}}`));
  const text = `{${keys.join(",")},"k0":0}`;
  assertFinding(text, duplicateAt(text.lastIndexOf('"k0"')));
});

test("PRS-023 a lone surrogate escape gives the offset of its backslash", () => {
  const cases: [string, number][] = [
    ['{"x":"\\ud800"}', 6],
    ['{"x":"\\udc00"}', 6],
    ['{"x":"\\ud800\\ud800"}', 6],
    ['{"x":"\\ud800\\u0041"}', 6],
    ['{"x":"\\ud800x"}', 6],
    ['{"x":"\\ud800😀"}', 6],
    ['{"x":"\\u0041\\udc00"}', 12],
    ['{"x":"\\udc00\\ud800"}', 6],
    ['{"\\ud800":1}', 2],
  ];
  for (const [text, offset] of cases) assertFinding(text, surrogateAt(offset));
});

test("a valid surrogate pair and a raw lone surrogate character are accepted", () => {
  for (const text of [
    '{"x":"\\ud83d\\ude00"}',
    '{"x":"\\uD83D\\uDE00"}',
    '{"x":"😀"}',
    '{"x":"\\\\ud800"}',
    '{"x":"a\\"b"}',
    '{"x":"\\u0041"}',
    `{"x":"${String.fromCharCode(0xd800)}"}`,
  ]) {
    assert.doesNotThrow(() => checkJsonText(text), text);
  }
});

test("the first finding in the text wins", () => {
  assertFinding('{"a":1,"a":2,"x":"\\ud800"}', duplicateAt(7));
  assertFinding('{"x":"\\ud800","a":1,"a":2}', surrogateAt(6));
});

test("a duplicate at 250 levels is a finding, and a container at 251 levels gives the limit", () => {
  const at250 = wrapped(249, '{"a":1,"a":2}');
  assertFinding(at250, duplicateAt(at250.indexOf('"a"', at250.indexOf(',') + 1)));

  const error = scanError(wrapped(250, '{"a":1,"a":2}'));
  assert.equal(error.limit, "nesting-depth");
  assert.deepEqual(error.failures, []);
  assert.match(error.message, /limit of 250 levels/);
});

test("the scan finds depth in a member that JSON.parse drops", () => {
  const deep = wrapped(300, "0");
  const cases = [
    `{"x":${deep},"x":1}`,
    `{"x":1,"x":${deep}}`,
    `{"a":1,"a":${deep},"b":1,"b":2}`,
  ];
  for (const text of cases) {
    const error = scanError(text);
    assert.equal(error.limit, "nesting-depth");
    assert.deepEqual(error.failures, []);
    assert.match(error.message, /limit of 250 levels/);
  }
});

test("a document without a finding at 250 levels is accepted, and at 251 levels gives the limit", () => {
  assert.doesNotThrow(() => checkJsonText(wrapped(250, "0")));
  assert.equal(scanError(wrapped(251, "0")).limit, "nesting-depth");
});

test("the scan accepts each valid corpus document", () => {
  assert.ok(validCases.length > 0);
  for (const c of validCases) {
    const text = fs.readFileSync(path.join(paths.corpus, c.input), "utf8");
    assert.doesNotThrow(() => checkJsonText(text), c.id);
  }
});

/** A fixed-seed generator. The same seed gives the same documents on each run. */
function generator(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

test("a fixed-seed differential test agrees with JSON.stringify", () => {
  const random = generator(0x79);
  const keyPool = [
    "a",
    "",
    "__proto__",
    'quote"key',
    "back\\slash",
    "😀",
    "line\nbreak",
    "é",
    "é",
    "\u0000",
    "[x]",
    "{y}",
    ",",
    ":",
    "true",
    "\\ud800",
  ];
  const stringPool = ["", "text", "😀", "a\"b", "a\\b", "\\ud800", "\u0000", "é", "é"];
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)];

  function makeObject(depth: number): Record<string, unknown> {
    const object = Object.create(null) as Record<string, unknown>;
    const available = [...keyPool];
    const count = Math.floor(random() * Math.min(6, available.length + 1));
    for (let i = 0; i < count; i++) {
      const at = Math.floor(random() * available.length);
      const [key] = available.splice(at, 1);
      object[key] = makeValue(depth + 1);
    }
    return object;
  }

  function makeValue(depth: number): unknown {
    const kind = Math.floor(random() * (depth < 4 ? 6 : 4));
    if (kind === 0) return pick(stringPool);
    if (kind === 1) return Math.floor(random() * 2000) - 1000;
    if (kind === 2) return random() < 0.5;
    if (kind === 3) return null;
    if (kind === 4) return Array.from({ length: Math.floor(random() * 4) }, () => makeValue(depth + 1));
    return makeObject(depth + 1);
  }

  for (let n = 0; n < 500; n++) {
    const text = JSON.stringify(makeObject(0));
    assert.doesNotThrow(() => checkJsonText(text), text);
    // The root is an object. Put one repeated key before its members, or use an empty object.
    const repeated = text === "{}" ? '{"dup":0,"dup":0}' : `{"dup":0,"dup":0,${text.slice(1)}`;
    assert.throws(() => checkJsonText(repeated), (error: unknown) => {
      assert.ok(error instanceof ParseError);
      assert.equal(error.message, duplicateAt(9));
      return true;
    });
  }
});
