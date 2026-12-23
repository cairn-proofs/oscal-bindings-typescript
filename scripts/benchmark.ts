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

/**
 * Benchmarks parsing, serialization, validation, YAML and profile resolution, on the happy path and on the error path,
 * for speed and for memory.
 *
 * The inputs are the documents of the pinned spec artifact corpus, the NIST SP 800-53 rev5 catalog, and documents that
 * this file generates, so each run measures the same bytes. Each case checks its own outcome before it is timed, for
 * example that a valid input does not throw and that an invalid input throws an `OscalError`. A case that does the wrong
 * thing fails the run, so a number never describes the wrong work.
 *
 * The large inputs run after all other cases, so they do not change the heap that the other cases run in.
 *
 * Measures for each case:
 *
 * - Time: the median time of one operation, from many samples. Each sample is one batch of operations, so the clock
 *   resolution does not matter. `±%` is the relative standard deviation of the samples.
 * - Allocated: the bytes that one operation allocates on the V8 heap. This number is stable between runs, so it is
 *   the best signal for a small regression.
 * - Retained: the heap bytes that one parsed document keeps alive after a garbage collection. Parse of valid input only.
 *
 * `serialize` has no error path. It does not check its input, so no input of the contract makes it throw.
 *
 * Usage:
 *
 *   npm run bench                                  Print the results as Markdown.
 *   npm run bench -- --json tmp/bench.json         Also write the results as JSON.
 *   npm run bench -- --baseline tmp/base.json      Add the change from a saved run to each row.
 *   npm run bench -- --quick                       A short run, to check that the script works. Not for numbers.
 *
 * To measure a pull request: run with `--json tmp/base.json` on main, switch to the branch, and run again with
 * `--baseline tmp/base.json`. Run both on the same machine, with nothing else busy. Time moves with the machine, so
 * compare a time only to a run from the same machine. The allocation numbers do not move with the machine.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import v8 from "node:v8";
import vm from "node:vm";
import { OscalError } from "../src/errors.ts";
import { isValid, parse, parseCatalog, parseYaml } from "../src/parse.ts";
import { checkRemoteConstraints } from "../src/remote-constraints.ts";
import { serialize, serializeYaml } from "../src/serialize.ts";
import { validateElement } from "../src/validate-element.ts";
import { resolveProfile } from "../src/profile-resolution.ts";
import type { OscalDocument } from "../src/generated/oscal.ts";
import { artifactPaths, ensureSpecArtifact, SPEC_ARTIFACT_VERSION } from "./spec-artifact.ts";

/** The corpus documents of the eight document types, and the smallest valid document. */
const VALID = [
  "minimal-catalog",
  "mapping-collection",
  "profile",
  "component-definition",
  "assessment-plan",
  "plan-of-action-and-milestones",
  "assessment-results",
  "catalog",
  "system-security-plan",
] as const;

/** The corpus documents that `parse` must reject, from the cheapest failure to the most expensive one. */
const INVALID = [
  "not-json",
  "invalid-utf8",
  "unknown-root",
  "missing-required-field",
  "two-failures",
  "many-failures",
] as const;

/** The groups of the report, in the order of the tables. */
const GROUPS = [
  "Parse, valid input",
  "Serialize, valid input",
  "Parse, invalid input",
  "Validate",
  "YAML",
  "Resolve profile",
  "Large input",
] as const;

type Group = (typeof GROUPS)[number];

export interface Result {
  /** Stable key of the case, used to match a run against a baseline. */
  id: string;
  group: Group;
  name: string;
  /** Size of the input in bytes, or of the output for serialize. */
  bytes: number;
  /** Median microseconds for one operation. */
  medianUs: number;
  /** Relative standard deviation of the samples, in percent. */
  rsdPct: number;
  /** V8 heap bytes allocated by one operation. */
  allocatedBytes: number;
  /** Heap bytes that one result keeps alive. Only for parse of valid input. */
  retainedBytes?: number;
}

export interface Report {
  version: 1;
  generatedAt: string;
  commit: string | null;
  environment: { node: string; platform: string; cpu: string; specArtifact: string };
  settings: { samples: number; sampleMs: number };
  /** One-time costs of the first parse of a type, from one sample each, so rough. Names: catalog, then profile. */
  coldStartMs: { firstType: number; nextType: number };
  /** The peak resident set size of the whole process before the large inputs, in bytes. It includes the benchmark. */
  peakRssBytes: number;
  /** The same after the large inputs. A report of an earlier version of this script does not have it. */
  peakRssLargeBytes?: number;
  results: Result[];
}

// --- Measurement ---------------------------------------------------------------------------------------------------

// A forced collection needs `--expose-gc`. Turning it on from inside avoids a flag in every command that runs this file.
v8.setFlagsFromString("--expose-gc");
const gc = vm.runInNewContext("gc") as () => void;

const now = () => Number(process.hrtime.bigint()) / 1e3; // microseconds
const allocatedNow = () => v8.getHeapStatistics().total_allocated_bytes;
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

/** Holds results so the engine cannot drop them as dead code. */
// biome-ignore lint/correctness/noUnusedVariables: the code only writes `sink`, so that no result is dead code.
let sink: unknown;

interface Settings {
  samples: number;
  sampleMs: number;
  warmupMs: number;
}

/** Time and allocation of `op`. */
function measure(op: () => unknown, s: Settings): Pick<Result, "medianUs" | "rsdPct" | "allocatedBytes"> {
  // Warm up, so the optimizer has seen the code, and learn the size of a batch that takes about `sampleMs`.
  let iterations = 0;
  const warmStart = now();
  while (now() - warmStart < s.warmupMs * 1e3) {
    sink = op();
    iterations++;
  }
  const perOpUs = (now() - warmStart) / iterations;
  const batch = Math.max(1, Math.ceil((s.sampleMs * 1e3) / perOpUs));

  const times: number[] = [];
  const allocations: number[] = [];
  for (let i = 0; i < s.samples; i++) {
    gc(); // Start each sample from a clean heap, so a collection in the middle is rare.
    const allocatedBefore = allocatedNow();
    const start = now();
    for (let j = 0; j < batch; j++) sink = op();
    const elapsed = now() - start;
    allocations.push((allocatedNow() - allocatedBefore) / batch);
    times.push(elapsed / batch);
  }
  const mean = times.reduce((a, b) => a + b, 0) / times.length;
  const variance = times.reduce((a, b) => a + (b - mean) ** 2, 0) / times.length;
  return { medianUs: median(times), rsdPct: (Math.sqrt(variance) / mean) * 100, allocatedBytes: median(allocations) };
}

/** Time and allocation of an asynchronous `op`. */
async function measureAsync(
  op: () => Promise<unknown>,
  s: Settings,
): Promise<Pick<Result, "medianUs" | "rsdPct" | "allocatedBytes">> {
  let iterations = 0;
  const warmStart = now();
  while (now() - warmStart < s.warmupMs * 1e3) {
    sink = await op();
    iterations++;
  }
  const perOpUs = (now() - warmStart) / iterations;
  const batch = Math.max(1, Math.ceil((s.sampleMs * 1e3) / perOpUs));

  const times: number[] = [];
  const allocations: number[] = [];
  for (let i = 0; i < s.samples; i++) {
    gc();
    const allocatedBefore = allocatedNow();
    const start = now();
    for (let j = 0; j < batch; j++) sink = await op();
    const elapsed = now() - start;
    allocations.push((allocatedNow() - allocatedBefore) / batch);
    times.push(elapsed / batch);
  }
  const mean = times.reduce((a, b) => a + b, 0) / times.length;
  const variance = times.reduce((a, b) => a + (b - mean) ** 2, 0) / times.length;
  return { medianUs: median(times), rsdPct: (Math.sqrt(variance) / mean) * 100, allocatedBytes: median(allocations) };
}
/**
 * Heap bytes that one result of `op` keeps alive. One trial of a small document is below the noise of the heap
 * counter, so the number is the median of several trials that each keep many results.
 */
function retained(op: () => unknown, copies = 100, trials = 5): number {
  const perDocument: number[] = [];
  for (let t = 0; t < trials; t++) {
    gc();
    gc();
    const before = v8.getHeapStatistics().used_heap_size;
    const keep = Array.from({ length: copies }, op);
    gc();
    gc();
    const after = v8.getHeapStatistics().used_heap_size;
    sink = keep;
    perDocument.push((after - before) / copies);
  }
  return Math.max(0, median(perDocument));
}

// --- Cases ---------------------------------------------------------------------------------------------------------

interface Case {
  group: Group;
  name: string;
  bytes: number;
  op: () => unknown;
  /** Throws when the case does not do what its group says. Runs once, before the timing. */
  check: () => void;
  withRetained?: boolean;
  /** True when `op` returns a promise. */
  async?: boolean;
  /** A large input. It gets fewer samples, and its retained heap comes from one kept result for each trial. */
  large?: boolean;
}

function fail(message: string): never {
  throw new Error(`benchmark case is wrong: ${message}`);
}

function expectThrowsOscalError(label: string, op: () => unknown): void {
  try {
    op();
  } catch (error) {
    if (error instanceof OscalError) return;
    fail(`${label} threw ${String(error)}, not an OscalError`);
  }
  fail(`${label} did not throw`);
}

/** The NIST SP 800-53 rev5 catalog of usnistgov/oscal-content, at the commit that the corpus profile names. */
const NIST_BASE =
  "https://raw.githubusercontent.com/usnistgov/oscal-content/78650f02ad9321bb7b817846f8fbd4f2bcd620de/nist.gov/SP800-53/rev5/json";
const NIST_CATALOG_URL = `${NIST_BASE}/NIST_SP-800-53_rev5_catalog.json`;
const NIST_CATALOG_SHA256 = "01f37cf90ea99d92242c936cbfbdebcc338eef1f71454e2acac36cc56e9bc062";
const NIST_CATALOG_CACHE = path.resolve(".cache/nist-oscal-content", "NIST_SP-800-53_rev5_catalog.json");

/**
 * The bytes of the full NIST catalog (10 MB). The first run downloads the file into the cache. Each run checks the
 * sha256, so each run measures the same bytes. The file is not in the repository.
 */
async function ensureNistCatalog(): Promise<Uint8Array> {
  const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
  if (fs.existsSync(NIST_CATALOG_CACHE)) {
    const cached = new Uint8Array(fs.readFileSync(NIST_CATALOG_CACHE));
    if (sha256(cached) === NIST_CATALOG_SHA256) return cached;
    fs.rmSync(NIST_CATALOG_CACHE);
  }
  const response = await fetch(NIST_CATALOG_URL);
  if (!response.ok) fail(`the NIST catalog download gave HTTP ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (sha256(bytes) !== NIST_CATALOG_SHA256) fail("the downloaded NIST catalog does not match its sha256");
  fs.mkdirSync(path.dirname(NIST_CATALOG_CACHE), { recursive: true });
  fs.writeFileSync(NIST_CATALOG_CACHE, bytes);
  return bytes;
}

async function buildCases(): Promise<Case[]> {
  const { documents } = artifactPaths(await ensureSpecArtifact());
  const text = (kind: "valid" | "invalid", name: string) => fs.readFileSync(path.join(documents, kind, `${name}.json`), "utf8");
  const cases: Case[] = [];

  const valid = new Map(VALID.map((name) => [name, text("valid", name)]));
  for (const [name, input] of valid) {
    cases.push({
      group: "Parse, valid input",
      name,
      bytes: Buffer.byteLength(input),
      op: () => parse(input),
      check: () => void parse(input),
      withRetained: true,
    });
  }
  for (const compact of [false, true]) {
    for (const [name, input] of valid) {
      const document = parse(input) as OscalDocument;
      const output = serialize(document, { compact });
      cases.push({
        group: "Serialize, valid input",
        name: `${name}${compact ? " (compact)" : ""}`,
        bytes: Buffer.byteLength(output),
        op: () => serialize(document, { compact }),
        check: () => {
          if (typeof output !== "string" || output.length === 0) fail(`serialize of ${name} gave no text`);
        },
      });
    }
  }

  for (const name of INVALID) {
    // The invalid UTF-8 case must reach `parse` as bytes, because a JavaScript string cannot hold invalid UTF-8.
    const input: string | Uint8Array =
      name === "invalid-utf8"
        ? fs.readFileSync(path.join(documents, "invalid", `${name}.json`))
        : text("invalid", name);
    cases.push({
      group: "Parse, invalid input",
      name,
      bytes: typeof input === "string" ? Buffer.byteLength(input) : input.byteLength,
      op: () => tryParse(() => parse(input)),
      check: () => expectThrowsOscalError(name, () => parse(input)),
    });
  }
  // A well-formed document of the wrong type, and a document over the depth limit. Neither is in the corpus files above.
  const profile = valid.get("profile")!;
  cases.push({
    group: "Parse, invalid input",
    name: "wrong-document-type (parseCatalog on a profile)",
    bytes: Buffer.byteLength(profile),
    op: () => tryParse(() => parseCatalog(profile)),
    check: () => expectThrowsOscalError("wrong-document-type", () => parseCatalog(profile)),
  });
  const tooDeep = `${"[".repeat(300)}${"]".repeat(300)}`;
  cases.push({
    group: "Parse, invalid input",
    name: "over-depth-limit (300 levels)",
    bytes: tooDeep.length,
    op: () => tryParse(() => parse(tooDeep)),
    check: () => expectThrowsOscalError("over-depth-limit", () => parse(tooDeep)),
  });

  // The NIST example of the corpus (D17). The profile is the corpus document. The first row resolves it against the
  // full NIST catalog. The second row uses a small stand-in catalog with no control, which shows the fixed cost.
  const nistProfile = `${NIST_BASE}/NIST_SP-800-53_rev5_LOW-baseline_profile.json`;
  const nistInput = fs.readFileSync(
    path.join(documents, "resolution", "profile-nist-sp800-53-rev5-low-baseline.json"),
    "utf8",
  );
  const nistProfileDocument = parse(nistInput);
  const nistCatalogBytes = await ensureNistCatalog();
  const standInCatalog = new Uint8Array(fs.readFileSync(path.join(documents, "valid", "catalog.json")));
  const resolveNist = (catalog: Uint8Array) => () =>
    resolveProfile(nistProfileDocument, {
      baseUri: nistProfile,
      timestamp: "2026-01-02T00:00:00Z",
      resolver: (uri) => {
        if (uri !== NIST_CATALOG_URL) throw new Error(`the benchmark resolver got ${uri}`);
        return { bytes: catalog, retrievalUri: uri };
      },
    });
  const resolveCases: Array<[string, Uint8Array, boolean]> = [
    ["nist-rev5-low-baseline", nistCatalogBytes, true],
    ["nist-rev5-low-baseline (stand-in catalog, no control)", standInCatalog, false],
  ];
  for (const [name, catalog, mustHoldControls] of resolveCases) {
    const op = resolveNist(catalog);
    cases.push({
      group: "Resolve profile",
      name,
      bytes: catalog.byteLength,
      async: true,
      op,
      check: async () => {
        const result = await op();
        if (!("catalog" in result)) fail("resolveProfile gave no catalog");
        const held = JSON.stringify(result.catalog).includes('"id":"ac-1"');
        if (held !== mustHoldControls) fail(`${name}: the result ${held ? "holds" : "holds no"} control ac-1`);
      },
    });
  }
  cases.push(...validationCases(documents, nistCatalogBytes), ...yamlCases(documents));
  return cases;
}

/** The size of the JSON text of a value. */
const jsonBytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));

/**
 * `isValid`, `validateElement` and `checkRemoteConstraints`. `isValid` stops at the first fault, so the difference from
 * `parse` on the same invalid input is the cost of the failure report.
 */
function validationCases(documents: string, nistCatalog: Uint8Array): Case[] {
  const read = (...segments: string[]) => fs.readFileSync(path.join(documents, ...segments), "utf8");
  const cases: Case[] = [];
  const documentCases: Array<["valid" | "invalid", string]> = [
    ["valid", "catalog"],
    ["valid", "system-security-plan"],
    ["invalid", "missing-required-field"],
    ["invalid", "many-failures"],
  ];
  for (const [kind, name] of documentCases) {
    const input = read(kind, `${name}.json`);
    cases.push({
      group: "Validate",
      name: `isValid ${name}`,
      bytes: Buffer.byteLength(input),
      op: () => isValid(input),
      check: () => {
        if (isValid(input) !== (kind === "valid")) fail(`isValid of ${name} gave the wrong result`);
      },
    });
  }

  // The first control of the NIST catalog (AC-1) is a real element. The faulty ones are generated.
  const control = JSON.parse(new TextDecoder().decode(nistCatalog)).catalog.groups[0].controls[0] as unknown;
  const elements: Array<[string, unknown, number]> = [
    ["control", control, 0],
    ["control with 1 fault", { id: "ac-1" }, 1],
    ["control with 100 faults", { id: "ac-1", title: "t", props: Array.from({ length: 100 }, () => ({ name: "x" })) }, 100],
  ];
  for (const [name, element, faults] of elements) {
    cases.push({
      group: "Validate",
      name: `validateElement ${name}`,
      bytes: jsonBytes(element),
      op: () => validateElement("control", element),
      check: () => {
        const result = validateElement("control", element);
        if (result.failures.length !== faults) fail(`${name} gave ${result.failures.length} faults`);
      },
    });
  }

  const plan = JSON.parse(read("resolution", "ssp-remote-satisfied.json")) as OscalDocument;
  const target = new Uint8Array(fs.readFileSync(path.join(documents, "resolution", "ssp-leveraged-remote-key.json")));
  const check = () =>
    checkRemoteConstraints(plan, { strict: true, resolver: (uri) => ({ bytes: target, retrievalUri: uri }) });
  cases.push({
    group: "Validate",
    name: "checkRemoteConstraints (one remote target)",
    bytes: jsonBytes(plan),
    async: true,
    op: check,
    check: async () => {
      const failures = await check();
      if (failures.length !== 0) fail(`checkRemoteConstraints gave ${failures.length} failures`);
    },
  });
  return cases;
}

/** `parseYaml` and `serializeYaml` on the YAML documents of the corpus. */
function yamlCases(documents: string): Case[] {
  return ["catalog", "system-security-plan"].flatMap((name): Case[] => {
    const input = fs.readFileSync(path.join(documents, "valid", `${name}.yaml`), "utf8");
    const document = parseYaml(input);
    const output = serializeYaml(document);
    return [
      {
        group: "YAML",
        name: `parseYaml ${name}`,
        bytes: Buffer.byteLength(input),
        op: () => parseYaml(input),
        check: () => void parseYaml(input),
      },
      {
        group: "YAML",
        name: `serializeYaml ${name}`,
        bytes: Buffer.byteLength(output),
        op: () => serializeYaml(document),
        check: () => void parseYaml(output),
      },
    ];
  });
}

// --- Large inputs --------------------------------------------------------------------------------------------------

/** The fault counts and the item counts of the generated documents. */
const FAULT_COUNTS = [1_000, 10_000];
const ITEMS = 20_000;

const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const METADATA = { title: "t", "last-modified": "2026-01-02T00:00:00Z", version: "1", "oscal-version": "1.2.3" };
const items = <T>(count: number, make: (i: number) => T): T[] => Array.from({ length: count }, (_, i) => make(i));

/**
 * The full NIST catalog, documents with many faults, and catalogs with a shape that once made a profile resolution
 * take quadratic time. With a linear resolution, each of the last cases takes well under a second.
 */
async function buildLargeCases(): Promise<Case[]> {
  const nist = new TextDecoder().decode(await ensureNistCatalog());
  const bytes = Buffer.byteLength(nist);
  const document = parse(nist) as OscalDocument;
  const cases: Case[] = [
    {
      group: "Large input",
      name: "parse, NIST rev5 catalog",
      bytes,
      op: () => parse(nist),
      check: () => void parse(nist),
      withRetained: true,
    },
    {
      group: "Large input",
      name: "isValid, NIST rev5 catalog",
      bytes,
      op: () => isValid(nist),
      check: () => {
        if (!isValid(nist)) fail("isValid rejects the NIST catalog");
      },
    },
    {
      group: "Large input",
      name: "serialize, NIST rev5 catalog",
      bytes: Buffer.byteLength(serialize(document)),
      op: () => serialize(document),
      check: () => void serialize(document),
    },
  ];

  for (const count of FAULT_COUNTS) {
    // Each prop has no `value`, so each one is one fault.
    const input = JSON.stringify({
      catalog: { uuid: uuid(0), metadata: { ...METADATA, props: items(count, () => ({ name: "x" })) } },
    });
    const label = `${count.toLocaleString("en-US")} faults`;
    cases.push(
      {
        group: "Large input",
        name: `parse, ${label}`,
        bytes: Buffer.byteLength(input),
        op: () => tryParse(() => parse(input)),
        check: () => {
          const error = tryParse(() => parse(input)) as { failures?: unknown[] };
          if (error.failures?.length !== count) fail(`${label}: parse gave ${error.failures?.length} faults`);
        },
      },
      {
        group: "Large input",
        name: `isValid, ${label}`,
        bytes: Buffer.byteLength(input),
        op: () => isValid(input),
        check: () => {
          if (isValid(input)) fail(`${label}: isValid accepts the input`);
        },
      },
    );
  }

  const profile = (merge: unknown) =>
    parse(
      JSON.stringify({
        profile: { uuid: uuid(1), metadata: METADATA, imports: [{ href: "catalog.json", "include-all": {} }], merge },
      }),
    );
  const count = ITEMS.toLocaleString("en-US");
  // Each shape also tests its result, so a case that skips the work that it is for fails the run.
  type Resolved = { groups?: Array<{ props?: unknown[] }>; "back-matter"?: { resources?: unknown[] } };
  const shapes: Array<[string, unknown, unknown, (catalog: Resolved) => boolean]> = [
    [
      `${count} resources`,
      // The prop keeps a resource that nothing references.
      { "back-matter": { resources: items(ITEMS, (i) => ({ uuid: uuid(i + 2), title: "r", props: [{ name: "keep", value: "always" }] })) } },
      { "as-is": true },
      (catalog) => catalog["back-matter"]?.resources?.length === ITEMS,
    ],
    [
      `${count} empty groups, as-is`,
      { groups: items(ITEMS, () => ({ title: "g" })) },
      { "as-is": true },
      (catalog) => catalog.groups === undefined,
    ],
    [
      `${count} groups of one id, custom merge`,
      // Only an included group gives its props. The prop keeps a group that has no control.
      { groups: items(ITEMS, () => ({ id: "g", title: "g", props: [{ name: "keep", value: "always" }] })) },
      { custom: { groups: [{ id: "g", title: "g" }] } },
      (catalog) => catalog.groups?.[0]?.props?.length === ITEMS,
    ],
  ];
  for (const [shape, content, merge, holds] of shapes) {
    const catalog = new TextEncoder().encode(
      JSON.stringify({ catalog: { uuid: uuid(0), metadata: METADATA, ...(content as object) } }),
    );
    const resolved = profile(merge);
    const op = () =>
      resolveProfile(resolved, {
        baseUri: "https://example.org/profile.json",
        timestamp: "2026-01-02T00:00:00Z",
        resolver: (uri) => ({ bytes: catalog, retrievalUri: uri }),
      });
    cases.push({
      group: "Large input",
      name: `resolveProfile, ${shape}`,
      bytes: catalog.byteLength,
      async: true,
      op,
      check: async () => {
        const result = await op();
        if (!("catalog" in result)) fail(`${shape}: resolveProfile gave no catalog`);
        if (!holds(result.catalog as Resolved)) fail(`${shape}: the result does not hold what the shape expects`);
      },
    });
  }
  return cases.map((c) => ({ ...c, large: true }));
}

/** Runs an operation that is expected to throw. The throw is part of the cost, so it stays inside the timing. */
function tryParse(op: () => unknown): unknown {
  try {
    return op();
  } catch (error) {
    return error;
  }
}

// --- Cold start ----------------------------------------------------------------------------------------------------

/**
 * The first parse of a document type compiles the fail-fast and the collecting validator of that type, so it costs
 * much more than every later call. The second number is the first parse of another type, which shows what each further
 * type adds once the shared parts of the schema are compiled.
 */
async function coldStart(): Promise<Report["coldStartMs"]> {
  const { documents } = artifactPaths(await ensureSpecArtifact());
  const read = (name: string) => fs.readFileSync(path.join(documents, "valid", `${name}.json`), "utf8");
  const first = read("catalog");
  const next = read("profile");
  let start = now();
  parse(first);
  const firstType = (now() - start) / 1e3;
  start = now();
  parse(next);
  const nextType = (now() - start) / 1e3;
  return { firstType, nextType };
}

// --- Report --------------------------------------------------------------------------------------------------------

function gitCommit(): string | null {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
}

const fmtTime = (us: number) => (us >= 1000 ? `${(us / 1000).toFixed(2)} ms` : `${us.toFixed(us >= 100 ? 0 : 1)} µs`);
const fmtBytes = (n: number) =>
  n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MiB` : n >= 1024 ? `${(n / 1024).toFixed(1)} KiB` : `${Math.round(n)} B`;
const fmtRate = (r: Result) => `${(r.bytes / r.medianUs).toFixed(1)} MB/s`; // bytes per microsecond equals MB per second
const fmtOps = (us: number) => Math.round(1e6 / us).toLocaleString("en-US");

/** The change of `now` from `before`, in percent. A change over `limit` is bold. */
function delta(now: number, before: number | undefined, limit: number): string {
  if (before === undefined || before === 0) return "n/a";
  const pct = ((now - before) / before) * 100;
  const text = `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%`;
  return Math.abs(pct) > limit ? `**${text}**` : text;
}

/** Allocation does not vary between runs on one build, so a small change is a real change. */
const ALLOCATION_LIMIT_PCT = 2;
/** The first-call times and the peak memory come from one sample each, so only a large change is bold. */
const COLD_LIMIT_PCT = 50;

export function renderMarkdown(report: Report, baseline?: Report, threshold = 10): string {
  const out: string[] = [];
  const base = new Map(baseline?.results.map((r) => [r.id, r]));
  const e = report.environment;
  out.push(`Node ${e.node} on ${e.platform}, ${e.cpu}. Spec artifact ${e.specArtifact}.`);
  if (baseline) {
    const b = baseline.environment;
    out.push(`Baseline: ${baseline.commit ?? "unknown commit"}, this run: ${report.commit ?? "unknown commit"}.`);
    if (b.node !== e.node || b.cpu !== e.cpu || b.platform !== e.platform || b.specArtifact !== e.specArtifact) {
      out.push(`**The baseline ran in another environment** (Node ${b.node}, ${b.cpu}). Compare its times with care.`);
    }
    out.push(
      `A change is bold when it is real and not noise. A time change is bold when it is over ${threshold}% and over the ` +
        `spread (±%) of both runs together. An allocation change is bold when it is over ${ALLOCATION_LIMIT_PCT}%.`,
    );
  }
  for (const group of GROUPS) {
    const rows = report.results.filter((r) => r.group === group);
    const hasRetained = rows.some((r) => r.retainedBytes !== undefined);
    const noThroughput = group !== "Parse, valid input" && group !== "Serialize, valid input" && group !== "YAML";
    const header = ["Case", "Size", "Median", "Ops/s", ...(noThroughput ? [] : ["Throughput"]), "±%", "Allocated/op"];
    if (hasRetained) header.push("Retained/doc");
    if (baseline) header.push("Δ time", "Δ allocated");
    out.push("", `### ${group}`, "", `| ${header.join(" | ")} |`, `|${header.map((_, i) => (i === 0 ? "---" : "---:")).join("|")}|`);
    for (const r of rows) {
      const b = base.get(r.id);
      const cells = [
        r.name,
        fmtBytes(r.bytes),
        fmtTime(r.medianUs),
        fmtOps(r.medianUs),
        ...(noThroughput ? [] : [fmtRate(r)]),
        r.rsdPct.toFixed(1),
        fmtBytes(r.allocatedBytes),
      ];
      if (hasRetained) cells.push(r.retainedBytes === undefined ? "" : fmtBytes(r.retainedBytes));
      if (baseline) {
        const noise = (b?.rsdPct ?? 0) + r.rsdPct;
        cells.push(delta(r.medianUs, b?.medianUs, Math.max(threshold, noise)), delta(r.allocatedBytes, b?.allocatedBytes, ALLOCATION_LIMIT_PCT));
      }
      out.push(`| ${cells.join(" | ")} |`);
    }
  }
  const cold = report.coldStartMs;
  const coldBase = baseline?.coldStartMs;
  out.push(
    "",
    "### First call and process memory",
    "",
    "| Measure | Value |" + (baseline ? " Δ |" : ""),
    "|---|---:|" + (baseline ? "---:|" : ""),
    `| First parse in the process (catalog, compiles its validators) | ${cold.firstType.toFixed(1)} ms |` +
      (baseline ? ` ${delta(cold.firstType, coldBase?.firstType, COLD_LIMIT_PCT)} |` : ""),
    `| First parse of a second document type (profile) | ${cold.nextType.toFixed(1)} ms |` +
      (baseline ? ` ${delta(cold.nextType, coldBase?.nextType, COLD_LIMIT_PCT)} |` : ""),
    `| Peak resident memory of the process, before the large inputs | ${fmtBytes(report.peakRssBytes)} |` +
      (baseline ? ` ${delta(report.peakRssBytes, baseline.peakRssBytes, COLD_LIMIT_PCT)} |` : ""),
    `| Peak resident memory of the process, after the large inputs | ${fmtBytes(report.peakRssLargeBytes ?? 0)} |` +
      (baseline ? ` ${delta(report.peakRssLargeBytes ?? 0, baseline.peakRssLargeBytes, COLD_LIMIT_PCT)} |` : ""),
    "",
    "Allocated/op is the V8 heap that one call allocates. Retained/doc is the heap that one parsed document keeps after a " +
      "garbage collection. Peak resident memory covers the whole process, including this script. `serialize` has no error path.",
  );
  return out.join("\n");
}

// --- Main ----------------------------------------------------------------------------------------------------------

export async function runBenchmark(quick: boolean): Promise<Report> {
  const settings: Settings = quick ? { samples: 3, sampleMs: 10, warmupMs: 20 } : { samples: 20, sampleMs: 50, warmupMs: 300 };
  // Cold start must come first. Every later call finds the validators already compiled.
  const coldStartMs = await coldStart();
  const results: Result[] = [];
  const run = async (cases: Case[]) => {
    for (const c of cases) await c.check();
    const caseSettings = (c: Case) => (c.large ? { ...settings, samples: Math.min(settings.samples, 7) } : settings);
    for (const c of cases) {
      const m = c.async
        ? await measureAsync(c.op as () => Promise<unknown>, caseSettings(c))
        : measure(c.op, caseSettings(c));
      results.push({
        id: `${c.group}/${c.name}`,
        group: c.group,
        name: c.name,
        bytes: c.bytes,
        ...m,
        ...(c.withRetained ? { retainedBytes: c.large ? retained(c.op, 1, 3) : retained(c.op) } : {}),
      });
      process.stderr.write(`  ${c.group}: ${c.name}\n`);
    }
  };
  await run(await buildCases());
  const peakRssBytes = process.resourceUsage().maxRSS * 1024; // Node reports kilobytes.
  await run(await buildLargeCases());
  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    commit: gitCommit(),
    environment: {
      node: process.versions.node,
      platform: `${process.platform} ${process.arch}`,
      cpu: os.cpus()[0]?.model ?? "unknown cpu",
      specArtifact: SPEC_ARTIFACT_VERSION,
    },
    settings: { samples: settings.samples, sampleMs: settings.sampleMs },
    coldStartMs,
    peakRssBytes,
    peakRssLargeBytes: process.resourceUsage().maxRSS * 1024,
    results,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { values } = parseArgs({
    options: {
      json: { type: "string" },
      baseline: { type: "string" },
      threshold: { type: "string", default: "10" },
      quick: { type: "boolean", default: false },
    },
  });
  const baseline = values.baseline ? (JSON.parse(fs.readFileSync(values.baseline, "utf8")) as Report) : undefined;
  if (baseline && baseline.version !== 1) throw new Error(`${values.baseline}: unknown report version ${baseline.version}`);
  const report = await runBenchmark(values.quick);
  if (values.json) {
    fs.mkdirSync(path.dirname(path.resolve(values.json)), { recursive: true });
    fs.writeFileSync(values.json, `${JSON.stringify(report, null, 2)}\n`);
    process.stderr.write(`wrote ${values.json}\n`);
  }
  console.log(renderMarkdown(report, baseline, Number(values.threshold)));
}
