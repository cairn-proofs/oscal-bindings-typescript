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
 * The Header_Check and the Header_Fixer. The check verifies that every Owned_Source_File of the repository starts with
 * the Rendered_Header, that no Third_Party_Path file holds the owner line, and that `.git-blame-ignore-revs` holds
 * only comments, empty lines and full SHAs. The fixer inserts a missing header. It reads only `git ls-files` output and
 * file contents, and it makes no network call.
 *
 * Usage: `tsx scripts/headers.ts [--fix]`
 *
 * Strings are handled one character per byte: `run` reads and writes files as latin1, so a fix keeps every byte of the
 * original content, and the 1000-byte window of `hasMarker` is a 1000-character window.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/** The extensions of the slash comment style (`//`) and of the hash comment style (`#`). */
export const SLASH_EXT: readonly string[] = [".ts", ".js", ".mjs", ".cjs", ".go", ".dfy"];
export const HASH_EXT: readonly string[] = [".py", ".sh"];

/** The Excluded_Paths: tools outside the repository write these directories, and `api-docs/` is a separate package. */
export const EXCLUDED_PATHS: readonly string[] = [".claude/", ".kiro/", ".agents/", ".mise/", "api-docs/"];

/** The Third_Party_Paths: a copy of the NIST OSCAL JSON Schema, which Always August does not own. */
export const THIRD_PARTY_PATHS: readonly string[] = ["src/generated/oscal-complete-schema.json"];

/** The Public_Header_Text. An empty string is an empty header line. */
export const HEADER_TEXT: readonly string[] = [
  "Copyright 2026 Always August, LLC",
  "SPDX-License-Identifier: Apache-2.0",
  "",
  'Licensed under the Apache License, Version 2.0 (the "License");',
  "you may not use this file except in compliance with the License.",
  "You may obtain a copy of the License at",
  "",
  "    http://www.apache.org/licenses/LICENSE-2.0",
  "",
  "Unless required by applicable law or agreed to in writing, software",
  'distributed under the License is distributed on an "AS IS" BASIS,',
  "WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.",
  "See the License for the specific language governing permissions and",
  "limitations under the License.",
];

export const COPYRIGHT_LINE = "Copyright 2026 Always August, LLC";

export const IGNORE_REVS_FILE = ".git-blame-ignore-revs";

export type Style = "hash" | "slash";

export type Classification =
  | { kind: "third-party" }
  | { kind: "excluded" }
  | { kind: "owned"; style: Style }
  | { kind: "out-of-scope" };

const MARKERS: Record<Style, string> = { hash: "#", slash: "//" };

/** Renders the Header_Text in one comment style. Each line ends with a line feed. */
export function render(style: Style): string {
  const marker = MARKERS[style];
  return HEADER_TEXT.map((line) => (line === "" ? marker : `${marker} ${line}`) + "\n").join("");
}

/**
 * Splits a leading shebang line from the content. A shebang line without a line feed gets one. The two parts
 * concatenate to the content, except for that added line feed.
 */
export function splitShebang(content: string): { shebang: string; rest: string } {
  if (!content.startsWith("#!")) return { shebang: "", rest: content };
  const end = content.indexOf("\n");
  if (end === -1) return { shebang: content + "\n", rest: "" };
  return { shebang: content.slice(0, end + 1), rest: content.slice(end + 1) };
}

/** True when the first 1000 bytes hold a Header_Marker: `copyright` or `spdx-license-identifier`, in any case. */
export function hasMarker(content: string): boolean {
  const head = content.slice(0, 1000).toLowerCase();
  return head.includes("copyright") || head.includes("spdx-license-identifier");
}

export type Diagnosis = "ok" | "missing" | "altered" | "no-blank-line";

/**
 * Compares the content with the Rendered_Header. `missing` means no Header_Marker and no header. `altered` means a
 * Header_Marker without the Rendered_Header in place. `no-blank-line` means the Rendered_Header is in place and a
 * non-empty line follows it directly.
 */
export function diagnose(content: string, style: Style): Diagnosis {
  const { rest } = splitShebang(content);
  const header = render(style);
  if (rest.startsWith(header)) {
    const tail = rest.slice(header.length);
    return tail === "" || tail.startsWith("\n") ? "ok" : "no-blank-line";
  }
  return hasMarker(content) ? "altered" : "missing";
}

/** True when the content begins with the Rendered_Header, after an optional shebang line, and an empty line follows. */
export function check(content: string, style: Style): boolean {
  return diagnose(content, style) === "ok";
}

export type FixStatus = "unchanged" | "inserted" | "altered";

/**
 * Inserts the Rendered_Header after the optional shebang line, followed by one empty line when content follows. A file
 * that has a Header_Marker but not the Rendered_Header is returned unchanged with the status `altered`.
 */
export function fix(content: string, style: Style): { content: string; status: FixStatus } {
  if (check(content, style)) return { content, status: "unchanged" };
  if (hasMarker(content)) return { content, status: "altered" };
  const { shebang, rest } = splitShebang(content);
  return { content: shebang + render(style) + (rest === "" ? "" : "\n" + rest), status: "inserted" };
}

const hasPrefix = (file: string, prefixes: readonly string[]) => prefixes.some((prefix) => file.startsWith(prefix));

/** Classifies a repository-relative path (with `/` separators) by its prefix, its extension and its first line. */
export function classify(file: string, firstLine: string): Classification {
  if (hasPrefix(file, THIRD_PARTY_PATHS)) return { kind: "third-party" };
  if (hasPrefix(file, EXCLUDED_PATHS)) return { kind: "excluded" };
  const ext = path.posix.extname(file);
  if (SLASH_EXT.includes(ext)) return { kind: "owned", style: "slash" };
  if (HASH_EXT.includes(ext)) return { kind: "owned", style: "hash" };
  if (ext === "" && firstLine.startsWith("#!")) return { kind: "owned", style: "hash" };
  return { kind: "out-of-scope" };
}

export interface Failure {
  /** The path, or `.git-blame-ignore-revs:<line>` for a bad line of the Ignore_Revs_File. */
  location: string;
  reason: string;
  /** The comment style of an Owned_Source_File failure. Absent for other failures. */
  style?: Style;
}

export interface Report {
  failures: Failure[];
  /** The files that fix mode changed. */
  inserted: string[];
}

const FULL_SHA = /^[0-9a-f]{40}$/;

/** Returns the lines of the Ignore_Revs_File that are neither empty, nor a `#` comment, nor a lowercase 40-digit SHA. */
export function badIgnoreRevsLines(text: string): { line: number; text: string }[] {
  const bad: { line: number; text: string }[] = [];
  const lines = text.split("\n");
  // A final line feed does not start another line.
  if (lines[lines.length - 1] === "") lines.pop();
  lines.forEach((line, index) => {
    if (line !== "" && !line.startsWith("#") && !FULL_SHA.test(line)) bad.push({ line: index + 1, text: line });
  });
  return bad;
}

function listTrackedFiles(repoRoot: string): string[] {
  const out = execFileSync("git", ["-C", repoRoot, "ls-files", "-z"], {
    encoding: "latin1",
    maxBuffer: 256 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
  return out.split("\0").filter((name) => name !== "");
}

/** Checks the Tracked_Files of the repository, or fixes them. Throws when `git ls-files` fails. */
export function scan(repoRoot: string, fixMode: boolean): Report {
  const report: Report = { failures: [], inserted: [] };
  for (const file of listTrackedFiles(repoRoot)) {
    const full = path.join(repoRoot, file);
    let content: string;
    try {
      // A symbolic link or a submodule is not a file of this repository's content.
      if (!fs.lstatSync(full).isFile()) continue;
      if (classify(file, "").kind === "excluded") continue;
      content = fs.readFileSync(full, "latin1");
    } catch (error) {
      report.failures.push({ location: file, reason: `cannot be read: ${(error as Error).message}` });
      continue;
    }
    const newline = content.indexOf("\n");
    const kind = classify(file, newline === -1 ? content : content.slice(0, newline));
    if (kind.kind === "third-party") {
      if (content.includes(COPYRIGHT_LINE)) {
        report.failures.push({ location: file, reason: `holds "${COPYRIGHT_LINE}", but Always August does not own it` });
      }
    } else if (kind.kind === "owned") {
      const { style } = kind;
      if (fixMode) {
        const fixed = fix(content, style);
        if (fixed.status === "inserted") {
          try {
            fs.writeFileSync(full, fixed.content, "latin1");
            report.inserted.push(file);
          } catch (error) {
            report.failures.push({ location: file, reason: `cannot be written: ${(error as Error).message}`, style });
          }
        } else if (fixed.status === "altered") {
          report.failures.push({
            location: file,
            reason: "has a copyright or license marker but not the expected header; left unchanged",
            style,
          });
        }
      } else {
        const diagnosis = diagnose(content, style);
        if (diagnosis === "missing") report.failures.push({ location: file, reason: "has no license header", style });
        else if (diagnosis === "altered") {
          report.failures.push({ location: file, reason: "has a copyright or license marker but not the expected header", style });
        } else if (diagnosis === "no-blank-line") {
          report.failures.push({ location: file, reason: "has no empty line after the header", style });
        }
      }
    }
  }
  const revs = path.join(repoRoot, IGNORE_REVS_FILE);
  if (fs.existsSync(revs)) {
    try {
      for (const bad of badIgnoreRevsLines(fs.readFileSync(revs, "latin1"))) {
        report.failures.push({
          location: `${IGNORE_REVS_FILE}:${bad.line}`,
          reason: `is neither empty, a "#" comment, nor a 40-character lowercase hexadecimal SHA: ${JSON.stringify(bad.text)}`,
        });
      }
    } catch (error) {
      report.failures.push({ location: IGNORE_REVS_FILE, reason: `cannot be read: ${(error as Error).message}` });
    }
  }
  return report;
}

export interface Io {
  out(text: string): void;
  err(text: string): void;
}

const processIo: Io = {
  out: (text) => void process.stdout.write(text),
  err: (text) => void process.stderr.write(text),
};

/**
 * Runs the check, or the fixer when `fixMode` is true. Returns the exit code: 0 when the repository passes, 1 when a
 * check fails or fix mode leaves a file that it cannot fix, and 2 when `git ls-files` fails.
 */
export function run(repoRoot: string, fixMode: boolean, io: Io = processIo): number {
  let report: Report;
  try {
    report = scan(repoRoot, fixMode);
  } catch (error) {
    const stderr = (error as { stderr?: string }).stderr;
    io.err(`headers: git ls-files failed in ${repoRoot}: ${(stderr || (error as Error).message).trim()}\n`);
    return 2;
  }
  if (report.inserted.length > 0) {
    io.out(`Inserted the header into ${report.inserted.length} file(s):\n${report.inserted.map((f) => `  ${f}\n`).join("")}`);
  }
  if (report.failures.length === 0) {
    if (!fixMode) io.out("headers: ok\n");
    return 0;
  }
  const lines = [`headers: ${report.failures.length} problem(s):`];
  for (const failure of report.failures) lines.push(`  ${failure.location}: ${failure.reason}`);
  const styles = (["slash", "hash"] as const).filter((style) => report.failures.some((f) => f.style === style));
  for (const style of styles) {
    lines.push("", `Expected header for ${MARKERS[style]} files (after a #! line, if any, then an empty line):`, render(style).trimEnd());
  }
  io.err(lines.join("\n") + "\n");
  return 1;
}

function repoRootOf(cwd: string): string {
  return execFileSync("git", ["-C", cwd, "rev-parse", "--show-toplevel"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function main(argv: string[]): number {
  const unknown = argv.filter((arg) => arg !== "--fix");
  if (unknown.length > 0) {
    process.stderr.write(`headers: unknown argument ${unknown.join(" ")}\nUsage: tsx scripts/headers.ts [--fix]\n`);
    return 2;
  }
  let root: string;
  try {
    root = repoRootOf(process.cwd());
  } catch (error) {
    const stderr = (error as { stderr?: string }).stderr;
    process.stderr.write(`headers: not a git checkout: ${(stderr || (error as Error).message).trim()}\n`);
    return 2;
  }
  return run(root, argv.includes("--fix"));
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  process.exitCode = main(process.argv.slice(2));
}
