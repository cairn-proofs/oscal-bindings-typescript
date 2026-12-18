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
import { before, test } from "node:test";
import { artifactPaths, ensureSpecArtifact } from "../scripts/spec-artifact.ts";
import {
  backMatterLinkPaths,
  compile,
  constraintFailures,
  elementConstraintFailures,
  evaluateElement,
  loadManifest,
  Manifest,
} from "../src/constraints.ts";
import { ParseError } from "../src/errors.ts";
import { elementTypes } from "../src/generated/element-types.ts";
import { normalizedPath } from "../src/location.ts";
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
  parseYaml,
  parseYamlFile,
} from "../src/parse.ts";

interface ManifestEntry {
  id: string | null;
  context: { document: string[]; elements?: Record<string, string[]> };
  target: string[];
  "key-fields"?: { target: string[] }[];
  test?: string;
}

let entries: ManifestEntry[];
let documents: string;

before(async () => {
  const paths = artifactPaths(await ensureSpecArtifact());
  entries = (JSON.parse(fs.readFileSync(paths.constraints, "utf8")) as { entries: ManifestEntry[] }).entries;
  documents = paths.documents;
});

test("each document, target, key and test query of the manifest compiles", () => {
  const descKeys = new Set<string>();
  let count = 0;
  for (const entry of entries) {
    const queries = [
      ...entry.context.document,
      ...entry.target,
      ...(entry["key-fields"] ?? []).flatMap((field) => field.target),
      ...(entry.test === undefined ? [] : [entry.test]),
    ];
    for (const query of queries) {
      compile(query, descKeys);
      count += 1;
    }
  }
  assert.ok(count >= entries.length);
  assert.doesNotThrow(() => loadManifest());
});

test("the compiler throws, with the query in the message, for a slice, for `..[*]` and for a function other than match", () => {
  for (const query of ["$[0:2]", "$..[*]", "$[?length(@['a']) == 1]"]) {
    assert.throws(
      () => compile(query, new Set()),
      (error: Error) => error.message.includes(query),
      query,
    );
  }
});

test("a valid document of the corpus has no constraint failure", () => {
  const dir = path.join(documents, "valid");
  const files = fs.readdirSync(dir).filter((name) => name.endsWith(".json"));
  assert.ok(files.length > 0);
  for (const file of files) {
    const value = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")) as unknown;
    assert.deepEqual(constraintFailures(value), [], file);
  }
});

const CASE = "oscal-catalog-metadata-prop-name";
const inputOf = (name: string) =>
  fs.readFileSync(path.join(documents, "invalid", "constraints", `${name}.json`), "utf8");

function parseError(run: () => unknown): ParseError {
  try {
    run();
  } catch (error) {
    assert.ok(error instanceof ParseError, String(error));
    return error;
  }
  return assert.fail("the call did not throw");
}

interface SspWithComponents {
  "system-security-plan": {
    "system-implementation": {
      components: Array<{ uuid: string; type: string; [key: string]: unknown }>;
    };
  };
}

/** The invalid fixture has a fragment link to a missing component. Add that component to make the link valid. */
function checkComponentLink(name: string, targetType?: string, expectedId = name): void {
  const document = JSON.parse(inputOf(name)) as SspWithComponents;
  const components = document["system-security-plan"]["system-implementation"].components;
  const target = { ...components[0], uuid: "00000000-0000-4000-8000-0000000000ff" };
  if (targetType !== undefined) target.type = targetType;
  components.push(target);
  const input = JSON.stringify(document);
  assert.deepEqual(constraintFailures(document), []);
  assert.equal(isValid(input), true);
  assert.doesNotThrow(() => parse(input));

  const invalid = inputOf(name);
  assert.equal(isValid(invalid), false);
  const error = parseError(() => parse(invalid));
  assert.deepEqual(error.failures.map((failure) => failure.constraint), [expectedId]);
}

test("CNS-017 component depends-on links resolve an existing component and reject a missing target", () => {
  const name = "oscal-system-implementation-component-depends-on-link-index";
  checkComponentLink(name);
});

test("CNS-017 component uses-service links resolve an existing service component and reject a missing target", () => {
  const name = "oscal-index-system-implementation-component-uuid-service-system-implementation-index-has-key";
  checkComponentLink(name, "service", "oscal-index-system-implementation-component-uuid-service");
});

test("CNS-017 component validation links resolve an existing validation component and reject a missing target", () => {
  const name = "oscal-system-implementation-validation-index";
  checkComponentLink(name, "validation");
});

test("PRS-015 parse, parseYaml and a typed parser give a ParseError whose entries name the constraints", () => {
  const input = inputOf(CASE);
  for (const run of [() => parse(input), () => parseYaml(input), () => parseCatalog(input)]) {
    const error = parseError(run);
    assert.equal(error.category, "parse-error");
    assert.equal(error.limit, undefined);
    assert.deepEqual(error.failures.map((f) => f.constraint).sort(), [
      "oscal-catalog-metadata-prop-name",
      "oscal-metadata-prop-name-values",
      "oscal-metadata-prop-name-values",
    ]);
    for (const failure of error.failures) {
      assert.ok(failure.location.startsWith("$['catalog']['metadata']"), failure.location);
      assert.ok(failure.messages.length === 1 && failure.messages[0].includes(failure.constraint!));
    }
  }
});

test("PRS-015 two failures of one location give two entries", () => {
  const error = parseError(() => parse(inputOf(CASE)));
  const locations = error.failures.map((f) => f.location);
  assert.ok(new Set(locations).size < locations.length, locations.join(", "));
});

test("PRS-015.02 a document that fails the schema gives no entry with a constraint", () => {
  const document = JSON.parse(inputOf(CASE)) as { catalog: { metadata: Record<string, unknown> } };
  document.catalog.metadata.colour = "blue";
  const error = parseError(() => parse(JSON.stringify(document)));
  assert.ok(error.failures.length > 0);
  assert.ok(error.failures.every((f) => f.constraint === undefined));
});

test("PRS-015.03 isValid is false for the input of a constraint case and true for a valid document", () => {
  assert.equal(isValid(inputOf(CASE)), false);
  const valid = path.join(documents, "valid");
  const file = fs.readdirSync(valid).find((name) => name.endsWith(".json"))!;
  assert.equal(isValid(fs.readFileSync(path.join(valid, file), "utf8")), true);
});

test("PRS-015 the typed parsers, parseFile, parseYaml and parseYamlFile give the failures of parse for each constraint document", () => {
  const typed: Record<string, (input: string) => unknown> = {
    catalog: parseCatalog,
    "mapping-collection": parseMappingCollection,
    profile: parseProfile,
    "component-definition": parseComponentDefinition,
    "system-security-plan": parseSystemSecurityPlan,
    "assessment-plan": parseAssessmentPlan,
    "assessment-results": parseAssessmentResults,
    "plan-of-action-and-milestones": parsePlanOfActionAndMilestones,
  };
  const dir = path.join(documents, "invalid", "constraints");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "constraints-test-"));
  const files = fs.readdirSync(dir).filter((name) => name.endsWith(".json"));
  assert.ok(files.length > 0);
  for (const name of files) {
    const input = fs.readFileSync(path.join(dir, name), "utf8");
    const expected = parseError(() => parse(input)).failures;
    assert.ok(expected.length > 0 && expected.every((f) => f.constraint !== undefined), name);
    const rootKey = Object.keys(JSON.parse(input) as object)[0];
    const copy = path.join(tmp, name);
    fs.writeFileSync(copy, input);
    const runs = [
      () => typed[rootKey](input),
      () => parseFile(copy),
      () => parseYaml(input),
      () => parseYamlFile(copy),
    ];
    for (const run of runs) assert.deepEqual(parseError(run).failures, expected, name);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("a schema failure has no constraint, also for the typed parsers", () => {
  const error = parseError(() => parseCatalog('{"catalog": {}}'));
  assert.ok(error.failures.length > 0);
  assert.ok(error.failures.every((f) => f.constraint === undefined));
});

test("each key of context.elements is an element type of the registry, and the manifest of each type compiles", () => {
  const registry = new Set(elementTypes.map((row) => row.elementType));
  const used = new Set(entries.flatMap((entry) => Object.keys(entry.context.elements ?? {})));
  for (const name of used) assert.ok(registry.has(name), `${name} is not an element type of the registry`);
  for (const name of registry) assert.doesNotThrow(() => elementConstraintFailures(name, {}), name);
});

test("CNS-023 evaluateElement gives each item of a single-or-many list its own array", () => {
  const entry = {
    id: "test-x-matches-ok",
    kind: "matches",
    context: { document: ["$[0]['x']"] },
    target: ["$[0]"],
    pattern: "ok",
  };
  const manifest = new Manifest([entry]);
  const list = [{ x: "ok" }, { x: "bad" }];
  assert.deepEqual(evaluateElement(manifest, true, list), [{ id: "test-x-matches-ok", path: [0, 1, "x"] }]);
  assert.deepEqual(evaluateElement(manifest, false, list), []);
  assert.deepEqual(evaluateElement(manifest, true, { x: "bad" }), [{ id: "test-x-matches-ok", path: [0, "x"] }]);
});

test("CNS-026 is-unique reports the later location when the query selects the later node first", () => {
  const entry = {
    id: "test-is-unique-order",
    kind: "is-unique",
    context: { document: ["$[0]"] },
    target: ["$[0]['b','a']"],
    "key-fields": [{ target: ["$[0]['id']"] }],
  };
  const manifest = new Manifest([entry]);
  const failures = evaluateElement(manifest, false, { a: { id: "same" }, b: { id: "same" } });
  assert.deepEqual(failures, [{ id: "test-is-unique-order", path: [0, "b"], key: "=same" }]);
});

test("CNS-026 an index compares indexes as numbers", () => {
  const entry = {
    id: "test-index-order",
    kind: "index",
    context: { document: ["$[0]"] },
    target: ["$[0][*]"],
    "key-fields": [{ target: ["$[0]['id']"] }],
    "index-name": "test-index-order",
  };
  const value = Array.from({ length: 11 }, (_, i) => ({ id: i === 2 || i === 10 ? "same" : `id-${i}` }));
  const manifest = new Manifest([entry]);
  const failures = evaluateElement(manifest, false, value);
  assert.deepEqual(failures, [{ id: "test-index-order", path: [0, 10], key: "=same" }]);
});

test("CNS-014.04 an index puts a node inside an earlier node before a later node", () => {
  const entry = {
    id: "test-index-nested-order",
    kind: "index",
    context: { document: ["$[0]"] },
    target: ["$[0]['controls'][1]", "$[0]['controls'][0]['controls'][0]"],
    "key-fields": [{ target: ["$[0]['id']"] }],
    "index-name": "test-index-nested-order",
  };
  const value = { controls: [{ controls: [{ id: "same" }] }, { id: "same" }] };
  const manifest = new Manifest([entry]);
  const failures = evaluateElement(manifest, false, value);
  assert.deepEqual(failures, [{ id: "test-index-nested-order", path: [0, "controls", 1], key: "=same" }]);
});

test("REF-011 backMatterLinkPaths holds the links that the manifest ties to a back-matter resource", () => {
  const withResource = JSON.parse(
    fs.readFileSync(path.join(documents, "resolution", "catalog-with-resource.json"), "utf8"),
  ) as unknown;
  const paths = backMatterLinkPaths(withResource);
  assert.ok(paths.has("$['catalog']['controls'][0]['links'][0]"));
  assert.equal(paths.has("$['catalog']['controls'][0]['links'][1]"), false, "a link to another document is not selected");

  const ssp = JSON.parse(
    fs.readFileSync(path.join(documents, "valid", "system-security-plan.json"), "utf8"),
  ) as unknown;
  assert.equal(
    backMatterLinkPaths(ssp).has("$['system-security-plan']['system-implementation']['components'][3]['links'][0]"),
    false,
    "the link of resolve-link/ssp-link-to-component is not tied to a back-matter resource",
  );
});

function readResolution<T>(name: string): T {
  return JSON.parse(fs.readFileSync(path.join(documents, "resolution", name), "utf8")) as T;
}

type ResolutionSsp = {
  "system-security-plan": {
    "control-implementation": {
      "implemented-requirements": Array<{
        "by-components"?: Array<{ uuid: string }>;
        statements?: Array<{
          "statement-id": string;
          uuid: string;
          "by-components": Array<{ uuid: string }>;
        }>;
      }>;
    };
  };
};

test("CNS-027 remoteManifest builds the remote index and its index-has-key entry", () => {
  const { manifest, hasKeyIds } = loadManifest().remoteManifest();
  assert.deepEqual(
    manifest.entries.map((entry) => entry.e.id),
    ["oscal-ssp-by-component-uuid-index", "oscal-by-component-uuid-index"],
  );
  assert.deepEqual([...hasKeyIds], ["oscal-by-component-uuid-index"]);
});

test("CNS-027.01 documentLinks selects the leveraged-authorization link and no other node", () => {
  const document = readResolution<unknown>("ssp-remote-satisfied.json");
  const links = loadManifest().documentLinks(document);
  assert.equal(links.length, 1);
  assert.deepEqual(
    links[0].links.map((link) => normalizedPath(link)),
    ["$['system-security-plan']['system-implementation']['leveraged-authorizations'][0]['links'][0]"],
  );
});

test("CNS-027.02 remoteKeys gives the keys of a by-component in an implemented requirement and in a statement", () => {
  const document = readResolution<ResolutionSsp>("ssp-leveraged-remote-key.json");
  const requirement = document["system-security-plan"]["control-implementation"]["implemented-requirements"][0];
  requirement.statements = [
    {
      "statement-id": "statement",
      uuid: "00000000-0000-4000-8000-0000000000a2",
      "by-components": [{ uuid: "00000000-0000-4000-8000-0000000000a2" }],
    },
  ];
  const manifest = loadManifest();
  const entry = manifest.entries.findIndex((candidate) => candidate.e.id === "oscal-ssp-by-component-uuid-index");
  assert.ok(entry >= 0);
  assert.deepEqual(manifest.remoteKeys(entry, document["system-security-plan"]).sort(), [
    "=00000000-0000-4000-8000-0000000000a1",
    "=00000000-0000-4000-8000-0000000000a2",
  ]);
});

test("CNS-015.02 a partial index gives no failure, and CNS-015.03 reads the remote key map", () => {
  const document = readResolution<unknown>("ssp-remote-unsatisfied.json");
  const manifest = loadManifest();
  const linkPath =
    "$['system-security-plan']['control-implementation']['implemented-requirements'][0]['by-components'][0]['links'][0]";
  assert.deepEqual(manifest.evaluate(document), []);
  assert.deepEqual(
    manifest.evaluate(document, new Map([["by-component-uuid", new Set(["=00000000-0000-4000-8000-0000000000a9"])]])),
    [],
  );
  assert.deepEqual(
    manifest
      .evaluate(document, new Map([["by-component-uuid", new Set<string>()]]))
      .map((failure) => ({ id: failure.id, location: normalizedPath(failure.path) })),
    [{ id: "oscal-by-component-uuid-index", location: linkPath }],
  );
});

test("remoteManifest rejects an index entry whose id is an index-has-key id", () => {
  const entry = {
    id: "duplicate-id",
    context: { document: ["$[0]"] },
    target: ["$[0]['items'][*]"],
    "index-name": "duplicate-index",
    "key-fields": [{ target: ["$[0]['uuid']"] }],
  };
  const manifest = new Manifest([
    { ...entry, kind: "index", remote: { link: ["$[0]['link']"], target: ["$[0]['item']"] } },
    { ...entry, kind: "index-has-key", partial: true },
  ]);
  assert.throws(() => manifest.remoteManifest(), /duplicate-id/);
});
