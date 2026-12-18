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
import { ResolutionError } from "../src/errors.ts";
import type { BackMatterResource, Catalog, Parameter, Profile } from "../src/generated/oscal.ts";
import { assemble } from "../src/profile-assembly.ts";
import type { MergeBody } from "../src/profile-merge.ts";
import type { ImportedCatalog } from "../src/profile-resolution.ts";

const metadata = {
  title: "test",
  "last-modified": "2024-01-02T03:04:05Z",
  version: "1",
  "oscal-version": "1.2.3",
};
const uuid = "00000000-0000-4000-8000-000000000001";
const timestamp = "2026-01-02T00:00:00Z";
const baseUri = "https://example.org/p/profile.json";
const profile = (overrides: Record<string, unknown> = {}): Profile =>
  ({
    uuid,
    metadata: { ...metadata, title: "P", ...(overrides.metadata as object | undefined) },
    imports: [{ href: "https://example.org/catalog.json", "include-all": {} }],
    ...overrides,
  }) as unknown as Profile;
const imported = (body: Record<string, unknown> = {}, sourceMetadata: Record<string, unknown> = {}): ImportedCatalog => {
  const catalog = { uuid, metadata: { ...metadata, ...sourceMetadata }, ...body } as Catalog;
  return { catalog, included: new Set(), parents: new Map() };
};
const run = (
  body: MergeBody,
  imports: ImportedCatalog[],
  profileValue: Profile = profile(),
  customParams: ReadonlySet<Parameter> = new Set(),
) => assemble(body, imports, profileValue, baseUri, timestamp, customParams);

const resource = (id: string, extra: Record<string, unknown> = {}): BackMatterResource =>
  ({ uuid: id, title: id, ...extra }) as BackMatterResource;

test("metadata holds exactly the profile title and version, the timestamp, the version, and the source", () => {
  const profileValue = profile({
    metadata: {
      ...metadata,
      title: "P",
      version: "2",
      props: [{ name: "other", value: "x" }],
      roles: [{ id: "r", title: "R" }],
    },
  });
  const catalog = run({}, [imported()], profileValue);
  assert.deepEqual(catalog.metadata, {
    title: "P",
    "last-modified": timestamp,
    version: "2",
    "oscal-version": "1.2.3",
    links: [{ rel: "source-profile", href: baseUri }],
  });
});

test("without a base URI the metadata holds the source-profile-uuid prop", () => {
  const catalog = assemble({}, [], profile(), undefined, timestamp, new Set());
  assert.deepEqual(catalog.metadata.props, [{ name: "source-profile-uuid", value: uuid }]);
  assert.equal(catalog.metadata.links, undefined);
});

test("roles and parties with keep always come from each import in order", () => {
  const role = (id: string, keep: boolean) => ({
    id,
    title: id,
    ...(keep ? { props: [{ name: "keep", value: "always" }] } : {}),
  });
  const party = (id: string, keep: boolean) => ({
    uuid: `00000000-0000-4000-8000-0000000000${id}`,
    ...(keep ? { props: [{ name: "keep", value: "always" }] } : {}),
  });
  const imports = [
    imported({}, { roles: [role("r1", true), role("r2", false)], parties: [party("01", true)] }),
    imported({}, { roles: [role("r3", true)], parties: [party("02", true), party("03", false)] }),
  ];
  const catalog = run({}, imports);
  assert.deepEqual(catalog.metadata.roles?.map((item) => item.id), ["r1", "r3"]);
  assert.deepEqual(catalog.metadata.parties?.map((item) => item.uuid), [
    "00000000-0000-4000-8000-000000000001",
    "00000000-0000-4000-8000-000000000002",
  ]);
});

test("the OSCAL version is the highest valid version, capped at the active release", () => {
  const lowProfile = profile({ metadata: { ...metadata, "oscal-version": "1.2.2" } });
  assert.equal(run({}, [imported({}, { "oscal-version": "1.2.1" })], lowProfile).metadata["oscal-version"], "1.2.2");
  const high = imported({}, { "oscal-version": "1.2.10" });
  assert.equal(run({}, [high]).metadata["oscal-version"], "1.2.3");
  const huge = imported({}, { "oscal-version": "1.999999999999999999999.0" });
  assert.equal(run({}, [huge]).metadata["oscal-version"], "1.2.3");
});

test("PRR-027 a version that is not three integers with no leading zero is skipped", () => {
  const version = (value: unknown, lower = "1.2.2") =>
    run({}, [imported({}, { "oscal-version": value })], profile({ metadata: { ...metadata, "oscal-version": lower } }))
      .metadata["oscal-version"];
  for (const skipped of ["1.2", "1.02.0", "1.0.0-rc2", "abc", 7, undefined]) {
    assert.equal(version(skipped), "1.2.2", String(skipped));
  }
  const none = profile({ metadata: { ...metadata, "oscal-version": "1.0.0-rc2" } });
  assert.equal(run({}, [imported({}, { "oscal-version": "abc" })], none).metadata["oscal-version"], "1.2.3");
  assert.equal(version("1.1.10", "1.1.9"), "1.1.10");
});

test("resources keep import order and replace in place", () => {
  const r1 = "00000000-0000-4000-8000-000000000011";
  const r2 = "00000000-0000-4000-8000-000000000012";
  const r3 = "00000000-0000-4000-8000-000000000013";
  const keep = { props: [{ name: "keep", value: "always" }] };
  const imports = [
    imported({ "back-matter": { resources: [resource(r1, { title: "first", ...keep }), resource(r2, keep)] } }),
    imported({
      "back-matter": {
        resources: [
          resource(r1, { title: "later" }),
          resource(r3, { title: "third", ...keep }),
        ],
      },
    }),
  ];
  const profileValue = profile({ "back-matter": { resources: [resource(r3, { title: "profile" })] } });
  const catalog = run({}, imports, profileValue);
  assert.deepEqual(
    catalog["back-matter"]?.resources?.map((item) => [item.uuid, item.title]),
    [
      [r1, "first"],
      [r2, r2],
      [r3, "third"],
    ],
  );
});

test("both resources with keep always let the later one replace the earlier", () => {
  const r1 = "00000000-0000-4000-8000-000000000011";
  const keep = { props: [{ name: "keep", value: "always" }] };
  const imports = [
    imported({ "back-matter": { resources: [resource(r1, { title: "first", ...keep })] } }),
    imported({ "back-matter": { resources: [resource(r1, { title: "later", ...keep })] } }),
  ];
  const catalog = run({}, imports);
  assert.deepEqual(catalog["back-matter"]?.resources?.map((item) => item.title), ["later"]);
});

test("pruning keeps params and resources that a control references", () => {
  const param = (id: string): Parameter => ({ id, label: id });
  const r1 = "00000000-0000-4000-8000-000000000011";
  const r2 = "00000000-0000-4000-8000-000000000012";
  const body = {
    params: [param("p1"), param("unused")],
    controls: [
      {
        id: "a",
        title: "A",
        parts: [{ name: "statement", prose: "Use {{ insert: param, p1 }} and #" + r1 }],
      },
    ],
    "back-matter": { resources: [resource(r1), resource(r2)] },
  } as unknown as MergeBody;
  const catalog = run(body, []);
  assert.deepEqual(catalog.params?.map((item) => item.id), ["p1"]);
  assert.deepEqual(catalog["back-matter"]?.resources?.map((item) => item.uuid), [r1]);
});

test("pruning removes an unused pair and uses the longest identifier", () => {
  const body: MergeBody = {
    params: [
      { id: "a", links: [{ href: "#b" }] },
      { id: "b", links: [{ href: "#a" }] },
      { id: "ac-1" },
      { id: "ac-10" },
    ],
    controls: [
      {
        id: "c",
        title: "C",
        parts: [{ name: "statement", prose: "#ac-10" }],
      },
    ],
  };
  const catalog = run(body, []);
  assert.deepEqual(catalog.params?.map((item) => item.id), ["ac-10"]);
});

test("a param of a custom group is a pruning root", () => {
  const own: Parameter = { id: "gp", label: "custom" };
  const body: MergeBody = {
    groups: [{ id: "g", title: "G", params: [own] }],
  };
  const catalog = run(body, [], profile(), new Set([own]));
  assert.deepEqual(catalog.groups?.[0].params?.map((param) => param.id), ["gp"]);
});

test("PRR-046.04 a kept group references the resource that its link names", () => {
  const r1 = "00000000-0000-4000-8000-000000000011";
  const body: MergeBody = {
    groups: [
      { id: "ac", title: "AC", links: [{ href: `#${r1}` }], controls: [{ id: "ac-1", title: "AC-1" }] },
    ],
    "back-matter": { resources: [resource(r1)] },
  } as MergeBody;
  const catalog = run(body, []);
  assert.deepEqual(catalog["back-matter"]?.resources?.map((item) => item.uuid), [r1]);
});

test("PRR-046.05 a group does not hold its params", () => {
  const r1 = "00000000-0000-4000-8000-000000000011";
  const body: MergeBody = {
    groups: [
      {
        id: "ac",
        title: "AC",
        params: [{ id: "gp", links: [{ href: `#${r1}` }] }],
        controls: [{ id: "ac-1", title: "AC-1" }],
      },
    ],
    "back-matter": { resources: [resource(r1)] },
  } as MergeBody;
  const catalog = run(body, []);
  assert.equal(catalog.groups?.[0].params, undefined);
  assert.equal(catalog["back-matter"], undefined);
});

test("an unreferenced param of an ordinary group is pruned", () => {
  const body: MergeBody = {
    groups: [{ id: "g", title: "G", params: [{ id: "gp" }], controls: [{ id: "a", title: "A" }] }],
  };
  const catalog = run(body, []);
  assert.equal(catalog.groups?.[0].params, undefined);
});

test("empty arrays go, and model order is written again", () => {
  const body: MergeBody = {
    controls: [{ id: "a", title: "A", props: [] }],
  };
  const catalog = run(body, []);
  assert.deepEqual(Object.keys(catalog), ["uuid", "metadata", "controls"]);
  assert.deepEqual(Object.keys(catalog.controls?.[0] ?? {}), ["id", "title"]);
});

test("a result that fails the schema is a ResolutionError", () => {
  const body = {
    controls: [{ id: "a", title: "A", params: [{ id: "p", select: { choice: ["x"] }, values: ["v"] }] }],
  } as unknown as MergeBody;
  assert.throws(
    () => run(body, []),
    (error: unknown) =>
      error instanceof ResolutionError && /the catalog that the profile .* resolves to is not valid/.test(error.message),
  );
});

test("PRR-030 a link or an insert marker in a custom group keeps its resource and its loose param", () => {
  const custom = {
    groups: [
      {
        id: "g",
        title: "G",
        links: [{ href: "#00000000-0000-4000-8000-000000000050", rel: "x" }],
        groups: [{ id: "h", title: "H", parts: [{ name: "p", prose: "{{ insert: param, lp }}" }] }],
      },
    ],
  };
  const profileValue = profile({
    merge: { custom },
    "back-matter": { resources: [resource("00000000-0000-4000-8000-000000000050")] },
  });
  const body = { params: [{ id: "lp", label: "L" }], groups: structuredClone(custom.groups) } as unknown as MergeBody;
  const catalog = run(body, [imported()], profileValue);
  assert.deepEqual(catalog.params?.map((param) => param.id), ["lp"]);
  assert.equal(catalog["back-matter"]?.resources?.length, 1);
});

test("a profile with no title or no metadata gives a ResolutionError, and not a TypeError", () => {
  const noTitle = profile({ metadata: { ...metadata, title: undefined } });
  assert.throws(() => run({}, [imported()], noTitle), ResolutionError);
  const noMetadata = { uuid, imports: [] } as unknown as Profile;
  assert.throws(() => run({}, [], noMetadata), ResolutionError);
});

test("PRR-046 a nested group is a pruning root with its own links, props and parts", () => {
  const r1 = "00000000-0000-4000-8000-000000000011";
  const r2 = "00000000-0000-4000-8000-000000000012";
  const r3 = "00000000-0000-4000-8000-000000000013";
  const body: MergeBody = {
    groups: [
      {
        id: "outer",
        title: "Outer",
        groups: [
          {
            id: "inner",
            title: "Inner",
            links: [{ href: `#${r1}` }],
            props: [{ name: "reference", value: `#${r2}` }],
            parts: [{ name: "statement", prose: `See #${r3}` }],
          },
        ],
      },
    ],
    "back-matter": { resources: [resource(r1), resource(r2), resource(r3)] },
  } as MergeBody;
  const catalog = run(body, []);
  assert.deepEqual(catalog["back-matter"]?.resources?.map((item) => item.uuid), [r1, r2, r3]);
});

test("PRR-038 a long run of # characters does not slow the reference scan by the number of identifiers", () => {
  const controls = Array.from({ length: 3000 }, (_, index) => ({ id: `c-${index}`, title: "t" }));
  const long = { id: "long", title: "t", parts: [{ name: "p", prose: "#".repeat(100_000) }] };
  const started = Date.now();
  run({ controls: [...controls, long] } as unknown as MergeBody, [imported()]);
  assert.ok(Date.now() - started < 2000);
});
