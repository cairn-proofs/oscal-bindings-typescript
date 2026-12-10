# Design

## Context

See [proposal.md, Why](proposal.md#why). These facts shape the approach.

1. The pinned archive has the requirements ERR-001 and ERR-014 to ERR-016. ERR-001 lists eleven categories. ERR-014 to
   ERR-016 state that the reference-error, integrity-error and resolution-error categories have no parent category.
   Each of these three requirements says that a capability of the contract states the situations that report the
   category. This change adds no such situation.
2. The corpus of the archive writes the three categories as `reference-error`, `integrity-error` and `resolution-error`.
   The corpus has 12, 1 and 8 cases with these categories. `test/conformance/expected-failures.json` lists these
   cases under their owner issues.
3. `src/errors.ts` has one class for each category. The class name is the category in Pascal case with the suffix
   `Error`, for example `NotFoundError` and `LimitExceededError`. Each class passes its category to the constructor of
   `OscalError`. `DocumentTypeMismatchError` is the only class with a parent class other than `OscalError`.
4. `test/support/adapter.ts` has `categoryClasses`. It maps a corpus category to a class. `inCategory` returns false for
   a category that has no entry.
5. `test/traceability.test.ts` fails in two cases. In the first case, `src/v1/index.ts` exports a name with no entry
   in the record. In the second case, the record has an entry for a name that the entry point does not export.
6. The binding checker of the archive fails when an operation entry cites a requirement with the status
   `not-implemented` (SRF-016.03).

## Goals / Non-Goals

**Goals:**

1. Code can create and throw an error of each new category, and a caller can test for it with `instanceof` or with
   `category`.
2. The record and the entry point agree.

**Non-Goals:**

1. Any operation that raises the new errors.
2. Any field on the new classes beyond those of `OscalError`.

## Decisions

### D1: The class names

The classes are `ReferenceResolutionError`, `IntegrityError` and `ResolutionError`.

1. `IntegrityError` and `ResolutionError` follow the existing rule: the category in Pascal case plus `Error`.
2. `ReferenceError` would follow the rule too, but it is a global of JavaScript. A module that exports the name hides
   the global in each file that imports it. A reader cannot tell which one a `catch` block tests. So the class takes
   the name `ReferenceResolutionError`.

Alternative: prefix all three classes with `Oscal`. This keeps one pattern across the three, but it breaks the pattern
of the eight existing subclasses of `OscalError`. Rejected.

### D2: The constructors take a message only

Each new class has the constructor `(message: string)`. The three requirements ask for a category and no more. A later
issue that needs a field, for example the `href` that failed, adds an optional parameter. An optional parameter does
not break a caller.

### D3: The new classes cite ERR-009 in the record

The record gets these entries: `ReferenceResolutionError`, `IntegrityError` and `ResolutionError`, each with the
requirement `ERR-009`.

1. SRF-003 and `test/traceability.test.ts` need an entry for each exported name.
2. SRF-016.03 forbids an entry to cite a requirement with the status `not-implemented`. So the entries cannot cite
   ERR-014 to ERR-016 now.
3. ERR-009 has the status `implemented`, and the entry of `ErrorCategory` and the entry of `OscalError` already cite it.
   Each new class is a category that a caller can test for, which is the content of ERR-009.

The status of ERR-001 becomes `implemented`. ERR-001 asks for eleven categories, and its one scenario uses the
parse-error category, which the binding already reports. The pin move recorded ERR-001 as `not-implemented` only
because the binding had eight categories. After this change, the binding offers eleven. Each situation that the binding
reports maps to one category, and #84 and #85 keep that true when they add situations.

The statuses of ERR-014 to ERR-016 do not change. No operation raises the categories, so no scenario of these
requirements can run. #84 and #85 set the statuses and add the citations when they add the operations.

Alternative: set ERR-014 to ERR-016 to `implemented` now. A status of `implemented` with no operation that raises the
category claims more than the code does. Rejected.

### D4: The adapter maps the three categories

`categoryClasses` gets the three entries. Each error that the binding throws today is in none of the three classes, so
the result of each existing check does not change. The cases of the three categories fail now and stay in
`expected-failures.json`. The comment at `inCategory` says that the binding has no class for some categories of the
corpus. That statement is false after this change, so the change rewrites the comment.

### D5: The test file checks classes, not scenarios

`test/errors.test.ts` holds one test for each class. The test names cite the requirement (ERR-014, ERR-015, ERR-016)
and not a scenario. The scenarios ERR-014.01, ERR-015.01 and ERR-016.01 need an operation that raises the error, and
#84, #85 and #86 add those tests. Each test checks four facts:

1. `category` has the corpus string.
2. The error is an instance of `OscalError` and of its own class.
3. The error is not an instance of `ParseError`, `NotFoundError` or of either of the other two new classes.
4. `name` is the class name and `message` is the message that the test gave.

## Risks / Trade-offs

1. [A later issue wants another class name] → The names are in the public surface of a package at version 0.x. A
   rename is possible before #84 to #86 land. D1 records the reason for each name.
2. [The record cites ERR-009 for a class that no operation raises] → The citation holds. ERR-009 is about the
   category test and not about the situations. D3 states this.
