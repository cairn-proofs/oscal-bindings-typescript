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
 * The checks of the JSON text that `JSON.parse` cannot make (design.md D3, D4). The scan reads the text once. It builds
 * no value, and it reports the first duplicate key (PRS-020) and the first lone surrogate escape (PRS-023). It also
 * measures the containers of members that `JSON.parse` dropped, because a repeated key can hide a member over the
 * depth limit.
 */
import { ParseError } from "./errors.ts";
import { depthLimitMessage, MAX_NESTING_DEPTH } from "./validators.ts";

/** The keys that one object has seen. The scan starts with an array and changes to a `Set` at 16 keys. */
type KeyStore = string[] | Set<string>;

interface Frame {
  isObject: boolean;
  /** True when the next string of an object is a key. A comma sets it true. */
  expectKey: boolean;
  keys: KeyStore | undefined;
  /** The stores of an earlier call, kept for reuse. `keys` is undefined until the object has a key. */
  spareArray: string[] | undefined;
  spareSet: Set<string> | undefined;
}

/**
 * The frames of the last scan. A scan is synchronous and calls no caller code, so one module-level stack can serve each
 * call. The frames and their key stores keep their capacity, which keeps a parse from allocating them again.
 */
const frames: Frame[] = [];

const backslash = 92;
const lowerU = 117;

const duplicateMessage = (offset: number) =>
  `the JSON object has the same key two times, at character ${offset}`;
const surrogateMessage = (offset: number) =>
  `the JSON string has a lone surrogate escape, at character ${offset}`;

/** Adds a key to its object. Returns the duplicate message when the object already holds the key. */
function addKey(frame: Frame, key: string, offset: number): string | undefined {
  let keys = frame.keys;
  if (keys === undefined) {
    keys = frame.spareArray ?? [];
    frame.spareArray = undefined;
    keys.push(key);
    frame.keys = keys;
    return undefined;
  }
  if (Array.isArray(keys)) {
    if (keys.includes(key)) return duplicateMessage(offset);
    if (keys.length < 15) {
      keys.push(key);
      return undefined;
    }
    const set = frame.spareSet ?? new Set<string>();
    frame.spareSet = undefined;
    for (const item of keys) set.add(item);
    set.add(key);
    frame.spareArray = keys;
    keys.length = 0;
    frame.keys = set;
    return undefined;
  }
  if (keys.has(key)) return duplicateMessage(offset);
  keys.add(key);
  return undefined;
}

/** Returns the key store of a frame to its spare slot, so the next scan can use it again. */
function releaseKeys(frame: Frame): void {
  const keys = frame.keys;
  if (keys === undefined) return;
  if (Array.isArray(keys)) {
    keys.length = 0;
    frame.spareArray = keys;
  } else {
    keys.clear();
    frame.spareSet = keys;
  }
  frame.keys = undefined;
}

/**
 * Reads `text`, which `JSON.parse` accepted. Throws a `ParseError` for a repeated object key or a lone surrogate escape.
 * Throws the nesting-depth error when the text holds more than `MAX_NESTING_DEPTH` open containers, also when a
 * repeated key dropped that deep member from the value. Otherwise returns.
 */
export function checkJsonText(text: string): void {
  let depth = 0;
  let finding: string | undefined;
  let tooDeep = false;
  let nextBackslash = text.indexOf("\\");
  let i = 0;

  while (i < text.length) {
    const c = text.charCodeAt(i);

    if (c === 32 || c === 10 || c === 13 || c === 9) {
      i++;
      continue;
    }
    if (c !== 34) {
      if (c === 123) {
        // {
        let frame = frames[depth];
        if (frame === undefined) {
          frame = {
            isObject: true,
            expectKey: true,
            keys: undefined,
            spareArray: undefined,
            spareSet: undefined,
          };
          frames[depth] = frame;
        }
        frame.isObject = true;
        frame.expectKey = true;
        depth++;
        if (depth > MAX_NESTING_DEPTH) tooDeep = true;
        i++;
        continue;
      }
      if (c === 91) {
        // [
        let frame = frames[depth];
        if (frame === undefined) {
          frame = {
            isObject: false,
            expectKey: false,
            keys: undefined,
            spareArray: undefined,
            spareSet: undefined,
          };
          frames[depth] = frame;
        }
        frame.isObject = false;
        frame.expectKey = false;
        depth++;
        if (depth > MAX_NESTING_DEPTH) tooDeep = true;
        i++;
        continue;
      }
      if (c === 125 || c === 93) {
        // } or ]
        depth--;
        releaseKeys(frames[depth]);
        i++;
        continue;
      }
      if (c === 44) {
        // , only an object has a key after a comma.
        const top = frames[depth - 1];
        if (top?.isObject === true) top.expectKey = true;
        i++;
        continue;
      }
      // A number or a literal holds no structural character.
      i++;
      continue;
    }

    const start = i;
    const top = frames[depth - 1];
    const isKey = top?.isObject === true && top.expectKey;
    if (isKey) top.expectKey = false;

    // A plain string has no backslash before its closing quote. `nextBackslash` never moves back, so the backslash
    // search stays linear over the whole text.
    while (nextBackslash !== -1 && nextBackslash < start) {
      nextBackslash = text.indexOf("\\", nextBackslash + 1);
    }
    const plainEnd = text.indexOf('"', start + 1);
    if (nextBackslash === -1 || nextBackslash > plainEnd) {
      if (isKey && finding === undefined) {
        const duplicate = addKey(top, text.slice(start + 1, plainEnd), start);
        if (duplicate !== undefined) finding = duplicate;
      }
      i = plainEnd + 1;
      continue;
    }

    // A string with an escape. The loop reads one escape unit at a time, so an escaped quote does not end the string.
    let highSurrogate = false;
    let highSurrogateAt = 0;
    let end = -1;
    let j = start + 1;
    while (j < text.length) {
      const d = text.charCodeAt(j);
      if (d === 34) {
        end = j;
        break;
      }
      if (d !== backslash) {
        if (finding === undefined && highSurrogate) {
          finding = surrogateMessage(highSurrogateAt);
          highSurrogate = false;
        }
        j++;
        continue;
      }

      const escaped = text.charCodeAt(j + 1);
      if (escaped !== lowerU) {
        if (finding === undefined && highSurrogate) {
          finding = surrogateMessage(highSurrogateAt);
          highSurrogate = false;
        }
        j += 2;
        continue;
      }

      const code = Number.parseInt(text.slice(j + 2, j + 6), 16);
      if (code >= 0xd800 && code <= 0xdbff) {
        if (finding === undefined) {
          if (highSurrogate) finding = surrogateMessage(highSurrogateAt);
          highSurrogate = true;
          highSurrogateAt = j;
        }
      } else if (code >= 0xdc00 && code <= 0xdfff) {
        if (finding === undefined) {
          if (highSurrogate) highSurrogate = false;
          else finding = surrogateMessage(j);
        }
      } else if (finding === undefined) {
        if (highSurrogate) finding = surrogateMessage(highSurrogateAt);
        highSurrogate = false;
      }
      j += 6;
    }
    if (finding === undefined && highSurrogate) finding = surrogateMessage(highSurrogateAt);

    if (isKey && finding === undefined) {
      const key = JSON.parse(text.slice(start, end + 1)) as string;
      const duplicate = addKey(top, key, start);
      if (duplicate !== undefined) finding = duplicate;
    }
    i = end + 1;
  }

  // A text with a deep member that a repeated key dropped can grow the stack far past the limit. Do not keep that memory.
  if (frames.length > MAX_NESTING_DEPTH + 1) frames.length = MAX_NESTING_DEPTH + 1;
  if (tooDeep) throw new ParseError(depthLimitMessage, [], { limit: "nesting-depth" });
  if (finding !== undefined) throw new ParseError(finding);
}
