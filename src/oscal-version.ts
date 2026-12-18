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
 * The version rule of a parse (PRS-025, PRS-026). A document whose declared `oscal-version` has another major number
 * than the active release is a fault of the schema. The module holds the pure steps of the rule, and of the version
 * property (PRS-027). No function throws, so a caller can run them on a value that has not passed the schema.
 *
 * The module is internal. The entry point of the binding does not export it.
 */
import type { FailureEntry, OscalError } from "./errors.ts";
import { OSCAL_RELEASE } from "./generated/release.ts";
import { normalizedPath } from "./location.ts";
import { rootKeys } from "./validators.ts";

/** The leading ASCII digits of a version text. */
const leadingDigits = /^[0-9]+/;

/** Whether a value is a JSON object that is not an array. */
const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** The zeros before the last digits of a run of digits. */
const leadingZeros = /^0+(?=[0-9])/;

/**
 * The major number of a version text (PRS-025): the integer that its leading ASCII digits give. Returns `undefined`
 * for a text that does not start with an ASCII digit. The result is the decimal text of the integer, with no leading
 * zero. A long run of digits stays exact, and the time is linear in its length, which the sender of a document chooses.
 */
export function majorOf(text: string): string | undefined {
  const match = leadingDigits.exec(text);
  return match === null ? undefined : match[0].replace(leadingZeros, "");
}

/**
 * The declared version of a parsed JSON value (PRS-025): the `oscal-version` of the `metadata` of its document. The
 * result is `undefined` unless the keys of the value hold exactly one root key and that value is a string. The
 * `oscal-version` of a `revisions` entry is never read. The function checks each step for a plain object, so a value
 * that fails the schema gives `undefined` and does not throw.
 */
export function declaredVersionOf(value: unknown): string | undefined {
  if (!isObject(value)) return undefined;
  const found = Object.keys(value).filter((key) => rootKeys.includes(key));
  if (found.length !== 1) return undefined;
  const document = value[found[0]];
  if (!isObject(document) || !isObject(document.metadata)) return undefined;
  const declared = document.metadata["oscal-version"];
  return typeof declared === "string" ? declared : undefined;
}

/**
 * The version property (PRS-027) of a parse error that comes after the scan of PRS-020 and PRS-023 and identifies no
 * limit. `json` is true when the input is JSON text. Returns `undefined` for an input that is not JSON text, for no
 * declared version, and for a declared version that is the text of the active release.
 */
export function versionPropertyOf(declared: string | undefined, json: boolean): OscalError["version"] {
  if (!json || declared === undefined || declared === OSCAL_RELEASE) return undefined;
  return { declared, active: OSCAL_RELEASE };
}

/**
 * Whether a declared version has another major number than the active release (PRS-026, PRR-041). Returns `false` when
 * `declared` is `undefined` or has no major number. The function throws nothing.
 */
export function otherMajor(declared: string | undefined): boolean {
  if (declared === undefined) return false;
  const major = majorOf(declared);
  return major !== undefined && major !== majorOf(OSCAL_RELEASE);
}

/**
 * The message for a declared version that `otherMajor` accepts (PRS-026, PRR-041). The text is the same for the
 * failure entry of a parse and for the `ResolutionError` of a profile resolution.
 */
export function otherMajorMessage(declared: string): string {
  return `the major version of the oscal-version ${declared} is not the major version of the release ${OSCAL_RELEASE}`;
}

/**
 * The failure entry of a declared version whose major number is not the major number of the active release
 * (PRS-026). Returns `undefined` when `declared` is `undefined`, has no major number, or has the major number of the
 * active release. The location is the `oscal-version` of the `metadata` of the document at `rootKey`.
 */
export function versionFault(rootKey: string, declared: string | undefined): FailureEntry | undefined {
  if (declared === undefined || !otherMajor(declared)) return undefined;
  return {
    location: normalizedPath([rootKey, "metadata", "oscal-version"]),
    messages: [otherMajorMessage(declared)],
  };
}
