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
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { artifactPaths, ensureSpecArtifact } from "../scripts/spec-artifact.ts";
import { DocumentTypeMismatchError, NotFoundError, OscalError, ParseError, ReadError } from "../src/errors.ts";
import {
  isValid,
  parse,
  parseAssessmentPlan,
  parseAssessmentResults,
  parseCatalog,
  parseComponentDefinition,
  parseFile,
  parseMappingCollection,
  parsePlanOfActionAndMilestones,
  parseProfile,
  parseSystemSecurityPlan,
} from "../src/parse.ts";
import { depthLimitMessage, rootKeys } from "../src/validators.ts";
import { type Case, loadCorpus, withoutExpectedFailures } from "./support/runner.ts";

const paths = artifactPaths(await ensureSpecArtifact());
// A case that expected-failures.json lists is not read here. Its entry is removed when the case passes (VER-007).
const cases = withoutExpectedFailures(loadCorpus(paths.corpus).cases);
const read = (c: Case) => fs.readFileSync(path.join(paths.corpus, c.input));

/** The valid corpus documents: the inputs of the round-trip cases. */
const validCases = cases.filter((c) => c.operation === "round-trip");
const invalidCases = cases.filter((c) => c.operation === "parse");

/** The typed parsers by root key. */
const typedParsers = {
  catalog: parseCatalog,
  "mapping-collection": parseMappingCollection,
  profile: parseProfile,
  "component-definition": parseComponentDefinition,
  "system-security-plan": parseSystemSecurityPlan,
  "assessment-plan": parseAssessmentPlan,
  "assessment-results": parseAssessmentResults,
  "plan-of-action-and-milestones": parsePlanOfActionAndMilestones,
};

test("text and bytes of each valid corpus document give equal values", () => {
  assert.ok(validCases.length > 0);
  for (const c of validCases) {
    const bytes = new Uint8Array(read(c));
    assert.deepEqual(parse(bytes), parse(read(c).toString("utf8")), c.id);
  }
});

test("each valid corpus document parses with parse and with the typed parser of its root key", () => {
  assert.deepEqual(Object.keys(typedParsers).sort(), [...rootKeys].sort());
  for (const c of validCases) {
    const text = read(c).toString("utf8");
    const key = Object.keys(JSON.parse(text) as object).find((k) => rootKeys.includes(k)) as string;
    assert.equal(key, c["document-type"], c.id);
    assert.deepEqual(typedParsers[key as keyof typeof typedParsers](text), parse(text), c.id);
    assert.equal(isValid(text), true, c.id);
    assert.equal(isValid(new Uint8Array(read(c))), true, c.id);
  }
});

/** A valid assessment plan whose `tasks` nest `levels` deep. The deepest object is at depth 2 * levels + 2. */
function nestedPlan(levels: number): string {
  const c = validCases.find((x) => x["document-type"] === "assessment-plan") as Case;
  const doc = JSON.parse(read(c).toString("utf8")) as { "assessment-plan": Record<string, unknown> };
  const uuid = "5d6e1c9e-0a5f-4c0b-9d54-2f4a2f3c1b11";
  let task: Record<string, unknown> = { uuid, type: "milestone", title: "t" };
  for (let i = 1; i < levels; i++) task = { uuid, type: "milestone", title: "t", tasks: [task] };
  doc["assessment-plan"].tasks = [task];
  return JSON.stringify(doc);
}

/** `levels` nested arrays inside a catalog-less object. The value is not a document, and the walk stops first. */
const deepArrays = (levels: number) => `{"catalog":${"[".repeat(levels)}${"]".repeat(levels)}}`;

test("ERR-004.03 nested tasks at the nesting depth limit parse, and one level more is a parse error with the limit", () => {
  assert.doesNotThrow(() => parse(nestedPlan(124)));
  assert.equal(isValid(nestedPlan(124)), true);
  assert.throws(
    () => parse(nestedPlan(125)),
    (e) => e instanceof ParseError && e.category === "parse-error" && e.limit === "nesting-depth" && /limit of 250/.test(e.message),
  );
  assert.equal(isValid(nestedPlan(125)), false);
});

test("a depth of 5000 is a parse error, not a RangeError", () => {
  for (const input of [nestedPlan(2500), deepArrays(5000)]) {
    assert.throws(() => parse(input), (e) => e instanceof ParseError && e.failures.length === 0 && e.limit === "nesting-depth");
    assert.equal(isValid(input), false);
  }
});

test("ERR-010.02 a document that fails schema validation is a parse error whose limit is undefined", () => {
  assert.throws(
    () => parseProfile(JSON.stringify({ profile: { not: "a profile" } })),
    (e) => e instanceof ParseError && e.failures.length > 0 && e.limit === undefined && "limit" in e,
  );
});

test("an input with two root keys is a parse error with one entry at the root (PRS-021)", () => {
  const c = validCases.find((x) => x["document-type"] === "catalog") as Case;
  const catalog = JSON.parse(read(c).toString("utf8")) as Record<string, unknown>;
  const input = JSON.stringify({ ...catalog, profile: {} });
  assert.throws(
    () => parse(input),
    (e) => e instanceof ParseError && e.failures.length === 1 && e.failures[0].location === "$" && /catalog, profile/.test(e.message),
  );
  assert.equal(isValid(input), false);
});

test("an input with no root key is a parse error that says the input names no OSCAL document type", () => {
  for (const input of ['{"$schema":"x"}', "{}", "[]", "7", "null"]) {
    assert.throws(() => parse(input), (e) => e instanceof ParseError && /names no OSCAL document type/.test(e.message), input);
  }
});

test("ERR-009.01 parseCatalog on a profile with an invalid body is a document type mismatch", () => {
  const input = JSON.stringify({ profile: { not: "a profile" } });
  assert.throws(
    () => parseCatalog(input),
    (e) => e instanceof DocumentTypeMismatchError && e instanceof ParseError && e.category === "document-type-mismatch",
  );
  assert.throws(() => parseProfile(input), (e) => e instanceof ParseError && e.category === "parse-error" && e.failures.length > 0);
});

test("ERR-009.02 input that is not valid JSON is a parse error that is not a document type mismatch", () => {
  assert.throws(
    () => parseCatalog("{"),
    (e) => e instanceof ParseError && !(e instanceof DocumentTypeMismatchError) && e.category === "parse-error",
  );
});

test("isValid returns false and does not throw for each invalid corpus input", () => {
  assert.ok(invalidCases.length > 0);
  for (const c of invalidCases) {
    const input = c["input-form"] === "bytes" ? new Uint8Array(read(c)) : read(c).toString("utf8");
    assert.equal(isValid(input), false, c.id);
  }
  assert.equal(isValid(undefined as unknown as string), false);
});

/** Whether an error is a `ReadError` that names a path, and is not a parse error or a not-found error (ERR-012). */
const isReadErrorOf = (file: string) => (e: unknown) =>
  e instanceof ReadError &&
  e.category === "read-error" &&
  e.path === file &&
  e.message.includes(file) &&
  !(e instanceof ParseError) &&
  !(e instanceof NotFoundError);

test("ERR-012.01 ERR-012.03 parseFile of a directory throws a ReadError that names the path", () => {
  const dir = os.tmpdir();
  assert.throws(() => parseFile(dir), isReadErrorOf(dir));
});

test(
  "ERR-012.02 parseFile of a file without read permission throws a ReadError that names the path",
  { skip: process.getuid?.() === 0 || process.getuid?.() === undefined ? "root can read a file with mode 000" : false },
  () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oscal-parse-"));
    try {
      const file = path.join(dir, "catalog.json");
      fs.copyFileSync(path.join(paths.corpus, validCases[0].input), file);
      fs.chmodSync(file, 0o000);
      assert.throws(() => parseFile(file), isReadErrorOf(file));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  },
);

test("parseFile of a path that holds a NUL character throws a TypeError that is not an OscalError", () => {
  assert.throws(() => parseFile("bad\0path.json"), (e) => e instanceof TypeError && !(e instanceof OscalError));
});

test("parseFile throws a NotFoundError for a path through a file", () => {
  const c = validCases[0];
  const file = path.join(paths.corpus, c.input, "x");
  assert.throws(() => parseFile(file), (e) => e instanceof NotFoundError && e.path === file && e.message.includes(file));
});

const duplicateAt = (offset: number) => `the JSON object has the same key two times, at character ${offset}`;
const surrogateAt = (offset: number) => `the JSON string has a lone surrogate escape, at character ${offset}`;
const deep = (levels: number) => `${"[".repeat(levels)}${"]".repeat(levels)}`;

/** Asserts the shape of a scan error: no entries and no limit. */
function assertScanError(action: () => unknown, message: string): void {
  assert.throws(action, (error: unknown) => {
    assert.ok(error instanceof ParseError);
    assert.equal(error.category, "parse-error");
    assert.deepEqual(error.failures, []);
    assert.equal(error.limit, undefined);
    assert.equal(error.message, message);
    return true;
  });
}

/** Runs one finding through each public form that reaches the scan. */
function checkEveryForm(input: string, message: string): void {
  const bytes = new TextEncoder().encode(input);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oscal-json-text-"));
  try {
    const file = path.join(dir, "input.json");
    fs.writeFileSync(file, input);
    assertScanError(() => parse(input), message);
    assertScanError(() => parse(bytes), message);
    assertScanError(() => parseFile(file), message);
    assertScanError(() => parseCatalog(input), message);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  assert.equal(isValid(input), false);
  assert.equal(isValid(bytes), false);
}

function assertDepthError(action: () => unknown): void {
  assert.throws(action, (error: unknown) => {
    assert.ok(error instanceof ParseError);
    assert.equal(error.category, "parse-error");
    assert.deepEqual(error.failures, []);
    assert.equal(error.limit, "nesting-depth");
    assert.equal(error.message, depthLimitMessage);
    return true;
  });
}

test("PRS-020 a repeated key is a parse error in text, bytes, a file, a typed parser, and isValid", () => {
  checkEveryForm('{"catalog":{"x":1,"x":2}}', duplicateAt(18));
});

test("PRS-023 a lone surrogate escape is a parse error in text, bytes, a file, a typed parser, and isValid", () => {
  checkEveryForm('{"catalog":{"x":"\\ud800"}}', surrogateAt(17));
});

test("300 levels with a repeated key give the depth limit when JSON.parse keeps the deep member", () => {
  const input = `{"catalog":1,"catalog":${deep(300)}}`;
  const value = JSON.parse(input) as { catalog: unknown };
  assert.ok(Array.isArray(value.catalog), "the deep member must be the one that JSON.parse keeps");
  assertDepthError(() => parse(input));
  assert.equal(isValid(input), false);
});

test("300 levels with a dropped deep member and an earlier repeated key give the depth limit", () => {
  const input = `{"catalog":1,"catalog":2,"x":${deep(300)},"x":3}`;
  const value = JSON.parse(input) as { catalog: number; x: number };
  assert.deepEqual(value, { catalog: 2, x: 3 }, "the deep member must be one that JSON.parse drops");
  assertDepthError(() => parse(input));
  assert.equal(isValid(input), false);
});

/** The `metadata` of a minimal catalog with the given `oscal-version`. */
const versionMetadata = (version: unknown) => ({
  title: "t",
  "last-modified": "2024-01-02T03:04:05Z",
  version: "1",
  "oscal-version": version,
});
const catalogUuid = "2f6e5c2a-6b0e-4b8e-9a3e-1c7d0b5f4a10";
const versionLocation = "$['catalog']['metadata']['oscal-version']";
/** A minimal catalog with the given `oscal-version` and the given members after `metadata`. */
const catalogOf = (version: unknown, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ catalog: { uuid: catalogUuid, metadata: versionMetadata(version), ...extra } });
/** The error that `run` throws. Fails the test when `run` does not throw. */
function thrown(run: () => unknown): ParseError {
  try {
    run();
  } catch (error) {
    assert.ok(error instanceof ParseError, String(error));
    return error;
  }
  assert.fail("the operation did not throw");
}

test("PRS-026.01 PRS-027.01 a catalog of major version 2 is a parse error with one entry and the version property", () => {
  const error = thrown(() => parse(catalogOf("2.0.0")));
  assert.equal(error.category, "parse-error");
  assert.equal(error.failures.length, 1);
  assert.equal(error.failures[0].location, versionLocation);
  assert.deepEqual(error.version, { declared: "2.0.0", active: "1.2.3" });
  assert.equal(error.limit, undefined);
});

test("PRS-026.02 each other major number is a parse error, and a same-major value parses", () => {
  for (const version of ["0.9.0", "10.0.0", "2.0.0-rc1", "2"]) {
    assert.equal(thrown(() => parse(catalogOf(version))).failures[0].location, versionLocation, version);
    assert.equal(isValid(catalogOf(version)), false, version);
  }
  for (const version of ["1.0.0", "1.1.3", "1.3.0", "1.0.0-rc2", "1.0.0-milestone1", "1.2", "abc"]) {
    assert.doesNotThrow(() => parse(catalogOf(version)), version);
    assert.equal(isValid(catalogOf(version)), true, version);
  }
});

test("PRS-026.05 isValid is false for another major version and does not throw", () => {
  assert.equal(isValid(catalogOf("2.0.0")), false);
  assert.equal(isValid(new TextEncoder().encode(catalogOf("2.0.0"))), false);
});

test("PRS-026.06 a revisions entry of another major version does not make a parse error", () => {
  const input = JSON.stringify({
    catalog: {
      uuid: catalogUuid,
      metadata: { ...versionMetadata("1.2.3"), revisions: [{ version: "1", "oscal-version": "2.0.0" }] },
    },
  });
  assert.doesNotThrow(() => parse(input));
});

test("PRS-026 the version entry is the first entry, before the other faults", () => {
  const error = thrown(() => parse(catalogOf("2.0.0", { "not-a-member": 1, back: 2 })));
  assert.ok(error.failures.length >= 2);
  assert.equal(error.failures[0].location, versionLocation);
  assert.ok(error.failures.slice(1).every((entry) => entry.location !== versionLocation));
  assert.deepEqual(error.version, { declared: "2.0.0", active: "1.2.3" });
});

test("PRS-021 PRS-026 a value with the schema fault and the version fault is one entry", () => {
  const error = thrown(() => parse(catalogOf("2 ")));
  assert.equal(error.failures.length, 1);
  assert.equal(error.failures[0].location, versionLocation);
  assert.equal(error.failures[0].messages.length, 2);
  assert.match(error.failures[0].messages[0], /major version of the oscal-version 2 /);
  assert.deepEqual(error.version, { declared: "2 ", active: "1.2.3" });
});

test("PRS-015 PRS-026 a document of another major version gets no constraint entry", () => {
  const groups = [
    { id: "a", title: "g" },
    { id: "a", title: "g2" },
  ];
  assert.ok(thrown(() => parse(catalogOf("1.2.3", { groups }))).failures.every((entry) => entry.constraint !== undefined));
  const error = thrown(() => parse(catalogOf("2.0.0", { groups })));
  assert.equal(error.failures.length, 1);
  assert.equal(error.failures[0].constraint, undefined);
  assert.equal(error.failures[0].location, versionLocation);
});

test("PRS-027.02 a constraint failure of a 1.2.2 document carries the version property", () => {
  const groups = [
    { id: "a", title: "g" },
    { id: "a", title: "g2" },
  ];
  const error = thrown(() => parse(catalogOf("1.2.2", { groups })));
  assert.ok(error.failures.length > 0 && error.failures.every((entry) => entry.constraint !== undefined));
  assert.deepEqual(error.version, { declared: "1.2.2", active: "1.2.3" });
});

test("PRS-027.02 a schema failure of a 1.2.2 document carries the version property", () => {
  const error = thrown(() => parse(catalogOf("1.2.2", { "not-a-member": 1 })));
  assert.deepEqual(error.version, { declared: "1.2.2", active: "1.2.3" });
});

test("PRS-027.03 a parse error of a 1.2.3 document does not carry the version property", () => {
  assert.equal(thrown(() => parse(catalogOf("1.2.3", { "not-a-member": 1 }))).version, undefined);
});

test("PRS-027.04 PRS-027.05 an input that is not JSON, or has no declared version, carries no version property", () => {
  assert.equal(thrown(() => parse("{")).version, undefined);
  const noVersion = JSON.stringify({ catalog: { uuid: catalogUuid, metadata: { title: "t" } } });
  assert.equal(thrown(() => parse(noVersion)).version, undefined);
  const nonString = thrown(() => parse(catalogOf(2)));
  assert.equal(nonString.version, undefined);
  assert.ok(nonString.failures.every((entry) => !entry.messages.some((message) => /major version/.test(message))));
});

test("PRS-027.06 a parse error with a limit carries no version property", () => {
  const deepCatalog = `{"catalog":{"metadata":{"oscal-version":"2.0.0"},"x":${deep(300)}}}`;
  const error = thrown(() => parse(deepCatalog));
  assert.equal(error.limit, "nesting-depth");
  assert.equal(error.version, undefined);
});

test("PRS-027 a repeated key or a lone surrogate gives no version property, for a document of another major version", () => {
  const repeated = '{"catalog":{"metadata":{"oscal-version":"2.0.0"},"x":1,"x":2}}';
  const surrogate = '{"catalog":{"metadata":{"oscal-version":"2.0.0"},"x":"\\ud800"}}';
  for (const input of [repeated, surrogate]) {
    const error = thrown(() => parse(input));
    assert.equal(error.version, undefined, input);
    assert.ok(error.failures.every((entry) => entry.location !== versionLocation), input);
    assert.equal(isValid(input), false, input);
  }
});

test("ERR-005 PRS-027 a typed mismatch carries the version property when it applies", () => {
  const input = catalogOf("2.0.0");
  assert.throws(
    () => parseProfile(input),
    (e) =>
      e instanceof DocumentTypeMismatchError &&
      e.failures.length === 0 &&
      e.version?.declared === "2.0.0" &&
      e.version?.active === "1.2.3",
  );
  assert.throws(
    () => parseProfile(catalogOf("1.2.3")),
    (e) => e instanceof DocumentTypeMismatchError && e.version === undefined,
  );
  assert.throws(
    () => parseProfile('{"profile":{"metadata":{}},"catalog":{}}'),
    (e) => e instanceof ParseError && !(e instanceof DocumentTypeMismatchError) && e.version === undefined,
  );
});

test("PRS-026 the typed parsers and parseFile reject another major version", () => {
  const input = catalogOf("2.0.0");
  assert.throws(() => parseCatalog(input), (e) => e instanceof ParseError && e.failures[0].location === versionLocation);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oscal-version-"));
  try {
    const file = path.join(dir, "catalog.json");
    fs.writeFileSync(file, input);
    assert.throws(
      () => parseFile(file),
      (e) => e instanceof ParseError && e.failures[0].location === versionLocation && e.version?.declared === "2.0.0",
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("PRS-026 PRS-027 each typed parser rejects its document type at another major version", () => {
  for (const rootKey of Object.keys(typedParsers) as (keyof typeof typedParsers)[]) {
    const c = validCases.find((candidate) => candidate["document-type"] === rootKey);
    assert.ok(c, `no valid corpus document for ${rootKey}`);
    const document = JSON.parse(read(c).toString("utf8")) as Record<
      string,
      { metadata: Record<string, unknown> }
    >;
    document[rootKey].metadata["oscal-version"] = "2.0.0";
    const error = thrown(() => typedParsers[rootKey](JSON.stringify(document)));
    assert.equal(error.failures.length, 1, rootKey);
    assert.equal(error.failures[0].location, `$['${rootKey}']['metadata']['oscal-version']`, rootKey);
    assert.deepEqual(error.version, { declared: "2.0.0", active: "1.2.3" }, rootKey);
  }
});

test("PRS-027 the version property uses the exact text of the active release", () => {
  const error = thrown(() => parse(catalogOf("1.2.3 ")));
  assert.deepEqual(error.version, { declared: "1.2.3 ", active: "1.2.3" });
  assert.equal(error.failures.length, 1);
  assert.equal(error.failures[0].location, versionLocation);
  assert.ok(error.failures[0].messages.every((message) => !/major version/.test(message)));
});
