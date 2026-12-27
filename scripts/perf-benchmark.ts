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
 * The runner of the OSCAL performance benchmark, draft 0.1 (https://github.com/cairn-proofs/oscal-perf-benchmark). It
 * writes a result file of `load`, `load-invalid` and `resolve-profile` in JSON and YAML. The rules are in the specs of
 * that repository, and the identifiers in this file, such as MEAS-005, name them.
 *
 * Usage, after `python3 scripts/inputs.py` in a checkout of the benchmark:
 *
 *   npm run bench:oscal -- --benchmark <checkout> [--out <file>]
 *
 * It measures the built package of `dist/`, with plain Node (MEAS-012). The parent process starts one child process at
 * a time, one for the times of a row and one for its memory (MEAS-005, MEAS-010, MEAS-013).
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

type Tool = typeof import("../src/v1/index.ts");
type Format = "json" | "yaml";
type Operation = "load" | "load-invalid" | "resolve-profile";

interface Entry {
  id: string;
  expected: {
    counts?: Record<string, number>;
    controls?: number;
    controlIdsSha256?: string;
    controlContents?: Record<string, number>;
  };
  files: Record<Format, { path?: string; sha256: string }>;
}

interface Listing {
  benchmarkVersion: string;
  source: { baseUrl: string };
  inputs: Entry[];
}

interface Row {
  operation: Operation;
  input: string;
  format: Format;
}

/** What the timing child gives. */
type Timing =
  | { outcome: "check-failed"; outcomeNote: string }
  | { outcome: "ok"; firstCallMs: number; batchSize: number; samplesMs: number[]; errorsReported?: number };

const FORMATS: Format[] = ["json", "yaml"];
const INVALID = ["catalog-invalid-early", "catalog-invalid-late", "catalog-invalid-many"];
const PROFILES = ["profile-low", "profile-moderate", "profile-high", "profile-privacy"];

const WARMUP_CALLS = 3;
const WARMUP_MS = 1000;
const SAMPLES = 20;
/** A batch of calls that are faster than this takes at least this time (MEAS-008). */
const MIN_BATCH_MS = 50;
/** The time that a new batch size aims at, above the minimum. */
const BATCH_MS = 60;

const now = () => Number(process.hrtime.bigint()) / 1e6; // milliseconds, monotonic (MEAS-011)
const sha256 = (data: Uint8Array | string) => createHash("sha256").update(data).digest("hex");

function listingOf(benchmark: string): Listing {
  return JSON.parse(fs.readFileSync(path.join(benchmark, "inputs", "inputs.json"), "utf8"));
}

function entryOf(listing: Listing, id: string): Entry {
  const entry = listing.inputs.find((input) => input.id === id);
  if (entry === undefined) throw new Error(`the input list has no input ${id}`);
  return entry;
}

/** The bytes of one input. Fails when they are not the listed bytes (INPUT-003). */
function inputBytes(benchmark: string, listing: Listing, id: string, format: Format): Uint8Array {
  const file = path.join(benchmark, "cache", `${id}.${format}`);
  const bytes = fs.readFileSync(file);
  if (sha256(bytes) !== entryOf(listing, id).files[format].sha256) {
    throw new Error(`${file}: the SHA-256 is not the one of the input list`);
  }
  return bytes;
}

// --- Checks --------------------------------------------------------------------------------------------------------

/** Adds to `totals` the items of each counted array at every depth of `value`, outside the member `skip`. */
function count(value: unknown, totals: Record<string, number>, skip?: string): void {
  if (Array.isArray(value)) {
    for (const item of value) count(item, totals, skip);
  } else if (typeof value === "object" && value !== null) {
    for (const [name, member] of Object.entries(value)) {
      if (name === skip) continue;
      if (Object.hasOwn(totals, name)) totals[name] += (member as unknown[]).length;
      count(member, totals, skip);
    }
  }
}

const zeros = (names: Record<string, number>) => Object.fromEntries(Object.keys(names).map((name) => [name, 0]));

/** The difference between two sets of counts, or `undefined` when they are equal. */
function differences(found: Record<string, number>, expected: Record<string, number>): string | undefined {
  const wrong = Object.keys(expected).filter((name) => found[name] !== expected[name]);
  if (wrong.length === 0) return undefined;
  return wrong.map((name) => `${found[name]} ${name}, not ${expected[name]}`).join("; ");
}

/** The check of a load (LOAD-002). Returns the reason of a failure. */
function loadFault(document: unknown, entry: Entry): string | undefined {
  const expected = entry.expected.counts!;
  const found = zeros(expected);
  count(document, found);
  const wrong = differences(found, expected);
  return wrong === undefined ? undefined : `the object model holds ${wrong}`;
}

interface Holder {
  id?: string;
  groups?: Holder[];
  controls?: Holder[];
}

function controlsOf(holder: Holder): Holder[] {
  return [
    ...(holder.groups ?? []).flatMap(controlsOf),
    ...(holder.controls ?? []).flatMap((control) => [control, ...controlsOf(control)]),
  ];
}

/** The check of a resolution (PROF-004, PROF-006). `selected` holds the identifiers that the profile names. */
function resolutionFault(document: unknown, entry: Entry, selected: Set<string>): string | undefined {
  const controls = controlsOf((document as { catalog: Holder }).catalog);
  const ids = [...new Set(controls.map((control) => control.id!))].sort();
  const contents = zeros(entry.expected.controlContents!);
  for (const control of controls) count(control, contents, "controls");
  const idsDiffer = sha256(ids.map((id) => `${id}\n`).join("")) !== entry.expected.controlIdsSha256;
  const wrong = differences(contents, entry.expected.controlContents!);
  if (controls.length === entry.expected.controls && !idsDiffer && wrong === undefined) return undefined;

  let note = `the resolved catalog holds ${controls.length} controls, and the input list gives ${entry.expected.controls}`;
  const extra = ids.filter((id) => !selected.has(id));
  // A control `ac-3` is the parent of the control enhancement `ac-3.14`.
  const parents = extra.filter((id) => [...selected].some((child) => child.startsWith(`${id}.`)));
  if (extra.length > 0 && parents.length === extra.length) {
    note +=
      `. The extra controls (${extra.join(", ")}) are parents of selected controls, which the binding includes, as ` +
      "req-with-parent-controls-none of the NIST specification states (oscal-perf-benchmark#14)";
  }
  return note;
}

// --- Calls ---------------------------------------------------------------------------------------------------------

interface Call {
  /** The timed call. Its result is the outcome of MEAS-014: the object model, or the error. */
  run: () => unknown;
  /** The check of an outcome (MEAS-002). Returns the reason of a failure. */
  fault: (outcome: unknown) => string | undefined;
}

/** Puts in memory what the operation of a row starts with, and gives its call. */
async function prepare(benchmark: string, row: Row): Promise<Call> {
  const tool: Tool = await import(new URL("../dist/v1/index.js", import.meta.url).href);
  const listing = listingOf(benchmark);
  const load = row.format === "json" ? tool.parse : tool.parseYaml;
  const entry = entryOf(listing, row.input);
  const bytes = inputBytes(benchmark, listing, row.input, row.format);
  const loadError = (outcome: unknown) =>
    outcome instanceof tool.OscalError ? `the tool gave an error: ${outcome.message}` : undefined;
  const caught = (op: () => unknown) => async () => {
    try {
      return await op();
    } catch (error) {
      if (error instanceof tool.OscalError) return error;
      throw error;
    }
  };

  if (row.operation === "load") {
    return { run: caught(() => load(bytes)), fault: (outcome) => loadError(outcome) ?? loadFault(outcome, entry) };
  }
  if (row.operation === "load-invalid") {
    return {
      run: caught(() => load(bytes)),
      fault: (outcome) => (outcome instanceof tool.ParseError ? undefined : "the tool accepts the invalid document"),
    };
  }

  const catalog = entryOf(listing, "catalog");
  const catalogBytes = inputBytes(benchmark, listing, "catalog", row.format);
  const catalogUrl = listing.source.baseUrl + catalog.files[row.format].path;
  const profile = load(bytes) as import("../src/v1/index.ts").ProfileDocument;
  const selected = new Set(
    profile.profile.imports.flatMap((item) => item["include-controls"] ?? []).flatMap((s) => s["with-ids"] ?? []),
  );
  // The runner removes the links to the other formats from the loaded profile (PROF-002).
  for (const resource of profile.profile["back-matter"]?.resources ?? []) {
    resource.rlinks = resource.rlinks?.filter((link) => link["media-type"]?.endsWith(`+${row.format}`)) as never;
  }
  const options = {
    baseUri: listing.source.baseUrl + entry.files[row.format].path,
    timestamp: "2026-01-01T00:00:00Z", // PROF-003
    resolver: (uri: string) => {
      if (uri !== catalogUrl) throw new Error(`the resolver got ${uri}`);
      return { bytes: catalogBytes, retrievalUri: uri };
    },
  };
  return {
    run: caught(() => tool.resolveProfile(profile, options)),
    fault: (outcome) => loadError(outcome) ?? resolutionFault(outcome, entry, selected),
  };
}

// --- Children ------------------------------------------------------------------------------------------------------

/** The first call, the check, the warm-up and the samples of one row (MEAS-002, MEAS-006 to MEAS-009). */
async function timing(call: Call, operation: Operation): Promise<Timing> {
  const collect = (globalThis as unknown as { gc: () => void }).gc;
  // This function holds the outcome of the first call, so that no later call runs with it in memory.
  const first = async () => {
    const start = now();
    const outcome = await call.run();
    const firstCallMs = now() - start;
    const failures = operation === "load-invalid" ? (outcome as { failures?: unknown[] }).failures : undefined;
    return { firstCallMs, fault: call.fault(outcome), errorsReported: failures?.length };
  };
  const { firstCallMs, fault, errorsReported } = await first();
  if (fault !== undefined) return { outcome: "check-failed", outcomeNote: fault };

  let calls = 0;
  const warmStart = now();
  while (calls < WARMUP_CALLS || now() - warmStart < WARMUP_MS) {
    await call.run();
    calls++;
  }
  const callMs = (now() - warmStart) / calls;
  let batchSize = callMs >= MIN_BATCH_MS ? 1 : Math.ceil(BATCH_MS / callMs);

  // Calls can get faster after the warm-up. A batch under the minimum of MEAS-008 starts the samples again, with a
  // larger batch.
  const samplesMs: number[] = [];
  while (samplesMs.length < SAMPLES) {
    collect();
    const start = now();
    for (let j = 0; j < batchSize; j++) await call.run();
    const batchMs = now() - start;
    if (batchMs < MIN_BATCH_MS) {
      batchSize = Math.ceil((BATCH_MS * batchSize) / batchMs);
      samplesMs.length = 0;
    } else {
      samplesMs.push(batchMs / batchSize);
    }
  }
  return { outcome: "ok", firstCallMs, batchSize, samplesMs, errorsReported };
}

/** The resident memory before and at the peak of one call (MEAS-013, MEAS-014). */
async function memory(call: Call): Promise<{ beforeBytes: number; peakBytes: number }> {
  const beforeBytes = process.memoryUsage.rss();
  const outcome = await call.run();
  const peakBytes = process.resourceUsage().maxRSS * 1024; // Node reports kilobytes.
  if (outcome === undefined) throw new Error("the call gave no outcome"); // Keeps the outcome until here.
  return { beforeBytes, peakBytes };
}

// --- Parent --------------------------------------------------------------------------------------------------------

/** The declarations of a row with the outcome `ok` (RSLT-003 to RSLT-005, RSLT-007, PROF-005). */
function declarations(operation: Operation) {
  const unchecked =
    "The binding does not check the constraints of level WARNING or lower, and it does not check the 8 constraints " +
    "that the pinned constraint manifest excludes as defective.";
  const resolution = " It checks the schema of the resolved catalog, and not its constraints.";
  return {
    checks: { duplicateKeys: "full", structure: "full", datatypes: "full", constraints: "partial" },
    checksNote: operation === "resolve-profile" ? unchecked + resolution : unchecked,
    lazy: false,
    threads: 1,
    ...(operation === "load-invalid" ? { errorMode: "all" } : {}),
  };
}

function child(benchmark: string, row: Row, measure: "time" | "memory"): unknown {
  const args = ["--expose-gc", fileURLToPath(import.meta.url), "--benchmark", benchmark, "--child", measure];
  args.push("--operation", row.operation, "--input", row.input, "--format", row.format);
  return JSON.parse(execFileSync(process.execPath, args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }));
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length / 2;
  return sorted.length % 2 ? sorted[Math.floor(middle)] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** The commit of the measured code, or `undefined` when the code differs from it. */
function commitOf(root: string): string | undefined {
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  const changed = git("status", "--porcelain", "--", "src", "scripts", "package.json", "package-lock.json");
  return changed === "" ? git("rev-parse", "HEAD") : undefined;
}

async function run(benchmark: string, out: string): Promise<void> {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const listing = listingOf(benchmark);
  const rows: Row[] = FORMATS.flatMap((format) => [
    { operation: "load" as const, input: "catalog", format },
    ...INVALID.map((input) => ({ operation: "load-invalid" as const, input, format })),
    ...PROFILES.map((input) => ({ operation: "resolve-profile" as const, input, format })),
  ]);
  // A wrong file stops the run before the first row.
  for (const row of rows) inputBytes(benchmark, listing, row.input, row.format);
  const commit = commitOf(root);

  const results: Array<Record<string, unknown>> = [];
  const loaded = new Set<Format>();
  for (const row of rows) {
    const head = { ...row, inputSha256: entryOf(listing, row.input).files[row.format].sha256 };
    const times = child(benchmark, row, "time") as Timing;
    let result: Record<string, unknown>;
    if (times.outcome === "check-failed") {
      result = { ...head, ...times };
    } else if (row.operation === "load-invalid" && !loaded.has(row.format)) {
      // LOAD-005
      result = { ...head, outcome: "check-failed", outcomeNote: "the load of the valid document fails" };
    } else {
      const { outcome, ...measured } = times;
      result = {
        ...head,
        outcome,
        ...declarations(row.operation),
        ...measured,
        medianMs: median(measured.samplesMs),
        memory: child(benchmark, row, "memory"),
      };
      if (row.operation === "load") loaded.add(row.format);
    }
    results.push(result);
    process.stderr.write(`${row.operation} ${row.input} ${row.format}: ${result.outcome}\n`);
  }

  const { name, version } = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const report = {
    benchmarkVersion: listing.benchmarkVersion,
    generatedAt: new Date().toISOString(),
    tool: { name, version, url: "https://github.com/cairn-proofs/oscal-bindings-typescript", commit },
    runtime: { language: "TypeScript", version: `Node.js ${process.versions.node}` },
    host: {
      os: `${os.type()} ${os.release()}`,
      arch: process.arch,
      cpu: os.cpus()[0].model,
      cores: os.cpus().length,
      memoryBytes: os.totalmem(),
    },
    results,
  };
  const text = `${JSON.stringify(report, null, 2)}\n`;

  const { Ajv } = await import("ajv");
  const schema = JSON.parse(fs.readFileSync(path.join(benchmark, "schema", "result.schema.json"), "utf8"));
  const validate = new Ajv({ allErrors: true, strict: false, validateFormats: false }).compile(schema);
  if (!validate(JSON.parse(text))) {
    throw new Error(`the result file does not conform to the result schema: ${JSON.stringify(validate.errors)}`);
  }
  fs.writeFileSync(out, text);
  process.stderr.write(`wrote ${out}\n`);
}

const { values } = parseArgs({
  options: {
    benchmark: { type: "string" },
    out: { type: "string", default: "docs/perf-benchmark-result.json" },
    child: { type: "string" },
    operation: { type: "string" },
    input: { type: "string" },
    format: { type: "string" },
  },
});
if (values.benchmark === undefined) throw new Error("give --benchmark <checkout of oscal-perf-benchmark>");
const benchmark = path.resolve(values.benchmark);
if (values.child === undefined) {
  await run(benchmark, values.out);
} else {
  const row = { operation: values.operation, input: values.input, format: values.format } as Row;
  const call = await prepare(benchmark, row);
  const result = values.child === "time" ? await timing(call, row.operation) : await memory(call);
  process.stdout.write(JSON.stringify(result));
}
