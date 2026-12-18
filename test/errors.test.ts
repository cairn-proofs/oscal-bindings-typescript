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
import {
  DocumentTypeMismatchError,
  IntegrityError,
  NotFoundError,
  OscalError,
  ParseError,
  ReadError,
  ReferenceResolutionError,
  ResolutionError,
} from "../src/v1/index.ts";
/** One row for each new class: the requirement, the corpus category and the class. */
const classes = [
  { requirement: "ERR-014", category: "reference-error", ErrorClass: ReferenceResolutionError },
  { requirement: "ERR-015", category: "integrity-error", ErrorClass: IntegrityError },
  { requirement: "ERR-016", category: "resolution-error", ErrorClass: ResolutionError },
] as const;
for (const { requirement, category, ErrorClass } of classes) {
  test(`${requirement}: ${ErrorClass.name} is in the ${category} category and in no other`, () => {
    const error = new ErrorClass("the message");
    assert.equal(error.category, category);
    assert.ok(error instanceof OscalError);
    assert.ok(error instanceof ErrorClass);
    assert.ok(!(error instanceof ParseError));
    assert.ok(!(error instanceof NotFoundError));
    for (const other of classes) {
      if (other.ErrorClass !== ErrorClass) assert.ok(!(error instanceof other.ErrorClass));
    }
    assert.equal(error.name, ErrorClass.name);
    assert.equal(error.message, "the message");
  });
}

test("NotFoundError keeps its default message, and a given message replaces it", () => {
  const fallback = new NotFoundError("/tmp/doc.json");
  assert.equal(fallback.message, "file not found: /tmp/doc.json");
  assert.equal(fallback.path, "/tmp/doc.json");
  const custom = new NotFoundError("#abc", "no back-matter resource has the uuid abc");
  assert.equal(custom.message, "no back-matter resource has the uuid abc");
  assert.equal(custom.path, "#abc");
});

test("ReadError keeps its default message, and a given message replaces it", () => {
  const cause = new Error("EACCES");
  const fallback = new ReadError("/tmp/doc.json", { cause });
  assert.equal(fallback.message, "cannot read the file: /tmp/doc.json");
  assert.equal(fallback.path, "/tmp/doc.json");
  assert.equal(fallback.cause, cause);
  const custom = new ReadError("https://example.org/a", { message: "the resolver failed for https://example.org/a" });
  assert.equal(custom.message, "the resolver failed for https://example.org/a");
  assert.equal(custom.path, "https://example.org/a");
  const noOptions = new ReadError("https://example.org/b");
  assert.equal(noOptions.message, "cannot read the file: https://example.org/b");
});

test("ERR-010 the member version is undefined by default and holds the value that the constructor gets", () => {
  const version = { declared: "2.0.0", active: "1.2.3" };
  assert.equal(new OscalError("parse-error", "m").version, undefined);
  assert.equal(new OscalError("parse-error", "m", undefined, version).version, version);
  assert.equal(new ParseError("m").version, undefined);
  assert.equal(new ParseError("m", [], { version }).version, version);
  assert.equal(new ParseError("m", [], { limit: "nesting-depth" }).version, undefined);
  assert.equal(new DocumentTypeMismatchError("catalog", "profile").version, undefined);
  assert.equal(new DocumentTypeMismatchError("catalog", "profile", version).version, version);
});
