import assert from "node:assert/strict";
import { test } from "node:test";
import { LimitExceededError, OscalError, ParseError, UnknownElementTypeError } from "../src/errors.ts";
import { supportedElementTypes, validateElement } from "../src/validate-element.ts";

test("supportedElementTypes returns a sorted list of kebab-case names that holds back-matter (ELV-002)", () => {
  const names = supportedElementTypes();
  assert.ok(names.length > 0);
  assert.deepEqual(names, [...names].sort());
  for (const name of names) assert.match(name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.ok(names.includes("back-matter"));
  assert.equal(supportedElementTypes(), names);
});

test("an invalid element gives one entry for each failing location, from the root of the element (ELV-001)", () => {
  const result = validateElement("observation", {});
  assert.equal(result.valid, false);
  const locations = result.failures.map((entry) => entry.location);
  assert.ok(result.failures.length >= 2);
  assert.equal(new Set(locations).size, locations.length);
  for (const location of locations) assert.match(location, /^\/[^/]+/);
  assert.ok(locations.includes("/uuid"));
  assert.ok(locations.includes("/description"));
});

test("an unknown element type throws an UnknownElementTypeError that names the type (ELV-003, ERR-008)", () => {
  assert.throws(
    () => validateElement("no-such-type", {}),
    (e) =>
      e instanceof UnknownElementTypeError &&
      e instanceof OscalError &&
      e.category === "unknown-element-type" &&
      e.elementType === "no-such-type" &&
      e.message.includes("no-such-type"),
  );
});

test("ERR-011.01 a value deeper than 250 levels is a limit-exceeded error that names the limit", () => {
  let deep: unknown = {};
  for (let i = 0; i < 300; i++) deep = [deep];
  assert.throws(
    () => validateElement("observation", deep),
    (e) =>
      e instanceof LimitExceededError &&
      e.category === "limit-exceeded" &&
      e.limit === "nesting-depth" &&
      /limit of 250/.test(e.message),
  );
  const loop: Record<string, unknown> = {};
  loop.self = loop;
  assert.throws(
    () => validateElement("observation", loop),
    (e) => e instanceof LimitExceededError && e.limit === "nesting-depth",
  );
});

test("ERR-011.02 the limit-exceeded error is not a parse error", () => {
  let deep: unknown = {};
  for (let i = 0; i < 300; i++) deep = [deep];
  assert.throws(
    () => validateElement("observation", deep),
    (e) => e instanceof OscalError && !(e instanceof ParseError),
  );
});

test("ELV-005.01 a hash with 63 hexadecimal digits for SHA-256 gives one entry with the constraint and its location", () => {
  const result = validateElement("hash", { algorithm: "SHA-256", value: "a".repeat(63) });
  assert.equal(result.valid, false);
  assert.equal(result.failures.length, 1);
  assert.equal(result.failures[0]?.constraint, "oscal-check-hash-length-SHA2-3-256");
  assert.equal(result.failures[0]?.location, "/value");
  assert.deepEqual(validateElement("hash", { algorithm: "SHA-256", value: "a".repeat(64) }), { valid: true, failures: [] });
});

test("ELV-005.02 a responsible-party with a party that it does not hold is valid (CNS-018.01)", () => {
  const element = { "role-id": "admin", "party-uuids": ["11111111-1111-4111-8111-111111111111"] };
  assert.deepEqual(validateElement("responsible-party", element), { valid: true, failures: [] });
});

test("CNS-009.01 a property named sort-id with no ns is valid", () => {
  assert.deepEqual(validateElement("property", { name: "sort-id", value: "x" }), { valid: true, failures: [] });
});

test("an element that fails the schema and breaks a manifest entry gives no entry with a constraint", () => {
  const result = validateElement("hash", { algorithm: "SHA-256", value: "abc", extra: 1 });
  assert.equal(result.valid, false);
  assert.ok(result.failures.length > 0);
  for (const entry of result.failures) assert.equal(entry.constraint, undefined);
});
