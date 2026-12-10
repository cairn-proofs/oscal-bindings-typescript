# Design

## Context

See [proposal.md, Why](proposal.md#why). These facts shape the approach. A scratch run on the working tree, with
the edit undone afterward, gave the observed results.


1. The pinned archive is `0.11.0+oscal.1.2.3`, with the sha256
   `a6daf77513360edb80389f087bc2589fe82486b0e8ef20f901119b404cd7a268`. Its corpus has 546 cases. 250 cases have
   `expected-constraints`, 30 have `expected-locations`, and 8 have `yaml` (3 with `true`, 5 with `false`). 176 cases
   belong to the five new operations: 52 `resolve-import`, 5 `resolve-link`, 6 `resolve-document-link`, 102
   `resolve-profile` and 11 `check-remote-constraints`.
2. `test/support/runner.ts` types `expected-constraints` as `string[]` and compares sorted ids.
   `PENDING_OPERATIONS` holds the operations that `runCase` has no rules for. It is empty now. Its comment says that
   each case of a pending operation is in `expected-failures.json`, because `runCase` rejects an unknown operation.
   `unofferedReason` skips the operation `yaml-parse-typed`.
3. `test/support/adapter.ts` is the only harness module that imports the binding. Its `inCategory` throws
   `<category> is not a category` for a category that has no error class. The corpus has the category
   `reference-error`, and the binding has no class for it. `runCase` checks each category of the corpus for each
   error case, so this throw fails 294 cases of the existing operations at their first check.
4. A scratch run with `inCategory` returning false for a category without a class gave 421 failures in
   `test/conformance.test.ts`. That run still used the old string comparison, so the final count is higher. The first
   errors are 241 `wrong constraint failures`, 176 `unknown operation` and 4
   `expected the category parse-error, but the operation did not throw`. So the `reference-error` throw hides other
   failures, and the 241 are the string shape of `expected-constraints` against the pair shape of the corpus.
5. `FailureEntry` of `src/errors.ts` has `location` and the optional `constraint`. A schema failure has no
   `constraint`. The binding does not report a Normalized Path as the location. The issues #80 and #81 own that.
6. The format 2 record of the archive has `format`, `pin` (`archive`, `sha256`), `operations`, `requirements` and
   `badge`, and it can have `corpus` and `evaluator`. `openspec/traceability.schema.json` of the archive states this.
   `pin.archive` is a path in the repository, because `install.sh` fails for an archive outside the repository.
7. The archive holds `templates/binding/`: `bin/install.sh`, `bin/check-binding.mjs`, `hooks/pre-commit`,
   `openspec/config.yaml`, `openspec/spec-ids.yaml`, `openspec/traceability.json` and `AGENTS.md`. The install script
   keeps `operations` when it moves a record of format 1, and it sets `core.hooksPath` when the key is unset. The
   checker needs the extracted archive: `VERSION`, `openspec/`, `corpus/` and the ledger. The cache of
   `scripts/spec-artifact.ts` extracts the `MEMBERS` only.
8. The repository has no `AGENTS.md`, no `openspec/spec-ids.yaml`, no `.githooks/` and no local capability under
   `openspec/specs/`. The record has no `binding-local` entry. `core.hooksPath` is unset.
9. The ledger of the archive retires 103 identifiers, each with a `replaced_by` or without one. The ledger marks the
   prefixes `MDL`, `NAM` and `STO` as `implemented-by: contract-store`, and a binding must not cite them. A search of
   the tracked files finds these citations of retired identifiers:
   1. `openspec/traceability.json`: `CNS-009` in the entry `validateElement`, which the ledger maps to `CNS-018`. The
      entry already holds `CNS-018`, and the record schema requires unique items.
   2. `scripts/manifest.ts`: `NAM-001`, `NAM-003`, `NAM-004`, `NAM-009`, `NAM-012`, `NAM-013`, `NAM-021` and `NAM-022`.
      Their replacements are `STO-015`, `GEN-004`, `STO-021`, `STO-048`, `GEN-001`, `STO-022`, `STO-020` and `GEN-003`.
   3. `NAM-020` (replaced by `STO-040`) in `scripts/generate.ts`, `src/validators.ts` and
      `src/generated/element-types.ts`, `CNS-021` (replaced by `STO-011`) in `src/constraints.ts`, and `SRF-007`
      (replaced by `STO-054`) in `test/support/traceability.ts`.
   4. Test names in `test/manifest.test.ts`, `test/validate-element.test.ts` and `test/validators.test.ts`, and
      `FAC-001.02` in `test/document.test.ts`, which has no `replaced_by`. The ledger has no entry for a scenario of
      a retired requirement such as `NAM-012.01` or `CNS-009.01`. The entry of the requirement covers it.
10. The requirement index has 181 requirements. The record cites 79 of them.
11. `README.md` has the badge of `spec-pin.json` first in its centered badge row. `.github/CODEOWNERS` lists
    `/spec-pin.json`. The release job of `build.yml` fails when `expected-failures.json` has an entry, and
    `.github/workflows/pin-move-check.yml` reads `SPEC_ARTIFACT_VERSION` from `scripts/spec-artifact.ts`.
12. The Python binding adopted the same templates in its change `adopt-binding-templates-checker`. It vendors the
    archive, keeps the pin constants in its script, and tests that the record and the script hold one sha256.

## Goals / Non-Goals

**Goals:**

1. The runner runs the pinned corpus. The binding passes each case or lists it with its owner (#78).
2. `npm run check` passes.
3. The binding checker of the pinned archive passes on the record, the repository holds the hook, and no file reads
   `spec-pin.json` (#83).

**Non-Goals:**

1. Any change to the behavior of `src/`. A case that needs a binding change goes to the list with its owner.
2. A change to `scripts/spec-artifact.ts`, or to `.github/workflows/pin-move-check.yml`. The script keeps the pin that
   generation and the tests read, and the workflow reads the version from it.
3. The evaluator of the archive, and the `evaluator` member of the record (#87).

## Decisions

### D1: The runner compares pairs, and the adapter reports pairs

`Case["expected-constraints"]` is `{ id: string; location: string }[]`, and `Case["expected-locations"]` is
`string[]`. `Adapter.constraintIds` becomes `constraintFailures`, which returns `{ id, location }[]` from the entries
that have a `constraint`. It reads the `failures` of a parse error and of a builder error. The result of
`validateElement` in the adapter holds the same list, and the list `locations` of the entries that have no
`constraint`. A new adapter function `failureLocations(error)` gives the `location` of each entry of a parse error that
has no `constraint`. The runner sorts each list by the JSON text of its items and compares
the lists with `assert.deepEqual`. That is a multiset comparison. The runner applies it to the cases of `parse` and
`validate-element`, and to the builder cases that have an error category and `expected-constraints`. The corpus README
names the builder cases in the scope of the field.

The adapter passes the `location` of the binding as it is. It does not convert it to a Normalized Path. A case whose
locations differ is a failing case, and #80 or #81 owns it ([D5](#d5-each-failing-case-has-an-owner)).

**Why:** the corpus README defines both fields as multisets. A conversion in the harness would do the work of #80 and
#81 and hide their defects.

**Alternative:** compare ids only, as the runner does now. The corpus README says that a failure at another location is
a different failure, so this passes cases that the contract fails.

### D2: A category without a class contains no error

`inCategory` returns false when the binding has no class for the category. A case that expects that category still
fails, because `category(error)` of the binding cannot return it.

**Why:** the runner asks for each category of the corpus. The binding cannot throw an error of a category that it lacks,
so false is the right answer. Context item 4 shows that the throw hides 241 other results.

**Alternative:** list the 294 cases with #82. That hides which of them fail for another reason.

### D3: The runner skips by `yaml`, and the five new operations are pending

1. `unofferedReason` returns a reason for a case with `yaml: false`, because the binding offers YAML. A case with
   `yaml: true` runs. A case with no `yaml` runs. The existing reason for `yaml-parse-typed` stays.
2. `PENDING_OPERATIONS` holds the five new operations. `runCase` rejects them with `unknown operation`.
   `test/conformance.test.ts` reports each pending case that item 1 does not skip as not run. It passes `skip` to the
   test, with the owner of the case as the reason. Each of these cases is also in `expected-failures.json`, with the
   same owner. The issue that implements an operation adds its adapter function and its runner rules. That issue also
   removes the operation from the set and the entries from the list, as the comment of the set says.
3. `Case` gets the fields `reference`, `base-uri`, `resolver`, `yaml`, `expected-base-uri`, `expected-requests`,
   `timestamp` and `strict`, with the types of the corpus README. The adapter gets no function for a pending
   operation, because no code exists for it. The runner has no use for a field before its operation has rules.
4. Another listed case runs. The test passes when the case fails, and it fails when the case passes (VER-007). The
   test runner of Node.js has no marker for an expected failure. A `todo` marker would not fail the run when a listed
   case passes, so the change does not use it. The test calls `t.diagnostic` with the text `expected failure, owned by
   #<issue>`, so that the report shows the state and the owner under the case.

**Why:** the corpus README tells a runner to skip a case whose `yaml` field does not match. It also tells a runner to
report an operation that it does not support as not run, and not as passed. Item 2 does that for the operations that
the binding lacks. Item 4 keeps the rule of VER-007 for the cases that the binding runs and fails.

### D4: Adapter changes stay in the harness

The change edits `test/support/adapter.ts`, `test/support/runner.ts` and the tests of the runner. It does not edit
`src/`. The fake adapter of `test/runner.test.ts` gets the pair shape. The file also gets new tests. They cover a pair
with the wrong location, a repeated pair, an `expected-locations` mismatch, the skip of `yaml: false`, and the pending
state of each new operation. `test/validators.test.ts` follows the pair shape where it reads `expected-constraints`.

### D5: Each failing case has an owner

The implementer runs `test/conformance.test.ts` with an empty list, and takes each failing case id. The value of each
entry is the owner `#<issue>`. The owner follows these rules:

1. The operations `resolve-import`, `resolve-link` and `resolve-document-link` belong to #84. `resolve-profile`
   belongs to #85. `check-remote-constraints` belongs to #86.
2. A case with `expected-locations` belongs to #81. A case with a non-empty `expected-constraints` belongs to #80.
3. A case also belongs to the issue of each row of this table that its `requirements` field cites, with the scenario
   part of each identifier removed:
   | Requirements | Issue |
   |---|---|
   | `PRS-020`, `PRS-023` | #79 |
   | `PRS-015`, `ELV-005`, `CNS-023`, `CNS-026` | #80 |
   | `PRS-021`, `PRS-022`, `ELV-006` | #81 |
   | `ERR-014` to `ERR-016` | #82 |
4. When a case matches more than one rule, the owner is the highest issue number, because the case passes only after
   all of them land.
5. A failing case that no rule covers is not listed. The implementer reports it, because it is either a defect of the
   runner or a gap that no issue owns.

The file keeps the order of the case ids in `cases.json`. Each later issue removes its own entries.

**Why:** #78 requires "the issue that removes it" for each entry. The titles of #79 to #86 name the requirements in
the table, and #80 and #81 name the corpus fields `expected-constraints` and `expected-locations` in their scope.

### D6: The vendored archive and the install script

1. The implementer downloads the release asset with the URL of `scripts/spec-artifact.ts` to
   `vendor/oscal-bindings-specs-0.11.0+oscal.1.2.3.tar.gz`, and checks its sha256 against `SPEC_ARTIFACT_SHA256`
   before any other step.
2. The implementer extracts `templates/binding/bin/install.sh` from the vendored archive and runs it in the repository
   root with `--archive vendor/<file> --sha256 <pin>`. The record has format 1, so the script moves it to format 2 and
   keeps `operations`. The record path and the hooks directory keep their defaults.
3. Hook activation does not change the shared Git configuration. The implementer reads `git config --get
   core.hooksPath` before the install, and unsets the key again when the script set it. A linked worktree shares
   `.git/config`, so the call would change the main checkout without a decision of the user. The implementer commits
   with `git -c core.hooksPath=.githooks commit`, so that the hook runs.

**Why:** `install.sh` and the hook need the archive in the repository ([Context](#context) item 6). The
Python binding makes the same choice.

**Alternative:** let the script set `core.hooksPath`. A contributor then gets the hook with no step. But the script
would change a Git configuration that the user shares across worktrees.

### D7: The installed config keeps the line width of the binding

The template `openspec/config.yaml` replaces the file. The implementer restores two things. The first is the rule
"break at 120 columns" in place of the template rule of 100 columns. The second is the comment above `references`
that says why the entry cannot name a version. Every other difference is wording, and the template text stays.
`openspec validate --all --strict` must pass.

**Why:** the width is a choice of the binding, and the template says to add the entries of the binding again.

### D8: The agent guide points to the repository documents

`AGENTS.md` is the template. Its section "Binding notes" holds only the facts that the template cannot know:

1. `npm run check` is the gate.
2. `DEVELOPING.md` states the pin move and the expected failures.
3. The README follows the sticker and the rules of the npm page.
4. The command that turns the hook on is `git config core.hooksPath .githooks`.

The section points to `DEVELOPING.md` for each rule and does not copy it.

### D9: The statuses follow the expected failures and the follow-up issues

A requirement of the index is `not-implemented` when one of these holds, and `implemented` in every other case:

1. The `requirements` field of a case in `expected-failures.json` cites it, with the scenario part removed. The
   exception is a requirement that rules 2 and 3 do not name, when each listed case that cites it meets all of these
   conditions. Such a requirement stays `implemented`:
   1. The owner of the case is #80 or #81.
   2. The case fails only in the comparison of the pairs of `expected-constraints` or of the locations of
      `expected-locations`.
   3. The binding gives the right validity and the right category. For a case with `expected-constraints`, it also
      gives the right `id` of each constraint failure, so that only the locations differ.
   A case with the owner #79, #84, #85 or #86 gives no exception, because the binding lacks the behavior of the case.
2. It is in the range of a follow-up issue: `PRS-020`, `PRS-023` (#79), `PRS-015`, `ELV-005`, `CNS-023`, `CNS-024`,
   `CNS-026` (#80), `PRS-021`, `PRS-022`, `ELV-006` (#81), `ERR-001`, `ERR-014` to `ERR-016` (#82), each `REF`
   requirement (#84), each `PRR` requirement (#85), `CNS-027` to `CNS-030` (#86), and `SRF-020` (#87).
3. It is `YML-007`, because the binding offers no typed YAML parser.

The implementer removes each `not-implemented` requirement from the entries of `operations`, because SRF-016 of the
archive requires a cited requirement to be `implemented`. The checker then writes `badge`.

**Why:** a status must match the corpus run and the open issues. Rule 1 is the rule of the Python binding. Its
exception follows from SRF-003 and SRF-016. SRF-003 requires an entry for each public operation, and the schema of the
record requires an entry to cite one or more requirements. SRF-016 requires each cited requirement to be `implemented`.
Without the exception, the entries `ParseError`, `FailureEntry` and `ElementValidationResult` would have no requirement.
The exception is narrow. The work on the format of the location belongs to #80 and #81, and the other behavior of the
requirement is present. Rule 2 adds the requirements that the issue bodies name and that the binding fails outright:
`ERR-001` needs eleven error categories, and the binding has eight. `CNS-024` needs a Normalized Path as the location,
and the binding reports a JSON Pointer.

**Alternative:** mark every requirement `implemented`. The badge would then show a share that the list of expected
failures contradicts.

### D10: The record follows the retired identifiers

The implementer searches `openspec/traceability.json`, `src/`, `test/`, `scripts/`, `docs/`, `README.md` and
`DEVELOPING.md` with the retired identifiers that the ledger holds, and not with a fixed list. For each citation:

1. When `replaced_by` is an identifier of a prefix that the ledger marks `implemented-by: binding`, the implementer
   writes it. This applies to a test name too.
2. When `replaced_by` has a prefix that the ledger marks `implemented-by: contract-store`, or when the ledger gives no
   `replaced_by`, the implementer drops the citation. Issue #83 and the installed `AGENTS.md` forbid a citation of
   an identifier of the contract store.
3. When the replacement is already in the same record entry, the implementer drops the retired identifier. This is the
   case of `CNS-009` and `CNS-018`.
4. A retired scenario that has no entry of its own takes the replacement of its requirement, without the scenario part.
   A test name for `NAM-012.01` then cites `GEN-001`.

### D11: The conformance run writes the corpus result

When the environment variable `OSCAL_CORPUS_RESULTS` names a file, `test/conformance.test.ts` writes a JSON object
with the arrays `failed` and `expected` to it after the last case. `failed` holds the id of each case that failed and
that the list does not hold. `expected` holds each id of `expected-failures.json`. The implementer runs the test with
the variable, and passes the file to the checker with `--write --results <file>`. The checker writes `corpus` and
`badge` to the record. `corpus.cases` is 546, the number of cases of the pinned corpus, with the cases that `yaml`
skips.

**Why:** #83 names `corpus` in its scope, and SRF-018 lets a binding that shows the sticker state its expected
failures. Without `corpus`, the badge never shows the expected failures. The Python binding does the same.

### D12: Tests replace `test/spec-pin.test.ts`

A new `test/binding-record.test.ts` holds these tests, each with a name that states its subject:

1. `pin.archive` of the record names a file, and the sha256 of that file, `pin.sha256` and `SPEC_ARTIFACT_SHA256` are
   one value.
2. The repository has no `spec-pin.json`, and no file of `scripts/` or `test/` names it, except this test file.
3. The first badge of the README badge row is the sticker of `docs/sticker.md` for
   `cairn-proofs/oscal-bindings-typescript` and the branch `main`.
4. `corpus` of the record has `cases` equal to the number of cases of the pinned corpus and an empty `failed`, and its
   `expected` equals the ids of `expected-failures.json`. The test needs no corpus run.
5. The binding checker of the archive exits 0. The test extracts the vendored archive to a temporary directory with
   `tar`, and runs `node <top>/templates/binding/bin/check-binding.mjs --contract-store <top>` in the repository root.
   The test fails, and does not skip, when `tar` or `node` is missing.

`test/traceability.test.ts` builds its sample records with format 2, `pin`, `requirements` and `badge`. The tests of the
format 2 rules are in the checker of the archive, so this repository does not repeat them.

### D13: Documents and ownership files follow the pin

1. The README sticker is the line of `docs/sticker.md`, with `cairn-proofs/oscal-bindings-typescript` and `main`. It
   replaces the first badge of the row, and the other badges stay. The URL is absolute, as the npm page needs.
2. `DEVELOPING.md` names the record and the vendored archive as the pin. It gives these steps to move the pin:
   1. Replace `pin` in the record.
   2. Replace `SPEC_ARTIFACT_VERSION` and `SPEC_ARTIFACT_SHA256` in the script.
   3. Run the install script of the new archive.
   4. Give a status to each new requirement.
   5. Run the checker with `--write`.

   It also states the hook command and the Node.js version that the checker needs.
3. `.github/CODEOWNERS` lists `/vendor/`, `/.githooks/` and `/openspec/traceability.json` in place of
   `/spec-pin.json`.

## Risks / Trade-offs

1. [The list holds hundreds of entries and can hide a regression] → A listed case that passes fails the run. A listed
   id that is not in the corpus fails the run. Each entry names its owner. The release job fails while the list has an
   entry, so no release has a listed case.
2. [Two copies of the archive bytes: the vendored file and the download cache] → Test 1 of D12 compares the digests
   with the pin constant. A later change can make the cache read the vendored file.
3. [Two copies of the sha256: the record and `scripts/spec-artifact.ts`] → The same test compares them. Making the
   record the only pin changes generation and the pin-move workflow, which is outside this change.
4. [A contributor without the hook] → `AGENTS.md` and `DEVELOPING.md` state the one command. The test of the checker
   runs in CI, so a bad record fails there too.
5. [The statuses of D9 drift when a later issue implements a requirement] → Each such issue changes its statuses. It
   then refreshes `badge` with the install script, as the script prints at its end.
6. [The record holds `corpus`, so each follow-up issue that removes an entry makes it stale] → Test 4 of D12 fails
   when `expected` differs from the list. The issue then runs the conformance test with `OSCAL_CORPUS_RESULTS` and
   the checker with `--write --results`.
7. [A listed case shows as passed in the report of the test runner] → The runner has no expected-failure marker (D3,
   item 4). The reports show the pending cases as skipped, and each other listed case carries a diagnostic line. Each
   line names the owner. The badge shows the number of expected failures. #89 evaluates a runner that has the marker.
8. [The checker test needs `tar`] → `ubuntu-latest` and macOS have it. The test fails with a clear message elsewhere.

## Migration Plan

1. Do the work on the branch of #77. Commit in the groups of the task list.
2. To roll back, revert the commits. The change leaves `core.hooksPath` as it was. No Git configuration needs a
   reset.
