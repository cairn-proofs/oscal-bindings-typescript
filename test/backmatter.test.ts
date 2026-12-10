import assert from "node:assert/strict";
import { test } from "node:test";
import { buildHash, buildResource, buildRlink } from "../src/backmatter.ts";
import { BuilderError, LimitExceededError, OscalError, ParseError } from "../src/errors.ts";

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
