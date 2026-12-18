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
import * as fc from "fast-check";
import { check, fix } from "../scripts/headers.ts";
import { bodyArb, mutationArb, NUM_RUNS, styleArb } from "./support/header-generators.ts";

// Feature: license-headers, Property 3: An altered header is rejected and left alone
// Validates: Requirements 1.2, 3.5
test("Property 3: an altered header is rejected by check and left unchanged by fix", () => {
  fc.assert(
    fc.property(
      styleArb.chain((style) => fc.tuple(fc.constant(style), mutationArb(style), bodyArb)),
      ([style, mutated, body]) => {
        // The mutation ends with a line feed, so the "\n" that follows it is the empty line after the header.
        const z = mutated + "\n" + body;
        assert.equal(check(z, style), false);
        const fixed = fix(z, style);
        assert.equal(fixed.content, z);
        assert.equal(fixed.status, "altered");
      },
    ),
    { numRuns: NUM_RUNS },
  );
});
