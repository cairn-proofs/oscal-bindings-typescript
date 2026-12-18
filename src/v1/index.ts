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
 * The public API of the binding for OSCAL major version 1 (VER-001, design D1). This file only re-exports. Each
 * statement has one of three forms, and test/traceability.test.ts reads them from the text of this file.
 */
export { OSCAL_RELEASE } from "../generated/release.ts";
export { buildHash, buildRlink, buildResource } from "../backmatter.ts";
export type { RlinkOptions, ResourceOptions } from "../backmatter.ts";
export { OscalDoc } from "../document.ts";
export type { AssessmentPeriod, OscalBody } from "../document.ts";
export {
  OscalError,
  ParseError,
  DocumentTypeMismatchError,
  LimitExceededError,
  BuilderError,
  NotFoundError,
  ReadError,
  UnknownElementTypeError,
  AccessError,
  ReferenceResolutionError,
  IntegrityError,
  ResolutionError,
} from "../errors.ts";
export type { ErrorCategory, Limit, FailureEntry } from "../errors.ts";
export {
  parse,
  parseFile,
  parseYaml,
  parseYamlFile,
  isValid,
  parseCatalog,
  parseMappingCollection,
  parseProfile,
  parseComponentDefinition,
  parseSystemSecurityPlan,
  parseAssessmentPlan,
  parseAssessmentResults,
  parsePlanOfActionAndMilestones,
} from "../parse.ts";
export { resolveImport, resolveLink, resolveDocumentLink } from "../reference.ts";
export type { Resolver, ResolverResult, ResolveOptions, ResolvedTarget } from "../reference.ts";
export { resolveProfile } from "../profile-resolution.ts";
export { checkRemoteConstraints } from "../remote-constraints.ts";
export { serialize, serializeYaml } from "../serialize.ts";
export type { SerializeOptions } from "../serialize.ts";
export { validateElement, supportedElementTypes } from "../validate-element.ts";
export type { ElementValidationResult } from "../validate-element.ts";
export type * from "../generated/oscal.ts";
