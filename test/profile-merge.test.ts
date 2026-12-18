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
import type { Catalog, Control, Merge, ProfileGroup } from "../src/generated/oscal.ts";
import { looseParamPool, merge, type MergeBody } from "../src/profile-merge.ts";
import { buildControlIndex, selectControls, selectExcluded, withAncestors } from "../src/profile-select.ts";
import type { ImportedCatalog } from "../src/profile-resolution.ts";

const metadata = {
  title: "test",
  "last-modified": "2024-01-02T03:04:05Z",
  version: "1",
  "oscal-version": "1.2.3",
};
const uuid = "00000000-0000-4000-8000-000000000001";
const control = (id: string, extra: Record<string, unknown> = {}): Control =>
  ({ id, title: id.toUpperCase(), ...extra }) as Control;
const group = (id: string, extra: Record<string, unknown> = {}) => ({ id, title: id.toUpperCase(), ...extra });
const catalog = (extra: Record<string, unknown> = {}): Catalog =>
  ({ uuid, metadata, ...extra }) as Catalog;

function imported(
  source: Catalog,
  options: {
    all?: boolean;
    ids?: string[];
    exclude?: string[];
    children?: boolean;
  } = {},
): ImportedCatalog {
  const index = buildControlIndex(source);
  const include = {
    all: options.all ?? false,
    selectors: [
      ...(options.ids === undefined
        ? []
        : [{ "with-ids": options.ids, "with-child-controls": options.children === true ? ("yes" as const) : undefined }]),
    ],
  };
  const exclude = options.exclude === undefined ? [] : [{ "with-ids": options.exclude }];
  const selected = selectControls(index, include, exclude);
  return {
    catalog: source,
    included: withAncestors(selected, selectExcluded(index, exclude), index.parents),
    parents: index.allParents,
  };
}

const bodyOf = (result: { body: MergeBody }): MergeBody => result.body;
const controlsOf = (body: MergeBody): Control[] => body.controls ?? [];

test("two imports of one catalog give two control objects that are not the same object", () => {
  const source = catalog({ controls: [control("a")] });
  const imports = [imported(source, { all: true }), imported(source, { all: true })];
  const body = bodyOf(merge(imports, undefined, looseParamPool(imports)));
  assert.equal(controlsOf(body).length, 2);
  assert.deepEqual(controlsOf(body)[0], controlsOf(body)[1]);
  assert.notEqual(controlsOf(body)[0], controlsOf(body)[1]);
});

test("no merge, as-is false and flat make a flat control list", () => {
  const source = catalog({
    groups: [group("g", { controls: [control("a", { controls: [control("a-1")] })] })],
  });
  for (const directive of [undefined, { "as-is": false }, { flat: {} }]) {
    const imports = [imported(source, { all: true })];
    const body = bodyOf(merge(imports, directive as Merge | undefined, looseParamPool(imports)));
    assert.deepEqual(controlsOf(body).map((item) => item.id), ["a"]);
    assert.deepEqual(controlsOf(body)[0].controls?.map((item) => item.id), ["a-1"]);
    assert.equal(body.groups, undefined);
  }
});

test("as-is keeps groups that hold an included control or keep always", () => {
  const source = catalog({
    groups: [
      group("g", { controls: [control("a")] }),
      group("empty", { props: [{ name: "keep", value: "always" }] }),
      group("omitted", { controls: [control("b")] }),
    ],
  });
  const imports = [imported(source, { ids: ["a"] })];
  const body = bodyOf(merge(imports, { "as-is": true }, looseParamPool(imports)));
  assert.deepEqual(body.groups?.map((item) => item.id), ["g", "empty"]);
  assert.deepEqual(body.groups?.[0].controls?.map((item) => item.id), ["a"]);
});

test("as-is copies a group param into the group and leaves it out of the catalog pool", () => {
  const source = catalog({
    params: [{ id: "loose" }],
    groups: [
      group("g", {
        params: [{ id: "gp", label: "group param" }],
        controls: [control("a")],
      }),
    ],
  });
  const imports = [imported(source, { all: true })];
  const body = bodyOf(merge(imports, { "as-is": true }, looseParamPool(imports)));
  assert.deepEqual(body.params?.map((item) => item.id), ["loose"]);
  assert.deepEqual(body.groups?.[0].params?.map((item) => item.id), ["gp"]);
});

test("a group param of a group that does not appear goes to the catalog pool", () => {
  const source = catalog({
    groups: [group("g", { params: [{ id: "gp" }], controls: [control("a")] })],
  });
  const imports = [imported(source, { ids: ["other"] })];
  const body = bodyOf(merge(imports, { "as-is": true }, looseParamPool(imports)));
  assert.deepEqual(body.params?.map((item) => item.id), ["gp"]);
  assert.equal(body.groups, undefined);
});

test("custom declares the only groups, and copies source group data into a matching group", () => {
  const source = catalog({
    groups: [
      group("g", {
        title: "Source",
        class: "source-class",
        params: [{ id: "gp", label: "source" }],
        props: [{ name: "p", value: "source" }],
        controls: [control("a")],
      }),
    ],
  });
  const customGroup = {
    id: "g",
    title: "Custom",
    params: [{ id: "own", label: "custom" }],
    props: [{ name: "p", value: "custom" }],
    "insert-controls": [{ "include-all": {} }],
  } as unknown as ProfileGroup;
  const directive = { custom: { groups: [customGroup] } } as unknown as Merge;
  const imports = [imported(source, { all: true })];
  const result = merge(imports, directive, looseParamPool(imports));
  const body = result.body;
  assert.deepEqual(body.groups?.map((item) => item.id), ["g"]);
  assert.equal(body.groups?.[0].title, "Source");
  assert.equal(body.groups?.[0].class, "source-class");
  assert.deepEqual(body.groups?.[0].params?.map((item) => item.id), ["own", "gp"]);
  assert.deepEqual(body.groups?.[0].props, [
    { name: "p", value: "custom" },
    { name: "p", value: "source" },
  ]);
  assert.deepEqual(body.groups?.[0].controls?.map((item) => item.id), ["a"]);
  assert.deepEqual([...result.customParams].map((item) => item.id).sort(), ["gp", "own"]);
});

test("insert-controls adds no ancestor", () => {
  const source = catalog({ controls: [control("a", { controls: [control("a-1")] })] });
  const customGroup = {
    id: "g",
    title: "G",
    "insert-controls": [{ "include-controls": [{ "with-ids": ["a-1"] }] }],
  } as unknown as ProfileGroup;
  const imports = [imported(source, { all: true })];
  const body = bodyOf(merge(imports, { custom: { groups: [customGroup] } } as Merge, looseParamPool(imports)));
  assert.deepEqual(body.groups?.[0].controls?.map((item) => item.id), ["a-1"]);
});

test("insert-controls order uses Unicode code points (PRR-033.04)", () => {
  const source = catalog({
    controls: [control("a"), control("\u{1d400}"), control("\uff21")],
  });
  const customGroup = {
    id: "g",
    title: "G",
    "insert-controls": [
      {
        order: "ascending",
        "include-controls": [{ "with-ids": ["a", "\u{1d400}", "\uff21"] }],
      },
    ],
  } as unknown as ProfileGroup;
  const imports = [imported(source, { all: true })];
  const body = bodyOf(merge(imports, { custom: { groups: [customGroup] } } as Merge, looseParamPool(imports)));
  assert.deepEqual(body.groups?.[0].controls?.map((item) => item.id), ["a", "\uff21", "\u{1d400}"]);
  const descending = structuredClone(customGroup) as unknown as Record<string, unknown>;
  (descending["insert-controls"] as Array<Record<string, unknown>>)[0].order = "descending";
  const bodyDescending = bodyOf(
    merge(imports, { custom: { groups: [descending] } } as unknown as Merge, looseParamPool(imports)),
  );
  assert.deepEqual(bodyDescending.groups?.[0].controls?.map((item) => item.id), [
    "\u{1d400}",
    "\uff21",
    "a",
  ]);
});

test("PRR-032.03 a custom group copies each included group with its id, in import order", () => {
  const first = catalog({
    groups: [
      group("g", {
        title: "First",
        class: "first-class",
        params: [{ id: "p1", label: "first" }],
        props: [{ name: "p", value: "first" }],
        controls: [control("a")],
      }),
    ],
  });
  const second = catalog({
    groups: [
      group("g", {
        title: "Second",
        params: [{ id: "p2", label: "second" }],
        props: [{ name: "p", value: "second" }],
        controls: [control("b")],
      }),
    ],
  });
  const customGroup = {
    id: "g",
    title: "Custom",
    params: [{ id: "own", label: "custom" }],
    "insert-controls": [{ "include-all": {} }],
  } as unknown as ProfileGroup;
  const imports = [imported(first, { all: true }), imported(second, { all: true })];
  const result = merge(imports, { custom: { groups: [customGroup] } } as Merge, looseParamPool(imports));
  const [output] = result.body.groups ?? [];
  assert.equal(output.title, "Second");
  assert.equal(output.class, "first-class");
  assert.deepEqual(output.params?.map((item) => item.id), ["own", "p1", "p2"]);
  assert.deepEqual(output.props, [
    { name: "p", value: "first" },
    { name: "p", value: "second" },
  ]);
  assert.deepEqual([...result.customParams].map((item) => item.id).sort(), ["own", "p1", "p2"]);
});

test("PRR-033.05 insert-controls order also sorts the nested selected controls", () => {
  const source = catalog({
    controls: [control("b", { controls: [control("b-2"), control("b-1")] }), control("a")],
  });
  const withOrder = (order: string) =>
    ({
      id: "g",
      title: "G",
      "insert-controls": [{ order, "include-all": {} }],
    }) as unknown as ProfileGroup;
  const imports = [imported(source, { all: true })];
  const idsOf = (order: string) => {
    const body = bodyOf(merge(imports, { custom: { groups: [withOrder(order)] } } as Merge, looseParamPool(imports)));
    const controls = body.groups?.[0].controls ?? [];
    return [controls.map((item) => item.id), controls.find((item) => item.id === "b")?.controls?.map((item) => item.id)];
  };
  assert.deepEqual(idsOf("ascending"), [["a", "b"], ["b-1", "b-2"]]);
  assert.deepEqual(idsOf("descending"), [["b", "a"], ["b-2", "b-1"]]);
});

test("duplicate group ids from two imports stay two groups (PRR-044)", () => {
  const source = catalog({ groups: [group("g", { controls: [control("a")] })] });
  const imports = [imported(source, { all: true }), imported(source, { all: true })];
  const body = bodyOf(merge(imports, { "as-is": true }, looseParamPool(imports)));
  assert.equal(body.groups?.length, 2);
  assert.notEqual(body.groups?.[0], body.groups?.[1]);
});

test("PRR-032 a custom group copies links and parts from each included group in copy order", () => {
  const source = (name: string): Catalog =>
    catalog({
      groups: [
        group("g", {
          title: name,
          links: [{ href: `#${name}-link` }],
          parts: [{ name: "source", prose: name }],
          controls: [control(name)],
        }),
      ],
    });
  const customGroup = {
    id: "g",
    title: "Custom",
    links: [{ href: "#custom-link" }],
    parts: [{ name: "custom", prose: "custom" }],
    "insert-controls": [{ "include-all": {} }],
  } as unknown as ProfileGroup;
  const imports = [imported(source("first"), { all: true }), imported(source("second"), { all: true })];
  const result = merge(imports, { custom: { groups: [customGroup] } } as Merge, looseParamPool(imports));
  const [output] = result.body.groups ?? [];
  assert.deepEqual(output.links, [
    { href: "#custom-link" },
    { href: "#first-link" },
    { href: "#second-link" },
  ]);
  assert.deepEqual(output.parts, [
    { name: "custom", prose: "custom" },
    { name: "source", prose: "first" },
    { name: "source", prose: "second" },
  ]);
});

test("PRR-032 included groups with one id copy in document order and exclude an unincluded group", () => {
  const source = catalog({
    groups: [
      group("g", {
        title: "First",
        props: [{ name: "p", value: "first" }],
        controls: [control("a")],
      }),
      group("g", {
        title: "Excluded",
        props: [{ name: "p", value: "excluded" }],
        controls: [control("b")],
      }),
      group("g", {
        title: "Last",
        props: [{ name: "p", value: "last" }],
        controls: [control("c")],
      }),
    ],
  });
  const customGroup = {
    id: "g",
    title: "Custom",
    props: [{ name: "p", value: "custom" }],
    "insert-controls": [{ "include-all": {} }],
  } as unknown as ProfileGroup;
  const imports = [imported(source, { ids: ["a", "c"] })];
  const result = merge(imports, { custom: { groups: [customGroup] } } as Merge, looseParamPool(imports));
  const [output] = result.body.groups ?? [];
  assert.equal(output.title, "Last");
  assert.deepEqual(output.props, [
    { name: "p", value: "custom" },
    { name: "p", value: "first" },
    { name: "p", value: "last" },
  ]);
});

test("PRR-033 nested controls with equal ids keep their keep order in descending order", () => {
  const source = catalog({
    controls: [
      control("p", {
        controls: [
          control("x", { title: "First", controls: [control("a"), control("b")] }),
          control("x", { title: "Second", controls: [control("c"), control("d")] }),
        ],
      }),
    ],
  });
  const customGroup = {
    id: "g",
    title: "G",
    "insert-controls": [{ order: "descending", "include-all": {} }],
  } as unknown as ProfileGroup;
  const imports = [imported(source, { all: true })];
  const body = bodyOf(merge(imports, { custom: { groups: [customGroup] } } as Merge, looseParamPool(imports)));
  const [parent] = body.groups?.[0].controls ?? [];
  assert.deepEqual(parent.controls?.map((item) => item.title), ["First", "Second"]);
  assert.deepEqual(parent.controls?.[0].controls?.map((item) => item.id), ["b", "a"]);
  assert.deepEqual(parent.controls?.[1].controls?.map((item) => item.id), ["d", "c"]);
});
