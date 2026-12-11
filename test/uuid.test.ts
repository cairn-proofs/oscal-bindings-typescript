import assert from "node:assert/strict";
import { test } from "node:test";
import { uuidV5 } from "../src/uuid.ts";

test("RFC 9562: the UUID version 5 of www.example.com in the DNS namespace", () => {
  assert.equal(uuidV5("6ba7b810-9dad-11d1-80b4-00c04fd430c8", "www.example.com"), "2ed6657d-e927-568b-95e1-2665a8aea6a2");
});

test("the namespace of docs/resolved-catalog-uuid.md is the UUID version 5 of its URL in the URL namespace", () => {
  assert.equal(
    uuidV5("6ba7b811-9dad-11d1-80b4-00c04fd430c8", "https://oscalregistry.org/ns/oscal/resolved-catalog"),
    "97163b2a-fc30-5474-beff-01068438979c",
  );
});
