# Tasks

## 1. Runner

- [x] 1.1 Write `scripts/perf-benchmark.ts` with the argument `--benchmark <dir>`, the hash check of
      each input and the check of each operation (D2, D5). Add the script `bench:oscal` to
      `package.json`. Verify: a run gives `ok` for 14 rows and `check-failed` for the two PRIVACY
      rows, and a changed byte in a cached input stops the run.
- [x] 1.2 Add the timing child and the memory child (D3, D4). Verify against MEAS-002, MEAS-005 to
      MEAS-009, MEAS-013 and MEAS-014, one requirement at a time. A `check-failed` row holds no time
      and no memory value.
- [x] 1.3 Add the declarations of D6 and the outcome rules of LOAD-005 and D7. Confirm each value of
      D6 in `src/` first. Verify: the runner validates its result file against the result schema, and
      `npm run check` passes.

## 2. Result and documentation

- [x] 2.1 Add to `docs/PERFORMANCE.md` the steps to run the benchmark, the benchmark commit and a
      link to the result file (D8). Verify: the documented commands run as written.
- [x] 2.2 Commit the runner. Then run it on an idle host and commit
      `docs/perf-benchmark-result.json`. Verify: the file conforms to the result schema, holds 16
      rows and names the commit of the runner.

## 3. Issues

- [x] 3.1 Check each candidate of D9 and each new question against the specs of the benchmark and
      against its open issues. Open one issue in `cairn-proofs/oscal-perf-benchmark` for each rule
      that is not clear. Verify: the pull request lists the issue links.
