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
 * The fast-check generators of the property tests of `scripts/headers.ts` (Properties 1 to 3 of the license-headers
 * design). The three property tests share them, so a change here changes all three.
 */
import * as fc from "fast-check";
import { check, render, type Style } from "../../scripts/headers.ts";

/** The number of runs of each property of the license-headers feature. */
export const NUM_RUNS = 200;

export const styleArb: fc.Arbitrary<Style> = fc.constantFrom<Style>("hash", "slash");

/** The Shebang_Line: absent, or `#!/bin/sh` with its line feed. */
export const shebangArb: fc.Arbitrary<string> = fc.constantFrom("", "#!/bin/sh\n");

const BODY_CHARS = [..."abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ", " ", "#", "/", "*", "\n", "\n", "\n", "\n", "\n"];
const bodyChunkArb = fc.string({ unit: fc.constantFrom(...BODY_CHARS), maxLength: 40 });

// Some chunks are Header_Markers, in several spellings, so that the filter below discards real candidates.
const markerChunkArb = fc.constantFrom("copyright", "Copyright", "COPYRIGHT", "SPDX-License-Identifier", "spdx-license-identifier");

const MARKER_TEXTS = ["copyright", "spdx-license-identifier"] as const;

/** True when the text holds a Header_Marker, in any case, within its first 1000 characters. */
export function holdsMarker(text: string): boolean {
  const head = text.slice(0, 1000).toLowerCase();
  return MARKER_TEXTS.some((marker) => head.includes(marker));
}

/**
 * A body: empty, or text that ends with a line feed, over letters, space, `#`, `/`, `*` and line feed, without a
 * Header_Marker.
 */
export const bodyArb: fc.Arbitrary<string> = fc
  .array(fc.oneof({ weight: 20, arbitrary: bodyChunkArb }, { weight: 1, arbitrary: markerChunkArb }), { maxLength: 8 })
  .map((chunks) => chunks.join(""))
  .map((text) => (text === "" || text.endsWith("\n") ? text : text + "\n"))
  .filter((text) => !holdsMarker(text));

/** The input of Properties 1 and 2: a style, a Shebang_Line and a body. */
export const contentArb = fc.record({ style: styleArb, shebang: shebangArb, body: bodyArb });

const lineTextArb = fc.string({ unit: "grapheme-ascii", maxLength: 80 });
const charArb = fc.string({ unit: "grapheme-ascii", minLength: 1, maxLength: 1 });

type Edit = { kind: "replace" | "insert-line" | "delete-line" | "change-char" | "insert-char" | "delete-char"; text: string; line: number; column: number };

const editArb: fc.Arbitrary<Edit> = fc.record({
  kind: fc.constantFrom("replace", "insert-line", "delete-line", "change-char", "insert-char", "delete-char"),
  text: fc.oneof(lineTextArb, charArb),
  line: fc.nat(),
  column: fc.nat(),
});

function applyEdit(lines: string[], edit: Edit): string[] {
  const out = [...lines];
  const index = edit.line % (edit.kind === "insert-line" ? lines.length + 1 : lines.length);
  const original = lines[index] ?? "";
  // A one-character change needs a character to change or to delete, and a non-empty line.
  const column = original === "" ? 0 : edit.column % original.length;
  const char = edit.text.slice(0, 1);
  switch (edit.kind) {
    case "replace":
      out[index] = edit.text;
      break;
    case "insert-line":
      out.splice(index, 0, edit.text);
      break;
    case "delete-line":
      out.splice(index, 1);
      break;
    case "change-char":
      out[index] = original.slice(0, column) + char + original.slice(column + 1);
      break;
    case "insert-char":
      out[index] = original.slice(0, column) + char + original.slice(column);
      break;
    case "delete-char":
      out[index] = original.slice(0, column) + original.slice(column + 1);
      break;
  }
  return out;
}

/**
 * A mutation of the Rendered_Header: one line replaced by generated text, one line deleted, one generated line of up
 * to 80 characters inserted at any position, or one character changed, inserted or deleted inside a line. The result
 * ends with a line feed. A mutation that leaves the header unchanged, or that removes every Header_Marker, is
 * discarded. So is a mutation that `check` accepts once the empty line of Property 3 follows it, such as an empty line
 * inserted after the last line: the Rendered_Header would then still be in place.
 */
export function mutationArb(style: Style): fc.Arbitrary<string> {
  const header = render(style);
  const lines = header.slice(0, -1).split("\n");
  return editArb
    .map((edit) => applyEdit(lines, edit).join("\n") + "\n")
    .filter((mutated) => mutated !== header && holdsMarker(mutated) && !check(mutated + "\n", style));
}
