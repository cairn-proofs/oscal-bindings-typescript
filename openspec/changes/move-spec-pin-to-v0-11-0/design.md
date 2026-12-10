# Design

## Context

See [proposal.md, Why](proposal.md#why). These facts shape the approach. A scratch copy of the repository with only the
changes of this design gave the observed results.

1. `scripts/spec-artifact.ts` holds the pin in `SPEC_ARTIFACT_VERSION` and `SPEC_ARTIFACT_SHA256`. The download URL,
   the top directory of the archive and the cache directory derive from them. The cache directory name holds the
   version and the first 12 characters of the sha256.
2. `spec-pin.json` holds the version for the README badge. `test/spec-pin.test.ts` fails when it differs from
   `SPEC_ARTIFACT_VERSION`. `DEVELOPING.md` names the pinned release in its second paragraph.
3. `.github/workflows/pin-move-check.yml` reads `SPEC_ARTIFACT_VERSION` from `scripts/spec-artifact.ts`. It needs no
   change.
4. The nine `MEMBERS` of `scripts/spec-artifact.ts` are all in the 0.11.0 archive. The archive also holds files that
   the binding does not read, for example `evaluator/` and `templates/binding/`. Those belong to #83 and #87.
5. The archive passes the checks of [Verify a release]. `shasum -a 256 -c SHA256SUMS` passes. `gh release verify-asset`
   passes. `gh attestation verify` with `--repo cairn-proofs/oscal-bindings-specs` exits with 0. The sha256 of the
   archive, the digest of the release asset, `SHA256SUMS` and #77 are the same value. The store README says that the
   release-promotion predicate applies to releases after 0.11.0, so the attestation check for 0.11.0 does not use
   `--predicate-type`.
6. `npm run generate` on the new pin changes `src/generated/` in three places only. `oscal.ts` and `element-types.ts`
   change their header line. `constraints.json` gains the `remote` member of the `index` entry
   `oscal-ssp-by-component-uuid-index`, with the queries `link` and `target`. `oscal-complete-schema.json` and
   `release.ts` do not change.
7. With only the pin change and the regeneration, `npm run typecheck`, `npm run generate:check`, `npm run fixtures`,
   `npm run types:check` and `npm run global-names` pass. `npm test` runs 1097 tests and 483 fail. The failures are in
   four files, and each failure belongs to an open issue:

   | Failures | Test file | First error | Owner |
   |---|---|---|---|
   | 294 | `conformance` | `inCategory` of `test/support/adapter.ts` throws `reference-error is not a category` | #82 |
   | 102 | `conformance` | unknown operation `resolve-profile` | #85 |
   | 63 | `conformance` | unknown operations `resolve-import`, `resolve-link`, `resolve-document-link` | #84 |
   | 11 | `conformance` | unknown operation `check-remote-constraints` | #86 |
   | 4 | `conformance` | the cases `parse/duplicate-key*` and `parse/lone-*-surrogate` do not throw | #79 |
   | 2 | `conformance` | `element/*` cases: wrong constraint failures from the new `expected-constraints` shape | #78 |
   | 1 | `parse` | `isValid` is true for `parse/duplicate-key` | #79 |
   | 2 | `runner` | the fake adapter meets unknown operations and the new `expected-constraints` shape | #78 |
   | 4 | `traceability` | the record has format 1, and the schema of the archive requires format 2 | #83 |

   In the table, a test file name omits the directory `test/` and the suffix `.test.ts`. The 476 failures of
   `conformance` are 546 cases minus 70 passing cases. The owner of a case is the owner of its first error. A later fix
   can show another error for the same case.

## Goals / Non-Goals

**Goals:**

1. The binding pins the archive that #77 names, and the pin is the same in each file that holds it.
2. The change shows that the archive is the one that the store released, before any file moves.
3. The failures of the check gate on the new pin are known, each with its owner.

**Non-Goals:**

1. Any change to the runner, the adapter, the tests, the traceability record or the binding code. #78 to #87 own them.
2. A green `npm run check`. See [D1](#d1-the-change-moves-the-pin-and-nothing-else).

## Decisions

### D1: The change moves the pin and nothing else

The change edits the six files of [proposal.md, Impact](proposal.md#impact). It does not edit `test/`,
`test/conformance/expected-failures.json`, `openspec/traceability.json` or `src/` outside `src/generated/`.

**Why:** #77 states "This issue tracks the pin move". #78 owns the corpus runner and the list of expected failures for
the new operations. #83 owns the traceability record and the deletion of `spec-pin.json`. The other issues own the
contract changes.

**Alternative:** the method of the change `move-spec-pin-to-0-9`, which also changed the runner and listed the failing
cases in `expected-failures.json`. That change did so because no issue owned that work. Here the work has owners.
The method also cannot make the gate pass. `test/runner.test.ts` and `test/traceability.test.ts` fail for reasons that
the list does not cover, and fixing them is the work of #78 and #83.

### D2: The version and the sha256 move together

`SPEC_ARTIFACT_VERSION` becomes `0.11.0+oscal.1.2.3` and `SPEC_ARTIFACT_SHA256` becomes
`a6daf77513360edb80389f087bc2589fe82486b0e8ef20f901119b404cd7a268`, in one edit. The sha256 is the pin, and the tag
only names the release, as the header of `scripts/spec-artifact.ts` states. The change copies the sha256 from #77 and
does not retype it from another source. A check compares it with the digest of the downloaded archive.

**Why:** `ensureSpecArtifact` fails with `SpecArtifactError` when the digest of the download differs from the sha256.
This failure is fatal and nothing enters the cache, so a wrong value cannot pass the gate. The comparison in the
tasks finds the error before the gate does.

### D3: `spec-pin.json` and `DEVELOPING.md` follow the pin

`spec-pin.json` becomes `{ "version": "0.11.0+oscal.1.2.3" }`. In `DEVELOPING.md`, the pinned release becomes
`v0.11.0+oscal.1.2.3`. The paragraph that describes `spec-pin.json` stays as it is, because the file stays until #83
deletes it, and `test/spec-pin.test.ts` still checks it. No other sentence of `DEVELOPING.md` changes. The sentences
about the runner, the expected failures and the traceability record describe work of #78 and #83.

### D4: The generated files come from `npm run generate`

The change runs `npm run generate` and does not edit `src/generated/` by hand. The diff must hold only the three
changes of [Context](#context) item 6. A different diff means the archive or the generator is not what this design
assumes, and the implementer stops and reports it.

### D5: The archive check comes before the pin move

The implementer downloads `oscal-bindings-specs-0.11.0+oscal.1.2.3.tar.gz` and `SHA256SUMS` from the release, and runs
checks 1 to 3 of [Verify a release]. Check 4 needs a clone of the store with its tags, and the implementer runs it when
such a clone exists. Any failed check stops the change, and the implementer does not move the pin.

### D6: Files that this change leaves as they are

1. `test/support/canonical-json.ts` and the header of `test/canonical-json.test.ts` name the tag `v0.9.0+oscal.1.2.3`.
   The store changed `scripts/canonical-json.ts` between 0.9.0 and 0.11.0 to find lone surrogate escapes. This is
   PRS-023, which #79 implements. The tests that use the copy pass on the new corpus, and the header stays true for
   the bytes that it describes.
2. `PERFORMANCE.md` states the version of a measurement that was done on 0.9.0. A new pin does not change that
   measurement.
3. The `references` entry of `openspec/config.yaml` reads the local store clone. #83 owns that item.

## Risks / Trade-offs

1. [The check gate fails after this change, and the ruleset "main: require PR and CI" blocks a merge to `main`] →
   The assumption is that the maintainer sequences the merge. The pull request of this change can wait for the issues
   of the table in [Context](#context) item 7. Those issues can also target the branch of this change. The change does
   not decide it.
2. [A failure in the table has a second cause that its first error hides] → The owner issue finds it, because each
   owner makes its cases pass. The table claims only the first error.
3. [A typing error in the sha256] → The comparison of D2 and the failure of `ensureSpecArtifact` both find it before
   the archive is used.

## Migration Plan

The change is one commit. To roll back, revert the commit. The directory `.cache/spec-artifact/` holds one directory for
each pin, so the old pin stays in the cache and no cleanup is needed.

[Verify a release]: https://github.com/cairn-proofs/oscal-bindings-specs#verify-a-release
