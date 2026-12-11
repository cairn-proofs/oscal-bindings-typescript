# Design

## Context

See [proposal.md, Why](proposal.md#why). These facts shape the approach. They come from the 0.11.0 archive in `vendor/`
and the 0.12.0 archive, downloaded to a scratch directory, with the sha256 of #88.

1. The two archives differ only in `VERSION`, `docs/sticker.md`, `openspec/requirements.json`,
   `openspec/spec-ids.yaml`, `openspec/specs/binding-surface/spec.md`, `openspec/traceability.schema.json` and five
   files of `templates/binding/`. The corpus, `schemas/`, `manifest/`, `metaschema/` and `evaluator/` have the same
   bytes. So `src/reference.ts` and `src/profile-model.ts` need no check against a new metaschema, and
   `test/conformance/expected-failures.json` stays empty.
2. `openspec/traceability.schema.json` of 0.12.0 changes `pin.archive` from `minLength: 1` to `pattern: "^https://"`.
   No other member changes.
3. `templates/binding/openspec/config.yaml` of 0.12.0 has the same bytes as that of 0.11.0. The install script
   replaces `openspec/config.yaml` with it. The binding version differs from the template in two items: the comment
   above `references`, and the rule "break at 120 columns".
4. The install script of 0.12.0 reads the archive from `--archive` or from `OSCAL_SPECS_ARCHIVE`. For a record with a
   pin, it takes no `--sha256`, verifies the file by `pin.sha256`, and writes `pin.archive` as
   `https://github.com/cairn-proofs/oscal-bindings-specs/releases/download/v<VERSION>/oscal-bindings-specs-<VERSION>.tar.gz`,
   with each `+` as `%2B`. This is the value of `SPEC_ARTIFACT_URL` in `scripts/spec-artifact.ts`. The script then
   writes the hook and `AGENTS.md`, keeps the section "Binding notes", sets `core.hooksPath` only when it is not set,
   and runs the binding checker with `--write`.
5. The hook of 0.12.0 reads `pin.sha256` from the staged record and the archive file from `OSCAL_SPECS_ARCHIVE`. It
   fails when the variable is not set or names no file.
6. Three tests use `pin.archive` as a file path. `test/binding-record.test.ts` hashes it, and extracts it to run the
   binding checker. `test/traceability.test.ts` builds a fixture record with `archive: "vendor/archive.tar.gz"`, and
   the new schema rejects that fixture.
7. `ensureSpecArtifact` writes the downloaded bytes to `<work>/archive.tar.gz` and deletes the work directory at the
   end. It keeps only the extracted members. A cache hit is a directory with a `.complete` file, and makes no network
   call. `node --test` runs test files in parallel, and each file calls `ensureSpecArtifact`.
8. No job of `.github/workflows/` commits, so no job runs the hook. `pin-move-check.yml` reads
   `SPEC_ARTIFACT_VERSION` and needs no change. `.gitignore` already ignores `.cache/`.
9. The store clone at `../oscal-bindings-specs` has the tag `v0.11.0+oscal.1.2.3` checked out. The planning of this
   change read the specs of 0.12.0 from the archive.

## Goals / Non-Goals

**Goals:**

1. The pin is 0.12.0, and the record conforms to its schema ([SRF-021]).
2. One code path downloads and verifies the archive, for the tests, the generator, the hook and the install script.
3. `npm run check` passes with no dependency on mise. Only the hook needs `OSCAL_SPECS_ARCHIVE`.

**Non-Goals:**

1. A change to `src/` outside `src/generated/`, to the runner, or to the list of expected failures.
2. A test of `mise.toml`. A wrong `OSCAL_SPECS_ARCHIVE` fails the hook with a message that names the variable.
3. A new measurement in `PERFORMANCE.md`. It states the version of a measurement, and the code does not change.

## Decisions

### D1: The version and the sha256 move together

`SPEC_ARTIFACT_VERSION` becomes `0.12.0+oscal.1.2.3` and `SPEC_ARTIFACT_SHA256` becomes
`1121a8555f14edf57bf565aff01e0d8e172b6578ec15c57c9bc20d515fca4f38`, in one edit. `pin.sha256` of the record gets the
same value. The implementer copies the sha256 from #88 and does not retype it.

**Why:** `ensureSpecArtifact` and the install script both fail for a wrong value before they use a file, so a typing
error cannot pass. `test/binding-record.test.ts` fails when the script and the record differ.

### D2: The verified archive stays in the cache under a fixed name

`ensureSpecArtifact` keeps the verified archive at `<cacheRoot>/archive.tar.gz`, which is
`.cache/spec-artifact/archive.tar.gz` for the default cache root. The change deletes `vendor/` and its line in
`.github/CODEOWNERS`. `mise.toml` gets this section:

```toml
[env]
# The verified archive of the pin, for the pre-commit hook and the install script. `npm run artifact` writes it.
OSCAL_SPECS_ARCHIVE = "{{config_root}}/.cache/spec-artifact/archive.tar.gz"
```

**Why:** the release lets the archive stay outside the repository. A committed archive adds about 700 KB on each pin
move, and the cache holds the same verified bytes already. A fixed name keeps `OSCAL_SPECS_ARCHIVE` the same across
pin moves. The sha256 check of D3 stops a stale file of an old pin from being used. The hook still fails on it (Risks item 5).

**Alternatives:**

1. Keep `vendor/`. Rejected for the size, and because the hook then needs a second copy of the path in `mise.toml`
   that changes on each pin move.
2. A file name with the version. Rejected, because `mise.toml` must then change on each pin move.
3. A mise task that downloads the archive. Rejected. `ensureSpecArtifact` already downloads and verifies the archive
   for the tests and the generator. A mise task would be a second download path, and `npm run check` must work without
   mise. The npm script `npm run artifact` owns the download.

### D3: `ensureSpecArtifact` publishes the archive with the directory

The function gets this behavior. The return value stays the root of the extracted members.

1. The archive path is `path.join(cacheRoot, "archive.tar.gz")`. A new export `archivePath(cacheRoot =
   DEFAULT_CACHE_ROOT)` returns it.
2. A cache hit needs both of these: the target directory has `.complete`, and the archive file exists and its sha256
   is `pin.sha256`. A hit makes no network call. The hash of a 700 KB file takes a few milliseconds.
3. On a miss, the function downloads the archive and checks its sha256, as it does now.
4. When the target directory has no `.complete`, the function extracts and publishes it, as it does now.
5. Then it renames `<work>/archive.tar.gz` to the archive path. The rename replaces an old file atomically, so a
   reader never sees a partial file. A parallel process that renames the same bytes is harmless.
6. The archive moves only after the directory is published or found complete. So a failed run publishes nothing, as
   now.
7. The CLI of `npm run artifact` prints the root, as now.

Errors. Each one is fatal for the caller. The function logs nothing, and the caller prints the error.

| Failure | Result | Files written |
|---|---|---|
| The fetch fails, or the HTTP status is not 2xx | `SpecArtifactError` "cannot download ..." | none |
| The sha256 of the bytes is not `pin.sha256` | `SpecArtifactError` "sha256 mismatch ..." | none |
| `tar` cannot extract a member | `SpecArtifactError` "cannot extract ..." | none |
| The rename of the directory fails, and no other process published it | the `fs` error | none |
| The rename of the archive fails | the `fs` error | the directory only. The next run is a miss and repeats the rename |

An archive file with other content, for example of an old pin, is a miss. The function replaces it. Old directories
of other pins stay, as now.

**Why:** the hit rule of item 2 makes the archive exist after each successful call. So `npm run artifact`, and each
test file, give the hook and the install script a verified file.

### D4: The install script writes the record, the hook and the agent guide

The implementer runs the pin move in this order:

1. Run `npm run artifact` after D1. The archive of 0.12.0 is then at `.cache/spec-artifact/archive.tar.gz`.
2. Extract the whole archive to a scratch directory. Run `templates/binding/bin/install.sh` of that directory in the repository root
   with `--archive .cache/spec-artifact/archive.tar.gz`, with no `--sha256`, and with the default `--record` and
   `--hooks-dir`, as the first install did. Unset `core.hooksPath` if the script set it.
3. The script reports a failure for the missing status of SRF-021. That is expected.
4. Run `git restore openspec/config.yaml`. Context item 3 shows that the template did not change, so the file of the
   binding is the correct result.
5. Add `"SRF-021": "implemented"` to `requirements` of the record, after `SRF-020`.
6. Refresh `corpus` and `badge`: write the results with
   `OSCAL_CORPUS_RESULTS=tmp/corpus-results.json npx tsx --test test/conformance.test.ts`, and run the checker
   `templates/binding/bin/check-binding.mjs` of the scratch directory with `--contract-store` set to that directory, `--record openspec/traceability.json`, `--results
   tmp/corpus-results.json` and `--write`. Then run it with no `--write` and no `--results`. It must exit 0.

**Why:** the release notes require the install script, and the script is the only writer of `pin.archive`. The
explicit `--archive` makes the run independent of mise. The record is a JSON file that the script rewrites with two
spaces of indent, so the diff of the record must show only `pin`, `SRF-021`, `corpus` and `badge`.

### D5: The tests read the URL and the cached archive

1. `test/binding-record.test.ts`, first test: `pin.archive` equals `SPEC_ARTIFACT_URL`, and the sha256 of the file at
   `archivePath()`, `pin.sha256` and `SPEC_ARTIFACT_SHA256` are one value. The header comment cites SRF-021 with
   SRF-016, SRF-017 and SRF-019.
2. `test/binding-record.test.ts`, checker test: extract `archivePath()`, not `pin.archive`.
3. `test/traceability.test.ts`: the fixture record uses `archive: "https://example.invalid/archive.tar.gz"`. The test
   does not import the URL, because it checks the schema rules only.
4. `test/spec-artifact.test.ts`:
   1. The first test also checks that `archivePath(cacheRoot)` holds the bytes of the download.
   2. The parallel test expects `archive.tar.gz` and the one directory in the cache root.
   3. The tests of a mismatch, a fetch failure and a missing member keep their checks that the cache root is empty.
   4. New test: a complete directory with no archive file is a miss. One download, no new directory, and the archive
      file holds the bytes.
   5. New test: an archive file with other bytes is a miss. One download, and the file then holds the pinned bytes.

All tests are unit tests with a fake download, except `test/binding-record.test.ts`, which reads the real cache. Each
new test must fail when a scratch copy of `ensureSpecArtifact` skips the archive check of D3 item 2.

### D6: `DEVELOPING.md` states the new flow

1. The pin paragraph names `v0.12.0+oscal.1.2.3`. It states that `pin.archive` is the URL of the release asset, that
   `npm run artifact` keeps the verified archive at `.cache/spec-artifact/archive.tar.gz`, and that `mise.toml` sets
   `OSCAL_SPECS_ARCHIVE` to it. It states that `test/binding-record.test.ts` fails when the URL, the cached archive,
   `pin.sha256` and the script differ.
2. The pin-move steps become: replace `SPEC_ARTIFACT_VERSION` and `SPEC_ARTIFACT_SHA256`. Run `npm run artifact`.
   Replace `pin.sha256`. Run `install.sh` of the new archive as D4 item 2 states. Restore the two items of Context
   item 3 in `openspec/config.yaml`. Then the steps of today follow: the statuses, the checker with `--write`, and the
   checks of `src/reference.ts` and `src/profile-model.ts`. The last step checks out the new tag in the store clone.
3. The hook paragraph states that the hook reads the archive from `OSCAL_SPECS_ARCHIVE`, and that a contributor runs
   `npm run artifact` once before the first commit, and again after a switch to a branch with another pin.

The section "Binding notes" of `AGENTS.md` does not change. It points to `DEVELOPING.md`.

### D7: The generated files come from `npm run generate`

The implementer runs `npm run generate`. The diff must show only the version in line 2 of `src/generated/oscal.ts`
and `src/generated/element-types.ts`. A larger diff contradicts Context item 1, and the implementer stops and reports
it.

### D8: The archive check comes before the pin move

The implementer downloads the archive and `SHA256SUMS` of the release to a scratch directory, and runs checks 1 to 3
of [Verify a release]. Check 2 uses `--predicate-type`, because 0.12.0 is a release after 0.11.0. Check 4 runs when a
store clone with tags exists. A failed check stops the change.

## Risks / Trade-offs

1. [A contributor commits with no `OSCAL_SPECS_ARCHIVE`, for example without mise] → The hook fails, and its message
   names the variable and the URL. `DEVELOPING.md` states the variable.
2. [A fresh clone has no cached archive] → The hook fails until `npm run artifact` or a test run. `DEVELOPING.md`
   states the step.
3. [The archive moves out of `vendor/`, so its review by a code owner ends] → The archive has no review value in the
   repository. `pin.sha256` in `openspec/traceability.json` and the script in `scripts/` fix the content, and both
   paths keep their code owner.
4. [A failed rename of the archive leaves a published directory with no archive] → The next call is a miss and repeats
   the download and the rename (D3 error table).
5. [A branch switch to another pin leaves a cached archive of the old pin] → The hook fails with a sha256 mismatch and
   does not name `npm run artifact`. `DEVELOPING.md` (D6) says to run `npm run artifact` after a switch.

## Migration Plan

The change is one pull request. A contributor with a clone runs `npm run artifact` after the merge, so the hook finds
the archive. To roll back, revert the commits. `vendor/` then comes back with the revert.

[SRF-021]: https://github.com/cairn-proofs/oscal-bindings-specs/releases/tag/v0.12.0%2Boscal.1.2.3
[Verify a release]: https://github.com/cairn-proofs/oscal-bindings-specs#verify-a-release
