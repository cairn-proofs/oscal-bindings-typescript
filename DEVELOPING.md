# Development

The toolchain is pinned in `mise.toml`. Run the full check gate with:

```sh
npm ci
npm run check
```

## Lint and security scans

`npm run lint` runs Biome on `src/`, `scripts/` and `test/`, and `npm run check` runs it. A warning fails the
run. `biome.json` lists the files that Biome skips and the two style rules that are off. To accept a finding, add a
`biome-ignore` comment that states the reason.

The toolchain also has `actionlint`, `zizmor`, `osv-scanner` and `shellcheck`. Run these commands from the repository
root:

```sh
actionlint
GH_TOKEN=$(gh auth token) zizmor --min-severity medium .github/workflows
osv-scanner scan source -L package-lock.json -L api-docs/package-lock.json
```

Run the first two after a change to a file in `.github/workflows/`. `zizmor` uses `GH_TOKEN` for its online audits.
Add `--offline` to run it without a token. To accept a `zizmor` finding, add a `# zizmor: ignore[<rule>]` comment to the
line of the finding, and state the reason in a comment above it.

The workflow `.github/workflows/security.yml` runs the same three commands, in the jobs `workflows` and
`dependencies`. It runs on each pull request, each Monday at 06:00 UTC, and by hand. It does not run on a push to
`main` or on a tag, so a new advisory cannot stop a release build.

`api-docs/osv-scanner.toml` ignores two advisories of TypeDoc until a date. The ignore applies to
`api-docs/package-lock.json` only. When the date comes, the `dependencies` job fails. Check whether a TypeDoc release
fixes the advisories. Then remove the entry, or move `ignoreUntil` and state a new reason. To ignore another advisory,
add an `[[IgnoredVulns]]` entry with `id`, `ignoreUntil` and `reason`.

Dependabot opens one weekly pull request for the minor and patch updates of each ecosystem, as
`.github/dependabot.yml` states.

The check gate downloads a pinned spec artifact release from cairn-proofs/oscal-bindings-specs over HTTPS. The pin is
release `v0.13.0+oscal.1.2.3`. The record `openspec/traceability.json` holds the sha256 in `pin.sha256` and the URL of
the release asset in `pin.archive`. `scripts/spec-artifact.ts` holds the version and the same sha256. `npm run artifact`
runs `ensureSpecArtifact` and keeps the verified archive at `.cache/spec-artifact/archive.tar.gz`. `mise.toml` sets
`OSCAL_SPECS_ARCHIVE` to that file for the hook and the install script. `test/binding-record.test.ts` fails when the
URL, the cached archive, `pin.sha256` and the script differ.

To move the pin:

1. Replace `SPEC_ARTIFACT_VERSION` and `SPEC_ARTIFACT_SHA256` in `scripts/spec-artifact.ts`.
2. Run `npm run artifact`. It downloads the archive, checks its sha256, and keeps it at
   `.cache/spec-artifact/archive.tar.gz`.
3. Replace `pin.sha256` in `openspec/traceability.json`.
4. Extract `templates/binding/bin/install.sh` from the new archive. Run it in the repository root with
   `--archive .cache/spec-artifact/archive.tar.gz`, `--openspec`, no `--sha256`, and the default `--record` and
   `--hooks-dir`. The script registers the pinned archive as an OpenSpec store and prints its id. It runs the binding
   checker, which fails while a new requirement has no status, or while `corpus.cases` is not the case count of the new
   corpus. These failures are expected here. Step 6 fixes the first, and step 7 the second.
5. The install script does not change `openspec/config.yaml`. Set the `id` of the `references` entry in that file to
   the store id that the script prints.
6. Give a status to each new requirement in `requirements` of the record. Give `not-offered` to each conditional
   requirement of a feature that the binding does not offer.
7. Run the binding checker of the new archive with `--write`, so that it refreshes `badge`. To state the result of the
   corpus, run `OSCAL_CORPUS_RESULTS=tmp/corpus-results.json npx tsx --test test/conformance.test.ts`, and add
   `--results tmp/corpus-results.json` to the checker.
8. Check the import table and the document-link row of `src/reference.ts` against the descriptions and the `doc()` calls
   of the metaschema of the new release (D6 of `implement-reference-resolution`).
9. Check the model-order table of `src/profile-model.ts` against the assemblies of
   `oscal_catalog_metaschema_RESOLVED.xml` and `oscal_control-common_metaschema_RESOLVED.xml` of the new release (D10
   of `implement-profile-resolution`).

The hook `.githooks/pre-commit` runs the binding checker and `openspec validate --all --strict` before each commit. It
reads the archive from `OSCAL_SPECS_ARCHIVE` and has no default path. A contributor runs `npm run artifact` once before
the first commit, so the hook finds the verified archive, and again after a pin move or a switch to a branch with
another pin. When the hook reports a sha256 that is not the pinned one, the archive is stale: run `npm run artifact`.
A fresh clone has the hook off. To turn it on, run `git config core.hooksPath .githooks`. The binding checker needs
Node.js 22 or later and git.

Planning reads the OpenSpec store that `install.sh --openspec` registers. The store id changes with each pin, so a
contributor who plans registers the store once on each machine, and again after each pin move. The build, the tests and
the hook do not need the store. Run these commands in the repository root. The install script also turns the hook on
when `core.hooksPath` is not set.

```sh
npm run artifact
dir=$(mktemp -d)
tar -xzf .cache/spec-artifact/archive.tar.gz -C "$dir"
sh "$dir"/*/templates/binding/bin/install.sh --archive .cache/spec-artifact/archive.tar.gz --openspec
```

`npm run generate` reads two manifests of the artifact: the naming manifest `names.json`, and the constraint manifest
`constraints.json`. It copies the schema and the constraint manifest into `src/generated/`. It stops when the constraint
manifest does not conform to its JSON Schema, when its `format` is not 1, or when its `oscal-release` is not the release
of the pin.

## API reference
`npm run docs` builds the API reference with TypeDoc into `api-docs/site/`. TypeDoc does not support the TypeScript 7 of
the root package, so `api-docs/` is a separate package with its own `package.json`, its own lockfile and its own
TypeScript 6. The script installs that package with `npm ci`, and then runs TypeDoc on `src/v1/index.ts`. A warning
fails the build. The script is not part of `npm run check`. The CI workflow `.github/workflows/build.yml` runs it after
the check gate.

## How the binding is checked
- A conformance runner. It runs each case of `corpus/1.2.3/cases.json` as one test, with the case id as the test name.
  The cases of parsing, the `round-trip` cases, the `yaml-parse`, `yaml-parse-file` and `yaml-round-trip` cases, the
  `element/*` cases, the `element-types` case, the `facade` cases, the `assessment-period` cases, and the `build-hash`,
  `build-rlink`, and `build-resource` cases pass, except the cases that `expected-failures.json` lists.
  The `resolve-import`, `resolve-link`, `resolve-document-link`, `resolve-profile` and `check-remote-constraints`
  cases pass too.
  The runner skips `yaml-parse-typed`. The binding offers no typed YAML parser, and the corpus README tells a binding
  to skip the operation when YAML is optional for its typed parsers (YML-007).
  The runner also skips each case with `yaml` set to `false`, because the binding offers YAML.
  No operation of the corpus is pending. `PENDING_OPERATIONS` in `test/support/runner.ts` stays for an operation that
  a later pin adds. The issue that implements such an operation removes it from `PENDING_OPERATIONS` and removes its
  entries from `expected-failures.json`.
  When `OSCAL_CORPUS_RESULTS` names a file, the conformance test writes the arrays `failed` and `expected` to that
  file. The binding checker reads it with `--results`.
  `test/conformance/expected-failures.json` lists each case that the binding does not pass yet, with the issue that
  owns it as the reason. A listed case that passes fails the run, and so does a listed id that is not in the
  corpus. The unit tests that read corpus inputs directly do not use a listed case. A change that fixes a case removes
  its entry from the list.
- A traceability record, `openspec/traceability.json`. It has one entry for each name that the entry point exports,
  except the generated model types. `test/traceability.test.ts` checks the record against the JSON Schema and the
  requirement index of the pinned spec artifact. A test also compares the record with the exports of the entry point.
- Three consumer legs. The jobs `consumer-package` and `consumer` of `.github/workflows/build.yml` run on each push to
  `main`, on each pull request and by hand, and not on a `v*` tag. `consumer-package` packs the tarball once. Each leg
  installs the tarball and its TypeScript in an empty project, runs `test/consumer/check.mjs` on its Node ("Run on
  Node"), and runs `tsc` on `test/consumer/consumer.ts` ("Type-check with TypeScript"). The legs are
  `consumer (node 22, ts 5.9)` with Node 22.12.0, the floor of `engines`, `consumer (node 24, ts 6.0)`, and
  `consumer (node 26, ts 7.0)`. `npm run pack:check` uses the same files in `test/consumer/`. A change to the lines of
  a leg also changes the required checks of the ruleset "main: require PR and CI".

## License headers and blame
`npm run check` runs `tsx scripts/headers.ts`. It fails when an owned source file lacks the license header, and it
prints the header to paste. `tsx scripts/headers.ts --fix` inserts the header into files that have none. The check
also rejects a line of `.git-blame-ignore-revs` that is not empty, a comment, or a full lowercase SHA.

`.git-blame-ignore-revs` lists the commit that inserted the headers, so that blame skips it. GitHub's blame view reads
the file without configuration. For local `git blame`, run this command once in each clone:

```sh
git config blame.ignoreRevsFile .git-blame-ignore-revs
```

## Release
A pull request sets the new `version` in `package.json`. After the merge, a maintainer tags the merge commit `v<version>`
and pushes the tag. The CI workflow `.github/workflows/build.yml` then runs the check gate on the tag. When the gate
passes, it builds the package tarball once, signs its build provenance, and attaches it to a draft GitHub release. The
workflow fails early when the tag is not `v<version>`, when the tagged commit is not on `main`, or when
`test/conformance/expected-failures.json` has an entry. `README.md` states that the binding passes the conformance
corpus, so a release cannot have a listed case.
The signed provenance statement of the tarball names the repository `cairn-proofs/oscal-bindings-typescript`, the
workflow and the tagged commit. A consumer checks a tarball with this command:

```sh
gh attestation verify oscal-bindings-<version>.tgz \
  --repo cairn-proofs/oscal-bindings-typescript \
  --signer-workflow cairn-proofs/oscal-bindings-typescript/.github/workflows/build.yml \
  --format json \
  --jq '.[0].verificationResult.signature.certificate | {sourceRepositoryURI, sourceRepositoryRef, sourceRepositoryDigest}'
```

`sourceRepositoryURI` is the repository, `sourceRepositoryRef` is the tag (`refs/tags/v<version>`) and
`sourceRepositoryDigest` is the tagged commit. The plain command prints nothing without a terminal, so the command uses
`--format json` and `--jq`. The command fails for a file with one changed byte, and for a file that another workflow
signed. `npm pack oscal-bindings@<version>` gives the tarball of npm, which has the same bytes.
A maintainer reviews the draft and publishes it. The workflow `.github/workflows/release.yml` then downloads the tarball
from the release, verifies its signature and its name and version, and publishes those exact bytes to npm with trusted
publishing. The workflow never builds the package, so the file on npm is the file that passed the gate.
The same CI run builds the API reference after the gate passes, zips it, and signs the zip with the tarball. The zip is
attached to the draft release. After the publish to npm succeeds, `release.yml` calls `.github/workflows/docs.yml`. It
downloads the zip, verifies its signature, and deploys those files to GitHub Pages. It never builds the site. A failed
publish gives no deploy, so the site never describes a version that npm does not have. A maintainer can run the docs
workflow by hand to deploy again or to repeat a failed deploy. The run starts from the tag, for example
`gh workflow run docs.yml --ref v<version> -f tag=v<version>`, because the environment `github-pages` allows only the
tags `v*`.
