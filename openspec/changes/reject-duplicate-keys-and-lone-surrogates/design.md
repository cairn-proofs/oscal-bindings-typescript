# Design

## Context

See [proposal.md, Why](proposal.md#why). These facts shape the approach.

1. `src/parse.ts` holds one pipeline. `read` runs `decodeJson` (text decode, then `JSON.parse`), then
   `exceedsDepthLimit`, then `rootKeyOf`. `parseInput` adds the schema check and the constraint check. `parse`,
   `parseFile`, the typed parsers and `isValid` all call `read`. `isValid` catches every error and returns false.
2. `parseYaml` calls `yamlToJson`, then `parseInput`. `yamlToJson` writes the JSON text of the value with
   `JSON.stringify` for each string and each key (`src/yaml.ts`, `jsonText`). `JSON.stringify` writes a lone surrogate
   as an escape such as `\ud800`. The YAML reader rejects a repeated mapping key before it writes the text (YML-003,
   message "a mapping holds the same key two times"). So the JSON text of a YAML input never has a duplicate key.
3. YML-005 says that the result of `parseYaml` is the result of the JSON parse operation for the JSON text of the input.
   So PRS-023 applies to a YAML input through the shared pipeline.
4. `JSON.parse` keeps the last of two equal keys. It accepts `"\ud800"` and gives a string with a lone surrogate.
5. `exceedsDepthLimit` stops the pipeline for a value deeper than 250 levels, with `limit: "nesting-depth"`. A test in
   `test/parse.test.ts` shows that a depth of 5000 gives a `ParseError` and not a `RangeError`. `JSON.parse` itself
   reads that depth.
6. The pinned corpus has five cases for this change. Four fail now. `test/conformance/expected-failures.json` lists
   them under #79: `parse/duplicate-key`, `parse/duplicate-key-escaped`, `parse/lone-high-surrogate` and
   `parse/lone-low-surrogate`. The case `round-trip/surrogate-pair` passes now and must still pass. The corpus has no
   YAML case for a lone surrogate.
7. `docs/security.md` warns that an error can carry text that an attacker chose.
8. In the record, PRS-020, PRS-023 and ERR-004 have the status `not-implemented`. No operation entry cites them.
   The checker fails when an entry cites a requirement with that status (SRF-016.03).

## Goals / Non-Goals

**Goals:**

1. `parse`, `parseFile`, the typed parsers, `parseYaml`, `parseYamlFile` and `isValid` follow PRS-020 and PRS-023.
2. A valid document gives the same value as before, also at the limit of 250 levels.
3. The four listed corpus cases pass, and the entries leave the list.

**Non-Goals:**

1. A new public name, a new error class or a new limit.
2. A check for a raw lone surrogate character in a JavaScript string input. PRS-023 names an escape. The binding
   checks escapes only.
3. A change to the YAML reader.

## Decisions

### D1: A scan of the text, and `JSON.parse` stays the reader

A new module `src/json-text.ts` holds `checkJsonText(text: string): void`. It reads the text once, builds no value, and
throws a `ParseError` for its first finding. `JSON.parse` still builds the value.

Alternatives:

1. A reader that builds its own tree. It sees each member, but it slows each `parse` call, it needs its own
   `__proto__` handling, and it must match `JSON.parse` on numbers and on every error. Rejected.
2. `String.prototype.isWellFormed` on each parsed string for PRS-023. This needs a walk over the whole value, and it
   cannot see a duplicate key. The scan has to read the text for PRS-020, so it also does PRS-023. Rejected.
3. The reviver of `JSON.parse`. A reviver runs once for each final member, so it never sees the dropped member.
   Rejected.

### D2: The scan runs after `JSON.parse` and the depth check

`read` gets one new stage between `exceedsDepthLimit` and `rootKeyOf`. `decodeJson` returns the text and the value,
so `read` can pass the text to the scan. The first failure of this order ends the operation:

1. The text decode (not text, not UTF-8).
2. `JSON.parse` (not valid JSON).
3. The depth limit (`limit: "nesting-depth"`).
4. The scan (duplicate key, lone surrogate escape).
5. The root key, the schema and the constraints, as before.

The issue comment proposes a scan before `JSON.parse`. This design puts it after for two reasons. First, the scan can
assume valid JSON, so it needs no error recovery. Second, the order lets an input that is too deep and also has a
duplicate key keep the result `limit: "nesting-depth"`, as the issue asks. PRS-010 states that an input over a
documented limit is a parse error that identifies the limit. The cost for an invalid document is nothing, because the
scan does not run for an input that `JSON.parse` rejects.

The depth check of stage 3 measures the value that `JSON.parse` returns. That value lost each dropped duplicate
member, so a deep member that the parse dropped is not in it. For `{"x":<300 levels>,"x":1}`, stage 3 sees no depth
problem, and the scan must report the limit. The scan therefore does not stop at its first finding. It records the
finding, reads to the end of the text, and counts the open containers (D3.8). At the end:

1. When the count went over `MAX_NESTING_DEPTH`, the scan throws
   `new ParseError(depthLimitMessage, [], { limit: "nesting-depth" })`.
2. Otherwise the scan throws the recorded finding.
3. When the scan has no finding, it returns. A valid document already gets one full pass, so its cost does not change.
   A document with no finding has no dropped member, so stage 3 has already measured its depth.

The scan stays a loop with its own stack, and it does not recurse. The depth bound makes recursion safe today, but a
loop does not depend on a limit that a later change can move.

### D3: The scan

The scan reads `text` with one index. It keeps one frame for each open container. A frame holds a flag `isObject`, a
flag `expectKey`, and the keys of the object.

1. `{` pushes an object frame with `expectKey` true. `[` pushes an array frame. `}` and `]` pop.
2. `,` sets `expectKey` true when the top frame is an object. Any other character outside a string changes nothing.
   A number or a literal holds no `"`, `{`, `}`, `[`, `]` or `,`, so the scan reads past it.
3. `"` starts a string. The string is a key when the top frame is an object and `expectKey` is true. A key sets
   `expectKey` to false.
4. A string with no backslash ends at the next `"`. The scan finds it with `indexOf`. The scan keeps the position of
   the next backslash in the text. It looks for a new one only after the index passes that position, so the total work
   stays linear. The key of such a string is `text.slice(start + 1, end)`.
5. A string with a backslash goes through the escape loop. The loop reads `\` and the next character as one unit, so
   `\\u0041` is a backslash and the text `u0041`, not an escape. For `\u` it reads four hex digits, in either case.
   The loop applies the surrogate rule of D3.7 and finds the closing `"`. The key of such a string is
   `JSON.parse(text.slice(start, end + 1))`. This call cannot throw, because the text is valid JSON.
6. A key goes into the key store of its object. The store is an array while it holds fewer than 16 keys, and it
   becomes a `Set` at 16. A key that is in the store gives the duplicate finding. An empty object never allocates a
   store. The array form avoids a `Set` for each small object. A prototype of the scan on the largest corpus document
   (22 KiB) took about 24 µs with this rule. It took about 33 µs with a `Set` for each object. `JSON.parse` of the same
   text took about 21 µs.
7. The surrogate rule. While the loop reads a string, it keeps one flag: a high surrogate escape (`\uD800` to `\uDBFF`)
   was the last unit. A low surrogate escape (`\uDC00` to `\uDFFF`) with the flag false is a finding. Any other unit
   with the flag true is a finding. This includes a second high escape, another escape, a raw character and the closing
   `"`. A low escape with the flag true clears the flag.

8. The depth count. The scan counts the open containers, which is the size of its frame stack. When the count goes over
   `MAX_NESTING_DEPTH` (250), the scan sets a flag `tooDeep`. The scan does not stop at a finding or at this point. It
   reads to the end of the text, and D2 states what it throws then. After the first finding, the scan skips the key
   stores and the surrogate rule. It only counts containers and finds the end of each string.

Keys compare as JavaScript strings after decoding. A key is the same as another when its UTF-16 code units are the same.
The scan applies no Unicode normalization and no case folding. `"a"` and `"\u0061"` are the same key.
`"\ud83d\ude00"` and the raw character U+1F600 are the same key. The key `__proto__` is a normal string here, and it
stays an own property in the value that `JSON.parse` builds.

### D4: The error

Each finding is `new ParseError(message)`. The error has no entries and no limit, as the YAML reader does for its own
rejections. The two messages are:

1. `the JSON object has the same key two times, at character <offset>`
2. `the JSON string has a lone surrogate escape, at character <offset>`

`<offset>` is a zero-based index into the decoded text, in UTF-16 units. For a duplicate key it is the index of the
opening `"` of the second key. For a lone low surrogate it is the index of the backslash of that low escape. For a lone
high surrogate it is always the index of the backslash of that high escape. This holds when the next unit is a second
high escape, another escape, a raw character or the closing `"`. The scan detects the finding at the next unit, but it
reports the offset of the high escape. It keeps the offset of the last high escape. A message holds no text of the
input, because `docs/security.md` warns about attacker text in an error. The scan does not log.

### D5: YAML input needs no code change

`parseYaml` reaches the scan through `parseInput`. A YAML double-quoted `"\ud800"` becomes a string with a lone
surrogate, `JSON.stringify` writes it as `\ud800`, and the scan rejects it with the message of D4. The offset is an
index into the JSON text that `yamlToJson` writes, not into the YAML input. A YAML mapping with a repeated key never
reaches the scan, because the reader throws first. The tests state both facts.

### D6: The cost gate

The scan reads each character outside a plain string once, so its cost is linear. A valid parse pays for it on each
call. The prototype measured about 24 µs for the scan and about 21 µs for `JSON.parse` on the largest corpus document
(22 KiB). This estimate put the scan at about 12 percent of the parse. The measured scan cost is about twice that.
Single runs also swing widely. The same code gave a rise from 14 to 32 percent for system-security-plan. A service that
parses thousands of documents each second on one core is not a use case of this binding. This design sets this gate
instead:

1. On one quiet machine, run `npm run bench -- --json tmp/base.json` before the change and
   `npm run bench -- --baseline tmp/base.json` after it. Repeat the pair three times, back to back.
2. For each row of "Parse, valid input", calculate the mean of the three median rises and the mean of the three
   "Allocated/op" rises.
3. The mean median rise of each row must be 25 percent or less. The mean "Allocated/op" rise must be 12 percent or
   less. A row above a limit stops the change. The implementer reports the numbers and does not tune the scan further
   without a decision.

The gate result goes in the pull request description. `PERFORMANCE.md` does not change here
([proposal.md, Impact](proposal.md#impact)).

### D7: The record

1. PRS-020 and PRS-023 get the status `implemented`.
2. ERR-004 gets the status `implemented`. D9 of the archived change `2026-12-10-adopt-spec-0-11-runner-and-record`
   makes a requirement `not-implemented` when a listed corpus case cites it, with one exception. The exception is a
   case whose owner is #80 or #81 and that fails only in the comparison of constraint or location pairs. The listed
   cases that cite ERR-004 are the four #79 cases (ERR-004.06 and ERR-004.07) and `parse/allowed-value-case`
   (ERR-004.05, owner #80). That last case fails only in the location format of `oscal-activity-type-values`, and it
   gives the right validity, category and constraint id, so it meets the exception. After the four #79 entries leave
   the list, D9 makes ERR-004 `implemented`. The issue names ERR-004 item 4 and ERR-004.06 as the category of these
   inputs. 3. The entries `parse`, `parseYaml`, `parseYamlFile` and `isValid` cite PRS-020 and PRS-023. These are the
   entries that cite PRS-019 and run the shared pipeline. The entries `parse`, `parseYaml` and `parseYamlFile` also
   cite ERR-004. `isValid` already cites ERR-002, which PRS-020 and PRS-023 name for the validity check. `parseFile`
   and the typed parsers keep their entries, as they keep them for PRS-016 to PRS-019. 4. The `corpus` member and the
   `badge` come from the checker with `--write` and the corpus results of a run, as `DEVELOPING.md` states. The count
   of expected failures drops from 448 to 444.

### D8: Comments

The comment of `ParseError` in `src/errors.ts` says "not text, not JSON, too deep, or not valid against the schema". It
gets "has a repeated key, has a lone surrogate escape" in the list. The comments of `parse` and `isValid` in
`src/parse.ts` cite PRS-020 and PRS-023. The stage list in the header of `src/parse.ts` and the comment of `read`
name the new stage. The API reference builds from these comments.

## Validation and error handling

Input of the scan: one string, from `decodeText`, that `JSON.parse` accepted. The value that `JSON.parse` returned is
250 levels deep or less, but the text can be deeper in a member that the parse dropped. The module is not exported
from `src/v1/index.ts`. No caller can pass other text. The scan has no failure except its two findings. A bug in the
scan can throw a `TypeError` or a `RangeError`. `parse` does not catch it, so the error shows as a programming error
and not as a `ParseError`. `isValid` still returns false, as it does for every error.

| Situation | Class | Recoverable | Caller of `parse` gets | `isValid` | Log |
|---|---|---|---|---|---|
| Duplicate key | input fault | no | `ParseError`, no entries, no limit | false | none |
| Lone surrogate escape | input fault | no | `ParseError`, no entries, no limit | false | none |
| Both in one input | input fault | no | the finding that is first in the text | false | none |
| Finding, and the kept value is too deep | input fault | no | `ParseError`, `limit: "nesting-depth"` (stage 3) | false | none |
| Finding, and only a dropped member is too deep | input fault | no | `ParseError`, `limit: "nesting-depth"` (scan) | false | none |
| Text that is not valid JSON | input fault | no | the existing `ParseError` | false | none |

The scan owns PRS-020 and PRS-023 because the JSON text is the only place where the dropped member and the escape
still exist. The YAML reader owns YML-003 because a YAML tree can hold a duplicate key that its JSON text cannot.
Neither check repeats the other.

## Edge cases

1. A key `__proto__` that appears two times is a duplicate. One occurrence is not.
2. The same key in two sibling objects, in two elements of an array, or at two levels is not a duplicate.
3. An escaped quote (`"a\"b"`) and an escaped backslash before `u` (`"\\ud800"`) do not end the string early and are
   not a surrogate escape. The second string is the text `\ud800` with no surrogate.
4. A high escape followed by a high escape is a finding. A high escape is also a finding when a non-surrogate escape
   (`\ud83d\u0041`), a raw character, or the end of the string comes after it. A low escape first in a string, or after a
   non-surrogate unit, is a finding. A low escape followed by a high escape is a finding at the low escape.
5. Hex digits in either case (`\uD83D\uDE00`) form a valid pair.
6. A lone surrogate in a key is a finding, as in a value.
7. An empty key, an empty object, an empty string and an empty array are valid.
8. A document at exactly 250 levels parses. A document with a duplicate key at 251 levels gives the limit error. This
   holds when the deep member is the one that `JSON.parse` keeps and when it is the dropped one. It also holds when
   the first duplicate comes before the deep member, as in `{"a":1,"a":2,"b":<300 levels>,"b":3}`.
9. An input with a duplicate key and a schema fault gives the duplicate-key error, with no entries.
10. A raw lone surrogate character in a JavaScript string input is not an escape. The scan does not report it
    ([Non-Goals](#goals--non-goals)).

## Testability

1. Unit tests of `checkJsonText` in `test/json-text.test.ts` cover D3, D4 and the edge cases above, with no pipeline.
   One test reads each valid document of the pinned corpus and checks that the scan accepts it. One test builds
   documents with a fixed-seed generator, from keys and strings that include astral characters and escapes, and writes
   them with `JSON.stringify`. The scan must accept each one. The test then adds a repeated key to each, and the scan
   must reject it. This test guards against a scan that disagrees with `JSON.parse` about where a string ends.
2. Pipeline tests in `test/parse.test.ts` cover the order of D2, the bytes form, `parseFile`, a typed parser and
   `isValid` for each of the two findings. Two tests build an input of 300 levels with a repeated key and check
   `limit: "nesting-depth"`. In the first, the deep member is the one that `JSON.parse` keeps. In the second, the deep
   member is the dropped one, and a duplicate key comes before it.
3. Tests in `test/yaml.test.ts` cover D5: a YAML `"\ud800"` is a `ParseError` with no limit. A YAML pair parses to
   U+1F600. A repeated YAML key still gives the message of the YAML reader.
4. The conformance test covers the five corpus cases once the four entries leave the list.
5. The cost gate of D6 is a manual check with `npm run bench`.

## Risks / Trade-offs

1. [The scan costs more than the prototype estimate] → D6 uses the mean of three pairs. The mean median rise must be
   25 percent or less, and the mean "Allocated/op" rise must be 12 percent or less. The small-object key array in D3.6
   gives the measured reduction.
2. [The scan and `JSON.parse` disagree and the scan rejects a valid document] → The differential tests of Testability 1
   and the 546-case corpus run catch this. The scan runs only on text that `JSON.parse` accepted, so it never has to
   parse bad input.
3. [A caller relied on the last key winning] → The contract requires the error, so this is the intended behavior of
   release 0.11.0.
4. [The ERR-004 status depends on the D9 exception for `parse/allowed-value-case`] → D7.2 gives the rule. When #80
   changes that case, the owner of #80 re-checks the status.
5. [The offset of a YAML finding points into the JSON text that the reader writes] → The message says "character".
   It does not name the input form. Tests check the offset only for JSON input.

## Migration Plan

1. #84 parses each resolved target with the shared pipeline (REF-009), so this change lands before #84.
2. The change adds no export and no data. A revert of the commit is the rollback.
3. The release is a separate step, and no version changes here. The release gate fails while `expected-failures.json`
   has an entry. Other issues of #77 own the remaining entries, so this change alone does not clear the gate.
