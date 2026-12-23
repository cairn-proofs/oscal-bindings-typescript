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
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { artifactPaths, ensureSpecArtifact } from "../scripts/spec-artifact.ts";
import type { Adapter, FacadeView } from "./support/adapter.ts";
import {
  checkListedIds,
  isPendingCase,
  loadCorpus,
  runCase,
  runWithExpectation,
  unofferedReason,
  type Case,
  type ConstraintFailure,
} from "./support/runner.ts";

const corpus = loadCorpus(artifactPaths(await ensureSpecArtifact()).corpus);

class FakeError extends Error {
  constructor(
    readonly category: string,
    readonly count: number,
    message: string,
    readonly constraints: ConstraintFailure[] = [],
    readonly locations: string[] = [],
  ) {
    super(message);
  }
}

/** The category tree of ERR-009: the only parent is parse-error, the parent of document-type-mismatch. */
const inTree = (own: string, category: string) =>
  category === own || (own === "document-type-mismatch" && category === "parse-error");

/** An adapter that answers from the corpus data of one case, so the case passes. */
function conforming(c: Case): Adapter {
  /** The one document that each parse of a passing case returns. The serializer gives the expected JSON for it only. */
  const marker = { marker: true };
  const fail = (): never => {
    throw new FakeError(c["expected-category"] as string, c["expected-min-failures"] ?? 1, `fails at ${path.join(corpus.dir, c.input)}`, c["expected-constraints"], c["expected-locations"]);
  };
  const expectedJson = () => fs.readFileSync(path.join(corpus.dir, c.expected as string), "utf8");
  const throwing = c["expected-category"] !== undefined;
  /** The facade view of the wrapper at `expected`. */
  const view = (): FacadeView => {
    const wrapper = JSON.parse(expectedJson()) as Record<string, { metadata: Record<string, string>; uuid: string }>;
    const body = wrapper[c["document-type"] as string];
    return { wrapper, body, metadata: body.metadata, oscalVersion: body.metadata["oscal-version"], uuid: body.uuid };
  };
  /** A builder that checks its arguments, and then answers from the corpus data of the case. */
  const build = (args: unknown): unknown => {
    assert.deepEqual(args, c.arguments);
    if (throwing) throw new FakeError(c["expected-category"] as string, 1, "the builder fails", c["expected-constraints"]);
    if (c["expected-uuid"] !== undefined) return { uuid: c["expected-uuid"] };
    const element = structuredClone(c["expected-element"]) as Record<string, unknown>;
    const generated = c.operation === "build-resource" && c.arguments?.key === undefined && c.arguments?.identifier === undefined;
    return generated ? { ...element, uuid: randomUUID() } : element;
  };
  return {
    parse: () => (c.operation === "parse" ? fail() : marker),
    parseTyped: () => (c.operation === "parse-typed" ? fail() : {}),
    parseFile: () => (c.operation === "parse-file" ? fail() : marker),
    parseYamlFile: () => (c.operation === "yaml-parse-file" ? fail() : marker),
    serialize: (document) =>
      document === marker ? expectedJson() : c.operation === "resolve-profile" ? JSON.stringify(document) : "{}",
    isValid: () => c.operation !== "parse",
    validateElement: () =>
      throwing
        ? fail()
        : {
            valid: c["expected-valid"] as boolean,
            constraintFailures: [...(c["expected-constraints"] ?? [])],
            locations: [...(c["expected-locations"] ?? [])],
          },
    elementTypes: () => JSON.parse(expectedJson()) as string[],
    assessmentPeriod: () => (throwing ? fail() : (c["expected-period"] as { start: string | null; end: string | null })),
    parseYaml: () => (c.operation === "yaml-parse" ? fail() : marker),
    serializeYaml: () => "",
    facade: view,
    facadeFromBytes: view,
    facadeFromPath: (): FacadeView => (throwing ? fail() : view()),
    buildHash: build,
    buildRlink: build,
    buildResource: build,
    resolveImport: async (_document, _reference, _baseUri, resolver) => {
      for (const uri of c["expected-requests"] ?? []) await resolver(uri);
      if (throwing) fail();
      return { document: marker, baseUri: c["expected-base-uri"] ?? undefined };
    },
    resolveLink: () => {
      if (throwing) fail();
      return c["expected-element"];
    },
    resolveDocumentLink: async (_document, _reference, _baseUri, resolver) => {
      for (const uri of c["expected-requests"] ?? []) await resolver(uri);
      if (throwing) fail();
      return { document: marker, baseUri: c["expected-base-uri"] ?? undefined };
    },
    checkRemoteConstraints: async (_document, _baseUri, resolver, _strict) => {
      for (const uri of c["expected-requests"] ?? []) {
        // A non-strict operation keeps an unresolved link partial, so the fake does not let a resolver error escape.
        try {
          await resolver(uri);
        } catch {
          // The expected result comes from the case data below.
        }
      }
      if (throwing) fail();
      return [...(c["expected-constraints"] ?? [])];
    },
    resolveProfile: async (_document, _baseUri, resolver, _timestamp) => {
      const call = resolver as (uri: string) => unknown;
      for (const uri of c["expected-requests"] ?? []) await call(uri);
      if (throwing) fail();
      return { catalog: JSON.parse(expectedJson()) };
    },
    resolverError: (category, uri) => new FakeError(category, 1, `the resolver reports ${category} for ${uri}`),
    category: (error) => (error as FakeError).category,
    inCategory: (error, category) => inTree((error as FakeError).category, category),
    failureCount: (error) => (error as FakeError).count,
    constraintFailures: (error) => [...(error as FakeError).constraints],
    failureLocations: (error) => [...(error as FakeError).locations],
    limitOf: () => undefined,
    versionProperty: () => c["expected-version-property"] ?? undefined,
  };
}

const byId = (id: string) => corpus.cases.find((c) => c.id === id) as Case;

const firstOf = (operation: string, where: (c: Case) => boolean = () => true) =>
  corpus.cases.find((c) => c.operation === operation && where(c)) as Case;

test("each case passes with the conforming fake adapter", async () => {
  for (const c of corpus.cases) {
    if (!isPendingCase(c) && unofferedReason(c) === undefined) await runCase(conforming(c), corpus.dir, c);
  }
});

test("a pending case is one that runCase does not know yet", async () => {
  for (const c of corpus.cases.filter(isPendingCase)) {
    await assert.rejects(() => runCase(conforming(c), corpus.dir, c), /unknown operation|pending: /, c.id);
  }
});

/** Each entry changes one answer of the conforming adapter. The case must then fail. */
const changes: Array<[string, Case, (a: Adapter, c: Case) => Partial<Adapter>]> = [
  ["round-trip: serialize gives other bytes", firstOf("round-trip"), () => ({ serialize: () => "{}" })],
  ["round-trip: isValid gives false", firstOf("round-trip"), () => ({ isValid: () => false })],
  [
    "round-trip: parse fails",
    firstOf("round-trip"),
    () => ({
      parse: () => {
        throw new Error("x");
      },
    }),
  ],
  [
    "round-trip: parseTyped fails",
    firstOf("round-trip"),
    () => ({
      parseTyped: () => {
        throw new Error("x");
      },
    }),
  ],
  ["parse: no error", firstOf("parse"), () => ({ parse: () => ({}) })],
  ["parse: wrong category", firstOf("parse"), () => ({ category: () => "other" })],
  ["parse: isValid gives true", firstOf("parse"), () => ({ isValid: () => true })],
  [
    "parse: no version property",
    firstOf("parse", (c) => Boolean(c["expected-version-property"])),
    () => ({ versionProperty: () => undefined }),
  ],
  [
    "parse: too few failure entries",
    firstOf("parse", (c) => c["expected-min-failures"] !== undefined && c["expected-min-failures"] > 1),
    () => ({ failureCount: () => 1 }),
  ],
  [
    "parse: too many failure entries",
    firstOf("parse", (c) => c["expected-max-failures"] !== undefined),
    (_a, c) => ({ failureCount: () => (c["expected-max-failures"] as number) + 1 }),
  ],
  ["parse-typed: no error", firstOf("parse-typed"), () => ({ parseTyped: () => ({}) })],
  ["parse-typed: wrong category", firstOf("parse-typed"), () => ({ category: () => "other" })],
  [
    "parse-file: message lacks the path",
    firstOf("parse-file"),
    () => ({
      parseFile: () => {
        throw new FakeError("not-found", 1, "no such file");
      },
    }),
  ],
  ["parse-file: wrong category", firstOf("parse-file"), () => ({ category: () => "other" })],
  ["assessment-period: no error", firstOf("assessment-period"), () => ({ assessmentPeriod: () => ({ start: undefined, end: undefined }) })],
  ["assessment-period: wrong category", firstOf("assessment-period"), () => ({ category: () => "other" })],
  [
    "assessment-period: wrong start",
    byId("assessment-period/mixed-offsets"),
    () => ({ assessmentPeriod: () => ({ start: "2026-03-01T23:00:00-05:00", end: "2026-03-01T23:00:00-05:00" }) }),
  ],
  [
    "assessment-period: wrong end",
    byId("assessment-period/mixed-offsets"),
    () => ({ assessmentPeriod: () => ({ start: "2026-03-02T01:00:00Z", end: "2026-03-02T01:00:00Z" }) }),
  ],
  [
    "assessment-period: no start",
    byId("assessment-period/mixed-offsets"),
    () => ({ assessmentPeriod: () => ({ start: undefined, end: "2026-03-01T23:00:00-05:00" }) }),
  ],
  [
    "validate-element: wrong validity",
    firstOf("validate-element", (c) => c["expected-valid"] !== undefined),
    (_a, c) => ({ validateElement: () => ({ valid: !c["expected-valid"], constraintFailures: [], locations: [] }) }),
  ],
  [
    "validate-element: one constraint id less",
    byId("element/hash-wrong-length"),
    () => ({ validateElement: () => ({ valid: false, constraintFailures: [], locations: [] }) }),
  ],
  [
    "validate-element: one constraint id more",
    byId("element/hash-wrong-length"),
    (_a, c) => ({
      validateElement: () => ({
        valid: false,
        constraintFailures: [...(c["expected-constraints"] ?? []), { id: "extra-constraint", location: "$[0]" }],
        locations: [],
      }),
    }),
  ],
  [
    "validate-element: another constraint id",
    byId("element/hash-wrong-length"),
    () => ({
      validateElement: () => ({ valid: false, constraintFailures: [{ id: "other-constraint", location: "$[0]" }], locations: [] }),
    }),
  ],
  [
    "validate-element: no error",
    firstOf("validate-element", (c) => c["expected-category"] !== undefined),
    () => ({ validateElement: () => ({ valid: true, constraintFailures: [], locations: [] }) }),
  ],
  [
    "validate-element: wrong category",
    firstOf("validate-element", (c) => c["expected-category"] !== undefined),
    () => ({ category: () => "other" }),
  ],
  [
    "element-types: one name less",
    firstOf("element-types"),
    (a) => ({ elementTypes: () => a.elementTypes().slice(1) }),
  ],
  [
    "element-types: one name more",
    firstOf("element-types"),
    (a) => ({ elementTypes: () => [...a.elementTypes(), "extra-name"] }),
  ],
  [
    "element-types: two names change position",
    firstOf("element-types"),
    (a) => {
      const names = [...a.elementTypes()];
      [names[0], names[1]] = [names[1], names[0]];
      return { elementTypes: () => names };
    },
  ],
  ["yaml-round-trip: first output differs", firstOf("yaml-round-trip"), () => ({ serialize: () => "{}" })],
  [
    "yaml-round-trip: output parsed again differs",
    firstOf("yaml-round-trip"),
    (a) => {
      let calls = 0;
      return { serialize: (d) => (++calls === 1 ? a.serialize(d) : "{}") };
    },
  ],
  [
    "build-resource: another uuid",
    firstOf("build-resource", (c) => c["expected-uuid"] !== undefined),
    () => ({ buildResource: () => ({ uuid: "00000000-0000-5000-8000-000000000000" }) }),
  ],
  [
    "build-resource: no error",
    firstOf("build-resource", (c) => c["expected-category"] !== undefined),
    () => ({ buildResource: () => ({}) }),
  ],
  [
    "build-resource: wrong category",
    firstOf("build-resource", (c) => c["expected-category"] !== undefined),
    () => ({ category: () => "other" }),
  ],
  ...(
    [
      ["wrapper", { wrapper: {} }],
      ["body", { body: {} }],
      ["metadata", { metadata: {} }],
      ["oscalVersion", { oscalVersion: "0.0.0" }],
      ["uuid", { uuid: "not-the-uuid" }],
    ] as Array<[string, Partial<FacadeView>]>
  ).map(
    ([field, other]): [string, Case, (a: Adapter, c: Case) => Partial<Adapter>] => [
      `facade: another ${field}`,
      byId("facade/catalog"),
      (a) => ({ facade: (d) => ({ ...a.facade(d), ...other }) }),
    ],
  ),
  [
    "facade: the construction from a parsed document throws",
    byId("facade/catalog"),
    () => ({
      facade: () => {
        throw new Error("x");
      },
    }),
  ],
  [
    "facade: the construction from bytes throws",
    byId("facade/profile"),
    () => ({
      facadeFromBytes: () => {
        throw new Error("x");
      },
    }),
  ],
  [
    "facade: the construction from a path throws",
    byId("facade/component-definition"),
    () => ({
      facadeFromPath: () => {
        throw new Error("x");
      },
    }),
  ],
  [
    "facade: message lacks the path",
    byId("facade/missing-file"),
    () => ({
      facadeFromPath: () => {
        throw new FakeError("not-found", 1, "no such file");
      },
    }),
  ],
  [
    "build-hash: another algorithm",
    byId("build-hash/off-list-algorithm"),
    (a) => ({ buildHash: (args) => ({ ...(a.buildHash(args) as object), algorithm: "SHA-256" }) }),
  ],
  ["build-hash: no error", byId("build-hash/invalid-algorithm"), () => ({ buildHash: () => ({}) })],
  [
    "build-rlink: a media-type in the result",
    byId("build-rlink/reference-only"),
    (a) => ({ buildRlink: (args) => ({ ...(a.buildRlink(args) as object), "media-type": "text/plain" }) }),
  ],
  [
    "build-resource: generated uuid is not a UUID",
    byId("build-resource/generated-identifier"),
    (a) => ({ buildResource: (args) => ({ ...(a.buildResource(args) as object), uuid: "not-a-uuid" }) }),
  ],
  [
    "build-resource: another title",
    byId("build-resource/generated-identifier"),
    (a) => ({ buildResource: (args) => ({ ...(a.buildResource(args) as object), title: "Other Title" }) }),
  ],
  [
    "build-resource: another uuid in the result",
    byId("build-resource/omitted-inputs"),
    (a) => ({
      buildResource: (args) => ({ ...(a.buildResource(args) as object), uuid: "00000000-0000-5000-8000-000000000000" }),
    }),
  ],
  [
    "build-resource: no document-ids given to the builder",
    byId("build-resource/invalid-document-id"),
    () => ({
      buildResource: (args) => {
        if (args["document-ids"] !== undefined) return {};
        throw new FakeError("builder-error", 1, "the builder fails");
      },
    }),
  ],
  [
    "yaml-parse-file: no error",
    firstOf("yaml-parse-file"),
    (a) => ({ parseYamlFile: () => a.parseYaml("") }),
  ],
  ["yaml-parse-file: wrong category", firstOf("yaml-parse-file"), () => ({ category: () => "other" })],
  [
    "yaml-parse-file: message lacks the path",
    firstOf("yaml-parse-file"),
    () => ({
      parseYamlFile: () => {
        throw new FakeError("not-found", 1, "no such file");
      },
    }),
  ],
  [
    "assessment-period: a datetime for an empty bound",
    byId("assessment-period/at-frequency-only"),
    () => ({ assessmentPeriod: () => ({ start: "2026-03-01T00:00:00Z", end: null }) }),
  ],
  [
    "round-trip: parseFile returns another document",
    byId("round-trip/catalog-path"),
    () => ({ parseFile: () => ({}) }),
  ],
  [
    "yaml-round-trip: parseYamlFile returns another document",
    byId("yaml-round-trip/profile-path"),
    () => ({ parseYamlFile: () => ({}) }),
  ],
  [
    "yaml-round-trip: serializeYaml writes an empty value for an absent key",
    byId("yaml-round-trip/minimal-catalog"),
    () => ({ serializeYaml: () => "catalog:\n  metadata:\n    remarks: ''\n" }),
  ],
  [
    "category tree: parse-error is also in document-type-mismatch",
    byId("parse/not-json"),
    (a) => ({ inCategory: (e, category) => category === "document-type-mismatch" || a.inCategory(e, category) }),
  ],
  [
    "category tree: parse-error is not in parse-error",
    byId("parse/not-json"),
    (a) => ({ inCategory: (e, category) => category !== "parse-error" && a.inCategory(e, category) }),
  ],
  [
    "category tree: document-type-mismatch is not in parse-error",
    byId("parse-typed/wrong-document-type"),
    (a) => ({ inCategory: (e, category) => category !== "parse-error" && a.inCategory(e, category) }),
  ],
  [
    "parse: one constraint id less",
    byId("parse/constraint/oscal-catalog-metadata-prop-name"),
    (a) => ({ constraintFailures: (e) => a.constraintFailures(e).slice(1) }),
  ],
  [
    "parse: one constraint id more",
    byId("parse/constraint/oscal-catalog-metadata-prop-name"),
    (a) => ({
      constraintFailures: (e) => [...a.constraintFailures(e), { id: "oscal-catalog-metadata-prop-name", location: "$" }],
    }),
  ],
  [
    "parse: one of two repeats of a constraint id less",
    byId("parse/constraint/oscal-metadata-prop-name-values-metadata"),
    (a) => ({ constraintFailures: (e) => a.constraintFailures(e).slice(1) }),
  ],
  [
    "parse: a constraint failure at another location",
    byId("parse/constraint/oscal-catalog-metadata-prop-name"),
    (a) => ({ constraintFailures: (e) => a.constraintFailures(e).map((f) => ({ ...f, location: "$['other']" })) }),
  ],
  [
    "parse: one repeat of a pair more",
    byId("parse/constraint/oscal-metadata-prop-name-values-metadata"),
    (a) => ({ constraintFailures: (e) => [...a.constraintFailures(e), a.constraintFailures(e)[0]] }),
  ],
  [
    "parse: one repeat of a pair replaced by a pair at another location",
    byId("parse/constraint/oscal-metadata-prop-name-values-metadata"),
    (a) => ({
      constraintFailures: (e) => {
        const [first, ...rest] = a.constraintFailures(e);
        return [...rest, { ...first, location: "$['other']" }];
      },
    }),
  ],
  [
    "parse: one location of a schema failure less",
    byId("parse/two-failures"),
    (a) => ({ failureLocations: (e) => a.failureLocations(e).slice(1) }),
  ],
  [
    "parse: one location of a schema failure more",
    byId("parse/two-failures"),
    (a) => ({ failureLocations: (e) => [...a.failureLocations(e), "$['catalog']"] }),
  ],
  [
    "parse: another location of a schema failure",
    byId("parse/unknown-field-top"),
    () => ({ failureLocations: () => ["$['catalog']['metadata']"] }),
  ],
  [
    "validate-element: a constraint failure at another location",
    byId("element/hash-wrong-length"),
    (a, c) => ({
      validateElement: (type, value) => ({
        ...a.validateElement(type, value),
        constraintFailures: (c["expected-constraints"] ?? []).map((f) => ({ ...f, location: "$[0]" })),
      }),
    }),
  ],
  [
    "validate-element: another location of a schema failure",
    byId("element/property-invalid-name"),
    (a) => ({ validateElement: (type, value) => ({ ...a.validateElement(type, value), locations: ["$[0]"] }) }),
  ],
  [
    "validate-element: no location of a schema failure",
    byId("element/property-invalid-name"),
    (a) => ({ validateElement: (type, value) => ({ ...a.validateElement(type, value), locations: [] }) }),
  ],
  [
    "build-hash: a constraint failure at another location",
    byId("build-hash/wrong-length"),
    (a) => ({ constraintFailures: (e) => a.constraintFailures(e).map((f) => ({ ...f, location: "$[0]" })) }),
  ],
  [
    "build-resource: no constraint failure",
    byId("build-resource/duplicate-rlink-href"),
    () => ({ constraintFailures: () => [] }),
  ],
  ["yaml-parse: no error", firstOf("yaml-parse"), () => ({ parseYaml: () => ({}) })],
  ["yaml-parse: wrong category", firstOf("yaml-parse"), () => ({ category: () => "other" })],
  [
    "resolve-import: one request fewer",
    byId("resolve-import/component-definition-fragment-in-earlier-import"),
    (a, c) => {
      const first = (c["expected-requests"] as string[])[0];
      return {
        resolveImport: (document, reference, baseUri, resolver) =>
          a.resolveImport(document, reference, baseUri, (uri) =>
            uri === first ? { bytes: new Uint8Array(), retrievalUri: uri } : resolver(uri),
          ),
      };
    },
  ],
  [
    "resolve-profile: one request fewer",
    byId("resolve-profile/basic"),
    (a, c) => {
      const first = (c["expected-requests"] as string[])[0];
      return {
        resolveProfile: (document, baseUri, resolver, timestamp) =>
          a.resolveProfile(
            document,
            baseUri,
            (uri: string) =>
              uri === first
                ? { bytes: new Uint8Array(), retrievalUri: uri }
                : (resolver as (uri: string) => unknown)(uri),
            timestamp,
          ),
      };
    },
  ],
  [
    "resolve-profile: another catalog",
    byId("resolve-profile/basic"),
    (a) => ({
      resolveProfile: async (document, baseUri, resolver, timestamp) => {
        const result = (await a.resolveProfile(document, baseUri, resolver, timestamp)) as {
          catalog: { metadata: { title: string } };
        };
        return { catalog: { ...result.catalog, metadata: { ...result.catalog.metadata, title: "another" } } };
      },
    }),
  ],
  [
    "resolve-import: the requests in another order",
    byId("resolve-import/component-definition-fragment-in-earlier-import"),
    (a, c) => {
      const [first, second] = c["expected-requests"] as string[];
      return {
        resolveImport: (document, reference, baseUri, resolver) =>
          a.resolveImport(document, reference, baseUri, (uri) =>
            resolver(uri === first ? second : uri === second ? first : uri),
          ),
      };
    },
  ],
  [
    "resolve-import: another base URI",
    byId("resolve-import/absolute-href"),
    (a) => ({
      resolveImport: async (document, reference, baseUri, resolver) => ({
        ...(await a.resolveImport(document, reference, baseUri, resolver)),
        baseUri: "https://example.org/other",
      }),
    }),
  ],
  [
    "resolve-import: another target",
    byId("resolve-import/absolute-href"),
    (a) => ({
      resolveImport: async (document, reference, baseUri, resolver) => ({
        ...(await a.resolveImport(document, reference, baseUri, resolver)),
        document: {},
      }),
    }),
  ],
  [
    "resolve-link: another resource",
    byId("resolve-link/reference-link-to-resource"),
    () => ({ resolveLink: () => ({ uuid: "00000000-0000-4000-8000-000000000000" }) }),
  ],
  [
    "check-remote-constraints: one request fewer",
    byId("check-remote-constraints/satisfied"),
    (_a, c) => ({
      checkRemoteConstraints: async (_document, _baseUri, resolver) => {
        for (const uri of (c["expected-requests"] ?? []).slice(1)) await resolver(uri);
        return [...(c["expected-constraints"] ?? [])];
      },
    }),
  ],
  [
    "check-remote-constraints: no constraint failure",
    byId("check-remote-constraints/unsatisfied"),
    (_a, c) => ({
      checkRemoteConstraints: async (_document, _baseUri, resolver) => {
        for (const uri of c["expected-requests"] ?? []) await resolver(uri);
        return [];
      },
    }),
  ],
];

for (const [name, c, change] of changes) {
  test(`a changed answer fails the case: ${name}`, async () => {
    const base = conforming(c);
    const changed = { ...base, ...change(base, c) };
    await assert.rejects(() => runCase(changed, corpus.dir, c));
  });
}

test("the same constraint ids in another order pass", async () => {
  const c = byId("parse/constraint/oscal-metadata-prop-name-values-metadata");
  const base = conforming(c);
  await runCase({ ...base, constraintFailures: (e) => base.constraintFailures(e).reverse() }, corpus.dir, c);
  const mixed = byId("parse/constraint/oscal-catalog-metadata-prop-name");
  const mixedBase = conforming(mixed);
  await runCase({ ...mixedBase, constraintFailures: (e) => mixedBase.constraintFailures(e).reverse() }, corpus.dir, mixed);
});

test("the same locations of schema failures in another order pass", async () => {
  const c = byId("parse/two-failures");
  const base = conforming(c);
  await runCase({ ...base, failureLocations: () => ["$['catalog']['metadata']", "$['catalog']['metadata']"] }, corpus.dir, c);
  const other = byId("parse/schema-and-constraint-failure");
  await runCase(conforming(other), corpus.dir, other);
});
test("a parse error that identifies a limit passes with a list of constraint ids that differs", async () => {
  const c = byId("parse/constraint/oscal-catalog-metadata-prop-name");
  const base = conforming(c);
  await runCase({ ...base, limitOf: () => "nesting-depth", constraintFailures: () => [] }, corpus.dir, c);
});

test("the runner normalizes a bound of an assessment period before it compares the bound", async () => {
  const c = byId("assessment-period/mixed-offsets");
  const base = conforming(c);
  const start = "2026-03-02T01:00:00+00:00";
  await runCase({ ...base, assessmentPeriod: () => ({ ...(c["expected-period"] as { start: string; end: string }), start }) }, corpus.dir, c);
});

test("a parse case of the bytes input form gives raw bytes to the parser", async () => {
  const c = firstOf("parse", (x) => x["input-form"] === "bytes");
  let seen: unknown;
  const base = conforming(c);
  await assert.rejects(() =>
    runCase(
      {
        ...base,
        parse: (i) => {
          seen = i;
          return base.parse(i);
        },
      },
      corpus.dir,
      { ...c, "expected-category": "other" },
    ),
  );
  assert.ok(seen instanceof Uint8Array);
});

test("round-trip/catalog-path gives the path of the input to parseFile", async () => {
  const c = byId("round-trip/catalog-path");
  const seen: string[] = [];
  const base = conforming(c);
  await runCase(
    {
      ...base,
      parseFile: (p) => {
        seen.push(p);
        return base.parseFile(p);
      },
    },
    corpus.dir,
    c,
  );
  assert.deepEqual(seen, [path.join(corpus.dir, c.input)]);
});

test("round-trip/catalog-bytes gives bytes to the generic parser and the validity check, and text to the typed parser", async () => {
  const c = byId("round-trip/catalog-bytes");
  const seen: Record<string, unknown> = {};
  const base = conforming(c);
  await runCase(
    {
      ...base,
      parse: (i) => {
        seen.parse = i;
        return base.parse(i);
      },
      isValid: (i) => {
        seen.isValid = i;
        return base.isValid(i);
      },
      parseTyped: (t, i) => {
        seen.parseTyped = i;
        return base.parseTyped(t, i);
      },
    },
    corpus.dir,
    c,
  );
  assert.ok(seen.parse instanceof Uint8Array);
  assert.ok(seen.isValid instanceof Uint8Array);
  assert.equal(typeof seen.parseTyped, "string");
});

test("yaml-round-trip/profile-path gives the input path, and then a file with the serialized YAML", async () => {
  const c = byId("yaml-round-trip/profile-path");
  const calls: Array<{ path: string; content: string | undefined }> = [];
  const base = conforming(c);
  await runCase(
    {
      ...base,
      serializeYaml: () => "profile: {}\n",
      parseYamlFile: (p) => {
        calls.push({ path: p, content: fs.existsSync(p) ? fs.readFileSync(p, "utf8") : undefined });
        return base.parseYamlFile(p);
      },
    },
    corpus.dir,
    c,
  );
  assert.equal(calls.length, 2);
  assert.equal(calls[0].path, path.join(corpus.dir, c.input));
  assert.notEqual(calls[1].path, calls[0].path);
  assert.equal(calls[1].content, "profile: {}\n");
  assert.equal(fs.existsSync(calls[1].path), false, "the runner removes the temporary file");
});

test("yaml-round-trip/catalog-bytes gives bytes to both parses, and the second holds the serialized YAML", async () => {
  const c = byId("yaml-round-trip/catalog-bytes");
  const seen: unknown[] = [];
  const base = conforming(c);
  await runCase(
    {
      ...base,
      serializeYaml: () => "catalog: {}\n",
      parseYaml: (i) => {
        seen.push(i);
        return base.parseYaml(i);
      },
    },
    corpus.dir,
    c,
  );
  assert.equal(seen.length, 2);
  assert.ok(seen[0] instanceof Uint8Array);
  assert.ok(seen[1] instanceof Uint8Array);
  assert.deepEqual(seen[1], new TextEncoder().encode("catalog: {}\n"));
});

test("the runner skips each case of an operation that the binding does not offer", () => {
  const c = byId("yaml-parse-typed/wrong-document-type");
  assert.match(unofferedReason(c) as string, /typed YAML parser/);
  assert.equal(unofferedReason(byId("yaml-parse/syntax-error")), undefined);
});

test("the runner skips a case with yaml false, because the binding offers YAML, and runs a case with yaml true", () => {
  const without = byId("resolve-import/yaml-target-without-yaml");
  assert.match(unofferedReason(without) as string, /offers YAML/);
  assert.equal(unofferedReason(byId("resolve-import/yaml-target")), undefined);
  assert.equal(unofferedReason(byId("resolve-import/absolute-href")), undefined);
});
test("no operation of the corpus is pending", () => {
  assert.deepEqual(corpus.cases.filter(isPendingCase), []);
});
test("a check-remote-constraints case with no expected-requests passes with any requests", async () => {
  const c = byId("check-remote-constraints/two-links-not-found-strict");
  const base = conforming(c);
  await runCase(
    {
      ...base,
      checkRemoteConstraints: async (_document, _baseUri, resolver) => {
        await resolver("https://example.org/l/ssp.json");
        throw new Error("the resolver must throw");
      },
    },
    corpus.dir,
    c,
  );
});
test("the facade case of the bytes input form gives raw bytes to the facade", async () => {
  const c = byId("facade/profile");
  let seen: unknown;
  const base = conforming(c);
  await runCase(
    {
      ...base,
      facadeFromBytes: (i) => {
        seen = i;
        return base.facadeFromBytes(i);
      },
    },
    corpus.dir,
    c,
  );
  assert.ok(seen instanceof Uint8Array);
  assert.deepEqual(seen, new Uint8Array(fs.readFileSync(path.join(corpus.dir, c.input))));
});

test("expected failures: a listed case that fails passes", async () => {
  const c = firstOf("parse");
  const failing: Adapter = { ...conforming(c), parse: () => ({}) };
  await runWithExpectation({ [c.id]: "x" }, c, () => runCase(failing, corpus.dir, c));
});

test("expected failures: a listed case that passes fails", async () => {
  const c = firstOf("parse");
  await assert.rejects(
    () => runWithExpectation({ [c.id]: "x" }, c, () => runCase(conforming(c), corpus.dir, c)),
    /Remove its entry/,
  );
});

test("expected failures: an unlisted case that fails fails", async () => {
  const c = firstOf("parse");
  const failing: Adapter = { ...conforming(c), parse: () => ({}) };
  await assert.rejects(() => runWithExpectation({}, c, () => runCase(failing, corpus.dir, c)));
});

test("expected failures: a listed id that is not in the corpus fails", () => {
  assert.throws(() => checkListedIds({ "no/such-case": "x" }, corpus.cases), /no\/such-case/);
  checkListedIds({ [corpus.cases[0].id]: "x" }, corpus.cases);
});
