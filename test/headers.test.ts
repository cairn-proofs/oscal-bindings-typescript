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
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import {
  badIgnoreRevsLines,
  check,
  classify,
  diagnose,
  EXCLUDED_PATHS,
  HASH_EXT,
  IGNORE_REVS_FILE,
  render,
  run,
  SLASH_EXT,
  THIRD_PARTY_PATHS,
} from "../scripts/headers.ts";

// The fixtures run git in temporary repositories. Variables that a git hook sets would point git at the wrong one.
for (const name of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"]) delete process.env[name];

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const SLASH = render("slash");
const HASH = render("hash");
const SHA = "0123456789abcdef0123456789abcdef01234567";
const THIRD_PARTY = THIRD_PARTY_PATHS[0];

const tempDirs: string[] = [];
after(() => {
  for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true });
});

// Imported below the first 1000 bytes of the file, because the Header_Fixer skips a file whose first 1000 bytes name a
// Header_Marker, and the owner line has that name.
import { COPYRIGHT_LINE } from "../scripts/headers.ts";

type Files = Record<string, string | Buffer>;

function write(root: string, files: Files): void {
  for (const [name, content] of Object.entries(files)) {
    const full = path.join(root, name);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
}

/** Makes a temporary git repository. `tracked` files are added to its index. `untracked` files are only written. */
function makeRepo(tracked: Files, untracked: Files = {}): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "headers-test-"));
  tempDirs.push(root);
  execFileSync("git", ["-C", root, "init", "-q"], { stdio: "ignore" });
  write(root, tracked);
  write(root, untracked);
  const names = Object.keys(tracked);
  if (names.length > 0) execFileSync("git", ["-C", root, "add", "-f", "--", ...names], { stdio: "ignore" });
  return root;
}

function runIn(root: string, fixMode = false): { code: number; out: string; err: string } {
  const result = { code: 0, out: "", err: "" };
  result.code = run(root, fixMode, {
    out: (text) => {
      result.out += text;
    },
    err: (text) => {
      result.err += text;
    },
  });
  return result;
}

const read = (root: string, name: string) => fs.readFileSync(path.join(root, name));

test("a non-empty line directly after the header fails the check (1.4)", () => {
  const content = SLASH + "export const x = 1;\n";
  assert.equal(check(content, "slash"), false);
  assert.equal(diagnose(content, "slash"), "no-blank-line");
  const script = "#!/bin/sh\n" + HASH + "echo hi\n";
  assert.equal(check(script, "hash"), false);
  assert.equal(diagnose(script, "hash"), "no-blank-line");
  // An empty line, or the end of the file, after the header passes.
  assert.equal(check(SLASH + "\nexport const x = 1;\n", "slash"), true);
  assert.equal(check(SLASH, "slash"), true);

  const root = makeRepo({ "src/a.ts": content, "src/b.ts": SLASH + "\nexport const y = 2;\n" });
  const result = runIn(root);
  assert.equal(result.code, 1);
  assert.match(result.err, /src\/a\.ts: has no empty line after the header/);
  assert.doesNotMatch(result.err, /src\/b\.ts/);
});

test("the failure output names each failing file and prints the Rendered_Header of each style in use (1.2, 1.5)", () => {
  const good = SLASH + "\nexport const ok = 1;\n";
  const both = makeRepo({
    "src/missing.ts": "export const a = 1;\n",
    "tools/missing.py": "print(1)\n",
    "src/good.ts": good,
  });
  const result = runIn(both);
  assert.equal(result.code, 1);
  assert.match(result.err, /src\/missing\.ts/);
  assert.match(result.err, /tools\/missing\.py/);
  assert.doesNotMatch(result.err, /src\/good\.ts/);
  assert.ok(result.err.includes(SLASH.trimEnd()), "prints the slash header");
  assert.ok(result.err.includes(HASH.trimEnd()), "prints the hash header");

  // Only the style of a failing file is printed.
  const slashOnly = runIn(makeRepo({ "src/missing.ts": "export const a = 1;\n", "tools/ok.py": HASH + "\nprint(1)\n" }));
  assert.equal(slashOnly.code, 1);
  assert.ok(slashOnly.err.includes(SLASH.trimEnd()));
  assert.ok(!slashOnly.err.includes(HASH.trimEnd()));

  // A file with a copyright marker but another header fails too, and is named.
  const altered = runIn(makeRepo({ "src/altered.ts": "// Copyright 2020 Someone Else\nexport const a = 1;\n" }));
  assert.equal(altered.code, 1);
  assert.match(altered.err, /src\/altered\.ts/);
});

test("the classification table (2.1, 2.2)", () => {
  for (const ext of SLASH_EXT) {
    assert.deepEqual(classify(`src/file${ext}`, ""), { kind: "owned", style: "slash" }, ext);
  }
  for (const ext of HASH_EXT) {
    assert.deepEqual(classify(`tools/file${ext}`, ""), { kind: "owned", style: "hash" }, ext);
  }
  assert.deepEqual(classify(".githooks/pre-commit", "#!/usr/bin/env sh"), { kind: "owned", style: "hash" });
  assert.deepEqual(classify("bin/tool", "#!/bin/sh"), { kind: "owned", style: "hash" });
  assert.deepEqual(classify("bin/tool", "echo no shebang"), { kind: "out-of-scope" });
  assert.deepEqual(classify("LICENSE", "Apache License"), { kind: "out-of-scope" });
  for (const file of ["README.md", "package.json", "src/generated/constraints.json"]) {
    assert.deepEqual(classify(file, ""), { kind: "out-of-scope" }, file);
  }
  for (const prefix of EXCLUDED_PATHS) {
    assert.deepEqual(classify(`${prefix}nested/file.ts`, ""), { kind: "excluded" }, prefix);
  }
  assert.deepEqual(classify(THIRD_PARTY, ""), { kind: "third-party" });
  // The extension decides for files in other directories of src/generated.
  assert.deepEqual(classify("src/generated/oscal.ts", ""), { kind: "owned", style: "slash" });

  // The same table through the check: only owned files need a header.
  const root = makeRepo({
    "src/a.ts": "export {};\n",
    "bin/tool": "#!/bin/sh\necho hi\n",
    "bin/notes": "no shebang, no header needed\n",
    ".kiro/hook.ts": "export {};\n",
    "api-docs/page.ts": "export {};\n",
    [THIRD_PARTY]: "{}\n",
    "README.md": "# Readme\n",
  });
  const result = runIn(root);
  assert.equal(result.code, 1);
  assert.match(result.err, /^ {2}src\/a\.ts:/m);
  assert.match(result.err, /^ {2}bin\/tool:/m);
  const named = [...result.err.matchAll(/^ {2}(\S+):/gm)].map((m) => m[1]).sort();
  assert.deepEqual(named, ["bin/tool", "src/a.ts"]);
});

test("a Third_Party_Path file that holds the Copyright_Line fails the check (2.3)", () => {
  const bad = runIn(makeRepo({ [THIRD_PARTY]: `{"note": "${COPYRIGHT_LINE}"}\n` }));
  assert.equal(bad.code, 1);
  assert.ok(bad.err.includes(THIRD_PARTY));
  assert.ok(bad.err.includes(COPYRIGHT_LINE));
  const good = runIn(makeRepo({ [THIRD_PARTY]: "{}\n" }));
  assert.equal(good.code, 0);
});

test("fix mode inserts headers into owned files and leaves Excluded and Third_Party files byte-identical (3.1, 3.6)", () => {
  const binary = Buffer.from([0x00, 0xff, 0xfe, 0x80, 0x0a]);
  const owned: Files = {
    "src/a.ts": "export const a = 1;\n",
    "src/binary.ts": Buffer.concat([Buffer.from("// body\n"), binary]),
    "src/empty.ts": "",
    "tools/run.py": "print(1)\n",
    "bin/tool": "#!/bin/sh\necho hi\n",
  };
  const untouched: Files = {
    ".kiro/hook.ts": "export const k = 1;\n",
    ".claude/script.py": "print(2)\n",
    "api-docs/page.ts": Buffer.concat([Buffer.from("export {};\n"), binary]),
    [THIRD_PARTY]: `{"holder": "${COPYRIGHT_LINE}"}\n`,
    "README.md": "# Readme\n",
    "bin/notes": "no shebang\n",
  };
  const root = makeRepo({ ...owned, ...untouched });

  const fixed = runIn(root, true);
  // Fix mode never edits the Third_Party_Path file that holds the Copyright_Line. It still reports that file, and only it.
  assert.equal(fixed.code, 1);
  assert.deepEqual([...fixed.err.matchAll(/^ {2}(\S+):/gm)].map((m) => m[1]), [THIRD_PARTY]);
  for (const name of Object.keys(owned)) assert.ok(fixed.out.includes(name), `${name} is reported as inserted`);

  const expected: Record<string, Buffer> = {
    "src/a.ts": Buffer.from(SLASH + "\nexport const a = 1;\n"),
    "src/binary.ts": Buffer.concat([Buffer.from(SLASH + "\n// body\n"), binary]),
    "src/empty.ts": Buffer.from(SLASH),
    "tools/run.py": Buffer.from(HASH + "\nprint(1)\n"),
    "bin/tool": Buffer.from("#!/bin/sh\n" + HASH + "\necho hi\n"),
  };
  for (const [name, content] of Object.entries(expected)) {
    assert.ok(read(root, name).equals(content), `${name} holds the header and the original bytes`);
  }
  for (const [name, content] of Object.entries(untouched)) {
    assert.ok(read(root, name).equals(Buffer.from(content)), `${name} is byte-identical`);
  }

  // The fixed files pass the check. The one Third_Party_Path file that holds the Copyright_Line still fails it.
  const rechecked = runIn(root);
  assert.equal(rechecked.code, 1);
  assert.deepEqual([...rechecked.err.matchAll(/^ {2}(\S+):/gm)].map((m) => m[1]), [THIRD_PARTY]);
});

test("untracked and git-ignored files do not change the result (2.4)", () => {
  const extras: Files = {
    "src/untracked.ts": "export const u = 1;\n",
    "ignored/file.py": "print(1)\n",
    "debug.log.ts": "export const d = 1;\n",
    [`${THIRD_PARTY}.copy`]: COPYRIGHT_LINE,
  };
  const gitignore = "ignored/\ndebug.log.ts\n";
  const passing: Files = { ".gitignore": gitignore, "src/a.ts": SLASH + "\nexport const a = 1;\n" };
  const failing: Files = { ".gitignore": gitignore, "src/a.ts": SLASH + "\nexport const a = 1;\n", "src/bad.ts": "export {};\n" };

  for (const tracked of [passing, failing]) {
    const alone = runIn(makeRepo(tracked));
    const withExtras = runIn(makeRepo(tracked, extras));
    assert.deepEqual(withExtras, alone);
  }
  assert.equal(runIn(makeRepo(passing, extras)).code, 0);
  assert.equal(runIn(makeRepo(failing, extras)).code, 1);

  // Git does list the ignored files as ignored, so the fixture really holds them.
  const root = makeRepo(passing, extras);
  const ignored = execFileSync("git", ["-C", root, "status", "--porcelain", "--ignored"], { encoding: "utf8" });
  assert.match(ignored, /^!! ignored\/$/m);
  assert.match(ignored, /^!! debug\.log\.ts$/m);
  assert.match(ignored, /^\?\? src\/untracked\.ts$/m);

  // Fix mode leaves them alone too.
  runIn(root, true);
  assert.equal(read(root, "src/untracked.ts").toString(), "export const u = 1;\n");
  assert.equal(read(root, "ignored/file.py").toString(), "print(1)\n");
});

test("an Ignore_Revs_File fails for a short SHA, an uppercase SHA and a stray word (8.3)", () => {
  const cases: [string, string][] = [
    ["a short SHA", "0123456\n"],
    ["a 39-character SHA", SHA.slice(1) + "\n"],
    ["a 41-character SHA", SHA + "0\n"],
    ["an uppercase SHA", SHA.toUpperCase() + "\n"],
    ["a stray word", "stray\n"],
    ["a SHA with a trailing word", SHA + " commit\n"],
  ];
  for (const [label, line] of cases) {
    const root = makeRepo({ "src/a.ts": SLASH + "\nexport {};\n", [IGNORE_REVS_FILE]: `# Insert the license headers (#1)\n${line}` });
    const result = runIn(root);
    assert.equal(result.code, 1, label);
    assert.ok(result.err.includes(`${IGNORE_REVS_FILE}:2`), `${label} is named by line number`);
  }
});

test("an Ignore_Revs_File with comments, empty lines and full SHAs passes (8.3)", () => {
  const text = `# Insert the license headers (#12)\n${SHA}\n\n# Another commit\n${"f".repeat(40)}\n\n`;
  const root = makeRepo({ "src/a.ts": SLASH + "\nexport {};\n", [IGNORE_REVS_FILE]: text });
  assert.equal(runIn(root).code, 0);
  assert.deepEqual(badIgnoreRevsLines(text), []);
  assert.deepEqual(badIgnoreRevsLines(""), []);
  assert.deepEqual(badIgnoreRevsLines(`${SHA}\nnope\n# ok\n${SHA.toUpperCase()}`), [
    { line: 2, text: "nope" },
    { line: 4, text: SHA.toUpperCase() },
  ]);
});

test("the generated TypeScript files start with the slash header, one empty line and the generated notice (4.1, 4.2)", () => {
  for (const name of ["oscal.ts", "element-types.ts", "release.ts"]) {
    const content = fs.readFileSync(path.join(REPO_ROOT, "src/generated", name), "utf8");
    const prefix = SLASH + "\n// Generated by scripts/generate.ts. Do not edit.\n";
    assert.ok(content.startsWith(prefix), `${name} starts with the header, one empty line and the notice`);
    assert.equal(check(content, "slash"), true, name);
  }
});
