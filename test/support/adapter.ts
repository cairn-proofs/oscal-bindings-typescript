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
 * The only module of the conformance harness that imports the binding. Each function is one binding operation that the
 * corpus uses. A change that adds an operation replaces the matching `notImplemented()` call with the operation. The
 * runner in runner.ts holds the rules of the corpus, so no other file changes.
 */

import { buildHash, buildResource, buildRlink, type ResourceOptions, type RlinkOptions } from "../../src/backmatter.ts";
import { OscalDoc } from "../../src/document.ts";
import {
  AccessError,
  BuilderError,
  DocumentTypeMismatchError,
  type FailureEntry,
  IntegrityError,
  LimitExceededError,
  NotFoundError,
  OscalError,
  ParseError,
  ReadError,
  ReferenceResolutionError,
  ResolutionError,
  UnknownElementTypeError,
} from "../../src/errors.ts";
import type { HashAlgorithm, OscalDocument } from "../../src/generated/oscal.ts";
import {
  isValid,
  parse,
  parseAssessmentPlan,
  parseAssessmentResults,
  parseCatalog,
  parseComponentDefinition,
  parseFile,
  parseMappingCollection,
  parsePlanOfActionAndMilestones,
  parseProfile,
  parseSystemSecurityPlan,
  parseYaml,
  parseYamlFile,
} from "../../src/parse.ts";
import { serialize, serializeYaml } from "../../src/serialize.ts";
import { resolveDocumentLink, resolveImport, resolveLink, type Resolver } from "../../src/reference.ts";
import { checkRemoteConstraints, resolveProfile } from "../../src/v1/index.ts";
import type { ConstraintFailure } from "./runner.ts";
import { supportedElementTypes, validateElement } from "../../src/validate-element.ts";

/** The typed parser of each root key. */
const typedParsers: Record<string, (input: string | Uint8Array) => unknown> = {
  catalog: parseCatalog,
  "mapping-collection": parseMappingCollection,
  profile: parseProfile,
  "component-definition": parseComponentDefinition,
  "system-security-plan": parseSystemSecurityPlan,
  "assessment-plan": parseAssessmentPlan,
  "assessment-results": parseAssessmentResults,
  "plan-of-action-and-milestones": parsePlanOfActionAndMilestones,
};

/** Thrown by each adapter function until the binding has the operation. */
export class NotImplemented extends Error {
  constructor(operation: string) {
    super(`not implemented: ${operation}`);
    this.name = "NotImplemented";
  }
}

// biome-ignore lint/correctness/noUnusedVariables: the harness keeps this helper for an operation that a later pin adds.
function notImplemented(operation: string): never {
  throw new NotImplemented(operation);
}

/** The corpus error categories (cases.json, `categories`). */
export type Category = string;

/** The error class of each category. An error is in the category when it is an instance of the class. */
const categoryClasses: Record<Category, abstract new (...args: never[]) => OscalError> = {
  "parse-error": ParseError,
  "document-type-mismatch": DocumentTypeMismatchError,
  "not-found": NotFoundError,
  "read-error": ReadError,
  "access-error": AccessError,
  "unknown-element-type": UnknownElementTypeError,
  "limit-exceeded": LimitExceededError,
  "builder-error": BuilderError,
  "reference-error": ReferenceResolutionError,
  "integrity-error": IntegrityError,
  "resolution-error": ResolutionError,
};

/** FAC-002: the values that the facade reads. */
export interface FacadeView {
  wrapper: unknown;
  body: unknown;
  metadata: unknown;
  oscalVersion: string;
  uuid: string;
}

/** The five values of a facade. */
const viewOf = (doc: OscalDoc): FacadeView => ({
  wrapper: doc.wrapper,
  body: doc.body,
  metadata: doc.metadata,
  oscalVersion: doc.oscalVersion,
  uuid: doc.uuid,
});

/** The `constraint` and the `location` of each failure entry that has a constraint. */
const constraintFailuresOf = (failures: readonly FailureEntry[]): ConstraintFailure[] =>
  failures.flatMap((f) => (f.constraint === undefined ? [] : [{ id: f.constraint, location: f.location }]));
/** The `location` of each failure entry that has no constraint. */
const locationsOf = (failures: readonly FailureEntry[]): string[] =>
  failures.flatMap((f) => (f.constraint === undefined ? [f.location] : []));
/** The operations of the binding that the corpus uses. */
export interface Adapter {
  /** PRS-001: the generic parse. */
  parse(input: string | Uint8Array): unknown;
  /** PRS-003: the typed parse for the root key `documentType`. */
  parseTyped(documentType: string, input: string | Uint8Array): unknown;
  /** PRS-002: the parse of a file path. */
  parseFile(path: string): unknown;
  /** YML-006: the parse of a YAML file path. */
  parseYamlFile(path: string): unknown;
  /** The JSON serialization of a parsed document. */
  serialize(document: unknown): string;
  /** ERR-002: the non-raising validity check. */
  isValid(input: string | Uint8Array): boolean;
  /**
   * ELV-001: the validation of a standalone element. Returns the validity, the `constraint` and the `location` of each
   * failure entry that has a constraint, and the `location` of each failure entry that has none.
   */
  validateElement(
    elementType: string,
    value: unknown,
  ): { valid: boolean; constraintFailures: ConstraintFailure[]; locations: string[] };
  /** ELV-002: the list of supported element-type names. */
  elementTypes(): readonly string[];
  /** FAC-004: the assessment period accessor on the facade of a parsed document. */
  assessmentPeriod(document: unknown): { start: string | null | undefined; end: string | null | undefined };
  /** YML-005: the parse of YAML text or bytes. */
  parseYaml(input: string | Uint8Array): unknown;
  /** YML-008: the serialization to YAML. */
  serializeYaml(document: unknown): string;
  /** FAC-001: the facade of a parsed document. */
  facade(document: unknown): FacadeView;
  /** FAC-003: the facade of raw bytes. */
  facadeFromBytes(input: Uint8Array): FacadeView;
  /** FAC-003: the facade of a file path. */
  facadeFromPath(path: string): FacadeView;
  /** BMB-001: the hash builder. Returns the hash. */
  buildHash(args: { value: string; algorithm?: string }): unknown;
  /** BMB-002: the rlink builder. Returns the rlink. */
  buildRlink(args: { href: string; "media-type"?: string; hashes?: unknown[] }): unknown;
  /** BMB-004: the resource builder. The `identifier` argument is the `uuid` option. Returns the resource. */
  buildResource(args: { key?: string; title?: string; identifier?: string; "document-ids"?: unknown[] }): unknown;
  /** REF-010: resolves one import reference. */
  resolveImport(
    document: unknown,
    reference: string,
    baseUri: string | undefined,
    resolver: (uri: string) => unknown,
  ): Promise<{ document: unknown; baseUri: string | undefined }>;
  /** REF-011: resolves one link to a back-matter resource. */
  resolveLink(document: unknown, reference: string): unknown;
  /** REF-016: resolves one document link. */
  resolveDocumentLink(
    document: unknown,
    reference: string,
    baseUri: string | undefined,
    resolver: (uri: string) => unknown,
  ): Promise<{ document: unknown; baseUri: string | undefined }>;
  /** CNS-028: checks the index-has-key entries whose index reads another document. */
  checkRemoteConstraints(
    document: unknown,
    baseUri: string | undefined,
    resolver: (uri: string) => unknown,
    strict: boolean,
  ): Promise<ConstraintFailure[]>;
  /** PRR-001: resolves a profile to a catalog document. */
  resolveProfile(
    document: unknown,
    baseUri: string | undefined,
    resolver: unknown,
    timestamp: string,
  ): Promise<unknown>;
  /** The `NotFoundError` or `ReadError` of a resolver table entry of a resolve case. */
  resolverError(category: "not-found" | "read-error", uri: string): unknown;
  /** The corpus category of an error that an operation threw. */
  category(error: unknown): Category;
  /** ERR-009: whether the error is in the category, which includes each descendant of the category. */
  inCategory(error: unknown, category: Category): boolean;
  /** The count of structured failure entries of a parse error. */
  failureCount(error: unknown): number;
  /** PRS-015: the `constraint` and the `location` of each failure entry of a parse error or a builder error that has a constraint. */
  constraintFailures(error: unknown): ConstraintFailure[];
  /** PRS-021: the `location` of each failure entry of a parse error that has no constraint. */
  failureLocations(error: unknown): string[];
  /** ERR-010: the `limit` of the error, or `undefined` when no limit stopped the operation. */
  limitOf(error: unknown): string | undefined;
  /** PRS-027: the version property of the error, or `undefined` when the error does not carry it. */
  versionProperty(error: unknown): { declared: string; release: string } | undefined;
}

export const adapter: Adapter = {
  parse,
  parseTyped: (documentType, input) => {
    const parser = typedParsers[documentType];
    if (parser === undefined) throw new Error(`${documentType} is not a document type`);
    return parser(input);
  },
  parseFile,
  parseYamlFile,
  serialize: (document) => serialize(document as OscalDocument),
  isValid,
  validateElement: (elementType, value) => {
    const result = validateElement(elementType, value);
    return {
      valid: result.valid,
      constraintFailures: constraintFailuresOf(result.failures),
      locations: locationsOf(result.failures),
    };
  },
  elementTypes: supportedElementTypes,
  assessmentPeriod: (document) => new OscalDoc(document as OscalDocument).assessmentPeriod(),
  parseYaml,
  serializeYaml: (document) => serializeYaml(document as OscalDocument),
  facade: (document) => viewOf(new OscalDoc(document as OscalDocument)),
  facadeFromBytes: (input) => viewOf(OscalDoc.fromJson(input)),
  facadeFromPath: (path) => viewOf(OscalDoc.fromFile(path)),
  buildHash: ({ value, algorithm }) => buildHash(value, algorithm as HashAlgorithm | undefined),
  buildRlink: ({ href, ...options }) => buildRlink(href, options as RlinkOptions),
  buildResource: ({ identifier, ...rest }) => buildResource({ ...(rest as ResourceOptions), uuid: identifier }),
  resolveImport: (document, reference, baseUri, resolver) =>
    resolveImport(document as OscalDocument, reference, { baseUri, resolver: resolver as Resolver }),
  resolveLink: (document, reference) => resolveLink(document as OscalDocument, reference),
  resolveDocumentLink: (document, reference, baseUri, resolver) =>
    resolveDocumentLink(document as OscalDocument, reference, { baseUri, resolver: resolver as Resolver }),
  checkRemoteConstraints: async (document, baseUri, resolver, strict) =>
    constraintFailuresOf(
      await checkRemoteConstraints(document as OscalDocument, {
        baseUri,
        resolver: resolver as Resolver,
        strict,
      }),
    ),
  resolveProfile: (document, baseUri, resolver, timestamp) =>
    resolveProfile(document as OscalDocument, { baseUri, resolver: resolver as Resolver, timestamp }),
  resolverError: (category, uri) =>
    category === "not-found" ? new NotFoundError(uri) : new ReadError(uri, { cause: new Error("resolver failure") }),
  category: (error) => {
    if (error instanceof OscalError) return error.category;
    throw error;
  },
  inCategory: (error, category) => {
    if (!(error instanceof OscalError)) throw error;
    // A category that the corpus does not name has no class. An error is in no such category.
    const errorClass = categoryClasses[category];
    return errorClass !== undefined && error instanceof errorClass;
  },
  failureCount: (error) => (error instanceof ParseError ? error.failures.length : 0),
  constraintFailures: (error) =>
    error instanceof ParseError || error instanceof BuilderError ? constraintFailuresOf(error.failures) : [],
  failureLocations: (error) => (error instanceof ParseError ? locationsOf(error.failures) : []),
  limitOf: (error) => (error instanceof OscalError ? error.limit : undefined),
  // The corpus names the active release `release`. The binding names it `active`.
  versionProperty: (error) =>
    error instanceof OscalError && error.version !== undefined
      ? { declared: error.version.declared, release: error.version.active }
      : undefined,
};
