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
import { before, test } from "node:test";
import { Ajv } from "ajv";
import { type Json, type Manifest, resolvePointer } from "../scripts/manifest.ts";
import { artifactPaths, ensureSpecArtifact } from "../scripts/spec-artifact.ts";
import { loadCorpus, withoutExpectedFailures } from "./support/runner.ts";

type Validators = typeof import("../src/validators.ts");

const paths = artifactPaths(await ensureSpecArtifact());
const manifest = JSON.parse(fs.readFileSync(paths.names, "utf8")) as Manifest;
const schema = JSON.parse(fs.readFileSync("src/generated/oscal-complete-schema.json", "utf8")) as Json;

// The module loads, and each validator compiles, while the console methods record their calls.
const consoleCalls: string[] = [];
let validators: Validators;

before(async () => {
  const methods = ["debug", "error", "info", "log", "warn"] as const;
  const saved = methods.map((m) => console[m]);
  for (const m of methods) console[m] = (...args: unknown[]) => void consoleCalls.push(`console.${m}: ${args.join(" ")}`);
  try {
    validators = await import("../src/validators.ts");
    for (const row of validators.elementTypes) validators.validatorFor(row.typeName);
  } finally {
    methods.forEach((m, i) => {
      console[m] = saved[i];
    });
  }
});

/** The PascalCase type name that the element-type name of design D4 came from. */
const typeNameOf = (elementType: string) =>
  elementType
    .split("-")
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join("");

test("validatorFor compiles a validator for each manifest type", () => {
  assert.equal(validators.elementTypes.length, manifest.types.length);
  assert.deepEqual(
    validators.elementTypes.map((row) => row.typeName).sort(),
    manifest.types.map((e) => e.name).sort(),
  );
  for (const row of validators.elementTypes) {
    assert.equal(typeof validators.validatorFor(row.typeName), "function", row.typeName);
  }
});

test("validatorFor throws for a name that is not in the manifest", () => {
  assert.throws(() => validators.validatorFor("NoSuchType"), /NoSuchType/);
  // The element-type name is not a canonical type name.
  assert.throws(() => validators.validatorFor("back-matter"), /back-matter/);
});

test("the element-type names are unique, and each maps back to its canonical type name", () => {
  const names = validators.elementTypes.map((row) => row.elementType);
  assert.equal(new Set(names).size, names.length);
  for (const row of validators.elementTypes) {
    assert.match(row.elementType, /^[a-z][a-z0-9]*(-[a-z][a-z0-9]*)*$/, row.elementType);
    assert.equal(typeNameOf(row.elementType), row.typeName);
  }
});

test("each validator of a corpus element gives the validity result of its case", () => {
  const cases = withoutExpectedFailures(loadCorpus(paths.corpus).cases).filter(
    // The schema validator cannot decide a case with `expected-constraints`: its element conforms to the schema.
    (c) => c.operation === "validate-element" && c["expected-valid"] !== undefined && c["expected-constraints"] === undefined,
  );
  assert.ok(cases.length > 0, "the corpus has no validate-element case with expected-valid");
  for (const c of cases) {
    const row = validators.elementTypes.find((r) => r.elementType === c["element-type"]);
    assert.ok(row, `${c.id}: no element type ${c["element-type"]}`);
    const element = JSON.parse(fs.readFileSync(path.join(paths.corpus, c.input), "utf8")) as unknown;
    const validate = validators.validatorFor(row.typeName);
    assert.equal(validate(element), c["expected-valid"], `${c.id}: ${JSON.stringify(validate.errors)}`);
  }
});

test("an open enum accepts an off-list value of its base datatype, and a closed enum rejects one", () => {
  const listed = (typeName: string) => {
    const site = manifest.types.find((e) => e.name === typeName)!.sites[0];
    const node = resolvePointer(schema, site) as { enum: string[] };
    return node.enum[0];
  };
  const open = validators.validatorFor("HashAlgorithm");
  assert.equal(open(listed("HashAlgorithm")), true);
  assert.equal(open("a-value-that-the-enum-does-not-list"), true);
  assert.equal(open(7), false);

  const closed = validators.validatorFor("FindingTargetType");
  assert.equal(closed(listed("FindingTargetType")), true);
  assert.equal(closed("a-value-that-the-enum-does-not-list"), false);
});

test("the module load and the compile of each validator write nothing to the console", () => {
  assert.deepEqual(consoleCalls, []);
});

test("each distinct pattern of the schema compiles with the pattern engine", () => {
  const patterns = new Set<string>();
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (node === null || typeof node !== "object") return;
    const object = node as Record<string, unknown>;
    if (typeof object.pattern === "string") patterns.add(object.pattern);
    Object.values(object).forEach(walk);
  };
  walk(schema);
  assert.ok(patterns.size > 0);
  for (const pattern of patterns) assert.doesNotThrow(() => validators.regExpEngine(pattern, "u"), pattern);
});

test("the pattern of StringDatatype follows the XSD meaning of white space and of the dot", () => {
  const definitions = (schema as { definitions: Record<string, { pattern?: string }> }).definitions;
  const pattern = definitions.StringDatatype?.pattern;
  assert.equal(typeof pattern, "string");
  const regExp = validators.regExpEngine(pattern as string, "u");
  assert.equal(regExp.test("\u3000a"), true);
  assert.equal(regExp.test("a\u2028b"), true);
  assert.equal(regExp.test(" a"), false);
  assert.equal(regExp.test("a\n"), false);
});

test("the pattern engine throws for a white space escape inside a character class", () => {
  assert.throws(() => validators.regExpEngine("^[\\s]+$", "u"), /character class/);
  assert.throws(() => validators.regExpEngine("^[^\\S]+$", "u"), /character class/);
  assert.doesNotThrow(() => validators.regExpEngine("^[a-z\\]]\\s$", "u"));
});

test("documentValidators returns a validator pair for each root key", () => {
  assert.equal(validators.rootKeys.length, 8);
  for (const key of validators.rootKeys) {
    const pair = validators.documentValidators(key);
    assert.equal(typeof pair.failFast, "function", key);
    assert.equal(typeof pair.full, "function", key);
  }
  assert.throws(() => validators.documentValidators("catalog-document"), /not a root key/);
});

test("the fail-fast validator stops at the first error", () => {
  const c = loadCorpus(paths.corpus).cases.find((x) => x.id === "parse/two-failures")!;
  const input = JSON.parse(fs.readFileSync(path.join(paths.corpus, c.input), "utf8")) as unknown;
  const pair = validators.documentValidators("catalog");
  assert.equal(pair.failFast(input), false);
  assert.equal(pair.failFast.errors?.length, 1);
  assert.equal(pair.full(input), false);
  assert.ok((pair.full.errors?.length ?? 0) >= 2);
});

// Nested-union branch selection of a parse error (PRS-014).

type Parse = typeof import("../src/parse.ts");
type ValidateElement = typeof import("../src/validate-element.ts");

const metadata = { title: "T", "last-modified": "2024-01-02T03:04:05Z", version: "1.0", "oscal-version": "1.2.3" };
const catalogWith = (body: object) => ({
  catalog: { uuid: "2f6e5c2a-6b0e-4b8e-9a3e-1c7d0b5f4a10", metadata, ...body },
});
/** The parameter of PRS-014.01: it holds `select`, and `how-many` is not in the closed enum. */
const selectParam = (id = "param-1") => ({ id, select: { "how-many": "seven" } });

/** The failures of the `ParseError` that `parse` throws for a document. Fails the test when `parse` does not throw. */
async function parseFailures(document: unknown) {
  const { parse } = (await import("../src/parse.ts")) as Parse;
  const { ParseError } = await import("../src/errors.ts");
  try {
    parse(JSON.stringify(document));
  } catch (error) {
    assert.ok(error instanceof ParseError);
    return error.failures;
  }
  assert.fail("parse did not throw");
}

/** The entries of the collecting validator of the catalog branch, before branch selection. */
const allEntries = (document: unknown) => validators.collect(validators.documentValidators("catalog").full, document);

/** The entries of one corpus case, before and after nested-union branch selection. */
function caseEntries(id: string): { all: ReturnType<Validators["collect"]>; selected: ReturnType<Validators["collectSelected"]> } {
  const c = loadCorpus(paths.corpus).cases.find((candidate) => candidate.id === id);
  assert.ok(c, `no corpus case ${id}`);
  const value = JSON.parse(fs.readFileSync(path.join(paths.corpus, c.input), "utf8")) as Record<string, unknown>;
  const full = validators.documentValidators(Object.keys(value)[0]).full;
  return { all: validators.collect(full, value), selected: validators.collectSelected(full, value) };
}

test("PRS-014.01: a parameter that selects `select` gives only the failure of that branch", async () => {
  const failures = await parseFailures(catalogWith({ params: [selectParam()] }));
  assert.deepEqual(
    failures.map((f) => f.location),
    ["$['catalog']['params'][0]['select']['how-many']"],
  );
});

test("a union inside a selected branch also gives only the failures of its selected branch", async () => {
  const group = { id: "g-1", title: "G", controls: [{ id: "c-1", title: "C" }], params: [selectParam()] };
  const document = catalogWith({ groups: [group] });
  assert.equal(allEntries(document).length, 5);
  const failures = await parseFailures(document);
  assert.deepEqual(
    failures.map((f) => f.location),
    ["$['catalog']['groups'][0]['params'][0]['select']['how-many']"],
  );
});

test("a parameter that holds no distinguishing property gives the failures of each branch", async () => {
  const document = catalogWith({ params: [{ id: "param-1", x: 1 }] });
  const failures = await parseFailures(document);
  assert.equal(failures.length, 2);
  assert.deepEqual(failures, allEntries(document));
});

test("a parameter that holds the properties of both branches gives the failures of each branch", async () => {
  const document = catalogWith({ params: [{ ...selectParam(), values: ["a"] }] });
  const failures = await parseFailures(document);
  assert.equal(failures.length, 4);
  assert.deepEqual(failures, allEntries(document));
});

test("PRS-021.01 a schema fault has the location of its failing node", () => {
  const { all } = caseEntries("parse/datetime-lowercase-zone");
  assert.equal(all.length, 1);
  assert.deepEqual(
    all.map((f) => f.location),
    ["$['catalog']['metadata']['last-modified']"],
  );
});

test("PRS-021.02 an undefined member has the location of its object and a message that names the member", () => {
  const { all } = caseEntries("parse/unknown-field-top");
  assert.deepEqual(all, [
    {
      location: "$['catalog']",
      messages: ['must NOT have the additional property "unknown-field"'],
    },
  ]);
});

test("PRS-021.03 an absent required member has the location of its object", () => {
  const { all } = caseEntries("parse/missing-required-field");
  assert.deepEqual(all, [
    {
      location: "$['catalog']['metadata']",
      messages: ["must have required property 'title'"],
    },
  ]);
});

test("PRS-021.04 a value that fails two keywords gives one entry with two messages", () => {
  const { all } = caseEntries("parse/datetime-without-timezone");
  assert.equal(all.length, 1);
  assert.deepEqual(
    all.map((f) => f.location),
    ["$['catalog']['metadata']['last-modified']"],
  );
  assert.equal(all[0].messages.length, 2);
});

test("PRS-022.01 two absent members of one object give two entries with one location", () => {
  const { all } = caseEntries("parse/two-failures");
  assert.deepEqual(
    all.map((f) => f.location),
    ["$['catalog']['metadata']", "$['catalog']['metadata']"],
  );
  assert.deepEqual(all.map((f) => f.messages[0]).sort(), [
    "must have required property 'title'",
    "must have required property 'version'",
  ]);
});

test("PRS-013.01 the root branch of the schema gives one fault of the rlink", () => {
  const { selected } = caseEntries("parse/name-keyed-field");
  assert.deepEqual(selected, [
    {
      location: "$['catalog']['back-matter']['resources'][0]['rlinks'][0]",
      messages: ['must NOT have the additional property "media_type"'],
    },
  ]);
});

test("PRS-014.01 collectSelected gives only the fault of the selected nested-union branch", () => {
  const { selected } = caseEntries("parse/closed-enum-out-of-set");
  assert.deepEqual(selected, [
    {
      location: "$['catalog']['params'][0]['select']['how-many']",
      messages: ["must be equal to one of the allowed values"],
    },
  ]);
});

test("a member named 0 is a name, and an array item 0 is an index (edge case 1)", () => {
  const ajv = new Ajv({ allErrors: true });
  const object = ajv.compile({ type: "object", additionalProperties: { type: "number" } });
  assert.deepEqual(validators.collect(object, { "0": "x" }), [
    { location: "$['0']", messages: ["must be number"] },
  ]);
  const array = ajv.compile({ type: "array", items: { type: "number" } });
  assert.deepEqual(validators.collect(array, ["x"]), [{ location: "$[0]", messages: ["must be number"] }]);
});

test("a member name with ~, / and a quote keeps its segments (edge case 2)", () => {
  const ajv = new Ajv({ allErrors: true });
  const validate = ajv.compile({ type: "object", additionalProperties: { type: "number" } });
  const name = "a~/'b";
  assert.deepEqual(validators.collect(validate, { [name]: "x" }), [
    { location: "$['a~/\\'b']", messages: ["must be number"] },
  ]);
});

test("an empty member name gives an empty name segment (edge case 4)", () => {
  const ajv = new Ajv({ allErrors: true });
  const validate = ajv.compile({ type: "object", additionalProperties: { type: "number" } });
  assert.deepEqual(validators.collect(validate, { "": "x" }), [
    { location: "$['']", messages: ["must be number"] },
  ]);
});

test("one absent member required by two anyOf branches gives one entry (edge case 5)", () => {
  const ajv = new Ajv({ allErrors: true });
  const validate = ajv.compile({
    type: "object",
    properties: { kind: { type: "string" } },
    anyOf: [
      { properties: { kind: { const: "a" } }, required: ["name"] },
      { properties: { kind: { const: "b" } }, required: ["name"] },
    ],
  });
  const entries = validators.collect(validate, { kind: "a" });
  const required = entries.filter((entry) => entry.messages.includes("must have required property 'name'"));
  assert.equal(required.length, 1);
  assert.deepEqual(required[0].messages, [
    "must have required property 'name'",
    "must have required property 'name'",
  ]);
});

test("an absent member and an undefined member of one object give two entries with one location (edge case 6)", () => {
  const entries = allEntries(
    catalogWith({
      metadata: {
        "last-modified": metadata["last-modified"],
        version: metadata.version,
        "oscal-version": metadata["oscal-version"],
        colour: "blue",
      },
    }),
  );
  assert.deepEqual(
    entries.map((f) => f.location),
    ["$['catalog']['metadata']", "$['catalog']['metadata']"],
  );
  assert.deepEqual(
    entries.flatMap((f) => f.messages).sort(),
    ['must NOT have the additional property "colour"', "must have required property 'title'"],
  );
});

test("a catalog group that holds only a title parses", async () => {
  const { parse } = (await import("../src/parse.ts")) as Parse;
  assert.doesNotThrow(() => parse(JSON.stringify(catalogWith({ groups: [{ title: "G" }] }))));
});

test("a group that selects no branch reports the selected branch of a union inside it one time", async () => {
  const failures = await parseFailures(catalogWith({ groups: [{ title: "G", params: [selectParam()] }] }));
  assert.equal(failures.length, 2);
  const param = failures.find((f) => f.location === "$['catalog']['groups'][0]['params'][0]['select']['how-many']");
  assert.equal(param?.messages.length, 1);
  assert.ok(failures.some((f) => f.location === "$['catalog']['groups'][0]"));
});

test("validateElement selects the nested-union branch of a parameter (ELV-006)", async () => {
  const { validateElement } = (await import("../src/validate-element.ts")) as ValidateElement;
  const result = validateElement("parameter", selectParam());
  assert.equal(result.valid, false);
  assert.deepEqual(
    result.failures.map((f) => f.location),
    ["$[0]['select']['how-many']"],
  );
});

test("after a failed parse, the validators of the document branch hold no errors", async () => {
  await parseFailures(catalogWith({ params: [selectParam()] }));
  const pair = validators.documentValidators("catalog");
  assert.equal(pair.failFast.errors, null);
  assert.equal(pair.full.errors, null);
});

test("collectSelected of 4000 failing parameters takes at most 5 times as long as collect", () => {
  const document = catalogWith({ params: Array.from({ length: 4000 }, (_, i) => selectParam(`param-${i}`)) });
  const full = validators.documentValidators("catalog").full;
  // The best of three runs of each function, so one slow run does not decide the result.
  const best = (run: () => unknown) =>
    Math.min(
      ...[0, 1, 2].map(() => {
        const start = performance.now();
        run();
        return performance.now() - start;
      }),
    );
  assert.equal(validators.collectSelected(full, document).length, 4000);
  const all = best(() => validators.collect(full, document));
  const selected = best(() => validators.collectSelected(full, document));
  assert.ok(selected <= 5 * all, `collectSelected took ${selected} ms, and collect took ${all} ms`);
});

// The `format` keyword is an annotation, and the grammars decide (PRS-016 to PRS-019, design D1 and D5).

test("PRS-016: each format value of the schema has a grammar in datatypes.ts", async () => {
  const { datatypeGrammars, datatypeGrammarMessages } = await import("../src/datatypes.ts");
  const formats = new Set<string>();
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (node === null || typeof node !== "object") return;
    const object = node as Record<string, unknown>;
    if (typeof object.format === "string") formats.add(object.format);
    Object.values(object).forEach(walk);
  };
  walk(schema);
  assert.ok(formats.size > 0);
  for (const format of formats) {
    assert.equal(typeof datatypeGrammars[format], "function", `no grammar for the format ${format}`);
    assert.equal(typeof datatypeGrammarMessages[format], "string", `no message for the format ${format}`);
  }
});

const party = (extra: object) => ({ uuid: "7a3b1c52-0e4d-4f6a-8b9c-2d1e0f3a4b5c", type: "person", ...extra });
const catalogWithParty = (extra: object) => catalogWith({ metadata: { ...metadata, parties: [party(extra)] } });

test("PRS-016: the format keyword has no effect, so the pattern and the grammar decide an email address", async () => {
  const { parse } = (await import("../src/parse.ts")) as Parse;
  // The format check of Ajv rejects both addresses. The schema pattern accepts them, and they hold no control character.
  for (const address of ["a@b", "用户@例子.广告"]) {
    assert.doesNotThrow(() => parse(JSON.stringify(catalogWithParty({ "email-addresses": [address] }))), address);
  }
});

test("PRS-018: an email address with a control character fails with the message of the grammar", async () => {
  const failures = await parseFailures(catalogWithParty({ "email-addresses": ["a\u0007@b"] }));
  const entry = failures.find((f) => f.location === "$['catalog']['metadata']['parties'][0]['email-addresses'][0]");
  assert.ok(entry);
  // The party is a union site with no distinguishing property, so the entry holds the message once for each branch.
  assert.ok(entry.messages.length > 0);
  for (const message of entry.messages) assert.equal(message, "must not hold an ASCII control character");
});

test("PRS-017: a bad URI reference gives one failure that names the grammar", async () => {
  const failures = await parseFailures(catalogWith({ metadata: { ...metadata, links: [{ href: "a b" }] } }));
  assert.deepEqual(failures, [
    {
      location: "$['catalog']['metadata']['links'][0]['href']",
      messages: ["must match the grammar of the RFC 3986 production URI-reference"],
    },
  ]);
});

test("PRS-019: a value must meet the pattern of the schema as well as the grammar of RFC 3339", async () => {
  const { parse } = (await import("../src/parse.ts")) as Parse;
  const withDate = (value: string) => catalogWith({ metadata: { ...metadata, "last-modified": value } });
  assert.doesNotThrow(() => parse(JSON.stringify(withDate("2024-01-02T03:04:05+01:00"))));
  // The grammar accepts a lower case t, and the pattern does not.
  const failures = await parseFailures(withDate("2024-01-02t03:04:05Z"));
  assert.deepEqual(
    failures.map((f) => f.location),
    ["$['catalog']['metadata']['last-modified']"],
  );
});

test("appendErrors rewrites each join of Ajv, and throws for a join of another form", () => {
  const join = "vErrors = vErrors === null ? validate3.errors : vErrors.concat(validate3.errors);";
  const out = validators.appendErrors(`a();${join}b();${join}`);
  assert.ok(!out.includes("concat"), out);
  assert.equal(out.match(/vErrors\.push\(joined\)/g)?.length, 2);
  assert.throws(() => validators.appendErrors("vErrors = vErrors.concat(validate3.errors);"), /another|does not change/);
});

test("a failed validation does not copy its earlier errors for each new fault", () => {
  const faults = 2000;
  const metadata = { title: "t", "last-modified": "2026-01-02T00:00:00Z", version: "1", "oscal-version": "1.2.3" };
  const { full } = validators.documentValidators("catalog");
  // Ajv joins the errors of a referenced schema, as for a `prop`, and of a keyword, as for the grammar of an `href`.
  const shapes = {
    "referenced schema": { props: Array.from({ length: faults }, () => ({ name: "x" })) },
    keyword: { links: Array.from({ length: faults }, () => ({ href: "a b" })) },
  };
  for (const [shape, members] of Object.entries(shapes)) {
    const value = { catalog: { uuid: "00000000-0000-4000-8000-000000000000", metadata: { ...metadata, ...members } } };
    const concat = Array.prototype.concat;
    let copied = 0;
    Array.prototype.concat = function (this: unknown[], ...args: unknown[]) {
      copied += this.length;
      return concat.apply(this, args as never);
    };
    try {
      assert.equal(full(value), false);
    } finally {
      Array.prototype.concat = concat;
    }
    assert.ok((full.errors?.length ?? 0) >= faults, `${shape}: ${full.errors?.length} errors`);
    full.errors = null;
    // A copy of the earlier errors at each fault would copy about `faults * faults / 2` elements.
    assert.ok(copied < faults * 10, `${shape}: concat copied ${copied} elements`);
  }
});
