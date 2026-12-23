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
 * Runtime validators for the types of the naming manifest (design.md D1, D5).
 *
 * The complete OSCAL schema is the only source of the constraints. The validator of a type is the Ajv validate function
 * of the schema node that defines the type. The generator writes both inputs into `src/generated/`, so this module reads
 * only files of the repo.
 */
import { Ajv, type ErrorObject, type ValidateFunction } from "ajv";
import { datatypeGrammarMessages, datatypeGrammars } from "./datatypes.ts";
import { type ElementType, elementTypes, type UnionSite, unionSites } from "./generated/element-types.ts";
import importedSchema from "./generated/oscal-complete-schema.json" with { type: "json" };
import { DocumentTypeMismatchError, type FailureEntry, ParseError } from "./errors.ts";
import { normalizedPath, type Segment } from "./location.ts";

export { type ElementType, elementTypes };

/**
 * The pattern engine of design D10. It compiles a schema pattern for the JavaScript regex engine, and it replaces the
 * three constructs whose XSD meaning differs from the JavaScript meaning (PRS-007). Outside a character class:
 *
 * 1. `.` becomes `[^\n\r]`.
 * 2. `\s` becomes `[\t\n\r ]`.
 * 3. `\S` becomes `[^\t\n\r ]`.
 *
 * The translation copies each other escape and each character class unchanged. It throws for `\s` or `\S` inside a
 * character class, because no pattern of the schema has one and the translation does not cover it.
 */
export function regExpEngine(pattern: string, flags: string): RegExp {
  let out = "";
  let inClass = false;
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === "\\") {
      const next = pattern[i + 1] ?? "";
      i++;
      if (next === "s" || next === "S") {
        if (inClass) throw new Error(`pattern ${pattern}: \\${next} inside a character class is not supported`);
        out += next === "s" ? "[\\t\\n\\r ]" : "[^\\t\\n\\r ]";
      } else {
        out += c + next;
      }
    } else if (inClass) {
      if (c === "]") inClass = false;
      out += c;
    } else if (c === "[") {
      inClass = true;
      out += c;
    } else {
      out += c === "." ? "[^\\n\\r]" : c;
    }
  }
  return new RegExp(out, flags);
}
// Ajv reads `code` only to generate standalone code, which this module does not use. A name that no generated module
// defines makes a standalone build fail, so the translation cannot be skipped by mistake.
regExpEngine.code = "regExpEngine";

/** The statement with which Ajv joins the errors of a referenced schema or of a keyword to the errors before them. */
const errorJoin = /vErrors = vErrors === null \? ([\w$.]+) : vErrors\.concat\(\1\);/g;

/**
 * Makes the source of a validate function append the errors of each join in place. `concat` copies all the errors before
 * them, so the time and the memory of a failed validation grow with the square of the fault count, which the sender of a
 * document chooses. Appending is safe, because each call of a validate function or of a keyword makes its own array, and
 * no code reads that array again after the join. A loop appends the errors, because `push` with a spread has a limit on
 * the number of arguments. Throws when a join has another form, so a new version of Ajv cannot skip the change.
 */
export function appendErrors(code: string): string {
  const out = code.replace(
    errorJoin,
    "if (vErrors === null) { vErrors = $1; } else { for (const joined of $1) vErrors.push(joined); }",
  );
  if (out.includes("vErrors.concat(")) throw new Error("Ajv joins errors in a form that appendErrors does not change");
  return out;
}

/**
 * The keyword that carries the grammar of a datatype (PRS-016 to PRS-019, design D1). The copy of the schema holds it
 * on each node that has a `format` keyword, with the value of that `format`.
 */
const GRAMMAR_KEYWORD = "datatype-grammar";

/**
 * A copy of the imported schema. Each node with a string `format` value also has the `datatype-grammar` keyword, with
 * the same value. Throws when a value has no grammar in `datatypes.ts`. Ajv, `nodeAt`, `branchPointers` and
 * `siteVariants` all read this one copy, so the identity of the nodes holds.
 */
const schema: typeof importedSchema = (() => {
  const copy = structuredClone(importedSchema);
  const visit = (node: unknown): void => {
    if (node === null || typeof node !== "object") return;
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    const record = node as Record<string, unknown>;
    if (typeof record.format === "string") {
      if (!Object.hasOwn(datatypeGrammars, record.format)) {
        throw new Error(`the schema has the format ${record.format}, and datatypes.ts has no grammar for it`);
      }
      record[GRAMMAR_KEYWORD] = record.format;
    }
    Object.values(record).forEach(visit);
  };
  visit(copy);
  return copy;
})();

/**
 * One factory sets the options of both Ajv instances, so the options cannot differ by mistake. Only `allErrors`
 * differs (design D3). `verbose` adds `parentSchema` and `data` to each error, so a parse error can find the nested
 * union site of an error and the object at the site (PRS-014). `strictTypes` is off, because the schema sets a
 * `pattern` on a number (DecimalDatatype), and the default value makes Ajv write a warning to the console. The default
 * `unicodeRegExp` passes the `u` flag to the pattern engine, so `\p{L}` and `\p{N}` keep their XSD meaning (PRS-007).
 * `validateFormats` is off, so `format` is an annotation and decides no result (PRS-016). The keyword of
 * `GRAMMAR_KEYWORD` checks the grammar of each datatype instead (PRS-017 to PRS-019).
 */
function createAjv(allErrors: boolean): Ajv {
  const ajv = new Ajv({
    allErrors,
    verbose: true,
    strictTypes: false,
    validateFormats: false,
    code: { regExp: regExpEngine, process: appendErrors },
  });
  ajv.addKeyword({
    keyword: GRAMMAR_KEYWORD,
    type: "string",
    schemaType: "string",
    compile: (name: string) => {
      const grammar = datatypeGrammars[name];
      const message = datatypeGrammarMessages[name];
      // Ajv reads `errors` of the function after a call that returns false.
      const validate: { (data: string): boolean; errors?: Partial<ErrorObject>[] } = (data) => {
        if (grammar(data)) return true;
        validate.errors = [{ keyword: GRAMMAR_KEYWORD, params: {}, message }];
        return false;
      };
      return validate;
    },
    errors: true,
  });
  ajv.addSchema(schema);
  return ajv;
}

// The instance that collects each error (PRS-006), and the instance that stops at the first error.
const ajv = createAjv(true);
const failFastAjv = createAjv(false);

const pointers = new Map(elementTypes.map((row) => [row.typeName, row.pointer]));

/** The schema node at a JSON pointer of the imported schema. Throws when there is no node. */
function nodeAt(pointer: string): unknown {
  let node: unknown = schema;
  for (const segment of pointer.split("/").slice(1)) {
    const key = segment.replaceAll("~1", "/").replaceAll("~0", "~");
    if (node === null || typeof node !== "object" || !Object.hasOwn(node, key)) {
      throw new Error(`no schema node at ${pointer}`);
    }
    node = (node as Record<string, unknown>)[key];
  }
  return node;
}

/**
 * The variants of each nested union site, by the site node of the imported schema. The `parentSchema` of the `anyOf`
 * error of a site is the site node, so the map finds the site of an error by identity.
 */
const siteVariants = new Map<unknown, UnionSite["variants"]>(
  unionSites.map((site) => [nodeAt(site.pointer), site.variants]),
);
const elementPointers = new Map(elementTypes.map((row) => [row.elementType, row.pointer]));

/**
 * The Ajv validate function of a canonical type name. The function holds the errors of its last call in its `errors`
 * property. Throws for a name that is not in the manifest.
 */
export function validatorFor(typeName: string): ValidateFunction {
  const pointer = pointers.get(typeName);
  if (pointer === undefined) throw new Error(`${typeName} is not a type of the naming manifest`);
  const validate = ajv.getSchema(`${schema.$id}${pointer}`);
  if (validate === undefined) throw new Error(`${typeName}: no schema at ${pointer}`);
  return validate;
}

/** The two validators of one document branch or one element type (design D3). */
export interface Validators {
  /** Stops at the first error. Checks each input first. */
  readonly failFast: ValidateFunction;
  /** Collects each error. Runs after a failed fail-fast check. */
  readonly full: ValidateFunction;
}

/** The fail-fast and collecting validate functions of the schema node at a pointer. Throws when there is no node. */
function validatorsAt(label: string, pointer: string): Validators {
  const get = (instance: Ajv) => {
    const validate = instance.getSchema(`${schema.$id}${pointer}`);
    if (validate === undefined) throw new Error(`${label}: no schema at ${pointer}`);
    return validate;
  };
  return { failFast: get(failFastAjv), full: get(ajv) };
}

/** The pointer of the root `oneOf` branch for each root key. A branch requires its root key. */
const branchPointers = new Map<string, string>(
  (schema.oneOf as Array<{ required: string[] }>).map((branch, n) => [branch.required[0], `#/oneOf/${n}`]),
);

/** The root keys of the eight document types. */
export const rootKeys: readonly string[] = [...branchPointers.keys()];

/**
 * The validators of the document branch of a root key. Each instance compiles a branch on its first request. Throws
 * for a key that is not a root key.
 */
export function documentValidators(rootKey: string): Validators {
  const pointer = branchPointers.get(rootKey);
  if (pointer === undefined) throw new Error(`${rootKey} is not a root key`);
  return validatorsAt(rootKey, pointer);
}

/**
 * The one root key of the input (stage 4 of a parse). Throws for no root key, for two or more, and for a typed
 * mismatch. The optional `version` is the version property (PRS-027) that the `DocumentTypeMismatchError` carries. The
 * caller decides whether the property applies.
 */
export function rootKeyOf(
  value: unknown,
  expected?: string | readonly string[],
  version?: { declared: string; active: string },
): string {
  const found =
    value !== null && typeof value === "object" && !Array.isArray(value)
      ? Object.keys(value).filter((key) => rootKeys.includes(key))
      : [];
  if (found.length === 0) throw new ParseError("the input names no OSCAL document type");
  if (found.length > 1) {
    const message = `the input names more than one document type: ${found.join(", ")}`;
    throw new ParseError(message, [{ location: "$", messages: [message] }]);
  }
  if (expected !== undefined) {
    const allowed = typeof expected === "string" ? [expected] : expected;
    if (!allowed.includes(found[0])) throw new DocumentTypeMismatchError(allowed.join(" or "), found[0], version);
  }
  return found[0];
}

/**
 * The validators of an element type, by its kebab-case element-type name (design D4). Returns `undefined` for a name that
 * is not in the registry, so the caller owns the error.
 */
export function elementValidators(elementType: string): Validators | undefined {
  const pointer = elementPointers.get(elementType);
  return pointer === undefined ? undefined : validatorsAt(elementType, pointer);
}

/** The deepest nesting that a parse or an element validation accepts. An object or an array is one level. */
export const MAX_NESTING_DEPTH = 250;

/** The child values of an object or an array. */
const childrenOf = (node: object): unknown[] => (Array.isArray(node) ? node : Object.values(node));

/**
 * Whether the nesting depth of a JSON value is over the limit. The walk keeps one cursor for each open object or array,
 * so it does not recurse, and its stack grows only with the depth.
 */
export function exceedsDepthLimit(root: unknown): boolean {
  if (root === null || typeof root !== "object") return false;
  const stack = [{ values: childrenOf(root), next: 0 }];
  while (stack.length > 0) {
    const top = stack[stack.length - 1];
    if (top.next === top.values.length) {
      stack.pop();
      continue;
    }
    const value = top.values[top.next++];
    if (value !== null && typeof value === "object") {
      if (stack.length >= MAX_NESTING_DEPTH) return true;
      stack.push({ values: childrenOf(value), next: 0 });
    }
  }
  return false;
}

/** The message of the error that each operation throws when the nesting depth is over the limit. */
export const depthLimitMessage = `the nesting depth of the input is over the limit of ${MAX_NESTING_DEPTH} levels`;

/**
 * Runs a validate function on a value, and returns the result. The function then holds no errors, because a verbose
 * error can hold the whole input.
 */
export function passes(validate: ValidateFunction, value: unknown): boolean {
  const valid = validate(value) === true;
  validate.errors = null;
  return valid;
}

/** Runs a validate function on a value, and returns its errors. The function then holds no errors. */
function errorsOf(validate: ValidateFunction, value: unknown): ErrorObject[] {
  validate(value);
  const errors = validate.errors ?? [];
  validate.errors = null;
  return errors;
}

/**
 * The path of the node at an Ajv JSON Pointer, as the prefix followed by the segments of the pointer. The pointer
 * tokens are decoded before the walk. A token past a primitive becomes a name.
 */
function pathAlong(root: unknown, pointer: string, prefix: readonly Segment[]): Segment[] {
  const path = [...prefix];
  if (pointer === "") return path;
  let node = root;
  for (const rawToken of pointer.split("/").slice(1)) {
    const token = rawToken.includes("~") ? rawToken.replaceAll("~1", "/").replaceAll("~0", "~") : rawToken;
    if (Array.isArray(node)) {
      const index = Number(token);
      path.push(index);
      node = node[index];
    } else {
      path.push(token);
      node =
        node !== null && typeof node === "object" && Object.hasOwn(node, token)
          ? (node as Record<string, unknown>)[token]
          : undefined;
    }
  }
  return path;
}

/**
 * One entry for each fault of the schema (PRS-021, PRS-022). A required member that is absent, and a member that is
 * not defined, are faults of the object that holds them. Each other fault is a fault of the node at `instancePath`.
 * This function is the only owner of the location rules.
 */
function toEntries(errors: readonly ErrorObject[], root: unknown, prefix: readonly Segment[]): FailureEntry[] {
  const faults = new Map<string, { path: Segment[]; messages: string[] }>();
  for (const error of errors) {
    const instancePath = error.instancePath;
    let fault = instancePath;
    let message = error.message ?? error.keyword;
    if (error.keyword === "required") {
      fault = `${instancePath}\u0000r\u0000${String(error.params.missingProperty)}`;
    } else if (error.keyword === "additionalProperties") {
      const member = String(error.params.additionalProperty);
      fault = `${instancePath}\u0000a\u0000${member}`;
      message = `must NOT have the additional property ${JSON.stringify(member)}`;
    }
    const existing = faults.get(fault);
    if (existing === undefined) {
      faults.set(fault, { path: pathAlong(root, instancePath, prefix), messages: [message] });
    } else existing.messages.push(message);
  }
  return [...faults.values()].map(({ path, messages }) => ({ location: normalizedPath(path), messages }));
}

/** One entry for each fault of the schema in the errors of the collecting validate function (PRS-021, PRS-022). */
export function collect(full: ValidateFunction, value: unknown): FailureEntry[] {
  return toEntries(errorsOf(full, value), value, []);
}

/** A location of a value, and the types that the `type` errors of the location name (design D4 of the YAML change). */
export interface TypeLocation {
  /** A JSON Pointer from the root of the value. */
  readonly location: string;
  /** The types of the `type` errors at the location, in the order of the errors. */
  readonly types: readonly string[];
}

/**
 * The locations of a value at which the collecting validator of the document branch of a root key reports a `type`
 * error, each with the types that the errors name. The YAML reader converts the text at each location by the grammar of
 * these types (YML-004).
 */
export function typeErrors(rootKey: string, value: unknown): TypeLocation[] {
  const byLocation = new Map<string, string[]>();
  for (const error of errorsOf(documentValidators(rootKey).full, value)) {
    if (error.keyword !== "type") continue;
    const types = byLocation.get(error.instancePath) ?? [];
    for (const type of String(error.params.type).split(",")) if (!types.includes(type)) types.push(type);
    byLocation.set(error.instancePath, types);
  }
  return [...byLocation].map(([location, types]) => ({ location, types }));
}

/** The selection that owns a location: the shortest prefix of the location that the map holds, at a segment boundary. */
function ownerOf(location: string, selections: ReadonlyMap<string, unknown>): string | undefined {
  for (let i = 0; i <= location.length; i++) {
    if (i < location.length && location[i] !== "/") continue;
    const prefix = location.slice(0, i);
    if (selections.has(prefix)) return prefix;
  }
  return undefined;
}

/**
 * The errors of a value, with only the errors of the selected branch for an object that selects a nested-union branch
 * (PRS-014). An object selects a branch when it holds the distinguishing property of exactly one variant.
 */
function selectedErrors(full: ValidateFunction, value: unknown): ErrorObject[] {
  const errors = errorsOf(full, value);
  const selections = new Map<string, { typeName: string; data: object }>();
  for (const error of errors) {
    if (error.keyword !== "anyOf") continue;
    const variants = siteVariants.get(error.parentSchema);
    const data: unknown = error.data;
    if (variants === undefined || data === null || typeof data !== "object" || Array.isArray(data)) continue;
    const held = variants.filter((variant) => Object.hasOwn(data, variant.property));
    if (held.length === 1) selections.set(error.instancePath, { typeName: held[0].typeName, data });
  }
  if (selections.size === 0) return errors;
  const result: ErrorObject[] = [];
  const done = new Set<string>();
  for (const error of errors) {
    const owner = ownerOf(error.instancePath, selections);
    if (owner === undefined) {
      result.push(error);
    } else if (!done.has(owner)) {
      done.add(owner);
      const { typeName, data } = selections.get(owner)!;
      for (const inner of selectedErrors(validatorFor(typeName), data)) {
        result.push({ ...inner, instancePath: owner + inner.instancePath });
      }
    }
  }
  return result;
}

/**
 * One entry for each fault of the schema (PRS-021, PRS-022), with the failures of the selected branches only
 * (PRS-014). The prefix sets the location of an element in its single-item array (ELV-006). An element of a
 * single-or-many type is one item or a list of items (CNS-023). The JSON type of an array or an object selects its
 * branch, so the `type` errors and the `anyOf` error of the root belong to the branch that the value does not take, and
 * are no fault of the value.
 */
export function collectSelected(
  full: ValidateFunction,
  value: unknown,
  prefix: readonly Segment[] = [],
  singleOrMany = false,
): FailureEntry[] {
  let errors = selectedErrors(full, value);
  if (singleOrMany && value !== null && typeof value === "object") {
    errors = errors.filter(
      (error) => error.instancePath !== "" || (error.keyword !== "type" && error.keyword !== "anyOf"),
    );
  }
  return toEntries(errors, value, prefix);
}
