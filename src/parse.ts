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
 * The parse operations (design.md D1, D4 to D7). Each operation runs the stages of one internal pipeline. A stage ends
 * the operation at its first failure, so the binding does no more work on input that is known to be invalid.
 *
 * The JSON pipeline runs these stages in order:
 * 1. Decode the input text.
 * 2. Read the text with `JSON.parse`.
 * 3. Stop a value over the nesting-depth limit.
 * 4. Scan the text for a repeated key (PRS-020) and a lone surrogate escape (PRS-023).
 * 5. Read the declared version (PRS-025) and find the root key.
 * 6. Check the schema, with the major version of the declared version as a schema fault (PRS-026), and check the
 *    constraints.
 *
 * A parse error that a stage after stage 4 throws carries the version property (PRS-027) when the input is JSON text
 * and its declared version is not the text of the active release. A YAML input has no such property.
 */
import fs from "node:fs";
import { constraintEntries, constraintFailures } from "./constraints.ts";
import { type FailureEntry, NotFoundError, ParseError, ReadError } from "./errors.ts";
import type {
  AssessmentPlanDocument,
  AssessmentResultsDocument,
  CatalogDocument,
  ComponentDefinitionDocument,
  MappingCollectionDocument,
  OscalDocument,
  PlanOfActionAndMilestonesDocument,
  ProfileDocument,
  SystemSecurityPlanDocument,
} from "./generated/oscal.ts";
import { checkJsonText } from "./json-text.ts";
import { declaredVersionOf, versionFault, versionPropertyOf } from "./oscal-version.ts";
import { decodeText } from "./text.ts";
import {
  collectSelected,
  depthLimitMessage,
  documentValidators,
  exceedsDepthLimit,
  passes,
  rootKeyOf,
} from "./validators.ts";
import { yamlToJson } from "./yaml.ts";

type Input = string | Uint8Array;

/** Stages 1 and 2: the decoded text and its JSON value. */
function decodeJson(input: Input): { text: string; value: unknown } {
  const text = decodeText(input);
  try {
    return { text, value: JSON.parse(text) };
  } catch (error) {
    throw new ParseError(`the input is not valid JSON: ${(error as Error).message}`);
  }
}

/** The result of stages 1 to 5. */
interface Read {
  /** The JSON value of the input. */
  value: unknown;
  /** The one root key of the value. */
  rootKey: string;
  /** The declared version (PRS-025), or `undefined` when the value has none. */
  declared: string | undefined;
  /** The version property of PRS-027 for an error of the later stages, or `undefined` when it does not apply. */
  version: { declared: string; active: string } | undefined;
}

/**
 * Stages 1 to 5. The scan of stage 4 reads the text before `JSON.parse` lost a repeated key. `json` is true when the
 * input is JSON text and false when it is the JSON text of a YAML input. Only a JSON input gets the version property,
 * and only when the declared version is not the text of the active release (PRS-027). Each error of the stages 1 to 4
 * comes before the version is read, so none carries the property. A value with no root key or with two root keys has no
 * declared version.
 */
function read(input: Input, expected: string | readonly string[] | undefined, json: boolean): Read {
  const { text, value } = decodeJson(input);
  if (exceedsDepthLimit(value)) throw new ParseError(depthLimitMessage, [], { limit: "nesting-depth" });
  checkJsonText(text);
  const declared = declaredVersionOf(value);
  const version = versionPropertyOf(declared, json);
  return { value, rootKey: rootKeyOf(value, expected, version), declared, version };
}

/**
 * The failure entries of a document that fails the schema or that has a declared version of another major number
 * (PRS-026). The version entry is the first entry. A schema entry at its location joins it, so a value is one fault
 * (PRS-021). Returns `undefined` for a document that passes.
 */
function schemaFailures(read: Read): FailureEntry[] | undefined {
  const { value, rootKey, declared } = read;
  const validators = documentValidators(rootKey);
  const fault = versionFault(rootKey, declared);
  if (passes(validators.failFast, value)) {
    return fault === undefined ? undefined : [{ location: fault.location, messages: [...fault.messages] }];
  }
  const entries = collectSelected(validators.full, value);
  if (fault === undefined) return entries;
  const merged = entries.filter((entry) => entry.location === fault.location);
  const others = entries.filter((entry) => entry.location !== fault.location);
  const messages = [...fault.messages, ...merged.flatMap((entry) => entry.messages)];
  return [{ location: fault.location, messages }, ...others];
}

/**
 * The pipeline of every parse operation. The typed parsers pass the expected root key. `json` is false for a YAML
 * input (see `read`). A document that conforms to the schema also has to meet the constraint manifest (PRS-015). A
 * document that fails the schema, or that has a declared version of another major number, gets no constraint entry.
 * Each `ParseError` of the schema and constraint stages carries the version property when `read` found one.
 */
function parseInput(input: Input, expected?: string | readonly string[], json = true): unknown {
  const result = read(input, expected, json);
  const { value, rootKey, version } = result;
  const failures = schemaFailures(result);
  if (failures !== undefined) {
    throw new ParseError(`the ${rootKey} document is not valid at ${failures.length} fault(s)`, failures, { version });
  }
  const broken = constraintFailures(value);
  if (broken.length === 0) return value;
  const entries = constraintEntries(broken);
  throw new ParseError(`the ${rootKey} document breaks ${entries.length} constraint(s)`, entries, { version });
}

/**
 * Reads an OSCAL document of any type from JSON text or UTF-8 bytes (PRS-001). Throws a `ParseError`. A repeated object
 * key (PRS-020) or a lone surrogate escape in a JSON string (PRS-023) is a parse error. A declared `oscal-version`
 * whose major number is not the major number of the active release is a parse error, with one entry at the
 * `oscal-version` as the first entry (PRS-025, PRS-026). A value with no major number is not a fault. The error carries
 * `version` when the declared version is not the text of the active release and the input has no fault of PRS-020 or
 * PRS-023 (PRS-027).
 */
export function parse(input: string | Uint8Array): OscalDocument {
  return parseInput(input) as OscalDocument;
}

/** The bytes of the file at a path. Throws a `NotFoundError` and a `ReadError` as `parseFile` documents. */
function readBytes(path: string): Uint8Array {
  try {
    return fs.readFileSync(path);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") throw new NotFoundError(path);
    if (error instanceof TypeError) throw error;
    throw new ReadError(path, { cause: error });
  }
}

/**
 * Reads an OSCAL document from a file path (PRS-002). Throws a `NotFoundError` for a path that does not exist
 * (ERR-006). Throws a `ReadError` for a path that exists and cannot be read, for example a directory (ERR-012). Its
 * `cause` holds the Node error. A `TypeError` for an argument that is not a path passes through unchanged.
 */
export function parseFile(path: string): OscalDocument {
  return parse(readBytes(path));
}

/**
 * Reads an OSCAL document from YAML text or UTF-8 bytes (YML-005). The result is the result of `parse` for the JSON text
 * of the input, so each rule of `parse` applies, except that the error never carries `version`, because the input is
 * not JSON text (PRS-027). A scalar that does not match the grammar of its type gives a
 * `ParseError` with one entry for its location (YML-010). A YAML input that is not one YAML 1.2 document, or that has a
 * key that is not a scalar, a key two times, or an alias with no anchor, gives a `ParseError` with no entries (YML-002,
 * YML-003, YML-009). The message of a YAML syntax error holds lines of the input. An input over the limit
 * `nesting-depth` or `alias-expansion` gives a `ParseError` with that limit (PRS-010).
 */
export function parseYaml(input: string | Uint8Array): OscalDocument {
  return parseInput(yamlToJson(input), undefined, false) as OscalDocument;
}

/**
 * Reads an OSCAL document from the YAML file at a path (YML-006). It reads the file as `parseFile` does, so it throws a
 * `NotFoundError` for a path that does not exist (ERR-006) and a `ReadError` for a path that exists and cannot be read
 * (ERR-012). It then parses the bytes as `parseYaml` does.
 */
export function parseYamlFile(path: string): OscalDocument {
  return parseYaml(readBytes(path));
}

/**
 * Whether the input is a valid OSCAL document. Never throws (ERR-002). A repeated object key (PRS-020), a lone
 * surrogate escape (PRS-023) and a declared `oscal-version` of another major number than the active release (PRS-026)
 * give false.
 */
export function isValid(input: string | Uint8Array): boolean {
  try {
    const { value, rootKey, declared } = read(input, undefined, true);
    return (
      versionFault(rootKey, declared) === undefined &&
      passes(documentValidators(rootKey).failFast, value) &&
      constraintFailures(value).length === 0
    );
  } catch {
    return false;
  }
}

const typed =
  <T extends OscalDocument>(rootKey: string) =>
  (input: string | Uint8Array): T =>
    parseInput(input, rootKey) as T;

/**
 * Typed parsers (PRS-003). Each throws a `DocumentTypeMismatchError` for a document of another type, before the schema
 * check. That error is a parse error, so it carries `version` when PRS-027 applies. Each other rule of `parse` applies.
 */
export const parseCatalog = typed<CatalogDocument>("catalog");
export const parseMappingCollection = typed<MappingCollectionDocument>("mapping-collection");
export const parseProfile = typed<ProfileDocument>("profile");
export const parseComponentDefinition = typed<ComponentDefinitionDocument>("component-definition");
export const parseSystemSecurityPlan = typed<SystemSecurityPlanDocument>("system-security-plan");
export const parseAssessmentPlan = typed<AssessmentPlanDocument>("assessment-plan");
export const parseAssessmentResults = typed<AssessmentResultsDocument>("assessment-results");
export const parsePlanOfActionAndMilestones = typed<PlanOfActionAndMilestonesDocument>(
  "plan-of-action-and-milestones",
);

/** The bytes that REF-009 skips before it reads the first byte of a target. */
const skippedBeforeTarget = new Set([0x20, 0x09, 0x0a, 0x0d]);

/**
 * Parses the bytes of a target of a resolve operation (REF-009). The first byte that is not a UTF-8 byte order mark, a
 * space, a tab, a line feed or a carriage return selects JSON when it is `{`, and YAML otherwise. The parse checks the
 * allowed document types before the schema, as a typed parser does (REF-004, REF-015). A JSON target follows the
 * version rule of `parse`. A YAML target follows it too, but its error never carries `version` (PRS-027).
 */
export function parseTarget(bytes: Uint8Array, allowed: readonly string[]): OscalDocument {
  let start = 0;
  for (;;) {
    if (bytes[start] === 0xef && bytes[start + 1] === 0xbb && bytes[start + 2] === 0xbf) start += 3;
    else if (skippedBeforeTarget.has(bytes[start])) start++;
    else break;
  }
  // The YAML parse gets all the bytes, so that the indentation of the first line and the line and column of an error stay
  // as the target has them. A YAML parser skips a byte order mark and the white space before a document by itself.
  const json = bytes[start] === 0x7b;
  const input = json ? bytes.subarray(start) : yamlToJson(bytes);
  return parseInput(input, allowed, json) as OscalDocument;
}
