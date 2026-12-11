# AGENTS.md

This file tells an agent how this binding relates to the OSCAL bindings contract store, and where each kind of change
goes. It comes from `templates/binding/AGENTS.md` of the spec artifact that this binding pins. The section
[Binding notes](#binding-notes) belongs to this binding. On each pin move, copy the new template over this file, and
keep that section.

A citation such as [PRS-001] names a requirement that this binding implements. It resolves in `openspec/specs/` of the
pinned spec artifact. The spec artifact holds the specs of the capabilities that a binding implements, and no other
spec. Do not cite a requirement that the contract store implements.

## The contract store and this binding

1. The contract store, [cairn-proofs/oscal-bindings-specs](https://github.com/cairn-proofs/oscal-bindings-specs), holds the
   language-neutral contract: the capability specs, the vendored NIST OSCAL JSON Schema, the naming manifest, the
   conformance corpus and the binding templates. It holds no binding code.
2. This binding implements the contract in one programming language. It holds its code, its binding-local
   requirements, its traceability record and its expected conformance failures.
3. Dependencies go from this binding to the contract store, never back. Do not put the state of this binding
   in the contract store: no defect, no expected failure, no supported version, and no link to an issue of this binding.

## How this binding reads the contract store

1. For planning, the `references` entry in `openspec/config.yaml` makes the main specs of the contract store read-only
   context. OpenSpec reads these specs from the working tree of the contract store clone that is registered on this
   machine. The entry cannot name a version, so the checkout of that clone sets the version. Usually, check out the
   tag of the pinned release: `v` followed by `VERSION` of the pinned archive. To plan a pin move, check out the tag of
   the next release. `git -C <clone> describe --tags` shows the checkout. Do not use the reference for a build, a test
   or a check.
2. For builds, conformance runs and checks, use only the release archive that this binding pins by its sha256
   [VER-005]. Do not read the `main` branch of the contract store. The archive file can be at any path, in this
   repository or outside it. `OSCAL_SPECS_ARCHIVE` names the file for the pre-commit hook, and `--archive` names it for
   the install script.
3. Do not copy a contract file of the contract store into this binding and edit it. The schemas, the manifest and the
   corpus come from the pinned archive without change.

## The contract rules that this binding follows

1. A contract requirement defines each public operation, or the operation is binding-local [SRF-001]. A
   binding-local operation adds no contract behavior [SRF-002].
2. A binding-local requirement is in `openspec/specs/` of this binding. Its identifier uses a prefix of this binding
   from `openspec/spec-ids.yaml`, never a prefix of the contract store [SRF-010].
3. The traceability record, `openspec/traceability.json` by default, holds one entry for each public operation
   [SRF-003]. Each contract identifier in it is in the requirement index of the pinned archive [SRF-004].
4. The record also holds `pin`, a status for each requirement in the index [SRF-016], the `badge` text [SRF-017], and
   optionally the result of the corpus [SRF-019]. `pin` is the only place that holds the pin of this binding.
   `pin.archive` is the URL of the release asset that holds the pinned archive [SRF-021], and `pin.sha256` fixes the
   content. The workflow `pin-move-check.yml` compares `pin.sha256` with the hashes that each release publishes.
5. This binding keeps its expected conformance failures in its own repository [VER-007].
6. This binding can run the evaluator that the pinned archive ships in `evaluator/<language>/`. It then keeps the files
   of its copy with no change, and gives the `language` and the `path` of the copy in the member `evaluator` of the
   record. On each pin move, copy the directory again. Do not edit a file of the copy [SRF-020].

## Where a change goes

1. A change to the code of this binding, or to a binding-local requirement that meets [SRF-002], is an OpenSpec change
   in this repository.
2. A change to the contract goes to the
   [contract store issue tracker](https://github.com/cairn-proofs/oscal-bindings-specs/issues). Examples: an operation that
   does not meet [SRF-002], a defect in a contract store spec, the corpus or the manifest, and a rule that this binding
   cannot meet. Do not work around the contract in this binding.
3. A binding-local operation that another binding also needs goes to the contract store issue tracker for promotion.
   When a pinned release defines it, follow [SRF-005].
4. A pin move edits `sha256` in `pin`. Then it runs `templates/binding/bin/install.sh` of the new spec artifact, with
   `--archive <new file>` or with `OSCAL_SPECS_ARCHIVE` set to the new file, with no `--sha256`, and with the same
   `--record` and `--hooks-dir` as the first install. The script writes the new `pin.archive` URL, and updates
   `openspec/config.yaml`, this file above this section, and the pre-commit hook. Then the pin move gives a status to
   each new requirement, applies the requirements of the new release, and runs the script again to refresh `badge`. Then check out the tag of the new release in the registered
   contract store clone.

## Checks before each commit

The pre-commit hook reads `pin.sha256` from the staged record, and verifies the archive file that `OSCAL_SPECS_ARCHIVE`
names by that hash. The hook fails when the variable is not set or names no file. Its message holds the `pin.archive`
URL. Then it runs the binding checker of that archive and `openspec validate --all --strict` on the staged files. The
binding checker applies the identifier rules of the contract store to the specs of this binding, and checks the
traceability record: its contract identifiers, its statuses, its corpus result and its badge. Each failure starts with
the name of its rule. Fix the cause. Run the checker with `--write` to refresh `badge`. Do not skip the hook with
`--no-verify`.

## Binding notes

1. `npm run check` is the check gate of this binding. Run it before each commit.
2. `DEVELOPING.md` states how to move the pin and how to keep the list of expected failures. Follow it for each rule.
3. `README.md` follows the sticker of `docs/sticker.md` and the rules of the npm page. Follow it when you edit the
   README.
4. The hook is off in a fresh clone. To turn it on, run `git config core.hooksPath .githooks`.
