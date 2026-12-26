# Design

## Context

See [proposal.md](proposal.md) for the reason. The rules are the specs of the OpenSpec store
`oscal-perf-benchmark`, at commit `1529695` of that repository. This design does not repeat them.

A trial run of the binding on the pinned inputs gave these results:

1. `parse` and `parseYaml` load the catalog with the listed counts.
2. Both reject the three invalid catalogs. They report 1, 1 and 324 faults.
3. `resolveProfile` passes the check for LOW, MODERATE and HIGH in JSON and YAML.
4. For PRIVACY it gives 102 controls, not 96. The extra controls are `ac-3`, `au-3`, `pe-8`, `pm-5`,
   `sa-8` and `sc-7`. The resolved PRIVACY catalog that NIST publishes at `v1.6.0` holds 96.

## Goals / Non-Goals

**Goals:**

1. A run that another person can repeat with a checkout of each of the two repositories.

**Non-Goals:**

1. A shared harness for other tools.
2. A run of the runner in CI.
3. XML rows. The binding does not read XML, and RSLT-002 lets a result file leave out a row.

## Decisions

### D1: A new script, apart from `scripts/benchmark.ts`

`scripts/perf-benchmark.ts` is the runner, and `npm run bench:oscal` builds the package and runs it.
The alternative was to change `scripts/benchmark.ts`. Its cases, its process model and its report
all differ from the draft, and it has a use of its own.

### D2: The runner reads a checkout of the benchmark

The argument `--benchmark <dir>` names a checkout of oscal-perf-benchmark in which
`python3 scripts/inputs.py` ran. The runner reads `inputs/inputs.json`, the result schema and the
files of `cache/`. It checks the SHA-256 of each file that it uses (INPUT-003). A copy of the list
or of the schema in this repository would become stale.

### D3: The runner measures the built package with plain Node

The runner imports `dist/v1/index.js`, which is the build that a user gets. The child processes are
`node --expose-gc scripts/perf-benchmark.ts`, with no loader. Node 26 of `mise.toml` removes the
types by itself. `tsx` compiles with another compiler and adds memory to each process (MEAS-012).

The script takes its types from `src/v1/index.ts` and imports `dist` through a computed URL, so
`npm run typecheck` does not need a build.

### D4: One parent process, and two child processes for each row

The parent starts the children one at a time. One child takes the times and one child measures the
memory. The parent collects the rows, validates the file with `ajv` against the result schema, and
writes it.

The timing child makes the first call, checks its outcome, releases the outcome, warms up and takes
20 samples. A batch targets
60 ms. If a batch takes less than the 50 ms of MEAS-008, the child increases the batch size and takes
all the samples again.

### D5: The calls

1. `load` and `load-invalid`: `parse` for JSON and `parseYaml` for YAML, with the bytes of the file.
2. `resolve-profile`: before the timed region, the child loads the profile and removes each `rlink`
   of another format (PROF-002). It then calls `resolveProfile` with the NIST URL of the profile as
   `baseUri`, the timestamp of PROF-003 and a resolver that returns the catalog bytes from memory.

### D6: The declarations

| Field | Value |
|---|---|
| `checks` of a load | `duplicateKeys`, `structure` and `datatypes` are `full`. `constraints` is `partial`. |
| `checksNote` of a load | The binding checks no constraint of level `WARNING` or lower, and none of the 8 constraints that the pinned constraint manifest excludes as defective. |
| `checks` of a resolution | As for a load, with a note that the binding checks the schema of the resolved catalog and not its constraints. |
| `lazy` | `false` |
| `threads` | `1` |
| `errorMode` | `all`, with `errorsReported` |

Before the runner uses these values, an implementation task confirms each one in the source.

### D7: The PRIVACY rows report a failed check

The two rows have the outcome `check-failed`, and `outcomeNote` states the control counts and the
reason. The binding follows PRR-010, so this change does not change the resolution.

### D8: The published result file

The file is `docs/perf-benchmark-result.json`. The run uses a committed tree, so that `tool.commit`
names the measured code. `docs/PERFORMANCE.md` gives the benchmark commit, because the result schema
has no field for it.

### D9: Candidate issues for the benchmark

1. PROF-004 expects the PRIVACY result without the parents of the selected controls. The NIST
   profile resolution specification includes them by default (`req-with-parent-controls-none`), so
   a tool that follows it fails the check.
   [usnistgov/OSCAL#1816](https://github.com/usnistgov/OSCAL/issues/1816) is open on this point.
   Filed:
   [oscal-perf-benchmark#14](https://github.com/cairn-proofs/oscal-perf-benchmark/issues/14).
2. PROF-005 does not say what `duplicateKeys` means for a resolved catalog that is never text.
   Filed: [oscal-perf-benchmark#15](https://github.com/cairn-proofs/oscal-perf-benchmark/issues/15).
3. RSLT-003 does not say if `full` constraints include the levels below `ERROR`.
   Filed: [oscal-perf-benchmark#16](https://github.com/cairn-proofs/oscal-perf-benchmark/issues/16).
4. RSLT-005 does not say if `threads` includes the threads of the garbage collector.
   Filed: [oscal-perf-benchmark#17](https://github.com/cairn-proofs/oscal-perf-benchmark/issues/17).
5. RSLT-007 does not say if `all` applies when a tool collects each schema error and then does not
   check the constraints.
   Filed: [oscal-perf-benchmark#18](https://github.com/cairn-proofs/oscal-perf-benchmark/issues/18).

## Risks / Trade-offs

1. [The draft can change without a new version number] → D8 records the commit.
2. [Times depend on the load of the host] → The person who runs the benchmark stops other work. The
   result file states the host.
3. [An answer to an issue of D9 can change a declared value] → A later run writes a new result file.
