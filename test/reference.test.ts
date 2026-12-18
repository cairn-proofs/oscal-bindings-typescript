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
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { artifactPaths, ensureSpecArtifact } from "../scripts/spec-artifact.ts";
import {
  AccessError,
  DocumentTypeMismatchError,
  IntegrityError,
  NotFoundError,
  ParseError,
  ReadError,
  ReferenceResolutionError,
  type Resolver,
  type ResolveOptions,
  resolveDocumentLink,
  resolveImport,
  resolveLink,
} from "../src/v1/index.ts";
import type { OscalDocument } from "../src/generated/oscal.ts";
import { parseTarget } from "../src/parse.ts";
import { resolveImportTarget } from "../src/reference.ts";

const metadata = {
  title: "t",
  "last-modified": "2024-01-02T03:04:05Z",
  version: "1",
  "oscal-version": "1.2.3",
};
const uuid = "00000000-0000-4000-8000-000000000001";
const catalog = { catalog: { uuid, metadata } };
const catalogJson = JSON.stringify(catalog);
const catalogBytes = new TextEncoder().encode(catalogJson);
const baseUri = "https://example.org/p/profile.json";
const importHref = "$['profile']['imports'][0]['href']";

const paths = artifactPaths(await ensureSpecArtifact());
const sspBytes = new Uint8Array(
  fs.readFileSync(path.join(paths.documents, "valid", "system-security-plan.json")),
);

const profileWith = (imports: unknown[], resources: unknown[] = []): OscalDocument =>
  ({
    profile: {
      uuid,
      metadata,
      imports,
      ...(resources.length === 0 ? {} : { "back-matter": { resources } }),
    },
  }) as unknown as OscalDocument;

const bytesOf = (value: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(value));

const answers = (bytes: Uint8Array, retrievalUri?: string): Resolver => (uri) => ({
  bytes,
  retrievalUri: retrievalUri ?? uri,
});

const noResolver: Resolver = () => {
  throw new Error("the resolver must not be called");
};

test("parseTarget selects JSON after a byte order mark and whitespace (REF-009)", () => {
  const bytes = new Uint8Array([
    0xef, 0xbb, 0xbf, 0xef, 0xbb, 0xbf, 0x20, 0x09, 0x0a, 0x0d,
    ...new TextEncoder().encode(catalogJson),
  ]);
  assert.deepEqual(parseTarget(bytes, ["catalog"]), catalog);
});

test("parseTarget selects YAML when the first byte is not an opening brace (REF-009)", () => {
  const yaml = [
    "catalog:",
    `  uuid: ${uuid}`,
    "  metadata:",
    "    title: t",
    "    last-modified: 2024-01-02T03:04:05Z",
    '    version: "1"',
    "    oscal-version: 1.2.3",
    "",
  ].join("\n");
  assert.deepEqual(parseTarget(new TextEncoder().encode(yaml), ["catalog"]), catalog);
});

test("parseTarget reports a parse error for an XML target and for empty bytes (REF-009)", () => {
  for (const bytes of [new TextEncoder().encode("<?xml version=\"1.0\"?>"), new Uint8Array()]) {
    assert.throws(
      () => parseTarget(bytes, ["catalog"]),
      (error: unknown) => error instanceof ParseError && error.category === "parse-error",
    );
  }
});

test("parseTarget checks the allowed types first, and the message names each of them (REF-004.06)", () => {
  assert.throws(
    () => parseTarget(catalogBytes, ["profile"]),
    (error: unknown) =>
      error instanceof DocumentTypeMismatchError &&
      error.message === "expected a profile document, but the root key is catalog",
  );
  assert.throws(
    () => parseTarget(catalogBytes, ["profile", "system-security-plan"]),
    (error: unknown) =>
      error instanceof DocumentTypeMismatchError &&
      error.message ===
        "expected a profile or system-security-plan document, but the root key is catalog",
  );
});

test("resolveImport rejects a wrong argument with a TypeError", async () => {
  const document = profileWith([{ href: "https://example.org/c.json" }]);
  const resolver = answers(catalogBytes);
  await assert.rejects(
    resolveImport({} as OscalDocument, importHref, { resolver }),
    (error: unknown) => error instanceof TypeError && /document/.test(error.message),
  );
  await assert.rejects(
    resolveImport(document, 1 as unknown as string, { resolver }),
    (error: unknown) => error instanceof TypeError && /reference/.test(error.message),
  );
  await assert.rejects(
    resolveImport(document, importHref, null as unknown as ResolveOptions),
    (error: unknown) => error instanceof TypeError && /options/.test(error.message),
  );
  await assert.rejects(
    resolveImport(document, importHref, { resolver: 1 } as unknown as ResolveOptions),
    (error: unknown) => error instanceof TypeError && /resolver/.test(error.message),
  );
  await assert.rejects(
    resolveImport(document, importHref, { resolver, baseUri: 1 } as unknown as ResolveOptions),
    (error: unknown) => error instanceof TypeError && /baseUri/.test(error.message),
  );
});

test("resolveImport rejects a reference that does not parse, names no node, or does not qualify", async () => {
  const document = profileWith([{ href: "https://example.org/c.json" }]);
  const references = [
    "$[\"profile\"]",
    "$['profile']['imports'][9]['href']",
    "$['profile']['imports'][0]['include-all']",
    "$['catalog']['imports'][0]['href']",
  ];
  for (const reference of references) {
    await assert.rejects(
      resolveImport(document, reference, { resolver: noResolver }),
      (error: unknown) => error instanceof AccessError && error.documentType === "profile",
      reference,
    );
  }
});

test("REF-002 a base URI that is not an absolute URI is a reference error", async () => {
  const document = profileWith([{ href: "https://example.org/c.json" }]);
  await assert.rejects(
    resolveImport(document, importHref, { baseUri: "p/profile.json", resolver: noResolver }),
    (error: unknown) =>
      error instanceof ReferenceResolutionError &&
      error.message === "the base URI p/profile.json is not an absolute URI",
  );
});

test("REF-001 the same not-found and read-error objects of the resolver pass through", async () => {
  const document = profileWith([{ href: "https://example.org/c.json" }]);
  for (const error of [
    new NotFoundError("https://example.org/c.json", "missing"),
    new ReadError("https://example.org/c.json", { message: "unreadable" }),
  ]) {
    await assert.rejects(
      resolveImport(document, importHref, {
        resolver: () => {
          throw error;
        },
      }),
      (caught: unknown) => caught === error,
    );
  }
});

test("REF-001 another failure of the resolver becomes a ReadError with that cause", async () => {
  const document = profileWith([{ href: "https://example.org/c.json" }]);
  const cause = new TypeError("boom");
  await assert.rejects(
    resolveImport(document, importHref, {
      resolver: () => {
        throw cause;
      },
    }),
    (error: unknown) =>
      error instanceof ReadError &&
      error.cause === cause &&
      error.path === "https://example.org/c.json" &&
      error.message === "the resolver failed for https://example.org/c.json",
  );
});

test("REF-001 a resolver result with no bytes or retrieval URI is a ReadError", async () => {
  const document = profileWith([{ href: "https://example.org/c.json" }]);
  await assert.rejects(
    resolveImport(document, importHref, {
      resolver: (() => ({ bytes: "no", retrievalUri: "https://example.org/c.json" })) as unknown as Resolver,
    }),
    (error: unknown) =>
      error instanceof ReadError &&
      error.message === "the resolver gave no bytes and retrieval URI for https://example.org/c.json",
  );
});

test("REF-010.03 a relative retrieval URI is a ReadError", async () => {
  const document = profileWith([{ href: "https://example.org/c.json" }]);
  await assert.rejects(
    resolveImport(document, importHref, { resolver: answers(catalogBytes, "catalog.json") }),
    (error: unknown) =>
      error instanceof ReadError &&
      error.message ===
        "the resolver gave the retrieval URI catalog.json for https://example.org/c.json, which is not an absolute URI",
  );
});

test("REF-001 a synchronous resolver works", async () => {
  const document = profileWith([{ href: "https://example.org/c.json" }]);
  const result = await resolveImport(document, importHref, {
    resolver: (uri) => ({ bytes: catalogBytes, retrievalUri: uri }),
  });
  assert.deepEqual(result.document, catalog);
  assert.equal(result.baseUri, "https://example.org/c.json");
});

test("REF-014 the media type selects a JSON rlink with parameters, another case and surrounding spaces", async () => {
  const mediaTypes = [
    undefined,
    "application/json",
    "Application/JSON; charset=utf-8",
    "application/oscal.catalog+json",
    " \tApplication/JSON \t; charset=utf-8",
  ];
  for (const mediaType of mediaTypes) {
    const rlink: Record<string, unknown> = { href: "https://example.org/c.json" };
    if (mediaType !== undefined) rlink["media-type"] = mediaType;
    const document = profileWith([{ href: "#r" }], [{ uuid: "r", rlinks: [rlink] }]);
    const requests: string[] = [];
    const result = await resolveImport(document, importHref, {
      baseUri,
      resolver: (uri) => {
        requests.push(uri);
        return { bytes: catalogBytes, retrievalUri: uri };
      },
    });
    assert.deepEqual(requests, ["https://example.org/c.json"], mediaType ?? "no media type");
    assert.deepEqual(result.document, catalog, mediaType ?? "no media type");
  }
});

test("REF-014 a YAML media type selects a YAML rlink", async () => {
  const yaml = [
    "catalog:",
    `  uuid: ${uuid}`,
    "  metadata:",
    "    title: t",
    "    last-modified: 2024-01-02T03:04:05Z",
    '    version: "1"',
    "    oscal-version: 1.2.3",
    "",
  ].join("\n");
  for (const mediaType of ["application/yaml", "application/oscal.catalog+yaml"]) {
    const document = profileWith(
      [{ href: "#r" }],
      [{ uuid: "r", rlinks: [{ href: "https://example.org/c.yaml", "media-type": mediaType }] }],
    );
    const result = await resolveImport(document, importHref, {
      baseUri,
      resolver: answers(new TextEncoder().encode(yaml)),
    });
    assert.deepEqual(result.document, catalog, mediaType);
  }
});

test("REF-006 the candidates keep the document order of the JSON and no-media-type rlinks", async () => {
  const document = profileWith(
    [{ href: "#r" }],
    [
      {
        uuid: "r",
        rlinks: [
          { href: "https://example.org/json", "media-type": "application/json" },
          { href: "https://example.org/none" },
        ],
      },
    ],
  );
  const requests: string[] = [];
  await resolveImport(document, importHref, {
    baseUri,
    resolver: (uri) => {
      requests.push(uri);
      return { bytes: catalogBytes, retrievalUri: uri };
    },
  });
  assert.deepEqual(requests, ["https://example.org/json"]);
});

test("REF-006 a YAML rlink comes after a JSON rlink, and a resource with no candidate is a reference error", async () => {
  const yamlFirst = profileWith(
    [{ href: "#r" }],
    [
      {
        uuid: "r",
        rlinks: [
          { href: "https://example.org/c.yaml", "media-type": "application/yaml" },
          { href: "https://example.org/c.json", "media-type": "application/json" },
        ],
      },
    ],
  );
  const requests: string[] = [];
  await resolveImport(yamlFirst, importHref, {
    baseUri,
    resolver: (uri) => {
      requests.push(uri);
      return { bytes: catalogBytes, retrievalUri: uri };
    },
  });
  assert.deepEqual(requests, ["https://example.org/c.json"]);

  for (const mediaType of ["application/xml", "application/json-patch", "application/oscal.catalog+zip"]) {
    const document = profileWith(
      [{ href: "#r" }],
      [{ uuid: "r", rlinks: [{ href: "https://example.org/x", "media-type": mediaType }] }],
    );
    await assert.rejects(
      resolveImport(document, importHref, { baseUri, resolver: noResolver }),
      (error: unknown) =>
        error instanceof ReferenceResolutionError &&
        error.message === "the resource r has no JSON or YAML content",
      mediaType,
    );
  }
});

test("REF-006.03 a failure of the first candidate does not read the second", async () => {
  const document = profileWith(
    [{ href: "#r" }],
    [
      {
        uuid: "r",
        rlinks: [{ href: "https://example.org/one" }, { href: "https://example.org/two" }],
      },
    ],
  );
  const requests: string[] = [];
  await assert.rejects(
    resolveImport(document, importHref, {
      baseUri,
      resolver: (uri) => {
        requests.push(uri);
        throw new NotFoundError(uri);
      },
    }),
    (error: unknown) => error instanceof NotFoundError,
  );
  assert.deepEqual(requests, ["https://example.org/one"]);
});

test("REF-007 a strict base64 value decodes, and a value without padding or with pad bits fails", async () => {
  const valid = profileWith(
    [{ href: "#r" }],
    [{ uuid: "r", base64: { value: Buffer.from(catalogJson).toString("base64") } }],
  );
  const result = await resolveImport(valid, importHref, { baseUri, resolver: noResolver });
  assert.deepEqual(result.document, catalog);
  assert.equal(result.baseUri, baseUri);

  for (const value of ["QQ", "QR==", "QQ==\n", "QQ== ", "QQ===", "!!!!"]) {
    const document = profileWith([{ href: "#r" }], [{ uuid: "r", base64: { value } }]);
    await assert.rejects(
      resolveImport(document, importHref, { baseUri, resolver: noResolver }),
      (error: unknown) =>
        error instanceof ReferenceResolutionError &&
        error.message === "the base64 value of the resource r is not valid",
      value,
    );
  }
});

test("REF-007 a long base64 value is checked without a stack overflow", async () => {
  const padding = " ".repeat(8 * 1024 * 1024);
  const long = Buffer.from(`{"catalog":{"uuid":"${uuid}","metadata":${JSON.stringify(metadata)}},"x":"${padding}"}`);
  const value = long.toString("base64");
  assert.ok(value.length > 10_000_000);
  const document = profileWith([{ href: "#r" }], [{ uuid: "r", base64: { value } }]);
  await assert.rejects(
    resolveImport(document, importHref, { baseUri, resolver: noResolver }),
    (error: unknown) => !(error instanceof RangeError) && error instanceof ParseError,
  );
});

test("REF-006 a base64 object comes after the rlinks, and a YAML base64 object is a candidate", async () => {
  const base64 = Buffer.from(catalogJson).toString("base64");
  const document = profileWith(
    [{ href: "#r" }],
    [
      {
        uuid: "r",
        rlinks: [{ href: "https://example.org/c.xml", "media-type": "application/xml" }],
        base64: { value: base64, "media-type": "application/yaml" },
      },
    ],
  );
  const requests: string[] = [];
  const result = await resolveImport(document, importHref, {
    baseUri,
    resolver: (uri) => {
      requests.push(uri);
      return { bytes: catalogBytes, retrievalUri: uri };
    },
  });
  assert.deepEqual(requests, []);
  assert.deepEqual(result.document, catalog);

  const other = profileWith(
    [{ href: "#r" }],
    [{ uuid: "r", base64: { value: base64, "media-type": "application/xml" } }],
  );
  await assert.rejects(
    resolveImport(other, importHref, { baseUri, resolver: noResolver }),
    (error: unknown) => error instanceof ReferenceResolutionError,
  );
});

test("REF-008 a SHA-512 hash that differs is an IntegrityError, and an MD5 hash gets no check", async () => {
  const digest = createHash("sha512").update(catalogBytes).digest("hex");
  const matching = profileWith(
    [{ href: "#r" }],
    [
      {
        uuid: "r",
        rlinks: [{ href: "https://example.org/c.json", hashes: [{ algorithm: "SHA-512", value: digest.toUpperCase() }] }],
      },
    ],
  );
  const result = await resolveImport(matching, importHref, {
    baseUri,
    resolver: answers(catalogBytes),
  });
  assert.deepEqual(result.document, catalog);

  const differing = profileWith(
    [{ href: "#r" }],
    [
      {
        uuid: "r",
        rlinks: [{ href: "https://example.org/c.json", hashes: [{ algorithm: "SHA-512", value: "0".repeat(128) }] }],
      },
    ],
  );
  await assert.rejects(
    resolveImport(differing, importHref, { baseUri, resolver: answers(catalogBytes) }),
    (error: unknown) =>
      error instanceof IntegrityError &&
      error.message === "the SHA-512 hash of https://example.org/c.json does not match",
  );

  const unchecked = profileWith(
    [{ href: "#r" }],
    [
      {
        uuid: "r",
        rlinks: [{ href: "https://example.org/c.json", hashes: [{ algorithm: "MD5", value: "not a digest" }] }],
      },
    ],
  );
  const uncheckedResult = await resolveImport(unchecked, importHref, {
    baseUri,
    resolver: answers(catalogBytes),
  });
  assert.deepEqual(uncheckedResult.document, catalog);
});

test("REF-004 a target of another type gives a mismatch whose message names each allowed type", async () => {
  const sspBytes = new Uint8Array(
    fs.readFileSync(path.join(paths.documents, "valid", "system-security-plan.json")),
  );
  const document = profileWith([{ href: "https://example.org/c.json" }]);
  await assert.rejects(
    resolveImport(document, importHref, { resolver: answers(sspBytes) }),
    (error: unknown) =>
      error instanceof DocumentTypeMismatchError &&
      error.message === "expected a catalog or profile document, but the root key is system-security-plan",
  );

  const ssp = {
    "system-security-plan": {
      "import-profile": { href: "https://example.org/profile.json" },
    },
  } as unknown as OscalDocument;
  await assert.rejects(
    resolveImport(ssp, "$['system-security-plan']['import-profile']['href']", {
      resolver: answers(sspBytes),
    }),
    (error: unknown) =>
      error instanceof DocumentTypeMismatchError &&
      error.message === "expected a profile or catalog document, but the root key is system-security-plan",
  );
});

test("REF-011 resolveLink returns the resource object of the document", () => {
  const resource = { uuid: "r", title: "Policy", rlinks: [{ href: "https://example.org/policy.pdf" }] };
  const document = {
    catalog: {
      controls: [
        {
          links: [
            { href: "#r", rel: "reference" },
            { href: "https://example.org/policy.pdf", rel: "reference" },
            { href: "#r", rel: "implements-policy" },
          ],
        },
      ],
      "back-matter": { resources: [resource] },
    },
  } as unknown as OscalDocument;
  assert.equal(resolveLink(document, "$['catalog']['controls'][0]['links'][0]"), resource);
  for (const link of [
    "$[\"catalog\"]",
    "$['catalog']['controls'][0]['links'][1]",
    "$['catalog']['controls'][0]['links'][2]",
    "$['catalog']['controls'][0]['links'][9]",
  ]) {
    assert.throws(
      () => resolveLink(document, link),
      (error: unknown) => error instanceof AccessError && error.documentType === "catalog",
      link,
    );
  }
  const missing = {
    catalog: {
      controls: [{ links: [{ href: "#absent", rel: "reference" }] }],
      "back-matter": { resources: [resource] },
    },
  } as unknown as OscalDocument;
  assert.throws(
    () => resolveLink(missing, "$['catalog']['controls'][0]['links'][0]"),
    (error: unknown) => error instanceof NotFoundError && error.path === "#absent",
  );
});

const sspWithLinks = () =>
  ({
    "system-security-plan": {
      "system-implementation": {
        "leveraged-authorizations": [
          {
            links: [
              { href: "https://example.org/l/ssp.json", rel: "system-security-plan" },
              { href: "#r", rel: "system-security-plan" },
              { href: "https://example.org/l/ssp.json", rel: "reference" },
            ],
          },
        ],
      },
      "back-matter": {
        resources: [{ uuid: "r", rlinks: [{ href: "leveraged.json", "media-type": "application/json" }] }],
      },
    },
  }) as unknown as OscalDocument;

const documentLink = "$['system-security-plan']['system-implementation']['leveraged-authorizations'][0]['links'][0]";
const fragmentDocumentLink =
  "$['system-security-plan']['system-implementation']['leveraged-authorizations'][0]['links'][1]";
const otherDocumentLink =
  "$['system-security-plan']['system-implementation']['leveraged-authorizations'][0]['links'][2]";

test("REF-016.01 resolveDocumentLink resolves an absolute href", async () => {
  const requests: string[] = [];
  const result = await resolveDocumentLink(sspWithLinks(), documentLink, {
    resolver: (uri) => {
      requests.push(uri);
      return { bytes: sspBytes, retrievalUri: uri };
    },
  });
  assert.deepEqual(requests, ["https://example.org/l/ssp.json"]);
  assert.equal(result.baseUri, "https://example.org/l/ssp.json");
  assert.ok("system-security-plan" in result.document);
});

test("REF-015.02 resolveDocumentLink rejects a target of another type, and names the allowed type", async () => {
  await assert.rejects(
    resolveDocumentLink(sspWithLinks(), documentLink, { resolver: answers(catalogBytes) }),
    (error: unknown) =>
      error instanceof DocumentTypeMismatchError &&
      error.message === "expected a system-security-plan document, but the root key is catalog",
  );
});

test("REF-016.02 resolveDocumentLink resolves a fragment href through the resource", async () => {
  const requests: string[] = [];
  const result = await resolveDocumentLink(sspWithLinks(), fragmentDocumentLink, {
    baseUri: "https://example.org/s/ssp.json",
    resolver: (uri) => {
      requests.push(uri);
      return { bytes: sspBytes, retrievalUri: uri };
    },
  });
  assert.deepEqual(requests, ["https://example.org/s/leveraged.json"]);
  assert.equal(result.baseUri, "https://example.org/s/leveraged.json");
});

test("REF-016.05 the base URI check comes before the link check", async () => {
  await assert.rejects(
    resolveDocumentLink(sspWithLinks(), otherDocumentLink, {
      baseUri: "p/ssp.json",
      resolver: noResolver,
    }),
    (error: unknown) => error instanceof ReferenceResolutionError,
  );
  await assert.rejects(
    resolveDocumentLink(sspWithLinks(), otherDocumentLink, { resolver: noResolver }),
    (error: unknown) => error instanceof AccessError && error.documentType === "system-security-plan",
  );
});

test("resolveDocumentLink rejects a link that is not a document link, and a malformed path", async () => {
  const missingDocumentLink = documentLink.replace("[0]", "[9]");
  for (const link of ["$[\"system-security-plan\"]", missingDocumentLink]) {
    await assert.rejects(
      resolveDocumentLink(sspWithLinks(), link, { resolver: noResolver }),
      (error: unknown) => error instanceof AccessError,
      link,
    );
  }
});

test("REF-010.02 the base URI of a base64 target is the base URI of the document", async () => {
  const document = profileWith(
    [{ href: "#r" }],
    [{ uuid: "r", base64: { value: Buffer.from(catalogJson).toString("base64") } }],
  );
  const result = await resolveImport(document, importHref, { baseUri, resolver: noResolver });
  assert.equal(result.baseUri, baseUri);
});

test("REF-005 a fragment that names no resource is a NotFoundError, and the resolver gets no call", async () => {
  const document = profileWith([{ href: "#absent" }]);
  await assert.rejects(
    resolveImport(document, importHref, { baseUri, resolver: noResolver }),
    (error: unknown) => error instanceof NotFoundError && error.path === "#absent",
  );
});

test("REF-007.05 an rlink href that starts with # resolves to the base URI without a fragment", async () => {
  const document = profileWith([{ href: "#r" }], [{ uuid: "r", rlinks: [{ href: "#top" }] }]);
  const requests: string[] = [];
  const result = await resolveImport(document, importHref, {
    baseUri: "https://example.org/p/profile.json#top",
    resolver: (uri) => {
      requests.push(uri);
      return { bytes: catalogBytes, retrievalUri: uri };
    },
  });
  assert.deepEqual(requests, ["https://example.org/p/profile.json"]);
  assert.deepEqual(result.document, catalog);
});

test("REF-003.03 a relative href with no base URI is a reference error", async () => {
  const document = profileWith([{ href: "catalog.json" }]);
  await assert.rejects(
    resolveImport(document, importHref, { resolver: noResolver }),
    (error: unknown) => error instanceof ReferenceResolutionError,
  );
});

test("resolveImportTarget gives the request URI and the retrieval URI", async () => {
  const document = profileWith([{ href: "https://example.org/c.json" }]);
  const seen: string[] = [];
  const result = await resolveImportTarget(document, importHref, baseUri, (uri) => {
    seen.push(uri);
    return { bytes: catalogBytes, retrievalUri: "https://cdn.example.org/c.json" };
  }, (uri) => seen.push(`before ${uri}`));
  assert.deepEqual(seen, ["before https://example.org/c.json", "https://example.org/c.json"]);
  assert.equal(result.requestUri, "https://example.org/c.json");
  assert.equal(result.retrievalUri, "https://cdn.example.org/c.json");
  assert.equal(result.baseUri, "https://cdn.example.org/c.json");
});

test("resolveImportTarget gives undefined for both URIs of a base64 target", async () => {
  const document = profileWith(
    [{ href: "#r" }],
    [{ uuid: "r", base64: { value: Buffer.from(catalogJson).toString("base64") } }],
  );
  const result = await resolveImportTarget(document, importHref, baseUri, noResolver, () => {});
  assert.equal(result.requestUri, undefined);
  assert.equal(result.retrievalUri, undefined);
  assert.equal(result.baseUri, baseUri);
});

test("resolveImportTarget calls no resolver when beforeRequest throws", async () => {
  const document = profileWith([{ href: "https://example.org/c.json" }]);
  const failure = new Error("stop");
  await assert.rejects(
    resolveImportTarget(document, importHref, baseUri, noResolver, () => {
      throw failure;
    }),
    (error: unknown) => error === failure,
  );
});

test("resolveImportTarget parses an import with the schema check only", async () => {
  const constrained = {
    catalog: {
      uuid,
      metadata,
      "back-matter": {
        resources: [
          {
            uuid: "00000000-0000-4000-8000-000000000002",
            rlinks: [
              {
                href: "https://example.org/r",
                hashes: [{ algorithm: "SHA-256", value: "a" }],
              },
            ],
          },
        ],
      },
    },
  };
  const bytes = new TextEncoder().encode(JSON.stringify(constrained));
  assert.throws(() => parseTarget(bytes, ["catalog"]), (error: unknown) => error instanceof ParseError);
  const document = profileWith([{ href: "https://example.org/c.json" }]);
  const result = await resolveImportTarget(document, importHref, baseUri, answers(bytes), () => {});
  assert.deepEqual(result.document, constrained);
});

test("REF-004.03 a profile import accepts a profile", async () => {
  const profile = {
    profile: {
      uuid,
      metadata,
      imports: [{ href: "https://example.org/p.json", "include-all": {} }],
    },
  };
  const document = profileWith([{ href: "https://example.org/p.json" }]);
  const result = await resolveImport(document, importHref, {
    resolver: answers(bytesOf(profile)),
  });
  assert.deepEqual(result.document, profile);
});

test("ERR-005 PRS-027 a parseTarget type mismatch carries the version property", () => {
  const target = { catalog: { uuid, metadata: { ...metadata, "oscal-version": "2.0.0" } } };
  assert.throws(
    () => parseTarget(bytesOf(target), ["profile"]),
    (error: unknown) =>
      error instanceof DocumentTypeMismatchError &&
      error.message === "expected a profile document, but the root key is catalog" &&
      error.failures.length === 0 &&
      error.version?.declared === "2.0.0" &&
      error.version.active === "1.2.3",
  );
});

test("PRS-026 PRS-027 resolveImport applies the version rule to a JSON target", async () => {
  const target = { catalog: { uuid, metadata: { ...metadata, "oscal-version": "2.0.0" } } };
  const document = profileWith([{ href: "https://example.org/c.json" }]);
  await assert.rejects(
    resolveImport(document, importHref, { resolver: answers(bytesOf(target)) }),
    (error: unknown) => {
      assert.ok(error instanceof ParseError);
      assert.equal(error.category, "parse-error");
      assert.deepEqual(
        error.failures.map((failure) => failure.location),
        ["$['catalog']['metadata']['oscal-version']"],
      );
      assert.deepEqual(error.version, { declared: "2.0.0", active: "1.2.3" });
      return true;
    },
  );
});

test("PRS-026 PRS-027 resolveDocumentLink applies the version rule to a JSON target", async () => {
  const target = JSON.parse(new TextDecoder().decode(sspBytes)) as {
    "system-security-plan": { metadata: Record<string, unknown> };
  };
  target["system-security-plan"].metadata["oscal-version"] = "2.0.0";
  await assert.rejects(
    resolveDocumentLink(sspWithLinks(), documentLink, { resolver: answers(bytesOf(target)) }),
    (error: unknown) => {
      assert.ok(error instanceof ParseError);
      assert.deepEqual(
        error.failures.map((failure) => failure.location),
        ["$['system-security-plan']['metadata']['oscal-version']"],
      );
      assert.deepEqual(error.version, { declared: "2.0.0", active: "1.2.3" });
      return true;
    },
  );
});