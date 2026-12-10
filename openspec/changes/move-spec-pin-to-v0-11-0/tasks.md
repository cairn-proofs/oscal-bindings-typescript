# Tasks

## 1. Verify the archive

- [x] 1.1 In a scratch directory, download `oscal-bindings-specs-0.11.0+oscal.1.2.3.tar.gz` and `SHA256SUMS` from
      release `v0.11.0+oscal.1.2.3` of `cairn-proofs/oscal-bindings-specs`, and do checks 1 to 3 of [Verify a release].
      For check 2, do not use `--predicate-type` (design [Context](design.md#context) item 5). Do check 4 if a clone
      of the store with its tags exists. Verify: each check passes, and
      `shasum -a 256 oscal-bindings-specs-0.11.0+oscal.1.2.3.tar.gz` prints
      `a6daf77513360edb80389f087bc2589fe82486b0e8ef20f901119b404cd7a268`, the value in #77. Stop the change when a check
      fails.

## 2. Move the pin

- [x] 2.1 Set `SPEC_ARTIFACT_VERSION` to `0.11.0+oscal.1.2.3` and `SPEC_ARTIFACT_SHA256` to the value of task 1.1 in
      `scripts/spec-artifact.ts`. Set `version` in `spec-pin.json` to `0.11.0+oscal.1.2.3`. In `DEVELOPING.md`, change
      the pinned release to `v0.11.0+oscal.1.2.3` (design [D2](design.md#d2-the-version-and-the-sha256-move-together)
      and [D3](design.md#d3-spec-pinjson-and-developingmd-follow-the-pin)). Verify: `git diff` of these three files
      shows only the version, the sha256 and the release name, and
      `npx tsx --test test/spec-pin.test.ts test/spec-artifact.test.ts` passes.
- [x] 2.2 Run `npm run generate` (design [D4](design.md#d4-the-generated-files-come-from-npm-run-generate)). Verify:
      `npm run generate:check` passes, and `git diff src/generated/` shows the new version in the header line of
      `oscal.ts` and `element-types.ts`, the `remote` member with the queries `link` and `target` on the `index` entry
      `oscal-ssp-by-component-uuid-index` of `constraints.json`, and no other change. `oscal-complete-schema.json` and
      `release.ts` show no diff.

## 3. Check the result

- [x] 3.1 Run `npm run typecheck`, `npm run fixtures`, `npm run types:check`, `npm run global-names` and
      `npx tsx --test test/generate.test.ts`. Verify: each command passes.
- [x] 3.2 Run each file of `test/*.test.ts` with `npx tsx --test`. Verify: the files `conformance`, `parse`, `runner`
      and `traceability` fail with 476, 1, 2 and 4 failing tests, and each other file passes. These failures are the
      table in design [Context](design.md#context) item 7. A failure outside the table, or a count that differs, is a
      defect of this change, and the implementer reports it before the change goes on.
- [x] 3.3 Run `openspec validate move-spec-pin-to-v0-11-0 --strict`. Verify: it passes, and its only other output is
      the info line for `skip_specs`.

## Workflow follow-up

1. Archive this change on the feature branch before the pull request merges.
2. The pull request refers to #77. The check gate fails until the issues of the table in design
   [Context](design.md#context) item 7 land (design [Risks](design.md#risks--trade-offs) item 1).

[Verify a release]: https://github.com/cairn-proofs/oscal-bindings-specs#verify-a-release
