/**
 * The canonical JSON form of a value, as docs/canonical-json.md of the pinned artifact states. The operation holds a
 * parsed value, so the duplicate-key check of a JSON text does not apply here.
 */

/** The property names whose string values are datetimes in OSCAL 1.2.3 (docs/canonical-json.md, Datetimes). */
const DATETIME_KEYS = new Set([
  "collected",
  "date",
  "deadline",
  "end",
  "expires",
  "last-modified",
  "published",
  "start",
]);

const DATETIME = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:\d{2})?$/;

/** Writes a zero offset as Z and removes the trailing zeros of the fraction. Other strings stay as they are. */
function normalizeDatetime(value: string): string {
  const match = DATETIME.exec(value);
  if (match === null) return value;
  const fraction = (match[2] ?? "").replace(/0+$/, "");
  const offset = match[3] === "+00:00" || match[3] === "-00:00" ? "Z" : (match[3] ?? "");
  return `${match[1]}${fraction === "" ? "" : `.${fraction}`}${offset}`;
}

function serialize(value: unknown, key: string | undefined): string {
  if (value === null || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError(`the number ${value} has no JSON form`);
    // JSON.stringify uses the ECMAScript number-to-string conversion, as RFC 8785 requires.
    return JSON.stringify(value);
  }
  if (typeof value === "string") {
    return JSON.stringify(key !== undefined && DATETIME_KEYS.has(key) ? normalizeDatetime(value) : value);
  }
  if (Array.isArray(value)) return `[${value.map((item) => serialize(item, undefined)).join(",")}]`;
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    // The default string sort compares UTF-16 code units, as JCS requires.
    entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([name, item]) => `${JSON.stringify(name)}:${serialize(item, name)}`).join(",")}}`;
  }
  throw new TypeError(`a value of type ${typeof value} has no JSON form`);
}

/** The canonical form of a JSON value as a string (docs/canonical-json.md, Rules, steps 2 and 3). */
export function canonicalJson(value: unknown): string {
  return serialize(value, undefined);
}
