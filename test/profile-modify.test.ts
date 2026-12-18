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
import type { Modify } from "../src/generated/oscal.ts";
import type { MergeBody } from "../src/profile-merge.ts";
import { modify } from "../src/profile-modify.ts";

const bodyWith = (body: MergeBody): MergeBody => body;
const labels = (items: Array<{ id?: string; label?: string }> | undefined) =>
  (items ?? []).map((item) => [item.id, item.label]);

test("set-parameter targets the first param in document order", () => {
  const body = bodyWith({
    params: [{ id: "p1", label: "loose" }],
    controls: [
      { id: "a", title: "A", params: [{ id: "p1", label: "control" }] },
      { id: "b", title: "B", params: [{ id: "p1", label: "second" }] },
    ],
  });
  modify(body, { "set-parameters": [{ "param-id": "p1", label: "changed", values: ["v"] }] });
  assert.equal(body.params?.[0].label, "changed");
  assert.deepEqual((body.params?.[0] as { values?: string[] }).values, ["v"]);
  assert.equal(body.controls?.[0].params?.[0].label, "control");
  assert.equal(body.controls?.[1].params?.[0].label, "second");
});

test("set-parameter appends props, links, constraints and guidelines, and replaces a prop uuid", () => {
  const body = bodyWith({
    params: [
      {
        id: "p1",
        props: [
          { uuid: "u", name: "old", value: "1" },
          { uuid: "v", name: "keep", value: "2" },
        ],
        links: [{ href: "#a" }],
        constraints: [{ description: "old constraint" }],
        guidelines: [{ prose: "old guideline" }],
      },
    ],
  });
  modify(body, {
    "set-parameters": [
      {
        "param-id": "p1",
        props: [{ uuid: "u", name: "new", value: "3" }],
        links: [{ href: "#b" }],
        constraints: [{ description: "new constraint" }],
        guidelines: [{ prose: "new guideline" }],
      },
    ],
  });
  assert.deepEqual(body.params?.[0].props, [
    { uuid: "v", name: "keep", value: "2" },
    { uuid: "u", name: "new", value: "3" },
  ]);
  assert.deepEqual(body.params?.[0].links, [{ href: "#a" }, { href: "#b" }]);
  assert.deepEqual(body.params?.[0].constraints, [
    { description: "old constraint" },
    { description: "new constraint" },
  ]);
  assert.deepEqual(body.params?.[0].guidelines, [
    { prose: "old guideline" },
    { prose: "new guideline" },
  ]);
});

test("a set-parameter with no matching param has no effect", () => {
  const body = bodyWith({ params: [{ id: "p1", label: "one" }] });
  modify(body, { "set-parameters": [{ "param-id": "missing", label: "changed" }] });
  assert.deepEqual(labels(body.params), [["p1", "one"]]);
});

test("remove matches every criterion and does not enter controls", () => {
  const body = bodyWith({
    controls: [
      {
        id: "a",
        title: "A",
        params: [
          {
            id: "p1",
            props: [
              { name: "drop", value: "1", class: "c" },
              { name: "keep", value: "2", class: "c" },
            ],
          },
        ],
        props: [{ name: "drop", value: "1", class: "c" }],
        parts: [
          {
            id: "part",
            name: "statement",
            parts: [{ id: "nested", name: "item", class: "c" }],
            props: [{ name: "drop", value: "1", class: "c" }],
          },
        ],
        controls: [
          {
            id: "child",
            title: "Child",
            props: [{ name: "drop", value: "1", class: "c" }],
          },
        ],
      },
    ],
  });
  modify(body, {
    alters: [
      {
        "control-id": "a",
        removes: [{ "by-name": "drop", "by-class": "c", "by-item-name": "prop" }],
      },
    ],
  });
  assert.deepEqual(body.controls?.[0].props, []);
  assert.deepEqual(body.controls?.[0].params?.[0].props, [{ name: "keep", value: "2", class: "c" }]);
  assert.deepEqual(body.controls?.[0].parts?.[0].props, []);
  assert.deepEqual(body.controls?.[0].parts?.[0].parts?.map((part) => part.id), ["nested"]);
  assert.deepEqual(body.controls?.[0].controls?.[0].props, [{ name: "drop", value: "1", class: "c" }]);
});

test("remove by-ns uses the OSCAL namespace when ns is absent", () => {
  const body = bodyWith({
    controls: [
      {
        id: "a",
        title: "A",
        parts: [
          { id: "p1", name: "statement" },
          { id: "p2", name: "statement", ns: "https://example.org" },
        ],
      },
    ],
  });
  modify(body, {
    alters: [
      {
        "control-id": "a",
        removes: [{ "by-item-name": "part", "by-ns": "http://csrc.nist.gov/ns/oscal" }],
      },
    ],
  });
  assert.deepEqual(body.controls?.[0].parts?.map((part) => part.id), ["p2"]);
});

test("a remove with no criterion matches nothing", () => {
  const body = bodyWith({
    controls: [{ id: "a", title: "A", props: [{ name: "p", value: "1" }] }],
  });
  modify(body, { alters: [{ "control-id": "a", removes: [{}] }] });
  assert.equal(body.controls?.[0].props?.length, 1);
});

test("add without by-id places each content array at the position and replaces the title", () => {
  const body = bodyWith({
    controls: [
      {
        id: "a",
        title: "A",
        params: [{ id: "p1" }],
        props: [{ name: "p1", value: "1" }],
      },
    ],
  });
  modify(body, {
    alters: [
      {
        "control-id": "a",
        adds: [
          {
            position: "starting",
            title: "New",
            params: [{ id: "p0" }],
            props: [{ name: "p0", value: "0" }],
          },
          { position: "ending", links: [{ href: "#r" }] },
        ],
      },
    ],
  });
  assert.equal(body.controls?.[0].title, "New");
  assert.deepEqual(body.controls?.[0].params?.map((param) => param.id), ["p0", "p1"]);
  assert.deepEqual(body.controls?.[0].props, [
    { name: "p0", value: "0" },
    { name: "p1", value: "1" },
  ]);
  assert.deepEqual(body.controls?.[0].links, [{ href: "#r" }]);
});

test("add with by-id starting and ending targets the object and replaces its title", () => {
  const body = bodyWith({
    controls: [
      {
        id: "a",
        title: "A",
        parts: [{ id: "part", name: "statement", title: "Old", parts: [{ id: "child", name: "item" }] }],
      },
    ],
  });
  modify(body, {
    alters: [
      {
        "control-id": "a",
        adds: [
          {
            "by-id": "part",
            position: "starting",
            title: "New",
            parts: [{ id: "first", name: "item" }],
          },
          { "by-id": "part", position: "ending", parts: [{ id: "last", name: "item" }] },
        ],
      },
    ],
  });
  assert.equal(body.controls?.[0].parts?.[0].title, "New");
  assert.deepEqual(body.controls?.[0].parts?.[0].parts?.map((part) => part.id), ["first", "child", "last"]);
});

test("PRR-052.03 add with by-id before and after places the contents in the parent and changes no title", () => {
  const body = bodyWith({
    controls: [
      {
        id: "a",
        title: "A",
        parts: [
          {
            id: "part",
            name: "statement",
            title: "Parent",
            props: [{ name: "existing", value: "1" }],
            parts: [
              { id: "before", name: "item" },
              { id: "target", name: "item" },
            ],
          },
        ],
      },
    ],
  });
  modify(body, {
    alters: [
      {
        "control-id": "a",
        adds: [
          {
            "by-id": "target",
            position: "before",
            title: "Parent new",
            parts: [{ id: "inserted", name: "item" }],
            props: [{ name: "new", value: "2" }],
          },
        ],
      },
    ],
  });
  const part = body.controls?.[0].parts?.[0];
  assert.equal(part?.title, "Parent");
  assert.equal(part?.parts?.[2].title, undefined);
  assert.deepEqual(part?.parts?.map((item) => item.id), ["before", "inserted", "target"]);
  assert.deepEqual(part?.props, [
    { name: "new", value: "2" },
    { name: "existing", value: "1" },
  ]);
});

test("PRR-052.02 add with by-id and a title ignores the title for a param target", () => {
  const body = bodyWith({
    controls: [{ id: "a", title: "A", params: [{ id: "p1", label: "L" }] }],
  });
  modify(body, {
    alters: [
      {
        "control-id": "a",
        adds: [{ "by-id": "p1", position: "starting", title: "ignored", props: [{ name: "n", value: "v" }] }],
      },
    ],
  });
  assert.deepEqual(body.controls?.[0].params, [
    { id: "p1", label: "L", props: [{ name: "n", value: "v" }] },
  ]);
  assert.equal(body.controls?.[0].title, "A");
});

test("an alter with no target or an add with no target has no effect", () => {
  const body = bodyWith({ controls: [{ id: "a", title: "A" }] });
  modify(body, {
    alters: [
      { "control-id": "missing", adds: [{ title: "x" }] },
      { "control-id": "a", adds: [{ "by-id": "missing", title: "x", parts: [{ name: "item" }] }] },
    ],
  });
  assert.deepEqual(body.controls, [{ id: "a", title: "A" }]);
});

test("remove runs before add in one alter", () => {
  const body = bodyWith({
    controls: [{ id: "a", title: "A", props: [{ name: "drop", value: "1" }] }],
  });
  modify(body, {
    alters: [
      {
        "control-id": "a",
        removes: [{ "by-name": "drop", "by-item-name": "prop" }],
        adds: [{ props: [{ name: "new", value: "2" }] }],
      },
    ],
  });
  assert.deepEqual(body.controls?.[0].props, [{ name: "new", value: "2" }]);
});
