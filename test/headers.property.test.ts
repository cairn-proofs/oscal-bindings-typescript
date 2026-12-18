import assert from "node:assert/strict";
import { test } from "node:test";
import * as fc from "fast-check";
import { check, fix, render } from "../scripts/headers.ts";
import { contentArb, NUM_RUNS } from "./support/header-generators.ts";

// Feature: license-headers, Property 1: Fix round trip
// Validates: Requirements 1.1, 1.3, 3.2, 3.3
test("Property 1: fix inserts a header that check accepts and that removal undoes", () => {
  fc.assert(
    fc.property(contentArb, ({ style, shebang, body }) => {
      const x = shebang + body;
      const y = fix(x, style).content;
      const header = render(style);

      assert.equal(check(y, style), true);
      // The shebang is still the first line.
      assert.ok(y.startsWith(shebang));
      const afterShebang = y.slice(shebang.length);
      assert.ok(afterShebang.startsWith(header));
      const afterHeader = afterShebang.slice(header.length);
      if (body === "") {
        // No trailing empty line follows the Rendered_Header of an empty body.
        assert.equal(afterHeader, "");
      } else {
        assert.ok(afterHeader.startsWith("\n"));
      }
      // Removing the Rendered_Header and the single empty line after it returns x byte for byte.
      const removed = shebang + afterHeader.slice(body === "" ? 0 : 1);
      assert.equal(removed, x);
    }),
    { numRuns: NUM_RUNS },
  );
});
