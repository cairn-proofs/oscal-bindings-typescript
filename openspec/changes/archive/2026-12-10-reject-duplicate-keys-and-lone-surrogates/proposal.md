# Proposal

## Why

This change implements #79, part of #77. The pinned contract, release `0.11.0+oscal.1.2.3`, makes two inputs a parse
error. The first input is a JSON object with two members of the same key (PRS-020). The second input is a JSON string
with the escape of a lone surrogate (PRS-023). `JSON.parse` keeps the last of two equal keys and accepts a lone
surrogate escape. So `parse` and `isValid` accept both inputs today. Four corpus cases fail, and
`test/conformance/expected-failures.json` lists them under #79.

## What Changes

1. A new module `src/json-text.ts` scans the text of a JSON input. It builds no value. It reports the first duplicate
   key and the first lone surrogate escape.
2. The JSON pipeline in `src/parse.ts` runs the scan after `JSON.parse` and the depth check. A finding is a
   `ParseError` with no entries and no limit. `parse`, `parseFile`, the typed parsers and `isValid` use this pipeline.
   `parseYaml` and `parseYamlFile` use it too, because they write JSON text and call the same pipeline.
3. The four cases `parse/duplicate-key`, `parse/duplicate-key-escaped`, `parse/lone-high-surrogate` and
   `parse/lone-low-surrogate` leave `test/conformance/expected-failures.json`.
4. `openspec/traceability.json` sets PRS-020, PRS-023 and ERR-004 to `implemented`, cites them in the entries of the
   parse operations, and gets a new `badge` and a new `corpus` member.
5. New unit tests cover the scan, the order of the checks, the YAML path and the shape of the error.

The scan keeps `JSON.parse` as the reader. A valid document still gives the same value as before.

## Capabilities

### New Capabilities

None. The contract is in the store, and the binding has no local requirement. The change sets `skip_specs: true`.

### Modified Capabilities

None.

## Impact

1. New files: `src/json-text.ts` and `test/json-text.test.ts`.
2. Changed files: `src/parse.ts`, `src/errors.ts` (a comment only), `test/parse.test.ts`, `test/yaml.test.ts`,
   `test/conformance/expected-failures.json` and `openspec/traceability.json`.
3. No export changes. No new public name. The record needs no new operation entry.
4. A `ParseError` now reports two more inputs. A caller that relied on the last-key-wins result or on a lone surrogate
   now gets a `ParseError`. This is the intended contract behavior, so the change is not marked **BREAKING**.
5. The cost of `parse` for valid input grows by the cost of one pass over the text.
   [Design D6](design.md#d6-the-cost-gate) sets the limit.
6. `PERFORMANCE.md` does not change here. It names spec artifact 0.9.0, and a partial refresh would mix two releases.
   The last issue of the milestone #77 refreshes it.
7. Out of scope: the resolution of references (#84) and the checks of other issues in #77. Also out of scope are a
   new limit and a check for a raw lone surrogate character in a JavaScript string input.
