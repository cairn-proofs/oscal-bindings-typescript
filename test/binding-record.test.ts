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
 * The traceability record holds the pin of the binding, the sticker of the README shows the record, and the binding
 * checker of the pinned archive accepts the record (SRF-016, SRF-017, SRF-019, SRF-021).
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  archivePath,
  artifactPaths,
  ensureSpecArtifact,
  SPEC_ARTIFACT_SHA256,
  SPEC_ARTIFACT_URL,
} from "../scripts/spec-artifact.ts";
const RECORD = "openspec/traceability.json";
interface TraceabilityRecord {
  pin: { archive: string; sha256: string };
  corpus?: { cases: number; failed: string[]; expected: string[] };
}
const record = (): TraceabilityRecord => JSON.parse(fs.readFileSync(RECORD, "utf8")) as TraceabilityRecord;
const paths = artifactPaths(await ensureSpecArtifact());
test("pin.archive is the release URL, and the sha256 of the cached archive, pin.sha256 and SPEC_ARTIFACT_SHA256 are one value", () => {
  const { pin } = record();
  assert.equal(pin.archive, SPEC_ARTIFACT_URL);
  const archive = archivePath();
  assert.ok(fs.existsSync(archive), `${archive} does not exist`);
  const actual = createHash("sha256").update(fs.readFileSync(archive)).digest("hex");
  assert.equal(pin.sha256, SPEC_ARTIFACT_SHA256, "pin.sha256 differs from SPEC_ARTIFACT_SHA256");
  assert.equal(actual, pin.sha256, `the sha256 of ${archive} differs from pin.sha256`);
});
/** The files under `dir`, as paths from the root of the repository. */
function filesUnder(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    return entry.isDirectory() ? filesUnder(file) : [file];
  });
}
test("the repository has no spec-pin.json, and no file of scripts/ or test/ names it, except this file", () => {
  assert.equal(fs.existsSync("spec-pin.json"), false);
  const self = path.join("test", path.basename(import.meta.filename));
  const naming = [...filesUnder("scripts"), ...filesUnder("test")]
    .filter((file) => file !== self)
    .filter((file) => fs.readFileSync(file).includes("spec-pin"));
  assert.deepEqual(naming, []);
});
test("the first badge of the README badge row is the sticker of docs/sticker.md for the main branch of this repository", () => {
  const readme = fs.readFileSync("README.md", "utf8");
  const row = /<p align="center">([\s\S]*?)<\/p>/.exec(readme);
  assert.ok(row, "the README has no centered badge row");
  const first = /<a href="([^"]*)"><img alt="([^"]*)" src="([^"]*)">/.exec(row[1]);
  assert.ok(first, "the badge row has no badge");
  const recordUrl = encodeURIComponent(
    "https://raw.githubusercontent.com/cairn-proofs/oscal-bindings-typescript/main/openspec/traceability.json",
  );
  assert.equal(first[1], "https://github.com/cairn-proofs/oscal-bindings-specs");
  assert.equal(first[2], "oscal-bindings-specs");
  assert.equal(
    first[3],
    `https://img.shields.io/badge/dynamic/json?url=${recordUrl}&query=%24.badge&label=oscal-bindings-specs`,
  );
});
test("corpus of the record has the number of cases of the pinned corpus, no failed case, and the expected failures of the list", () => {
  const { corpus } = record();
  assert.ok(corpus, "the record has no corpus");
  const cases = (JSON.parse(fs.readFileSync(paths.cases, "utf8")) as { cases: unknown[] }).cases;
  const listed = Object.keys(
    JSON.parse(fs.readFileSync("test/conformance/expected-failures.json", "utf8")) as Record<string, string>,
  );
  assert.equal(corpus.cases, cases.length);
  assert.deepEqual(corpus.failed, []);
  assert.deepEqual([...corpus.expected].sort(), [...listed].sort());
});
test("the binding checker of the pinned archive accepts the record", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oscal-checker-"));
  try {
    execFileSync("tar", ["-xzf", archivePath(), "-C", dir]);
    const [top] = fs.readdirSync(dir);
    const store = path.join(dir, top);
    try {
      execFileSync("node", [path.join(store, "templates/binding/bin/check-binding.mjs"), "--contract-store", store], {
        encoding: "utf8",
        stdio: "pipe",
      });
    } catch (error) {
      const failure = error as { stdout?: string; stderr?: string };
      assert.fail(`the binding checker failed:\n${failure.stdout ?? ""}${failure.stderr ?? ""}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
