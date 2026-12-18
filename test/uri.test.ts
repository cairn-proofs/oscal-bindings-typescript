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
import { ReferenceResolutionError } from "../src/errors.ts";
import { resolveHref } from "../src/uri.ts";

const base = "http://a/b/c/d;p?q";

// RFC 3986, Section 5.4.1. The strict parser gives "g:h" and "http:g", not the result of a non-strict parser.
const normal: Array<[string, string]> = [
  ["g:h", "g:h"],
  ["g", "http://a/b/c/g"],
  ["./g", "http://a/b/c/g"],
  ["g/", "http://a/b/c/g/"],
  ["/g", "http://a/g"],
  ["//g", "http://g"],
  ["?y", "http://a/b/c/d;p?y"],
  ["g?y", "http://a/b/c/g?y"],
  ["#s", "http://a/b/c/d;p?q"],
  ["g#s", "http://a/b/c/g"],
  ["g?y#s", "http://a/b/c/g?y"],
  [";x", "http://a/b/c/;x"],
  ["g;x", "http://a/b/c/g;x"],
  ["g;x?y#s", "http://a/b/c/g;x?y"],
  ["", "http://a/b/c/d;p?q"],
  [".", "http://a/b/c/"],
  ["./", "http://a/b/c/"],
  ["..", "http://a/b/"],
  ["../", "http://a/b/"],
  ["../g", "http://a/b/g"],
  ["../..", "http://a/"],
  ["../../", "http://a/"],
  ["../../g", "http://a/g"],
];

// RFC 3986, Section 5.4.2.
const abnormal: Array<[string, string]> = [
  ["../../../g", "http://a/g"],
  ["../../../../g", "http://a/g"],
  ["/./g", "http://a/g"],
  ["/../g", "http://a/g"],
  ["g.", "http://a/b/c/g."],
  [".g", "http://a/b/c/.g"],
  ["g..", "http://a/b/c/g.."],
  ["..g", "http://a/b/c/..g"],
  ["./../g", "http://a/b/g"],
  ["./g/.", "http://a/b/c/g/"],
  ["g/./h", "http://a/b/c/g/h"],
  ["g/../h", "http://a/b/c/h"],
  ["g;x=1/./y", "http://a/b/c/g;x=1/y"],
  ["g;x=1/../y", "http://a/b/c/y"],
  ["g?y/./x", "http://a/b/c/g?y/./x"],
  ["g?y/../x", "http://a/b/c/g?y/../x"],
  ["g#s/./x", "http://a/b/c/g"],
  ["g#s/../x", "http://a/b/c/g"],
  ["http:g", "http:g"],
];

for (const [reference, expected] of normal) {
  test(`RFC 3986 normal example: ${JSON.stringify(reference)}`, () => {
    assert.equal(resolveHref(base, reference), expected);
  });
}

for (const [reference, expected] of abnormal) {
  test(`RFC 3986 abnormal example: ${JSON.stringify(reference)}`, () => {
    assert.equal(resolveHref(base, reference), expected);
  });
}

test("REF-003.01 resolves a relative href against the base URI", () => {
  assert.equal(
    resolveHref("https://example.org/a/b/ssp.json", "../profiles/moderate.json"),
    "https://example.org/a/profiles/moderate.json",
  );
});

test("REF-003.02 resolves an absolute href with no base URI", () => {
  assert.equal(resolveHref(undefined, "https://example.org/c/catalog.json"), "https://example.org/c/catalog.json");
});

test("REF-003.03 rejects a relative href with no base URI", () => {
  assert.throws(
    () => resolveHref(undefined, "catalog.json"),
    (error: unknown) =>
      error instanceof ReferenceResolutionError &&
      error.message === "the href catalog.json is relative, and the document has no base URI",
  );
});

test("REF-003.04 removes the fragment of the href", () => {
  assert.equal(
    resolveHref("https://example.org/p/profile.json", "catalog.json#part-1"),
    "https://example.org/p/catalog.json",
  );
});

test("REF-003.05 removes dot segments of an absolute href", () => {
  assert.equal(resolveHref(undefined, "https://example.org/a/../c/catalog.json"), "https://example.org/c/catalog.json");
});

test("REF-003.06 keeps the case of the host", () => {
  assert.equal(resolveHref(undefined, "https://EXAMPLE.org/c/catalog.json"), "https://EXAMPLE.org/c/catalog.json");
});

test("REF-003.07 drops dot segments above the root", () => {
  assert.equal(
    resolveHref("https://example.org/b/c/profile.json", "../../../catalog.json"),
    "https://example.org/catalog.json",
  );
});

test("REF-003.08 keeps an href with the scheme of the base URI as an absolute URI", () => {
  assert.equal(resolveHref("http://example.org/b/c/profile.json", "http:catalog.json"), "http:catalog.json");
});

test("an href that is not a URI-reference is a reference error", () => {
  assert.throws(
    () => resolveHref(base, "http://[::1"),
    (error: unknown) =>
      error instanceof ReferenceResolutionError && error.message === "the href http://[::1 is not a URI reference",
  );
});
