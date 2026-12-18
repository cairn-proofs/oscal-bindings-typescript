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
 * The pinned spec artifact of the OSCAL bindings contract, published by cairn-proofs/oscal-bindings-specs.
 *
 * The sha256 is the pin. The tag only names the release. To move to a new artifact, change the version and the
 * sha256 together. The archive is checked before any file leaves it, and only the named members are extracted, so a
 * member path cannot point outside the cache. The cache keeps the verified archive as `archive.tar.gz`.
 */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

export const SPEC_ARTIFACT_VERSION = "0.13.0+oscal.1.2.3";
export const SPEC_ARTIFACT_SHA256 = "753f001dc6403294e017cae1d73bf0544cb7346fcd64e32a94968e688b89dfde";
/** The OSCAL release, from the build metadata of the version. */
export const OSCAL_RELEASE = SPEC_ARTIFACT_VERSION.split("+oscal.")[1];

const urlVersion = SPEC_ARTIFACT_VERSION.replace("+", "%2B");
export const SPEC_ARTIFACT_URL =
  `https://github.com/cairn-proofs/oscal-bindings-specs/releases/download/v${urlVersion}/` +
  `oscal-bindings-specs-${urlVersion}.tar.gz`;

/** The top directory of every member of the archive. */
const TOP = `oscal-bindings-specs-${SPEC_ARTIFACT_VERSION}`;

/** The members that this repo uses, relative to the top directory. Directories extract with their content. */
export const MEMBERS = [
  "VERSION",
  `schemas/${OSCAL_RELEASE}/oscal_complete_schema.json`,
  `manifest/${OSCAL_RELEASE}/names.json`,
  "manifest/names.schema.json",
  `manifest/${OSCAL_RELEASE}/constraints.json`,
  "manifest/constraints.schema.json",
  `corpus/${OSCAL_RELEASE}`,
  "openspec/requirements.json",
  "openspec/traceability.schema.json",
] as const;

export const DEFAULT_CACHE_ROOT = path.resolve(".cache/spec-artifact");

/** The verified archive that the cache keeps for the hook and the install script. */
export function archivePath(cacheRoot = DEFAULT_CACHE_ROOT): string {
  return path.join(cacheRoot, "archive.tar.gz");
}

export class SpecArtifactError extends Error {}

export interface Pin {
  version: string;
  url: string;
  sha256: string;
  top: string;
  members: readonly string[];
}

export const PIN: Pin = {
  version: SPEC_ARTIFACT_VERSION,
  url: SPEC_ARTIFACT_URL,
  sha256: SPEC_ARTIFACT_SHA256,
  top: TOP,
  members: MEMBERS,
};

export interface EnsureOptions {
  pin?: Pin;
  cacheRoot?: string;
  /** Replaceable for tests. Returns the bytes of the archive. */
  download?: (url: string) => Promise<Buffer>;
}

const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

async function httpsDownload(url: string): Promise<Buffer> {
  let response: Response;
  try {
    response = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(60_000) });
  } catch (error) {
    throw new SpecArtifactError(`cannot download ${url}: ${(error as Error).message}`);
  }
  if (!response.ok) throw new SpecArtifactError(`cannot download ${url}: HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

/**
 * Returns the root directory of the cached, hash-checked artifact. A cache hit needs the complete directory and the
 * verified archive, and makes no network call. On a miss, the function downloads the archive, checks its sha256,
 * extracts the named members into a temporary directory, and then renames that directory and the archive into place,
 * so a failed run publishes nothing. When only the archive is missing or holds other bytes, and the download fails,
 * the function still returns the complete directory, because the build and the tests read the directory only. The
 * archive is for the hook and the install script, and a warning says that it is not refreshed.
 */
export async function ensureSpecArtifact(options: EnsureOptions = {}): Promise<string> {
  const pin = options.pin ?? PIN;
  const cacheRoot = options.cacheRoot ?? DEFAULT_CACHE_ROOT;
  const download = options.download ?? httpsDownload;
  // The folder name holds a short hash of the member list, so a cache that was built with another list is not reused.
  const membersHash = sha256(Buffer.from(JSON.stringify(pin.members))).slice(0, 8);
  const target = path.join(cacheRoot, `${pin.version}-${pin.sha256.slice(0, 12)}-${membersHash}`);
  const archive = archivePath(cacheRoot);
  if (
    fs.existsSync(path.join(target, ".complete")) &&
    fs.existsSync(archive) &&
    sha256(fs.readFileSync(archive)) === pin.sha256
  ) {
    return target;
  }

  let bytes: Buffer;
  try {
    bytes = await download(pin.url);
  } catch (error) {
    if (!fs.existsSync(path.join(target, ".complete"))) throw error;
    console.warn(`${(error as Error).message}\nThe archive at ${archive} is not refreshed. Run npm run artifact online.`);
    return target;
  }
  const actual = sha256(bytes);
  if (actual !== pin.sha256) {
    throw new SpecArtifactError(`sha256 mismatch for ${pin.url}: expected ${pin.sha256}, got ${actual}`);
  }

  fs.mkdirSync(cacheRoot, { recursive: true });
  const work = fs.mkdtempSync(path.join(cacheRoot, ".tmp-"));
  try {
    const downloaded = path.join(work, "archive.tar.gz");
    fs.writeFileSync(downloaded, bytes);
    if (!fs.existsSync(path.join(target, ".complete"))) {
      const out = path.join(work, "out");
      fs.mkdirSync(out);
      const members = pin.members.map((m) => `${pin.top}/${m}`);
      try {
        // Argument array, no shell. "--" ends the options, so no member name can act as a flag.
        await promisify(execFile)("tar", ["-xzf", downloaded, "-C", out, "--", ...members]);
      } catch (error) {
        throw new SpecArtifactError(`cannot extract ${members.join(", ")}: ${(error as Error).message}`);
      }
      const root = path.join(out, pin.top);
      fs.writeFileSync(path.join(root, ".complete"), `${pin.sha256}\n`);
      // Never remove a published directory: another process (node --test runs files in parallel) can be reading it.
      // The rename is atomic, so a published directory is always complete. If another process published first, its
      // copy holds the same checked bytes, and this copy is discarded with the work directory.
      if (!fs.existsSync(path.join(target, ".complete"))) {
        try {
          fs.renameSync(root, target);
        } catch (error) {
          if (!fs.existsSync(path.join(target, ".complete"))) throw error;
        }
      }
    }
    // Publish the archive after the directory. The rename replaces an old archive atomically, and a parallel process
    // renames the same checked bytes.
    fs.renameSync(downloaded, archive);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
  return target;
}

/** The paths of the files that this repo reads, inside an artifact root. */
export function artifactPaths(root: string) {
  return {
    version: path.join(root, "VERSION"),
    schema: path.join(root, "schemas", OSCAL_RELEASE, "oscal_complete_schema.json"),
    names: path.join(root, "manifest", OSCAL_RELEASE, "names.json"),
    namesSchema: path.join(root, "manifest", "names.schema.json"),
    constraints: path.join(root, "manifest", OSCAL_RELEASE, "constraints.json"),
    constraintsSchema: path.join(root, "manifest", "constraints.schema.json"),
    corpus: path.join(root, "corpus", OSCAL_RELEASE),
    documents: path.join(root, "corpus", OSCAL_RELEASE, "documents"),
    cases: path.join(root, "corpus", OSCAL_RELEASE, "cases.json"),
    requirements: path.join(root, "openspec", "requirements.json"),
    traceabilitySchema: path.join(root, "openspec", "traceability.schema.json"),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const root = await ensureSpecArtifact();
  console.log(root);
}
