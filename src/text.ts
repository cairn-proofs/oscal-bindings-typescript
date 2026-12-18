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
 * The text decode that the JSON pipeline and the YAML reader share (design.md D1). A value that is not text or bytes,
 * and bytes that are not valid UTF-8, give the same `ParseError` for JSON and YAML input.
 */
import { ParseError } from "./errors.ts";

const utf8 = new TextDecoder("utf-8", { fatal: true });

/** The text of an input. Throws a `ParseError` for a value that is not text or bytes, and for bytes that are not UTF-8. */
export function decodeText(input: string | Uint8Array): string {
  if (typeof input === "string") return input;
  if (!(input instanceof Uint8Array)) throw new ParseError("the input is not text or bytes");
  try {
    return utf8.decode(input);
  } catch {
    throw new ParseError("the input is not valid UTF-8");
  }
}
