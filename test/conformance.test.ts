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

import fs from "node:fs";
import { after, test } from "node:test";
import { artifactPaths, ensureSpecArtifact } from "../scripts/spec-artifact.ts";
import { adapter } from "./support/adapter.ts";
import {
  checkListedIds,
  EXPECTED_FAILURES,
  isPendingCase,
  loadCorpus,
  runCase,
  runWithExpectation,
  unofferedReason,
} from "./support/runner.ts";

// A failed fetch or a failed hash check fails the run. It does not skip.
const corpus = loadCorpus(artifactPaths(await ensureSpecArtifact()).corpus);

test("expected-failures.json lists only cases of the pinned corpus", () => checkListedIds(EXPECTED_FAILURES, corpus.cases));

/** The ids of the cases that failed and that the list does not hold. A listed case that passes also counts. */
const failed: string[] = [];
for (const c of corpus.cases) {
  const reason = unofferedReason(c);
  if (reason !== undefined) {
    test(c.id, { skip: `the binding does not offer ${c.operation}: ${reason}` }, () => {});
    continue;
  }
  const owner = EXPECTED_FAILURES[c.id];
  if (isPendingCase(c)) {
    test(c.id, { skip: `the binding has no code for ${c.operation} yet, and ${owner} owns the case` }, () => {});
    continue;
  }
  test(c.id, async (t) => {
    if (owner !== undefined) t.diagnostic(`expected failure, owned by ${owner}`);
    try {
      await runWithExpectation(EXPECTED_FAILURES, c, () => runCase(adapter, corpus.dir, c));
    } catch (error) {
      failed.push(c.id);
      throw error;
    }
  });
}
// The binding checker reads this file (`--results`) to write `corpus` and `badge` of openspec/traceability.json.
const resultsFile = process.env.OSCAL_CORPUS_RESULTS;
if (resultsFile !== undefined && resultsFile !== "") {
  after(() => {
    fs.writeFileSync(resultsFile, `${JSON.stringify({ failed, expected: Object.keys(EXPECTED_FAILURES) }, null, 2)}\n`);
  });
}
