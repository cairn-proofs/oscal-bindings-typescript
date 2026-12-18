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
 * The error model of the binding (design.md D2, D5). Each failure of an operation is an `OscalError` with one of the
 * categories of ERR-001.
 */

/** The error categories of the corpus (ERR-001). */
export type ErrorCategory =
  | "parse-error"
  | "document-type-mismatch"
  | "not-found"
  | "read-error"
  | "access-error"
  | "unknown-element-type"
  | "limit-exceeded"
  | "builder-error"
  | "reference-error"
  | "integrity-error"
  | "resolution-error";

/** The documented limits of the binding (ERR-010). */
export type Limit = "nesting-depth" | "alias-expansion";

/**
 * One failure of a parse: a fault of the schema (PRS-006, design.md D5), or one constraint failure (PRS-015). A schema
 * failure has one entry for each fault. A constraint failure has its own entry, so several entries can have the same
 * location.
 */
export interface FailureEntry {
  /**
   * The RFC 9535 Normalized Path of the failing node. For an element, the path is in the array that holds only the
   * element, so it starts with `$[0]`.
   */
  readonly location: string;
  /** The messages of that fault, in the order of the validator errors. */
  readonly messages: readonly string[];
  /** The `id` of the manifest entry that failed. Only a constraint failure has it. A schema failure has none. */
  readonly constraint?: string;
}

/** The base class of each error that an operation of the binding throws on purpose. */
export class OscalError extends Error {
  readonly category: ErrorCategory;
  /** The documented limit that stopped the operation, or `undefined` when no limit stopped it (ERR-010). */
  readonly limit: Limit | undefined;
  /**
   * The version property (ERR-010), or `undefined` when the error does not carry it. A parse error of a JSON input
   * carries it when the input has no fault of PRS-020 or PRS-023, the error identifies no limit, and the declared
   * version is not the text of the active release (PRS-027). `declared` is the declared version and `active` is the
   * active release. A parse error of a YAML input never carries it. The constructor does not check these conditions:
   * the parse pipeline owns them, because only the pipeline knows the form of the input.
   */
  readonly version: { declared: string; active: string } | undefined;

  constructor(
    category: ErrorCategory,
    message: string,
    limit?: Limit,
    version?: { declared: string; active: string },
  ) {
    super(message);
    this.name = new.target.name;
    this.category = category;
    this.limit = limit;
    this.version = version;
  }
}

/**
 * The input is not an OSCAL document or an OSCAL element: it is not text, not JSON, too deep, has a repeated key, has a
 * lone surrogate escape, or is not valid against the schema.
 */
export class ParseError extends OscalError {
  /**
   * One entry for each fault of the schema, or one entry for each constraint failure. The array is empty when the
   * failure has no location.
   */
  readonly failures: readonly FailureEntry[];

  constructor(
    message: string,
    failures: readonly FailureEntry[] = [],
    options: { category?: ErrorCategory; limit?: Limit; version?: { declared: string; active: string } } = {},
  ) {
    super(options.category ?? "parse-error", message, options.limit, options.version);
    this.failures = failures;
  }
}

/**
 * A typed parser read a document of another type (ERR-005). A caller that catches `ParseError` also catches it. It is a
 * parse error, so it carries `version` when PRS-027 applies. The optional `version` is that property.
 */
export class DocumentTypeMismatchError extends ParseError {
  constructor(expectedRootKey: string, actualRootKey: string, version?: { declared: string; active: string }) {
    super(`expected a ${expectedRootKey} document, but the root key is ${actualRootKey}`, [], {
      category: "document-type-mismatch",
      version,
    });
  }
}

/** Element validation stopped at a documented limit (ERR-011). It is not a parse error. */
export class LimitExceededError extends OscalError {
  declare readonly limit: Limit;

  constructor(limit: Limit, message: string) {
    super("limit-exceeded", message, limit);
  }
}

/** A back-matter builder received invalid input (ERR-013). It is not a parse error. */
export class BuilderError extends OscalError {
  /**
   * One entry for each fault of the schema, or one entry for each constraint failure. The array is empty when the
   * failure has no location.
   */
  readonly failures: readonly FailureEntry[];

  constructor(message: string, failures: readonly FailureEntry[] = []) {
    super("builder-error", message);
    this.failures = failures;
  }
}

/** A path does not exist (ERR-006). The optional message replaces the default for a target that is not a file. */
export class NotFoundError extends OscalError {
  readonly path: string;

  constructor(path: string, message?: string) {
    super("not-found", message ?? `file not found: ${path}`);
    this.path = path;
  }
}

/**
 * A file-path parse cannot read a path that exists (ERR-012). It is not a parse error and not a not-found error. The
 * optional message replaces the default for a target that is not a file.
 */
export class ReadError extends OscalError {
  readonly path: string;

  constructor(path: string, options: { cause?: unknown; message?: string } = {}) {
    super("read-error", options.message ?? `cannot read the file: ${path}`);
    this.path = path;
    if (options.cause !== undefined) this.cause = options.cause;
  }
}

/** An element-validation call names an element type that the binding does not recognize (ERR-008). */
export class UnknownElementTypeError extends OscalError {
  readonly elementType: string;

  constructor(elementType: string) {
    super("unknown-element-type", `unknown element type: ${elementType}`);
    this.elementType = elementType;
  }
}

/** A type-restricted accessor reads a document type that it does not support (ERR-007). */
export class AccessError extends OscalError {
  readonly documentType: string;

  constructor(documentType: string, message: string) {
    super("access-error", message);
    this.documentType = documentType;
  }
}
/** A reference does not resolve to its target (ERR-014). The name avoids the JavaScript global `ReferenceError`. */
export class ReferenceResolutionError extends OscalError {
  constructor(message: string) {
    super("reference-error", message);
  }
}
/** A document fails an integrity check (ERR-015). */
export class IntegrityError extends OscalError {
  constructor(message: string) {
    super("integrity-error", message);
  }
}
/** A profile resolution fails (ERR-016). */
export class ResolutionError extends OscalError {
  constructor(message: string) {
    super("resolution-error", message);
  }
}
