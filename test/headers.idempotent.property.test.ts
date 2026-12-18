import assert from "node:assert/strict";
import { test } from "node:test";
import * as fc from "fast-check";
import { fix } from "../scripts/headers.ts";
import { contentArb, NUM_RUNS } from "./support/header-generators.ts";
// Feature: license-headers, Property 2: Fix is idempotent
// Validates: Requirements 3.4
test("Property 2: fix is idempotent", () => {
  fc.assert(
    fc.property(contentArb, ({ style, shebang, body }) => {
      const x = shebang + body;
      // The contents of the Property 1 generators, and those contents after fix.
      const once = fix(x, style).content;
      for (const input of [x, once]) {
        const first = fix(input, style);
        const second = fix(first.content, style);
        assert.equal(second.content, first.content);
        assert.equal(second.status, "unchanged");
      }
    }),
    { numRuns: NUM_RUNS },
  );
});
