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
import { buildHash, buildResource, buildRlink, digestHex, findResource } from "../src/backmatter.ts";
import { BuilderError, LimitExceededError, OscalError, ParseError } from "../src/errors.ts";
import type { OscalDocument } from "../src/generated/oscal.ts";

const sha256 = "a".repeat(64);
const sha512 = "b".repeat(128);
const uuidPattern = /^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[45][0-9A-Fa-f]{3}-[89ABab][0-9A-Fa-f]{3}-[0-9A-Fa-f]{12}$/;

test("BMB-001.01 buildHash defaults the algorithm to SHA-256", () => {
  assert.deepEqual(buildHash(sha256), { algorithm: "SHA-256", value: sha256 });
});

test("BMB-001.02 buildHash accepts an explicit algorithm", () => {
  assert.equal(buildHash(sha512, "SHA-512").algorithm, "SHA-512");
});

test("BMB-001.03 buildHash rejects an algorithm that is not a valid string and accepts an unnamed one", () => {
  assert.throws(
    () => buildHash(sha256, " SHA-256"),
    (error: unknown) => {
      assert.ok(error instanceof BuilderError);
      assert.ok(error.failures.some((failure) => failure.location === "$[0]['algorithm']"));
      return true;
    },
  );
  assert.equal(buildHash("abc", "SHA-999").algorithm, "SHA-999");
});

test("ERR-013.01 invalid input to a builder is an error of the builder-error category", () => {
  assert.throws(
    () => buildHash(sha256, " SHA-256"),
    (error: unknown) => error instanceof OscalError && error.category === "builder-error",
  );
});

test("ERR-013.02 a builder error is not a parse error", () => {
  assert.throws(
    () => buildResource({ key: "k", uuid: "11111111-1111-4111-8111-111111111111" }),
    (error: unknown) => error instanceof BuilderError && !(error instanceof ParseError),
  );
});

test("BMB-002.01 buildRlink with only a reference has no media-type and no hashes key", () => {
  const rlink = buildRlink("https://example.com/a");
  assert.deepEqual(rlink, { href: "https://example.com/a" });
  assert.equal("media-type" in rlink, false);
  assert.equal("hashes" in rlink, false);
});

test("BMB-002.02 buildRlink carries the media type and the hashes", () => {
  const hash = buildHash(sha256);
  assert.deepEqual(buildRlink("https://example.com/a", { "media-type": "text/plain", hashes: [hash] }), {
    href: "https://example.com/a",
    "media-type": "text/plain",
    hashes: [hash],
  });
});

test("BMB-003.01 buildResource generates a different valid UUID for each call", () => {
  const first = buildResource().uuid;
  const second = buildResource().uuid;
  assert.match(first, uuidPattern);
  assert.match(second, uuidPattern);
  assert.notEqual(first, second);
});

test("BMB-003.02 buildResource leaves out an omitted input and keeps a given uuid", () => {
  const resource = buildResource({ title: "t" });
  assert.equal("document-ids" in resource, false);
  assert.equal(resource.title, "t");
  const uuid = "11111111-1111-4111-8111-111111111111";
  assert.equal(buildResource({ uuid }).uuid, uuid);
});

test("BMB-003.03 buildResource rejects an invalid or empty document-ids list", () => {
  assert.throws(
    () => buildResource({ "document-ids": [{} as { identifier: string }] }),
    (error: unknown) => error instanceof BuilderError && error.failures.length > 0,
  );
  assert.throws(
    () => buildResource({ "document-ids": [] }),
    (error: unknown) => error instanceof BuilderError && error.failures.length > 0,
  );
});

test("a builder value deeper than 250 levels is a limit-exceeded error", () => {
  let deep: unknown = {};
  for (let i = 0; i < 300; i++) deep = [deep];
  assert.throws(
    () => buildResource({ "document-ids": deep as { identifier: string }[] }),
    (error: unknown) => error instanceof LimitExceededError && error.limit === "nesting-depth",
  );
});

test("BMB-005.01 buildHash rejects a SHA-256 value of 63 hexadecimal digits with the constraint", () => {
  assert.throws(
    () => buildHash("a".repeat(63)),
    (error: unknown) => {
      assert.ok(error instanceof BuilderError);
      assert.ok(error.failures.some((failure) => failure.constraint === "oscal-check-hash-length-SHA2-3-256"));
      return true;
    },
  );
});

test("BMB-005.02 buildResource rejects two rlinks with the same reference and no media type", () => {
  const rlink = buildRlink("https://example.com/a");
  assert.throws(
    () => buildResource({ rlinks: [rlink, { ...rlink }] }),
    (error: unknown) => {
      assert.ok(error instanceof BuilderError);
      assert.ok(error.failures.some((failure) => failure.constraint === "oscal-unique-resource-rlink-href"));
      return true;
    },
  );
});

test("findResource returns the first resource with the uuid, character for character (REF-005)", () => {
  const first = { uuid: "A" };
  const document = {
    catalog: { "back-matter": { resources: [first, { uuid: "A" }, { uuid: "B" }] } },
  } as unknown as OscalDocument;
  assert.equal(findResource(document, "A"), first);
  assert.equal(findResource(document, "a"), undefined);
  assert.equal(findResource(document, "B")?.uuid, "B");
  assert.equal(findResource({ catalog: {} } as OscalDocument, "A"), undefined);
  assert.equal(findResource({ catalog: { "back-matter": { resources: {} } } } as unknown as OscalDocument, "A"), undefined);
});

test("digestHex gives the known digest of abc for each OSCAL hash algorithm, and undefined for another", () => {
  const bytes = new TextEncoder().encode("abc");
  const digests: Record<string, string> = {
    "SHA-224": "23097d223405d8228642a477bda255b32aadbce4bda0b3f7e36c9da7",
    "SHA-256": "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    "SHA-384":
      "cb00753f45a35e8bb5a03d699ac65007272c32ab0eded1631a8b605a43ff5bed8086072ba1e7cc2358baeca134c825a7",
    "SHA-512":
      "ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f",
    "SHA3-224": "e642824c3f8cf24ad09234ee7d3c766fc9a3a5168d0c94ad73b46fdf",
    "SHA3-256": "3a985da74fe225b2045c172d6bd390bd855f086e3e9d525b46bfe24511431532",
    "SHA3-384":
      "ec01498288516fc926459f58e2c6ad8df9b473cb0fc08c2596da7cf0e49be4b298d88cea927ac7f539f1edf228376d25",
    "SHA3-512":
      "b751850b1a57168a5693cd924b6b096e08f621827444f70d884f5d0240d2712e10e116e9192af3c91a7ec57647e3934057340b4cf408d5a56592f8274eec53f0",
  };
  for (const [algorithm, expected] of Object.entries(digests)) {
    assert.equal(digestHex(algorithm, bytes), expected, algorithm);
  }
  assert.equal(digestHex("MD5", bytes), undefined);
});
