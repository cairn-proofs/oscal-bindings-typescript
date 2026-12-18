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
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { archivePath, ensureSpecArtifact, type Pin, SpecArtifactError } from "../scripts/spec-artifact.ts";

/** Builds a small archive with the layout of the spec artifact, and a pin for it. */
function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "spec-artifact-test-"));
  const top = "oscal-bindings-specs-9.9.9+oscal.1.2.3";
  fs.mkdirSync(path.join(dir, top, "manifest"), { recursive: true });
  fs.writeFileSync(path.join(dir, top, "VERSION"), "9.9.9+oscal.1.2.3\n");
  fs.writeFileSync(path.join(dir, top, "manifest", "names.json"), "{}\n");
  fs.writeFileSync(path.join(dir, top, "manifest", "unused.json"), "{}\n");
  const archive = path.join(dir, "a.tar.gz");
  execFileSync("tar", ["-czf", archive, "-C", dir, top]);
  const bytes = fs.readFileSync(archive);
  const pin: Pin = {
    version: "9.9.9+oscal.1.2.3",
    url: "https://example.invalid/a.tar.gz",
    sha256: createHash("sha256").update(bytes).digest("hex"),
    top,
    members: ["VERSION", "manifest/names.json"],
  };
  return { dir, bytes, pin, cacheRoot: path.join(dir, "cache") };
}

test("a miss downloads once, extracts only the named members, and a hit makes no network call", async () => {
  const { bytes, pin, cacheRoot } = fixture();
  let calls = 0;
  const download = async () => {
    calls += 1;
    return bytes;
  };
  const root = await ensureSpecArtifact({ pin, cacheRoot, download });
  assert.equal(calls, 1);
  assert.equal(fs.readFileSync(path.join(root, "VERSION"), "utf8"), "9.9.9+oscal.1.2.3\n");
  assert.ok(fs.existsSync(path.join(root, "manifest", "names.json")));
  assert.ok(!fs.existsSync(path.join(root, "manifest", "unused.json")));
  assert.deepEqual(fs.readFileSync(archivePath(cacheRoot)), bytes);

  const again = await ensureSpecArtifact({
    pin,
    cacheRoot,
    download: async () => assert.fail("a cache hit must not download"),
  });
  assert.equal(again, root);
});

test("a sha256 mismatch fails and publishes nothing", async () => {
  const { bytes, pin, cacheRoot } = fixture();
  const changed = Buffer.concat([bytes, Buffer.from([0])]);
  await assert.rejects(
    ensureSpecArtifact({ pin, cacheRoot, download: async () => changed }),
    (error: unknown) => error instanceof SpecArtifactError && /sha256 mismatch/.test(error.message),
  );
  assert.ok(!fs.existsSync(cacheRoot) || fs.readdirSync(cacheRoot).length === 0);
});

test("a fetch failure fails and publishes nothing", async () => {
  const { pin, cacheRoot } = fixture();
  await assert.rejects(
    ensureSpecArtifact({
      pin,
      cacheRoot,
      download: async () => {
        throw new SpecArtifactError("cannot download: HTTP 404");
      },
    }),
    SpecArtifactError,
  );
  assert.ok(!fs.existsSync(cacheRoot));
});

test("a member that is not in the archive fails and publishes nothing", async () => {
  const { bytes, pin, cacheRoot } = fixture();
  const missing = { ...pin, members: [...pin.members, "manifest/absent.json"] };
  await assert.rejects(ensureSpecArtifact({ pin: missing, cacheRoot, download: async () => bytes }), SpecArtifactError);
  assert.deepEqual(fs.readdirSync(cacheRoot), []);
});

test("parallel misses publish once and never remove a published directory", async () => {
  const { bytes, pin, cacheRoot } = fixture();
  const download = async () => bytes;
  const roots = await Promise.all(Array.from({ length: 8 }, () => ensureSpecArtifact({ pin, cacheRoot, download })));
  assert.equal(new Set(roots).size, 1);
  for (const root of roots) assert.ok(fs.existsSync(path.join(root, "manifest", "names.json")));
  assert.deepEqual(fs.readdirSync(cacheRoot).sort(), ["archive.tar.gz", path.basename(roots[0])].sort());
});

test("a complete directory with no archive file is a miss", async () => {
  const { bytes, pin, cacheRoot } = fixture();
  const root = await ensureSpecArtifact({ pin, cacheRoot, download: async () => bytes });
  fs.rmSync(archivePath(cacheRoot));
  const directories = () =>
    fs
      .readdirSync(cacheRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
  const before = directories();
  let calls = 0;
  const again = await ensureSpecArtifact({
    pin,
    cacheRoot,
    download: async () => {
      calls += 1;
      return bytes;
    },
  });
  assert.equal(calls, 1);
  assert.equal(again, root);
  assert.deepEqual(directories(), before);
  assert.deepEqual(fs.readFileSync(archivePath(cacheRoot)), bytes);
});

test("an archive file with other bytes is a miss and is replaced", async () => {
  const { bytes, pin, cacheRoot } = fixture();
  await ensureSpecArtifact({ pin, cacheRoot, download: async () => bytes });
  fs.writeFileSync(archivePath(cacheRoot), "another pin");
  let calls = 0;
  const root = await ensureSpecArtifact({
    pin,
    cacheRoot,
    download: async () => {
      calls += 1;
      return bytes;
    },
  });
  assert.equal(calls, 1);
  assert.deepEqual(fs.readFileSync(archivePath(cacheRoot)), bytes);
  assert.ok(fs.existsSync(path.join(root, ".complete")));
});

test("a complete cache folder that was built with another list of members is not reused", async () => {
  const { bytes, pin, cacheRoot } = fixture();
  const old = await ensureSpecArtifact({ pin, cacheRoot, download: async () => bytes });
  assert.ok(!fs.existsSync(path.join(old, "manifest", "unused.json")));

  const wider: Pin = { ...pin, members: [...pin.members, "manifest/unused.json"] };
  let calls = 0;
  const root = await ensureSpecArtifact({
    pin: wider,
    cacheRoot,
    download: async () => {
      calls += 1;
      return bytes;
    },
  });
  assert.equal(calls, 1);
  assert.notEqual(root, old);
  assert.ok(fs.existsSync(path.join(root, "manifest", "unused.json")));
});

test("a complete directory is returned when the archive file is stale and the download fails", async () => {
  const { bytes, pin, cacheRoot } = fixture();
  const root = await ensureSpecArtifact({ pin, cacheRoot, download: async () => bytes });
  fs.writeFileSync(archivePath(cacheRoot), "another pin");
  const warn = console.warn;
  console.warn = () => {};
  try {
    const again = await ensureSpecArtifact({
      pin,
      cacheRoot,
      download: async () => {
        throw new SpecArtifactError("cannot download offline");
      },
    });
    assert.equal(again, root);
  } finally {
    console.warn = warn;
  }
  assert.deepEqual(fs.readFileSync(archivePath(cacheRoot)), Buffer.from("another pin"));
});

test("a missing directory and a failed download still throw", async () => {
  const { pin, cacheRoot } = fixture();
  await assert.rejects(
    ensureSpecArtifact({
      pin,
      cacheRoot,
      download: async () => {
        throw new SpecArtifactError("cannot download offline");
      },
    }),
    SpecArtifactError,
  );
});
