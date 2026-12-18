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
import { compareLocations, type Segment, normalizedPath, parseNormalizedPath } from "../src/location.ts";

test("normalizedPath writes indexes, names, an empty name and a whole path", () => {
  assert.equal(normalizedPath([]), "$");
  assert.equal(normalizedPath([0, 12]), "$[0][12]");
  assert.equal(normalizedPath([""]), "$['']");
  assert.equal(normalizedPath(["catalog", "metadata"]), "$['catalog']['metadata']");
  assert.equal(normalizedPath(["a", 2, "b"]), "$['a'][2]['b']");
});

test("normalizedPath uses each short escape of RFC 9535", () => {
  assert.equal(normalizedPath(["\b\f\n\r\t"]), "$['\\b\\f\\n\\r\\t']");
  assert.equal(normalizedPath(["'", "\\", "a'b\\c"]), "$['\\'']['\\\\']['a\\'b\\\\c']");
});

test("normalizedPath escapes each other control character with two lowercase hex digits", () => {
  assert.equal(normalizedPath(["\u0000\u0001\u000b\u001f"]), "$['\\u0000\\u0001\\u000b\\u001f']");
});

test("normalizedPath keeps other characters unchanged", () => {
  assert.equal(normalizedPath(['"', "~", "\u007f", "😀"]), "$['\"']['~']['\u007f']['😀']");
  assert.equal(normalizedPath(["plain-name_123"]), "$['plain-name_123']");
});

test("parseNormalizedPath reads back each path that normalizedPath writes", () => {
  const paths: Segment[][] = [
    [],
    [0, 12],
    [""],
    ["catalog", "metadata"],
    ["a", 2, "b"],
    ["\b\f\n\r\t"],
    ["'", "\\", "a'b\\c"],
    ["\u0000\u0001\u000b\u001f"],
    ['"', "~", "\u007f", "😀"],
    ["plain-name_123"],
    ["with]bracket", "with space"],
  ];
  for (const segments of paths) {
    assert.deepEqual(parseNormalizedPath(normalizedPath(segments)), segments, normalizedPath(segments));
  }
});

test("parseNormalizedPath rejects a path that it does not write", () => {
  const invalid = [
    "",
    "catalog",
    "$[\"a\"]",
    "$[01]",
    "$[-1]",
    "$[*]",
    "$['a'] trailing",
    "$['a'",
    "$['\\u000A']",
    "$['\\u0008']",
    "$['\\u00ff']",
    "$['\\x20']",
    "$[0]x",
  ];
  for (const path of invalid) assert.equal(parseNormalizedPath(path), undefined, path);
});

const comesFirst = (a: readonly Segment[], b: readonly Segment[]): boolean => compareLocations(a, b) < 0;

test("compareLocations compares two indexes as numbers", () => {
  assert.ok(comesFirst([2], [10]));
  assert.ok(compareLocations([10], [2]) > 0);
  assert.equal(compareLocations([2], [2]), 0);
});

test("compareLocations compares names by Unicode code point", () => {
  assert.ok(comesFirst(["B"], ["a"]));
  assert.ok(comesFirst(["ｾ"], ["😀"]));
  assert.ok(comesFirst(["a"], ["aa"]));
  assert.ok(comesFirst(["a", 0], ["a", "a"]));
});

test("compareLocations handles a surrogate pair after a shared high surrogate", () => {
  assert.ok(comesFirst(["\ud83d\ude00"], ["\ud83d\ude40"]));
  assert.ok(compareLocations(["\ud83d\ude40"], ["\ud83d\ude00"]) > 0);
});

test("compareLocations handles a lone surrogate", () => {
  assert.ok(comesFirst(["\ud800"], ["\ue000"]));
  assert.ok(comesFirst(["\ud800A"], ["\ud800B"]));
});

test("compareLocations puts a prefix first, an index before a name, and equal lists at zero", () => {
  assert.ok(comesFirst(["a"], ["a", 0]));
  assert.ok(comesFirst([0], ["a"]));
  assert.ok(compareLocations(["a"], [0]) > 0);
  assert.equal(compareLocations([], []), 0);
  assert.equal(compareLocations(["a", 1, "b"], ["a", 1, "b"]), 0);
});
