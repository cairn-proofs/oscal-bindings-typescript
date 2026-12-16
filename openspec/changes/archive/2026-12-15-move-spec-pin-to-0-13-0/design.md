# Design

## Context

See [proposal.md, Why](proposal.md#why). These facts shape the approach. They come from the 0.12.0 archive in
`.cache/spec-artifact/archive.tar.gz` and the 0.13.0 archive, downloaded to a scratch directory. The sha256 of the
0.13.0 archive is the value of #101.

1. The two archives differ in `VERSION`, the corpus, `docs/`, `manifest/1.2.3/`, `openspec/` and `templates/binding/`.
   `schemas/`, `metaschema/`, `evaluator/` and `manifest/constraints.schema.json` have the same bytes. So
   `src/generated/oscal-complete-schema.json` does not change, and the checks of `src/reference.ts` and
   `src/profile-model.ts` against the metaschema (steps 8 and 9 of the pin move in `DEVELOPING.md`) find no change.
2. `manifest/1.2.3/constraints.json` keeps `format` 1 and its other top-level members. It has 320 entries. The
   entries `oscal-system-implementation-component-depends-on-link-index` and
   `oscal-index-system-implementation-component-uuid-service` get the key prefix `#`. The new entry
   `oscal-system-implementation-validation-index` has the same form. `src/constraints.ts` already reads the `prefix`
   member of a key field.
3. The requirement index has 189 requirements. The new ones are PRS-025, PRS-026, PRS-027, PRR-051, PRR-052, PRR-053
   and SRF-022. No requirement is removed. The index marks `conditional` on REF-012, SRF-020 and YML-002 to YML-010.
   No operation entry of the record cites REF-012, SRF-020 or YML-007. Today they are `not-implemented`.
4. `openspec/traceability.schema.json` adds the status `not-offered`. No other member changes.
5. The corpus has 572 cases, 26 more. The case record has the new field `expected-version-property`.
   `test/support/runner.ts` does not read it, so a `parse` case passes or fails by its other fields. #102 adds the
   check of the field. Each case lists its requirements in `requirements`.
6. The install script of 0.13.0 (`templates/binding/bin/install.sh`):
   1. It writes `pin.archive`, `.githooks/pre-commit` and the contract store block of `AGENTS.md`. It never writes
      `openspec/config.yaml` of the binding.
   2. `AGENTS.md` of this binding has no marker line and has the line `## Binding notes`. So the block replaces the
      text above that line, and the section "Binding notes" stays.
   3. With `--openspec`, it extracts the archive to `~/openspec/oscal-bindings-specs-0-13-0-oscal-1-2-3` and
      registers that directory as an OpenSpec store with the same id. `openspec/spec-ids.yaml` exists, so the script
      keeps it. The config exists and does not name the id, so the script prints the id and does not edit the config.
   4. It sets `core.hooksPath` only when it is not set. It ends with the binding checker with `--write`.
7. The hook of 0.13.0 runs `openspec validate --all --strict` only when `openspec/spec-ids.yaml` exists in the staged
   tree. This binding has that file, so the hook still validates.
8. OpenSpec 2.0.0 validates a project whose `references` entry names a store that is not registered. A probe in a
   scratch project gave exit 0. So a machine without the store can still commit.
9. `src/parse.ts` evaluates the constraint manifest only after the document passes the schema, in `parseInput` and in
   `isValid`. `checkRemoteConstraints` takes a document that conforms to the schema, as CNS-028 states. So the code
   meets the changed CNS-017.
10. `DEVELOPING.md`, section "Release", states that `build.yml` signs the build provenance of the tarball and that
    `release.yml` verifies it. It does not state what the statement gives or how a consumer checks it. SRF-022 needs
    both.
11. No test names one of the three constraint ids. A test can still expect the old result through a document with a
    `#<uuid>` link.

## Goals / Non-Goals

**Goals:**

1. The pin is 0.13.0, the record conforms to its schema, and the binding checker of 0.13.0 exits 0.
2. Each corpus case that fails is in `test/conformance/expected-failures.json`, with the issue that owns it.
3. `DEVELOPING.md` and `openspec/config.yaml` describe the store flow of 0.13.0, and no step names a clone or a tag
   checkout.

**Non-Goals:**

1. A change to `src/` outside `src/generated/`, or to `test/support/runner.ts`. The behavior of step 3 of the upgrade
   notes belongs to #102, #103 and #104.
2. A new measurement in `PERFORMANCE.md`. Source: the same non-goal of `move-spec-pin-to-0-12-0`, and the code does
   not change.
3. A change to `README.md`. Its badge reads `badge` of the record. Its statement that the binding passes the corpus
   applies to a release, and `build.yml` refuses a release tag while the list of expected failures has an entry.

## Decisions

### D1: The archive check comes before the pin move

The implementer downloads the archive and `SHA256SUMS` of release `v0.13.0+oscal.1.2.3` to a scratch directory and
runs checks 1 to 3 of [Verify a release], with `--predicate-type` for check 2. Check 4 runs when a store clone with
tags exists. A failed check stops the change.

**Why:** #101 requires the check. The steps are those of D8 of `move-spec-pin-to-0-12-0`.

### D2: The version and the sha256 move together

`SPEC_ARTIFACT_VERSION` becomes `0.13.0+oscal.1.2.3` and `SPEC_ARTIFACT_SHA256` becomes
`753f001dc6403294e017cae1d73bf0544cb7346fcd64e32a94968e688b89dfde`, in one edit. `pin.sha256` of the record gets the
same value. The implementer copies the sha256 from #101 and does not type it. Then `npm run artifact` puts the
verified archive at `.cache/spec-artifact/archive.tar.gz`.

**Why:** step 1 of the pin move in `DEVELOPING.md`. `ensureSpecArtifact` and the install script fail for a wrong
value before they use a file, and `test/binding-record.test.ts` fails when the script and the record differ.

### D3: One install run with `--openspec`

The implementer extracts the whole archive to a scratch directory, notes `git config --get core.hooksPath`, and runs
`templates/binding/bin/install.sh` of that directory in the repository root with these options:

1. `--archive .cache/spec-artifact/archive.tar.gz`.
2. No `--sha256`, no `--record`, no `--hooks-dir`. The defaults are the values of the first install.
3. `--openspec`, with no `--store-dir`. The store goes to the default directory of Context item 6.3.

The checker at the end of the script reports 8 failures, and they are expected: `[record-requirements]` for each of
PRR-051, PRR-052, PRR-053, PRS-025, PRS-026, PRS-027 and SRF-022 (the missing statuses of D5), and `[record-corpus]`
for `corpus.cases` 546 against 572 cases (D10 refreshes it). When the script
set `core.hooksPath`, the implementer unsets it, so the setting of the contributor stays as it was.

Result checks:

1. `pin.archive` equals `SPEC_ARTIFACT_URL`.
2. `AGENTS.md` is the block of `templates/binding/AGENTS.md`, an empty line, and the section "Binding notes" with no
   change.
3. `.githooks/pre-commit` equals the template of 0.13.0, with the record path line that the script writes.
4. `openspec store list --json` holds the id `oscal-bindings-specs-0-13-0-oscal-1-2-3`.
5. The script output holds the store id.

**Why:** #101 items 1 and 7. The release notes require the install script for a pin move, and item 7 requires one run
with `--openspec`. One run does both, because `--openspec` adds the store and changes nothing else of a pin move. The
default store directory is the directory of the release notes, and #101 names no other.

**Alternative:** two runs, one without and one with `--openspec`. Rejected: the second run repeats the writes of the
first run.

### D4: `openspec/config.yaml` names the store and describes the store flow

The implementer edits the file of this binding. The install script does not change it (Context item 6.1).

1. The `references` entry becomes `- id: oscal-bindings-specs-0-13-0-oscal-1-2-3`, the id that D3 prints. The line
   `remote:` goes.
2. The first three comment lines state three facts. This is the OpenSpec config of this binding. The install script
   does not change it. A pin move sets the `id` of the `references` entry to the id that `install.sh --openspec`
   prints.
3. The comment above `references` states: the contract lives in the store `cairn-proofs/oscal-bindings-specs`. The
   entry names the OpenSpec store of the pinned archive, which `install.sh --openspec` registers. It is read-only
   planning context. Build inputs come from the archive that the record pins by sha256.
4. No other line changes. `context`, `rules` and `operations` keep each entry.

**Why:** #101 item 7 sets item 1. Items 2 and 3 follow from it. The present comments say that the file comes from a
store template, and the 0.13.0 archive holds no such template. They also say that a reference reads a local checkout.
With item 1 both statements are false, and a false comment in the planning config misleads each later pin move.

### D5: The statuses of the record

The implementer edits `requirements` of `openspec/traceability.json`, in the order of the keys of the record:

| Requirement | Status | Source |
|---|---|---|
| SRF-022 | `implemented` | #101 item 2, with the documentation of D9 |
| PRS-025, PRS-026, PRS-027 | `not-implemented` | #101 item 2. #102 implements them |
| PRR-051, PRR-052, PRR-053 | `not-implemented` | #101 item 2. #104 implements them |
| REF-012, SRF-020, YML-007 | `not-offered` | #101 item 6, and SRF-016 for conditional requirements |

No operation entry cites a requirement with another status than `implemented`. The checker fails otherwise
(SRF-016.03).

**Why:** #101 items 2 and 6 give each status. The other YML requirements stay `implemented`, because the binding
offers YAML documents.

### D6: The generated files come from `npm run generate`

The implementer runs `npm run generate`. The diff must show only these changes:

1. The version in line 2 of `src/generated/oscal.ts` and `src/generated/element-types.ts`.
2. In `src/generated/constraints.json`, the two changed entries and the new entry of Context item 2.

A larger diff contradicts Context items 1 and 2, and the implementer stops and reports it.

**Why:** #101 item 3. `npm run generate` is the only writer of `src/generated/`. It stops when the manifest does not
conform to its JSON Schema, has another `format` or names another OSCAL release.

### D7: The tests of the three constraints

After D6 and D8 (the list of expected failures must exist first, because `test/parse.test.ts` reads the corpus and skips only listed cases), the implementer runs the test files that read the constraint manifest or a system security plan:
`test/constraints.test.ts`, `test/validate-element.test.ts`, `test/remote-constraints.test.ts`, `test/parse.test.ts`,
`test/reference.test.ts` and `test/generate.test.ts`. For each failure:

1. When the test expects a failure of one of the three constraints for a `#<uuid>` link to an existing component, the
   test changes to expect no failure. When the test name or comment states the old rule, it states the new rule.
2. Any other failure stops the change, and the implementer reports it. Context items 1 and 2 predict no other failure.

When no test fails, no test changes. No change to the present tests is expected from the corpus.

**Why:** #101 item 3. The new manifest makes the rule looser, so the change can only remove an expected failure.
Context item 11 shows that no test names a constraint id, so the run finds the tests and a search cannot.

### D8: The list of expected failures

The implementer runs the corpus with
`OSCAL_CORPUS_RESULTS=tmp/corpus-results.json npx tsx --test test/conformance.test.ts`, and reads `failed` from the
file. Each failed case gets an entry in `test/conformance/expected-failures.json`. The value is the owner issue, in the
format `"#102"`, which the file used before. The owner comes from the `requirements` of the case in `cases.json`:

1. A requirement or scenario of PRS-025, PRS-026 or PRS-027: `#102`.
2. A requirement or scenario of PRR: `#104`.
3. A requirement or scenario of REF-009: `#103`. The binding already implements REF-009, so this rule may give no entry. When no REF-009 case fails, #103 needs no code change, and the pull request says so.
4. A case that matches no rule: the implementer opens a new issue in `cairn-proofs/oscal-bindings-typescript`. The
   issue names the case id, its requirements and the failure message. The entry names that issue.

No case of the 0.13.0 corpus matches more than one of rules 1 to 3. A scan of `cases.json` found none. The entries are
in the order of `cases.json`. Then the implementer runs the test again. It must pass, with `failed` empty and
`expected` equal to the keys of the list.

**Why:** #101 item 4 gives the rule and the owners. The runner fails a listed case that passes, and a listed id that
is not in the corpus, so the list cannot hold a wrong entry.

### D9: `DEVELOPING.md` states the new pin, the store flow, the expected failures and the provenance check

1. The pin paragraph names `v0.13.0+oscal.1.2.3`.
2. The pin-move steps:
   1. Step 4 runs `install.sh` with `--openspec` too, as D3 states.
   2. Step 5, the restore of `openspec/config.yaml`, becomes: set the `id` of the `references` entry in
      `openspec/config.yaml` to the store id that the script prints.
   3. Step 6 adds: give `not-offered` to each conditional requirement of a feature that the binding does not offer.
   4. Step 10, the tag checkout in the store clone, goes.
3. A new paragraph after the hook paragraph states that planning reads the OpenSpec store that
   `install.sh --openspec` registers, and that a contributor who plans runs the script with `--openspec` once on each
   machine. The build, the tests and the hook do not need the store.
4. The paragraph of `test/conformance/expected-failures.json` in "How the binding is checked" states that the list
   holds each case that the binding does not pass yet, with the issue that owns it as the reason. The sentence "is empty" goes.
5. The section "Release" states the mechanism of SRF-022. The attest job of `build.yml` signs a provenance statement
   for the tarball. The statement names the repository `cairn-proofs/oscal-bindings-typescript`, the workflow and the
   tagged commit. A consumer checks a tarball with
   `gh attestation verify oscal-bindings-<version>.tgz --repo cairn-proofs/oscal-bindings-typescript --format json --jq '.[0].verificationResult.signature.certificate | {sourceRepositoryURI, sourceRepositoryDigest}'`.
   `sourceRepositoryURI` is the repository and `sourceRepositoryDigest` is the commit. The plain command prints
   nothing without a terminal. The command fails for a file with one changed byte. `npm pack oscal-bindings@<version>`
   gives the tarball of npm, which has the same bytes.

The section "Binding notes" of `AGENTS.md` does not change. It names no clone and no tag.

**Why:** #101 item 7 requires the store flow in `DEVELOPING.md`, and item 2 requires the check for SRF-022. Context
item 10 shows that the check finds no statement of the repository and the commit, so item 5 adds it. Items 3 and 4
keep the file true after the change. Context item 8 shows that the store is not needed to commit.

### D10: `corpus` and `badge` come from the checker

The implementer runs the checker `templates/binding/bin/check-binding.mjs` of the scratch directory with
`--contract-store` set to that directory, `--record openspec/traceability.json`, `--results tmp/corpus-results.json`
and `--write`. The results file comes from the last run of D8. Then the implementer runs the checker with no `--write`
and no `--results`. It must exit 0.

`badge` then starts with `0.13.0+oscal.1.2.3 | 96% implemented`. The share is 180 `implemented` statuses over 186
statuses that are not `not-offered`, rounded down. The pass share ends with the number of expected failures.

**Why:** step 7 of the pin move in `DEVELOPING.md`, and D4 item 6 of `move-spec-pin-to-0-12-0`. The checker writes
both members, and the release notes allow it in place of a second install run.

## Error handling

Each failure below stops the change. The implementer fixes nothing around it and reports it in the pull request.

| Step | Failure | Result |
|---|---|---|
| D1 | A check of [Verify a release] fails | Stop. No file changes |
| D2 | `npm run artifact` reports a sha256 mismatch or a download error | Stop. Fix the copied value or retry the download |
| D3 | The script fails before it writes (archive hash, marker lines of `AGENTS.md`, store directory, registry) | Stop. The script changed no file. Report its message |
| D3 | The checker at the end reports a failure other than the 8 that D3 lists | Stop and report it |
| D6 | `npm run generate` fails, or the diff is larger than D6 states | Stop and report it |
| D7 | A test fails for another reason than item 1 | Stop and report it |
| D8 | The run fails after the list has an entry for each failed case | Stop and report it |
| D10 | The checker without `--write` exits 1 | Fix the cause that the rule name states, then run D10 again |

## Testing

1. Unit tests: the test files of D7 cover the three constraints. `test/traceability.test.ts` and
   `test/binding-record.test.ts` check the record against the schema, the index, the cached archive and the checker of
   the pin.
2. Conformance: `test/conformance.test.ts` runs the 572 cases with the list of expected failures (D8).
3. The hook, with the record staged: `OSCAL_SPECS_ARCHIVE= .githooks/pre-commit` exits 1, and its message names the
   variable and the URL of `pin.archive` of the working tree. With `OSCAL_SPECS_ARCHIVE` set to the new archive, the
   hook exits 0.

## Risks / Trade-offs

1. [A contributor without the store plans a change] → OpenSpec reads no contract spec. `DEVELOPING.md` (D9 item 3)
   states the one command that registers the store.
2. [The store id changes on each pin move] → Step 5 of the pin move sets the new id. An old id that stays names a
   store of the old release, which is a planning error only.
3. [The registered store `oscal-bindings-specs` of the clone stays registered on the machine] → No file of this
   binding names it after D4. The contributor can unregister it.
4. [The pass share of `badge` shows expected failures until #102, #103 and #104 land] → The badge states the count, as
   SRF-017 requires.

## Migration Plan

The change is one pull request. After the merge, each contributor runs `npm run artifact`, so the hook finds the new
archive. A contributor who plans runs `install.sh --openspec` once (D9 item 3). To roll back, revert the commits.

[Verify a release]: https://github.com/cairn-proofs/oscal-bindings-specs#verify-a-release
