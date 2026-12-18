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
 * The strict RFC 3986 resolution of an `href` against a base URI (REF-002, REF-003). The function follows Section 5.2
 * with the strict rule, so a reference that has a scheme keeps it as written, and it writes the result by Section 5.3
 * without the fragment. It changes no other character, so the case of a host and each percent-encoding stay as written.
 */
import { datatypeGrammars } from "./datatypes.ts";
import { ReferenceResolutionError } from "./errors.ts";

/** The parts of a URI-reference, as the regular expression of RFC 3986, Appendix B, reads them. */
interface UriParts {
  readonly scheme: string | undefined;
  readonly hasAuthority: boolean;
  readonly authority: string | undefined;
  readonly path: string;
  readonly hasQuery: boolean;
  readonly query: string | undefined;
}

// RFC 3986 Appendix B. The groups are scheme, authority, path, query and fragment, each without its delimiter.
const URI_REFERENCE = /^(([^:/?#]+):)?(\/\/([^/?#]*))?([^?#]*)(\?([^#]*))?(#(.*))?$/;

function split(uri: string): UriParts {
  const match = URI_REFERENCE.exec(uri)!;
  return {
    scheme: match[2],
    hasAuthority: match[3] !== undefined,
    authority: match[4],
    path: match[5],
    hasQuery: match[6] !== undefined,
    query: match[7],
  };
}

/** Removes the last segment of the output, as Section 5.2.4 states. */
function removeLastSegment(output: string): string {
  const slash = output.lastIndexOf("/");
  return slash === -1 ? "" : output.slice(0, slash);
}

/** The remove_dot_segments algorithm of RFC 3986, Section 5.2.4. */
function removeDotSegments(path: string): string {
  let input = path;
  let output = "";
  while (input !== "") {
    if (input.startsWith("../")) input = input.slice(3);
    else if (input.startsWith("./")) input = input.slice(2);
    else if (input.startsWith("/./")) input = `/${input.slice(3)}`;
    else if (input === "/.") input = "/";
    else if (input.startsWith("/../")) {
      input = `/${input.slice(4)}`;
      output = removeLastSegment(output);
    } else if (input === "/..") {
      input = "/";
      output = removeLastSegment(output);
    } else if (input === "." || input === "..") input = "";
    else {
      const from = input.startsWith("/") ? 1 : 0;
      const next = input.indexOf("/", from);
      output += next === -1 ? input : input.slice(0, next);
      input = next === -1 ? "" : input.slice(next);
    }
  }
  return output;
}

/** The merge of paths of RFC 3986, Section 5.2.3. */
function merge(base: UriParts, referencePath: string): string {
  if (base.hasAuthority && base.path === "") return `/${referencePath}`;
  const slash = base.path.lastIndexOf("/");
  return `${slash === -1 ? "" : base.path.slice(0, slash + 1)}${referencePath}`;
}

/** Writes the result by RFC 3986, Section 5.3, without the fragment (REF-003). */
function compose(
  scheme: string,
  hasAuthority: boolean,
  authority: string | undefined,
  path: string,
  hasQuery: boolean,
  query: string | undefined,
): string {
  let result = `${scheme}:`;
  if (hasAuthority) result += `//${authority}`;
  result += path;
  if (hasQuery) result += `?${query}`;
  return result;
}

/**
 * Resolves `href` against `base` by RFC 3986, Section 5.2, with the strict rule. The result has no fragment. Throws a
 * `ReferenceResolutionError` when `href` is not a URI-reference, or when it is relative and `base` is absent.
 */
export function resolveHref(base: string | undefined, href: string): string {
  if (!datatypeGrammars["uri-reference"](href)) {
    throw new ReferenceResolutionError(`the href ${href} is not a URI reference`);
  }
  const reference = split(href);
  if (reference.scheme !== undefined) {
    return compose(
      reference.scheme,
      reference.hasAuthority,
      reference.authority,
      removeDotSegments(reference.path),
      reference.hasQuery,
      reference.query,
    );
  }
  if (base === undefined) {
    throw new ReferenceResolutionError(`the href ${href} is relative, and the document has no base URI`);
  }
  const target = split(base);
  // The base URI is absolute when this function is called, so it has a scheme.
  const scheme = target.scheme as string;
  let hasAuthority: boolean;
  let authority: string | undefined;
  let path: string;
  let hasQuery: boolean;
  let query: string | undefined;
  if (reference.hasAuthority) {
    hasAuthority = true;
    authority = reference.authority;
    path = removeDotSegments(reference.path);
    hasQuery = reference.hasQuery;
    query = reference.query;
  } else {
    hasAuthority = target.hasAuthority;
    authority = target.authority;
    if (reference.path === "") {
      path = target.path;
      hasQuery = reference.hasQuery || target.hasQuery;
      query = reference.hasQuery ? reference.query : target.query;
    } else {
      path = removeDotSegments(
        reference.path.startsWith("/") ? reference.path : merge(target, reference.path),
      );
      hasQuery = reference.hasQuery;
      query = reference.query;
    }
  }
  return compose(scheme, hasAuthority, authority, path, hasQuery, query);
}
