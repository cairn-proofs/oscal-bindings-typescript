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
 * Element validation (design.md D1, D2). `validateElement` runs the stages of one pipeline. A stage ends the operation at
 * its first failure, so the binding does no schema work on input that an earlier stage already rejects, and no
 * constraint work on an element that fails the schema.
 */
import { constraintEntries, elementConstraintFailures } from "./constraints.ts";
import { type FailureEntry, LimitExceededError, UnknownElementTypeError } from "./errors.ts";
import {
  collectSelected,
  depthLimitMessage,
  elementTypes,
  elementValidators,
  exceedsDepthLimit,
  passes,
} from "./validators.ts";

/** The result of `validateElement`. */
export interface ElementValidationResult {
  /** True when the element conforms to the schema of the element type and meets the constraint manifest. */
  readonly valid: boolean;
  /**
   * One entry for each fault of the schema (PRS-021, PRS-022, ELV-006), or, for an element that conforms to the
   * schema, one entry for each constraint failure, with the `constraint` field. Several entries can have the same
   * location. The array is empty when `valid` is true.
   */
  readonly failures: readonly FailureEntry[];
}

const singleOrManyTypes: ReadonlySet<string> = new Set(
  elementTypes.filter((row) => row.singleOrMany).map((row) => row.elementType),
);
const names: readonly string[] = Object.freeze(elementTypes.map((row) => row.elementType));

/**
 * Validates a standalone element against a named element type (ELV-001). An element that conforms to the schema also has
 * to meet the constraint manifest as an element of its type (ELV-005). A schema failure has the location of its
 * failing node, and uses the selected nested-union branch (ELV-006). An element that fails the schema gets no
 * constraint entry. Throws an `UnknownElementTypeError` for a name
 * that is not in the registry (ELV-003, ERR-008). Throws a `LimitExceededError` for a value that is nested deeper than
 * the limit (ELV-004, ERR-011).
 */
export function validateElement(elementType: string, value: unknown): ElementValidationResult {
  const validators = elementValidators(elementType);
  if (validators === undefined) throw new UnknownElementTypeError(elementType);
  if (exceedsDepthLimit(value)) throw new LimitExceededError("nesting-depth", depthLimitMessage);
  if (!passes(validators.failFast, value))
    return { valid: false, failures: collectSelected(validators.full, value, [0], singleOrManyTypes.has(elementType)) };
  const broken = elementConstraintFailures(elementType, value);
  if (broken.length === 0) return { valid: true, failures: [] };
  return { valid: false, failures: constraintEntries(broken) };
}

/** The element-type names that `validateElement` accepts: kebab-case, sorted (ELV-002). */
export function supportedElementTypes(): readonly string[] {
  return names;
}
