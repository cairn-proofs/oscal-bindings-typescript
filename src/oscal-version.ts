/**
 * The version rule of a parse (PRS-025, PRS-026). A document whose declared `oscal-version` has another major number
 * than the active release is a fault of the schema. The module holds the three pure steps of the rule. No function
 * throws, so a caller can run them on a value that has not passed the schema.
 *
 * The module is internal. The entry point of the binding does not export it.
 */
import type { FailureEntry } from "./errors.ts";
import { OSCAL_RELEASE } from "./generated/release.ts";
import { normalizedPath } from "./location.ts";
import { rootKeys } from "./validators.ts";

/** The leading ASCII digits of a version text. */
const leadingDigits = /^[0-9]+/;

/** Whether a value is a JSON object that is not an array. */
const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * The major number of a version text (PRS-025): the integer that its leading ASCII digits give. Returns `undefined`
 * for a text that does not start with an ASCII digit. The result is a `bigint`, so a long run of digits stays exact.
 */
export function majorOf(text: string): bigint | undefined {
  const match = leadingDigits.exec(text);
  return match === null ? undefined : BigInt(match[0]);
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
 * The failure entry of a declared version whose major number is not the major number of the active release
 * (PRS-026). Returns `undefined` when `declared` is `undefined`, has no major number, or has the major number of the
 * active release. The location is the `oscal-version` of the `metadata` of the document at `rootKey`.
 */
export function versionFault(rootKey: string, declared: string | undefined): FailureEntry | undefined {
  if (declared === undefined) return undefined;
  const major = majorOf(declared);
  if (major === undefined || major === majorOf(OSCAL_RELEASE)) return undefined;
  return {
    location: normalizedPath([rootKey, "metadata", "oscal-version"]),
    messages: [
      `the major version of the oscal-version ${declared} is not the major version of the release ${OSCAL_RELEASE}`,
    ],
  };
}
