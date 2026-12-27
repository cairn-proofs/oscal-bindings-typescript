# Proposal

## Why

This binding cannot produce a result file of the
[OSCAL performance benchmark](https://github.com/cairn-proofs/oscal-perf-benchmark). The cairn-proofs
bindings run draft 0.1 first, to find the rules that are not clear
([#129](https://github.com/cairn-proofs/oscal-bindings-typescript/issues/129), part of
[oscal-perf-benchmark#1](https://github.com/cairn-proofs/oscal-perf-benchmark/issues/1)).

## What Changes

1. Add a runner that measures `load`, `load-invalid` and `resolve-profile` in JSON and YAML, as
   draft 0.1 states. It writes a result file that conforms to the result schema of the benchmark.
2. Publish the first result file in this repository.
3. Open an issue in
   [oscal-perf-benchmark](https://github.com/cairn-proofs/oscal-perf-benchmark/issues) for each rule
   that is not clear.
4. Keep `scripts/benchmark.ts` with no change. It measures operations that the draft does not have,
   and it compares two commits of this binding.

The first result file will not pass every row. The two `resolve-profile` rows of the Privacy
baseline have the outcome `check-failed`. The binding gives 102 controls and the benchmark expects
96. The six extra controls are ancestors of selected controls, which the contract requires the
binding to include (PRR-010.03).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None. The change adds no requirement and changes no behavior of the binding, so `.openspec.yaml`
sets `skip_specs: true`.

## Impact

1. New file `scripts/perf-benchmark.ts`, a new `package.json` script and a result file in `docs/`.
2. `docs/PERFORMANCE.md` tells how to run the runner and where the result file is.
3. No change to `src/`, to the public API or to the dependencies.
4. New issues in the oscal-perf-benchmark repository.
