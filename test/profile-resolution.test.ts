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
  AccessError,
  DocumentTypeMismatchError,
  ParseError,
  ReferenceResolutionError,
  ResolutionError,
} from "../src/errors.ts";
import type { OscalDocument, Profile } from "../src/generated/oscal.ts";
import { resolveBody, resolveProfile, type ChainEntry } from "../src/profile-resolution.ts";
import type { Resolver } from "../src/reference.ts";

const metadata = {
  title: "test",
  "last-modified": "2024-01-02T03:04:05Z",
  version: "1",
  "oscal-version": "1.2.3",
};
const uuid = "00000000-0000-4000-8000-000000000001";
const otherUuid = "00000000-0000-4000-8000-000000000002";
const timestamp = "2026-01-02T00:00:00Z";
const baseUri = "https://example.org/profile.json";

const profileWith = (body: Record<string, unknown> = {}): OscalDocument =>
  ({
    profile: {
      uuid,
      metadata,
      imports: [{ href: "https://example.org/catalog.json", "include-all": {} }],
      ...body,
    },
  }) as OscalDocument;

const bytesOf = (value: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(value));
const answers = (value: unknown, retrievalUri?: string): Resolver => (uri) => ({
  bytes: bytesOf(value),
  retrievalUri: retrievalUri ?? uri,
});

const withResolver = (resolver: Resolver) => ({ resolver, timestamp });

test("resolveProfile rejects each wrong argument as a rejected TypeError (D15)", async () => {
  const valid = profileWith();
  await assert.rejects(resolveProfile({} as OscalDocument, withResolver(answers({}))), TypeError);
  await assert.rejects(resolveProfile(valid, null as never), (error: unknown) => error instanceof TypeError && /options/.test(error.message));
  await assert.rejects(
    resolveProfile(valid, { resolver: 1, timestamp } as never),
    (error: unknown) => error instanceof TypeError && /resolver/.test(error.message),
  );
  await assert.rejects(
    resolveProfile(valid, { resolver: answers({}), timestamp, baseUri: 1 } as never),
    (error: unknown) => error instanceof TypeError && /baseUri/.test(error.message),
  );
  await assert.rejects(
    resolveProfile(valid, { resolver: answers({}), timestamp: 1 } as never),
    (error: unknown) => error instanceof TypeError && /timestamp/.test(error.message),
  );
  for (const invalid of ["2024-01-02", "2024-01-02T03:04:05", "2024-01-02T03:04:05+25:00", "2024-02-30T00:00:00Z"]) {
    await assert.rejects(
      resolveProfile(valid, { resolver: answers({}), timestamp: invalid }),
      (error: unknown) => error instanceof TypeError && /timestamp/.test(error.message),
      invalid,
    );
  }
});

test("the base URI check comes before the root key check (D3)", async () => {
  const catalog = { catalog: { uuid, metadata } } as unknown as OscalDocument;
  await assert.rejects(
    resolveProfile(catalog, { resolver: answers({}), timestamp, baseUri: "p/profile.json" }),
    (error: unknown) => error instanceof ReferenceResolutionError,
  );
});

test("a root key that is not profile gives an AccessError", async () => {
  const catalog = { catalog: { uuid, metadata } } as unknown as OscalDocument;
  await assert.rejects(
    resolveProfile(catalog, withResolver(answers({}))),
    (error: unknown) =>
      error instanceof AccessError &&
      error.documentType === "catalog" &&
      error.message === "resolveProfile takes a profile, but the document is a catalog",
  );
});

test("a URI already on the chain gives a ResolutionError before the resolver call (PRR-042)", async () => {
  const document = profileWith({ imports: [{ href: baseUri, "include-all": {} }] });
  let calls = 0;
  await assert.rejects(
    resolveProfile(document, {
      baseUri,
      timestamp,
      resolver: () => {
        calls++;
        return { bytes: new Uint8Array(), retrievalUri: baseUri };
      },
    }),
    (error: unknown) => error instanceof ResolutionError && /import chain holds/.test(error.message),
  );
  assert.equal(calls, 0);
});

test("a nested profile whose uuid is on the chain gives a ResolutionError (PRR-040)", async () => {
  const nested = profileWith({ uuid });
  const document = profileWith({ imports: [{ href: "https://example.org/nested.json", "include-all": {} }] });
  await assert.rejects(
    resolveProfile(document, {
      baseUri,
      timestamp,
      resolver: answers(nested, "https://example.org/nested.json"),
    }),
    (error: unknown) => error instanceof ResolutionError && /already on the import chain/.test(error.message),
  );
});

test("a request URI of a nested import that the chain holds gives a ResolutionError (PRR-042)", async () => {
  const nested = profileWith({ uuid: otherUuid, imports: [{ href: "a.json", "include-all": {} }] });
  const document = profileWith({ imports: [{ href: "https://example.org/nested.json", "include-all": {} }] });
  const requests: string[] = [];
  await assert.rejects(
    resolveBody(
      (document as { profile: Profile }).profile,
      "https://example.org/a.json",
      [{ uuid, uris: ["https://example.org/a.json"] }],
      {
        timestamp,
        resolver: (uri) => {
          requests.push(uri);
          return { bytes: bytesOf(nested), retrievalUri: "https://example.org/nested.json" };
        },
      },
    ),
    (error: unknown) => error instanceof ResolutionError && /import chain holds/.test(error.message),
  );
  assert.deepEqual(requests, ["https://example.org/nested.json"]);
});

test("the chain pops a nested profile in a finally block", async () => {
  const nested = profileWith({ uuid: otherUuid });
  const document = profileWith({ imports: [{ href: "https://example.org/nested.json", "include-all": {} }] });
  const chain: ChainEntry[] = [{ uuid, uris: [baseUri] }];
  const nestedUri = "https://example.org/nested.json";
  const catalog = { catalog: { uuid: otherUuid, metadata } };
  const result = await resolveBody((document as { profile: Profile }).profile, baseUri, chain, {
    timestamp,
    resolver: (uri) => ({
      bytes: bytesOf(uri === nestedUri ? nested : catalog),
      retrievalUri: uri,
    }),
  });
  assert.equal(typeof result.uuid, "string");
  assert.deepEqual(chain, [{ uuid, uris: [baseUri] }]);
});

test("a profile can import the same nested profile twice (PRR-031)", async () => {
  const catalog = {
    catalog: {
      uuid: otherUuid,
      metadata,
      controls: [{ id: "a", title: "A" }],
    },
  };
  const nested = profileWith({
    uuid: otherUuid,
    imports: [{ href: "https://example.org/catalog.json", "include-all": {} }],
  });
  const document = profileWith({
    imports: [
      { href: "https://example.org/nested.json", "include-all": {} },
      { href: "https://example.org/nested.json", "include-all": {} },
    ],
  });
  const requests: string[] = [];
  const result = await resolveProfile(document, {
    baseUri: "https://example.org/outer.json",
    timestamp,
    resolver: (uri) => {
      requests.push(uri);
      return {
        bytes: bytesOf(uri === "https://example.org/nested.json" ? nested : catalog),
        retrievalUri: uri,
      };
    },
  });
  assert.deepEqual(requests, [
    "https://example.org/nested.json",
    "https://example.org/catalog.json",
    "https://example.org/nested.json",
    "https://example.org/catalog.json",
  ]);
  assert.deepEqual(result.catalog.controls?.map((control) => control.id), ["a", "a"]);
});

test("PRR-026.04: the uuid of a small catalog", async () => {
  const target = {
    catalog: {
      uuid: otherUuid,
      metadata,
      controls: [{ id: "ac-1", title: "AC-1" }],
    },
  };
  const document = profileWith({
    metadata: { ...metadata, title: "P", version: "1", "oscal-version": "1.2.3" },
    imports: [{ href: "https://example.org/catalog.json", "include-all": {} }],
  });
  const result = await resolveProfile(document, {
    baseUri: "https://example.org/p/profile.json",
    timestamp: "2026-01-02T00:00:00Z",
    resolver: (uri) => ({ bytes: bytesOf(target), retrievalUri: uri }),
  });
  assert.equal(result.catalog.uuid, "5baeecf4-8287-5d31-8cdf-cba771b23982");
});

test("the profile and the resolver result are unchanged (D18)", async () => {
  const target = {
    catalog: {
      uuid: otherUuid,
      metadata,
      params: [{ id: "p1", label: "one" }],
      controls: [
        {
          id: "a",
          title: "A",
          params: [{ id: "p1", label: "control" }],
          props: [{ name: "keep", value: "always" }],
          parts: [{ name: "statement", prose: "{{ insert: param, p1 }}" }],
        },
      ],
      "back-matter": {
        resources: [
          {
            uuid: "00000000-0000-4000-8000-000000000011",
            title: "R",
            props: [{ name: "keep", value: "always" }],
          },
        ],
      },
    },
  };
  const resolverResult = { bytes: bytesOf(target), retrievalUri: "https://example.org/catalog.json" };
  const document = profileWith({
    imports: [{ href: "https://example.org/catalog.json", "include-all": {} }],
    modify: { "set-parameters": [{ "param-id": "p1", label: "changed" }] },
    "back-matter": { resources: [{ uuid: "00000000-0000-4000-8000-000000000012", title: "P" }] },
  });
  const profileBefore = structuredClone(document);
  const resolverBefore = { bytes: new Uint8Array(resolverResult.bytes), retrievalUri: resolverResult.retrievalUri };
  await resolveProfile(document, {
    baseUri: "https://example.org/p/profile.json",
    timestamp,
    resolver: () => resolverResult,
  });
  assert.deepEqual(document, profileBefore);
  assert.deepEqual(resolverResult.bytes, resolverBefore.bytes);
  assert.equal(resolverResult.retrievalUri, resolverBefore.retrievalUri);
});

test("a synchronous resolver works", async () => {
  const target = { catalog: { uuid: otherUuid, metadata, controls: [{ id: "a", title: "A" }] } };
  const document = profileWith({
    imports: [{ href: "https://example.org/catalog.json", "include-all": {} }],
  });
  const result = await resolveProfile(document, {
    baseUri: "https://example.org/p/profile.json",
    timestamp,
    resolver: (uri) => ({ bytes: bytesOf(target), retrievalUri: uri }),
  });
  assert.deepEqual(result.catalog.controls?.map((control) => control.id), ["a"]);
});

test("PRS-027 a parse error of an import carries the version property for a JSON target of another release", async () => {
  const profile = profileWith({ imports: [{ href: "https://example.org/c.json", "include-all": {} }] });
  /** A catalog with a member that the schema does not define, so the schema check of the import fails. */
  const invalidCatalog = (version: string) => ({
    catalog: { uuid: otherUuid, metadata: { ...metadata, "oscal-version": version }, "not-a-member": 1 },
  });
  const errorOf = async (bytes: Uint8Array): Promise<ParseError> => {
    const resolver: Resolver = (uri) => ({ bytes, retrievalUri: uri });
    try {
      await resolveProfile(profile, withResolver(resolver));
    } catch (error) {
      assert.ok(error instanceof ParseError, String(error));
      return error;
    }
    assert.fail("the operation did not throw");
  };

  assert.deepEqual((await errorOf(bytesOf(invalidCatalog("1.2.2")))).version, { declared: "1.2.2", active: "1.2.3" });
  assert.equal((await errorOf(bytesOf(invalidCatalog("1.2.3")))).version, undefined);

  const otherType = { "component-definition": { uuid: otherUuid, metadata: { ...metadata, "oscal-version": "1.2.2" } } };
  const mismatch = await errorOf(bytesOf(otherType));
  assert.ok(mismatch instanceof DocumentTypeMismatchError);
  assert.deepEqual(mismatch.version, { declared: "1.2.2", active: "1.2.3" });

  // A YAML target: the first byte is not `{`.
  const yaml = [
    "catalog:",
    `  uuid: ${otherUuid}`,
    "  metadata:",
    "    title: t",
    "    last-modified: 2026-01-01T00:00:00Z",
    "    version: '1'",
    "    oscal-version: 1.2.2",
    "  not-a-member: 1",
    "",
  ].join("\n");
  assert.equal((await errorOf(new TextEncoder().encode(yaml))).version, undefined);
});

/** A catalog text of the given `oscal-version` whose `extra` JSON text follows the `metadata` member. */
const catalogText = (version: string, extra = "") =>
  `{"catalog":{"uuid":"${otherUuid}","metadata":{"title":"t","last-modified":"2024-01-02T03:04:05Z","version":"1","oscal-version":"${version}"}${extra}}}`;
const textBytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const importing = profileWith({ imports: [{ href: "https://example.org/c.json", "include-all": {} }] });
const resolvesTo = (bytes: Uint8Array): Resolver => (uri) => ({ bytes, retrievalUri: uri });
const rejectsWithMajor = (error: unknown): boolean =>
  error instanceof ResolutionError && /is not the major version of the release 1\.2\.3/.test(error.message);

test("PRR-041.03 a profile with another major number gives a ResolutionError before any resolver call", async () => {
  let calls = 0;
  const resolver: Resolver = (uri) => {
    calls++;
    return { bytes: bytesOf({}), retrievalUri: uri };
  };
  for (const version of ["2.0.0", "2.0.0-rc1"]) {
    const profile = profileWith({ metadata: { ...metadata, "oscal-version": version } });
    await assert.rejects(resolveProfile(profile, withResolver(resolver)), rejectsWithMajor, version);
  }
  assert.equal(calls, 0);
});

test("PRR-041.04 an import with another major number and a schema fault gives a ResolutionError", async () => {
  const resolver = resolvesTo(textBytes(catalogText("2.0.0", ',"not-a-member":1')));
  await assert.rejects(resolveProfile(importing, withResolver(resolver)), rejectsWithMajor);
});

test("PRR-041 an import with another major number and a type mismatch gives a ResolutionError", async () => {
  const text = `{"component-definition":{"uuid":"${otherUuid}","metadata":{"title":"t","oscal-version":"2.0.0"}}}`;
  await assert.rejects(resolveProfile(importing, withResolver(resolvesTo(textBytes(text)))), rejectsWithMajor);
});

test("PRR-041 an import with another major number and a repeated key gives a ParseError", async () => {
  const resolver = resolvesTo(textBytes(catalogText("2.0.0", `,"uuid":"${uuid}"`)));
  await assert.rejects(
    resolveProfile(importing, withResolver(resolver)),
    (error: unknown) => error instanceof ParseError && error.limit === undefined,
  );
});

test("PRR-041.05 an import with another major number over the nesting-depth limit gives a ParseError", async () => {
  const deep = `${"[".repeat(300)}${"]".repeat(300)}`;
  const resolver = resolvesTo(textBytes(catalogText("2.0.0", `,"x":${deep}`)));
  await assert.rejects(
    resolveProfile(importing, withResolver(resolver)),
    (error: unknown) => error instanceof ParseError && error.limit === "nesting-depth",
  );
});

test("PRR-041 a YAML import with another major number over the alias-expansion limit gives a ParseError", async () => {
  const values = Array.from({ length: 100_000 }, () => "x").join(", ");
  const yaml = [
    "catalog:",
    `  uuid: ${otherUuid}`,
    "  metadata:",
    "    title: t",
    "    last-modified: 2024-01-02T03:04:05Z",
    "    version: '1'",
    "    oscal-version: 2.0.0",
    "  params:",
    "    - id: a",
    `      values: &v [${values}]`,
    "    - id: b",
    "      values: *v",
    "",
  ].join("\n");
  await assert.rejects(
    resolveProfile(importing, withResolver(resolvesTo(textBytes(yaml)))),
    (error: unknown) => error instanceof ParseError && error.limit === "alias-expansion",
  );
});

test("PRS-023 an import with another major number and a lone surrogate gives a ParseError", async () => {
  const resolver = resolvesTo(textBytes(catalogText("2.0.0", ',"x":"\\ud800"')));
  await assert.rejects(
    resolveProfile(importing, withResolver(resolver)),
    (error: unknown) => error instanceof ParseError && error.limit === undefined,
  );
});

test("PRR-041 a YAML import with another major number and a schema fault gives a ResolutionError", async () => {
  const yaml = [
    "catalog:",
    `  uuid: ${otherUuid}`,
    "  metadata:",
    "    title: t",
    "    last-modified: 2024-01-02T03:04:05Z",
    "    version: '1'",
    "    oscal-version: 2.0.0",
    "  not-a-member: 1",
    "",
  ].join("\n");
  await assert.rejects(resolveProfile(importing, withResolver(resolvesTo(textBytes(yaml)))), rejectsWithMajor);
});

test("PRR-041 a document that is not a profile gives an AccessError before the major check", async () => {
  let calls = 0;
  const resolver: Resolver = (uri) => {
    calls++;
    return { bytes: bytesOf({}), retrievalUri: uri };
  };
  const catalog = {
    catalog: { uuid: otherUuid, metadata: { ...metadata, "oscal-version": "2.0.0" } },
  } as OscalDocument;
  await assert.rejects(
    resolveProfile(catalog, withResolver(resolver)),
    (error: unknown) => error instanceof AccessError && error.documentType === "catalog",
  );
  assert.equal(calls, 0);
});

test("PRR-041 a YAML syntax, mapping or alias failure before the major check stays a ParseError", async () => {
  const catalogYaml = [
    "catalog:",
    `  uuid: ${otherUuid}`,
    "  metadata:",
    "    title: t",
    "    last-modified: 2024-01-02T03:04:05Z",
    "    version: '1'",
    "    oscal-version: 2.0.0",
    "",
  ].join("\n");
  const cases: Array<[string, string]> = [
    ["YML-002", `---\n${catalogYaml}---\n${catalogYaml}`],
    ["YML-003", catalogYaml.replace("    title: t", "    title: t\n    title: u")],
    ["YML-009", `${catalogYaml}  params:\n    - id: *missing\n`],
    ["non-scalar mapping key", `${catalogYaml}  ? [a, b]\n  : value\n`],
  ];
  for (const [name, yaml] of cases) {
    await assert.rejects(
      resolveProfile(importing, withResolver(resolvesTo(textBytes(yaml)))),
      (error: unknown) => error instanceof ParseError && error.limit === undefined,
      name,
    );
  }
});
