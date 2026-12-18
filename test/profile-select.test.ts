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
import type { Catalog } from "../src/generated/oscal.ts";
import { buildControlIndex, selectControls, selectExcluded, withAncestors } from "../src/profile-select.ts";

const control = (id: string, children: unknown[] = []) => ({ id, title: id, controls: children });
const catalog = {
  uuid: "00000000-0000-4000-8000-000000000001",
  metadata: {},
  controls: [
    control("a", [control("a-1", [control("a-1-i")]), control("a-2")]),
    control("b"),
  ],
  groups: [
    {
      id: "g",
      title: "g",
      controls: [control("g-1")],
      groups: [{ id: "g-sub", title: "g-sub", controls: [control("g-sub-1")] }],
    },
  ],
} as unknown as Catalog;

const ids = (controls: Iterable<{ id: string }>) => [...controls].map((item) => item.id).sort();

test("include-all selects each control (PRR-005)", () => {
  const index = buildControlIndex(catalog);
  assert.deepEqual(ids(selectControls(index, { all: true, selectors: [] }, [])), [
    "a",
    "a-1",
    "a-1-i",
    "a-2",
    "b",
    "g-1",
    "g-sub-1",
  ]);
});

test("with-ids selects each control with the id (PRR-006)", () => {
  const index = buildControlIndex(catalog);
  assert.deepEqual(ids(selectControls(index, { all: false, selectors: [{ "with-ids": ["a", "b"] }] }, [])), [
    "a",
    "b",
  ]);
});

test("matching uses the glob, and no pattern selects nothing (PRR-007)", () => {
  const index = buildControlIndex(catalog);
  assert.deepEqual(ids(selectControls(index, { all: false, selectors: [{ matching: [{ pattern: "a-*" }] }] }, [])), [
    "a-1",
    "a-1-i",
    "a-2",
  ]);
  assert.deepEqual(ids(selectControls(index, { all: false, selectors: [{ matching: [{}] }] }, [])), []);
});

test("with-child-controls adds descendants (PRR-008)", () => {
  const index = buildControlIndex(catalog);
  assert.deepEqual(
    ids(selectControls(index, { all: false, selectors: [{ "with-ids": ["a"], "with-child-controls": "yes" }] }, [])),
    ["a", "a-1", "a-1-i", "a-2"],
  );
  assert.deepEqual(
    ids(selectControls(index, { all: false, selectors: [{ "with-ids": ["a"], "with-child-controls": "no" }] }, [])),
    ["a"],
  );
});

test("exclude wins, and with-child-controls of an exclude removes descendants (PRR-009)", () => {
  const index = buildControlIndex(catalog);
  const include = { all: true, selectors: [] };
  const exclude = [{ "with-ids": ["a-1"], "with-child-controls": "yes" as const }];
  assert.deepEqual(ids(selectControls(index, include, exclude)), ["a", "a-2", "b", "g-1", "g-sub-1"]);
  assert.deepEqual(ids(selectExcluded(index, exclude)), ["a-1", "a-1-i"]);
});

test("include entries are cumulative (PRR-010.01)", () => {
  const index = buildControlIndex(catalog);
  const include = { all: false, selectors: [{ "with-ids": ["a"] }, { "with-ids": ["b"] }] };
  assert.deepEqual(ids(selectControls(index, include, [])), ["a", "b"]);
});

test("withAncestors adds ancestor controls unless excluded (PRR-010.03)", () => {
  const index = buildControlIndex(catalog);
  const selected = selectControls(index, { all: false, selectors: [{ "with-ids": ["a-1-i"] }] }, []);
  assert.deepEqual(ids(withAncestors(selected, new Set(), index.parents)), ["a", "a-1", "a-1-i"]);

  const excluded = selectExcluded(index, [{ "with-ids": ["a"] }]);
  const child = selectControls(index, { all: false, selectors: [{ "with-ids": ["a-1-i"] }] }, []);
  assert.deepEqual(ids(withAncestors(child, excluded, index.parents)), ["a-1", "a-1-i"]);
});

test("an insert-controls selection adds no ancestor", () => {
  const index = buildControlIndex(catalog);
  const selected = selectControls(index, { all: false, selectors: [{ "with-ids": ["a-1-i"] }] }, []);
  assert.deepEqual(ids(selected), ["a-1-i"]);
});

test("a with-ids or matching member of the wrong JSON type selects nothing", () => {
  const index = buildControlIndex({ controls: [{ id: "ac-1", title: "t" }] } as never);
  const selector = { "with-ids": "ac-1", matching: [null, 5, { pattern: 3 }] } as never;
  assert.equal(selectControls(index, { all: false, selectors: [selector] }, []).size, 0);
});
