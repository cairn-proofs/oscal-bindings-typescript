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
import { artifactPaths, ensureSpecArtifact } from "../scripts/spec-artifact.ts";
import { ParseError, ReadError, ReferenceResolutionError } from "../src/errors.ts";
import type { OscalDocument } from "../src/generated/oscal.ts";
import { checkRemoteConstraints } from "../src/v1/index.ts";
import type { ResolveOptions, Resolver, ResolverResult } from "../src/reference.ts";

const paths = artifactPaths(await ensureSpecArtifact());
const optionsType = null as unknown as ResolveOptions & { readonly strict: boolean };

function readDocument(...segments: string[]): OscalDocument {
  return JSON.parse(fs.readFileSync(path.join(paths.documents, ...segments), "utf8")) as OscalDocument;
}

function readBytes(...segments: string[]): Uint8Array {
  return new Uint8Array(fs.readFileSync(path.join(paths.documents, ...segments)));
}

const plan = (name: string): OscalDocument => readDocument("resolution", name);
const remoteKeyBytes = readBytes("resolution", "ssp-leveraged-remote-key.json");

function recordingResolver(answer: (uri: string) => ResolverResult): {
  readonly requests: string[];
  readonly resolver: Resolver;
} {
  const requests: string[] = [];
  return {
    requests,
    resolver: (uri) => {
      requests.push(uri);
      return answer(uri);
    },
  };
}

const targetAnswer = (bytes: Uint8Array) => (uri: string): ResolverResult => ({ bytes, retrievalUri: uri });

test("CNS-028 D5 each argument of the wrong JavaScript type rejects with a TypeError and makes no request", async () => {
  const document = plan("ssp-remote-satisfied.json");
  const { requests, resolver } = recordingResolver(targetAnswer(remoteKeyBytes));
  const cases: Array<[() => Promise<unknown>, string]> = [
    [
      () => checkRemoteConstraints({} as OscalDocument, { resolver, strict: false }),
      "the document is not an OSCAL document wrapper",
    ],
    [
      () => checkRemoteConstraints(document, null as unknown as typeof optionsType),
      "the options are not an object",
    ],
    [
      () => checkRemoteConstraints(document, { resolver: 1, strict: false } as unknown as typeof optionsType),
      "the options.resolver is not a function",
    ],
    [
      () => checkRemoteConstraints(document, { resolver, baseUri: 1, strict: false } as unknown as typeof optionsType),
      "the options.baseUri is not a string",
    ],
    [
      () => checkRemoteConstraints(document, { resolver, strict: 1 } as unknown as typeof optionsType),
      "the options.strict is not a boolean",
    ],
  ];
  for (const [run, message] of cases) {
    await assert.rejects(run, (error: unknown) => error instanceof TypeError && error.message === message);
  }
  assert.deepEqual(requests, []);
});

test("CNS-030.04 a relative base URI rejects with a ReferenceResolutionError in each strict mode and makes no request", async () => {
  const document = plan("ssp-remote-satisfied.json");
  for (const strict of [false, true]) {
    const { requests, resolver } = recordingResolver(targetAnswer(remoteKeyBytes));
    await assert.rejects(
      checkRemoteConstraints(document, { resolver, baseUri: "p/ssp.json", strict }),
      (error: unknown) =>
        error instanceof ReferenceResolutionError &&
        error.message === "the base URI p/ssp.json is not an absolute URI",
    );
    assert.deepEqual(requests, []);
  }
});

test("CNS-028 two document links with the same href give one request", async () => {
  const document = plan("ssp-remote-satisfied.json") as unknown as {
    "system-security-plan": {
      "system-implementation": {
        "leveraged-authorizations": Array<{ links: Array<{ href: string; rel: string }> }>;
      };
    };
  };
  const links = document["system-security-plan"]["system-implementation"]["leveraged-authorizations"][0].links;
  links.push({ ...links[0] });
  const { requests, resolver } = recordingResolver(targetAnswer(remoteKeyBytes));
  assert.deepEqual(await checkRemoteConstraints(document as OscalDocument, { resolver, strict: false }), []);
  assert.deepEqual(requests, ["https://example.org/l/ssp.json"]);
});

test("CNS-030 a resolver that throws a plain Error gives no failure in non-strict mode and a ReadError in strict mode", async () => {
  const document = plan("ssp-remote-satisfied.json");
  const resolver: Resolver = () => {
    throw new Error("resolver failure");
  };
  assert.deepEqual(await checkRemoteConstraints(document, { resolver, strict: false }), []);
  await assert.rejects(checkRemoteConstraints(document, { resolver, strict: true }), (error: unknown) => {
    assert.ok(error instanceof ReadError);
    assert.ok(error.cause instanceof Error);
    assert.equal(error.cause.message, "resolver failure");
    return true;
  });
});

test("CNS-030 a target that fails the constraint manifest does not resolve", async () => {
  const document = plan("ssp-remote-satisfied.json");
  const invalidTarget = readBytes("invalid", "constraints", "oscal-ssp-by-component-uuid-index.json");
  const { resolver } = recordingResolver(targetAnswer(invalidTarget));
  assert.deepEqual(await checkRemoteConstraints(document, { resolver, strict: false }), []);
  await assert.rejects(checkRemoteConstraints(document, { resolver, strict: true }), (error: unknown) => {
    assert.ok(error instanceof ParseError);
    assert.ok(error.failures.some((failure) => failure.constraint === "oscal-ssp-by-component-uuid-index"));
    return true;
  });
});

test("CNS-028 a document of another type gives no failure and makes no request", async () => {
  const document = readDocument("valid", "catalog.json");
  const { requests, resolver } = recordingResolver(targetAnswer(remoteKeyBytes));
  assert.deepEqual(await checkRemoteConstraints(document, { resolver, strict: false }), []);
  assert.deepEqual(requests, []);
});

test("CNS-028 each FailureEntry has a constraint, a location and messages", async () => {
  const document = plan("ssp-remote-unsatisfied.json");
  const { resolver } = recordingResolver(targetAnswer(remoteKeyBytes));
  const failures = await checkRemoteConstraints(document, { resolver, strict: false });
  assert.equal(failures.length, 1);
  assert.deepEqual(Object.keys(failures[0]).sort(), ["constraint", "location", "messages"]);
  assert.equal(failures[0].constraint, "oscal-by-component-uuid-index");
  assert.equal(
    failures[0].location,
    "$['system-security-plan']['control-implementation']['implemented-requirements'][0]['by-components'][0]['links'][0]",
  );
  assert.ok(failures[0].messages.length > 0);
  assert.ok(failures[0].messages[0].includes(failures[0].constraint!));
});

test("PRS-026 PRS-027 checkRemoteConstraints applies the version rule in each strict mode", async () => {
  const target = JSON.parse(new TextDecoder().decode(remoteKeyBytes)) as {
    "system-security-plan": { metadata: Record<string, unknown> };
  };
  target["system-security-plan"].metadata["oscal-version"] = "2.0.0";
  const bytes = new TextEncoder().encode(JSON.stringify(target));
  const document = plan("ssp-remote-satisfied.json");

  const strict = recordingResolver(targetAnswer(bytes));
  await assert.rejects(
    checkRemoteConstraints(document, { resolver: strict.resolver, strict: true }),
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
  assert.deepEqual(strict.requests, ["https://example.org/l/ssp.json"]);

  const nonStrict = recordingResolver(targetAnswer(bytes));
  assert.deepEqual(await checkRemoteConstraints(document, { resolver: nonStrict.resolver, strict: false }), []);
  assert.deepEqual(nonStrict.requests, ["https://example.org/l/ssp.json"]);
});