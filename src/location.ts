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

export type Segment = string | number;

// biome-ignore lint/suspicious/noControlCharactersInRegex: the escape rule names these control characters.
const needsEscape = /[\u0000-\u001f'\\]/;
const hex2 = (code: number): string => code.toString(16).padStart(2, "0");

function escapeName(name: string): string {
  if (!needsEscape.test(name)) return name;
  let out = "";
  for (const char of name) {
    switch (char) {
      case "\b":
        out += "\\b";
        break;
      case "\f":
        out += "\\f";
        break;
      case "\n":
        out += "\\n";
        break;
      case "\r":
        out += "\\r";
        break;
      case "\t":
        out += "\\t";
        break;
      case "'":
        out += "\\'";
        break;
      case "\\":
        out += "\\\\";
        break;
      default: {
        const code = char.codePointAt(0)!;
        out += code <= 0x1f ? `\\u00${hex2(code)}` : char;
      }
    }
  }
  return out;
}

const hexDigit = /^[0-9a-f]{2}$/;

/**
 * Reads the Normalized Path that `normalizedPath` writes (RFC 9535, Section 2.7). A name uses the short escapes and
 * the `\u00xx` escapes of `escapeName`, and an index is `0` or a digit 1 to 9 followed by digits. Returns
 * `undefined` for each other text.
 */
export function parseNormalizedPath(text: string): Segment[] | undefined {
  if (typeof text !== "string" || text[0] !== "$") return undefined;
  const segments: Segment[] = [];
  let i = 1;
  while (i < text.length) {
    if (text[i] !== "[") return undefined;
    i++;
    if (text[i] === "'") {
      i++;
      let name = "";
      let closed = false;
      while (i < text.length) {
        const char = text[i++];
        if (char === "'") {
          closed = true;
          break;
        }
        if (char === "\\") {
          const escaped = text[i++];
          switch (escaped) {
            case "b":
              name += "\b";
              break;
            case "f":
              name += "\f";
              break;
            case "n":
              name += "\n";
              break;
            case "r":
              name += "\r";
              break;
            case "t":
              name += "\t";
              break;
            case "'":
              name += "'";
              break;
            case "\\":
              name += "\\";
              break;
            case "u": {
              if (text.slice(i, i + 2) !== "00") return undefined;
              const hex = text.slice(i + 2, i + 4);
              if (!hexDigit.test(hex)) return undefined;
              const code = Number.parseInt(hex, 16);
              // `escapeName` writes the short escapes for these five code points, so it writes no `\u00xx` for them.
              if (code > 0x1f || code === 0x08 || code === 0x09 || code === 0x0a || code === 0x0c || code === 0x0d) {
                return undefined;
              }
              name += String.fromCharCode(code);
              i += 4;
              break;
            }
            default:
              return undefined;
          }
        } else {
          if (char.codePointAt(0)! <= 0x1f) return undefined;
          name += char;
        }
      }
      if (!closed || text[i] !== "]") return undefined;
      i++;
      segments.push(name);
    } else if (text[i] >= "0" && text[i] <= "9") {
      const start = i;
      while (text[i] >= "0" && text[i] <= "9") i++;
      const digits = text.slice(start, i);
      if (digits.length > 1 && digits[0] === "0") return undefined;
      if (text[i] !== "]") return undefined;
      i++;
      segments.push(Number(digits));
    } else return undefined;
  }
  return segments;
}

/** The RFC 9535 Normalized Path of a node (PRS-015). A string is a member name, and a number is an array index. */
export function normalizedPath(segments: readonly Segment[]): string {
  let path = "$";
  for (const segment of segments) {
    path += typeof segment === "number" ? `[${segment}]` : `['${escapeName(segment)}']`;
  }
  return path;
}

const isLowSurrogate = (code: number): boolean => code >= 0xdc00 && code <= 0xdfff;

/** Compares two names by Unicode code point, not by UTF-16 code unit (CNS-026). */
function compareNames(a: string, b: string): number {
  let i = 0;
  while (i < a.length && i < b.length && a.charCodeAt(i) === b.charCodeAt(i)) i++;
  if (i === a.length || i === b.length) return a.length - b.length;
  if (
    i > 0 &&
    a.charCodeAt(i - 1) >= 0xd800 &&
    a.charCodeAt(i - 1) <= 0xdbff &&
    (isLowSurrogate(a.charCodeAt(i)) || isLowSurrogate(b.charCodeAt(i)))
  ) {
    i--;
  }
  return a.codePointAt(i)! - b.codePointAt(i)!;
}

/**
 * The order of two locations (CNS-026). Indexes compare as numbers, names compare by Unicode code point, and an index
 * comes before a name.
 */
export function compareLocations(a: readonly Segment[], b: readonly Segment[]): number {
  const length = Math.min(a.length, b.length);
  for (let i = 0; i < length; i++) {
    const left = a[i];
    const right = b[i];
    if (left === right) continue;
    if (typeof left === "number") {
      if (typeof right === "number") return left - right;
      return -1;
    }
    if (typeof right === "number") return 1;
    return compareNames(left, right);
  }
  return a.length - b.length;
}
