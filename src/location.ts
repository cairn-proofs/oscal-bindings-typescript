export type Segment = string | number;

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
