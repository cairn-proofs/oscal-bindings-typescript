# Performance of oscal-bindings (TypeScript)
This file holds the performance numbers of the project. Most documents are the valid and invalid documents of the pinned spec artifact corpus, which are small. The "Large input" table uses the NIST SP 800-53 rev5 catalog and generated documents.
Times depend on the machine, so compare ratios, and measure again on your own machine before you decide. The numbers below are one run of `npm run bench`.
## Contents
- [Results](#results)
- [How to measure](#how-to-measure)
- [OSCAL performance benchmark](#oscal-performance-benchmark)
## Results
Node 26.13.0 on darwin arm64, Apple M4 Max. Spec artifact 0.13.0+oscal.1.2.3.

### Parse, valid input

| Case | Size | Median | Ops/s | Throughput | ±% | Allocated/op | Retained/doc |
|---|---:|---:|---:|---:|---:|---:|---:|
| minimal-catalog | 235 B | 61.3 µs | 16,317 | 3.8 MB/s | 2.5 | 186.4 KiB | 731 B |
| mapping-collection | 1.4 KiB | 69.7 µs | 14,346 | 21.0 MB/s | 4.8 | 204.4 KiB | 1.9 KiB |
| profile | 1.8 KiB | 69.8 µs | 14,331 | 26.0 MB/s | 1.1 | 200.0 KiB | 2.6 KiB |
| component-definition | 4.0 KiB | 92.0 µs | 10,867 | 44.2 MB/s | 3.1 | 267.6 KiB | 4.8 KiB |
| assessment-plan | 8.3 KiB | 117 µs | 8,573 | 73.0 MB/s | 1.6 | 314.8 KiB | 9.8 KiB |
| plan-of-action-and-milestones | 13.7 KiB | 132 µs | 7,601 | 106.9 MB/s | 2.7 | 327.0 KiB | 15.0 KiB |
| assessment-results | 13.8 KiB | 136 µs | 7,330 | 103.6 MB/s | 1.2 | 343.4 KiB | 15.2 KiB |
| catalog | 15.5 KiB | 193 µs | 5,172 | 82.2 MB/s | 1.1 | 546.3 KiB | 16.6 KiB |
| system-security-plan | 21.6 KiB | 270 µs | 3,704 | 81.8 MB/s | 6.5 | 743.4 KiB | 24.3 KiB |

### Serialize, valid input

| Case | Size | Median | Ops/s | Throughput | ±% | Allocated/op |
|---|---:|---:|---:|---:|---:|---:|
| minimal-catalog | 234 B | 0.2 µs | 4,191,711 | 980.9 MB/s | 1.0 | 257 B |
| mapping-collection | 1.4 KiB | 1.5 µs | 664,399 | 972.0 MB/s | 5.2 | 1.5 KiB |
| profile | 1.8 KiB | 1.6 µs | 614,654 | 1114.4 MB/s | 3.3 | 1.8 KiB |
| component-definition | 4.0 KiB | 2.6 µs | 385,444 | 1567.2 MB/s | 1.3 | 4.0 KiB |
| assessment-plan | 8.3 KiB | 6.2 µs | 161,667 | 1376.4 MB/s | 3.3 | 8.6 KiB |
| plan-of-action-and-milestones | 13.7 KiB | 8.8 µs | 113,101 | 1591.2 MB/s | 3.2 | 14.2 KiB |
| assessment-results | 13.8 KiB | 14.6 µs | 68,544 | 968.3 MB/s | 2.6 | 14.3 KiB |
| catalog | 15.5 KiB | 14.8 µs | 67,414 | 1071.7 MB/s | 1.0 | 32.0 KiB |
| system-security-plan | 21.6 KiB | 44.6 µs | 22,411 | 495.1 MB/s | 1.1 | 51.4 KiB |
| minimal-catalog (compact) | 177 B | 0.1 µs | 7,091,674 | 1255.2 MB/s | 2.5 | 201 B |
| mapping-collection (compact) | 894 B | 0.5 µs | 2,010,731 | 1797.6 MB/s | 1.2 | 915 B |
| profile (compact) | 1.1 KiB | 0.5 µs | 2,024,057 | 2194.1 MB/s | 1.0 | 1.1 KiB |
| component-definition (compact) | 2.8 KiB | 0.8 µs | 1,280,819 | 3710.5 MB/s | 0.7 | 2.9 KiB |
| assessment-plan (compact) | 5.9 KiB | 1.7 µs | 584,806 | 3514.7 MB/s | 1.1 | 6.0 KiB |
| plan-of-action-and-milestones (compact) | 10.4 KiB | 2.5 µs | 400,325 | 4281.5 MB/s | 1.0 | 10.7 KiB |
| assessment-results (compact) | 10.4 KiB | 2.5 µs | 401,938 | 4293.1 MB/s | 0.9 | 10.7 KiB |
| catalog (compact) | 10.4 KiB | 6.5 µs | 153,458 | 1630.2 MB/s | 0.7 | 21.4 KiB |
| system-security-plan (compact) | 13.6 KiB | 6.5 µs | 154,346 | 2151.3 MB/s | 0.9 | 28.5 KiB |

### Parse, invalid input

| Case | Size | Median | Ops/s | ±% | Allocated/op |
|---|---:|---:|---:|---:|---:|
| not-json | 69 B | 3.3 µs | 303,792 | 0.8 | 1.9 KiB |
| invalid-utf8 | 236 B | 3.2 µs | 311,947 | 0.8 | 1.4 KiB |
| unknown-root | 88 B | 2.1 µs | 477,409 | 1.1 | 2.0 KiB |
| missing-required-field | 201 B | 3.7 µs | 273,769 | 1.2 | 6.0 KiB |
| two-failures | 177 B | 3.9 µs | 258,369 | 2.4 | 7.0 KiB |
| many-failures | 4.5 KiB | 77.0 µs | 12,985 | 7.8 | 198.9 KiB |
| wrong-document-type (parseCatalog on a profile) | 1.8 KiB | 7.1 µs | 140,824 | 1.7 | 8.7 KiB |
| over-depth-limit (300 levels) | 600 B | 10.8 µs | 92,497 | 1.5 | 34.1 KiB |

### Validate

| Case | Size | Median | Ops/s | ±% | Allocated/op |
|---|---:|---:|---:|---:|---:|
| isValid catalog | 15.5 KiB | 192 µs | 5,202 | 6.2 | 547.7 KiB |
| isValid system-security-plan | 21.6 KiB | 272 µs | 3,674 | 6.6 | 742.5 KiB |
| isValid missing-required-field | 201 B | 1.3 µs | 776,459 | 1.1 | 3.2 KiB |
| isValid many-failures | 4.5 KiB | 16.8 µs | 59,463 | 1.4 | 34.5 KiB |
| validateElement control | 13.4 KiB | 137 µs | 7,324 | 7.7 | 492.5 KiB |
| validateElement control with 1 fault | 13 B | 0.4 µs | 2,294,121 | 0.9 | 2.3 KiB |
| validateElement control with 100 faults | 1.3 KiB | 33.4 µs | 29,940 | 0.7 | 130.9 KiB |
| checkRemoteConstraints (one remote target) | 1.9 KiB | 118 µs | 8,475 | 0.8 | 346.5 KiB |

### YAML

| Case | Size | Median | Ops/s | Throughput | ±% | Allocated/op |
|---|---:|---:|---:|---:|---:|---:|
| parseYaml catalog | 13.2 KiB | 1.19 ms | 840 | 11.3 MB/s | 6.5 | 2.9 MiB |
| serializeYaml catalog | 12.8 KiB | 30.4 µs | 32,910 | 432.9 MB/s | 0.7 | 113.8 KiB |
| parseYaml system-security-plan | 16.0 KiB | 2.28 ms | 438 | 7.2 MB/s | 8.0 | 5.5 MiB |
| serializeYaml system-security-plan | 17.1 KiB | 52.0 µs | 19,221 | 335.7 MB/s | 1.3 | 204.9 KiB |

### Resolve profile

| Case | Size | Median | Ops/s | ±% | Allocated/op |
|---|---:|---:|---:|---:|---:|
| nist-rev5-low-baseline | 10.0 MiB | 88.55 ms | 11 | 1.0 | 144.5 MiB |
| nist-rev5-low-baseline (stand-in catalog, no control) | 15.5 KiB | 78.5 µs | 12,746 | 1.2 | 161.7 KiB |

The first row resolves the corpus profile against the full NIST SP 800-53 rev5 catalog of usnistgov/oscal-content, and
the Size column gives the size of that catalog. The profile selects 149 control ids. The second row uses the corpus
`catalog.json`, which includes no control, so it shows the fixed cost of a call. The script downloads the full catalog
on the first run, into `.cache/nist-oscal-content/`, and checks its sha256 on each run.

### Large input

| Case | Size | Median | Ops/s | ±% | Allocated/op | Retained/doc |
|---|---:|---:|---:|---:|---:|---:|
| parse, NIST rev5 catalog | 10.0 MiB | 129.01 ms | 8 | 6.6 | 261.2 MiB | 8.6 MiB |
| isValid, NIST rev5 catalog | 10.0 MiB | 128.30 ms | 8 | 7.5 | 261.9 MiB |  |
| serialize, NIST rev5 catalog | 10.0 MiB | 12.47 ms | 80 | 1.2 | 20.0 MiB |  |
| parse, 1,000 faults | 12.9 KiB | 676 µs | 1,479 | 2.2 | 1.9 MiB |  |
| isValid, 1,000 faults | 12.9 KiB | 101 µs | 9,939 | 0.6 | 309.0 KiB |  |
| parse, 10,000 faults | 127.1 KiB | 7.44 ms | 134 | 0.7 | 19.5 MiB |  |
| isValid, 10,000 faults | 127.1 KiB | 980 µs | 1,020 | 0.8 | 3.0 MiB |  |
| resolveProfile, 20,000 resources | 2.0 MiB | 201.65 ms | 5 | 14.3 | 243.1 MiB |  |
| resolveProfile, 20,000 empty groups, as-is | 273.6 KiB | 6.15 ms | 163 | 5.0 | 22.4 MiB |  |
| resolveProfile, 20,000 groups of one id, custom merge | 1.3 MiB | 44.65 ms | 22 | 2.5 | 133.2 MiB |  |

### First call and process memory

| Measure | Value |
|---|---:|
| First parse in the process (catalog, compiles its validators) | 170.7 ms |
| First parse of a second document type (profile) | 9.9 ms |
| Peak resident memory of the process, before the large inputs | 395.3 MiB |
| Peak resident memory of the process, after the large inputs | 699.5 MiB |

Allocated/op is the V8 heap that one call allocates. Retained/doc is the heap that one parsed document keeps after a garbage collection. Peak resident memory covers the whole process, including this script. `serialize` has no error path.
## How to measure

`npm run bench` measures these cases. It prints Markdown tables that you can paste into a pull request. It is not part
of `npm run check`, because the times depend on the machine.

- `parse` and `serialize` (with and without `compact`) on the nine valid documents of the corpus.
- `parse` on the invalid documents of the corpus, a document of the wrong type, and an input over the depth limit.
  `serialize` has no error path.
- Validation: `isValid`, `validateElement` and `checkRemoteConstraints`.
- `parseYaml` and `serializeYaml`.
- `resolveProfile` on the corpus profile of NIST SP 800-53 rev5 against the full catalog (a 10 MB download on the first
  run).
- Large inputs: that catalog, documents with 1,000 and 10,000 faults, and three catalogs of 20,000 items whose shape
  once made a resolution take quadratic time.

A failing `parse` makes one entry for each fault, and `isValid` stops at the first fault. Use `isValid` when you do not
need the list of faults.

For each case the script reports the median time of one call and the V8 heap that one call allocates. For a valid
document it also reports the throughput, and for `parse` the heap that the parsed document keeps. The tables also give
the time of the first parse, which compiles the validators, and the peak memory of the process.

To measure the effect of a pull request, run both builds on the same machine with nothing else busy:

```sh
git switch main && npm run bench -- --json tmp/base.json
git switch my-branch && npm run bench -- --baseline tmp/base.json
```

The second run adds the change from the baseline to each row. A time change is bold when it is over 10% and over the
spread of both runs. An allocation change is bold when it is over 2%. Time varies from run to run on one machine, so
run again before you act on one bold time. Allocation does not vary, so it is the best signal for a small change. Add
`--json <file>` to save a run, and `--quick` for a short run that checks the script and gives no usable numbers.

## OSCAL performance benchmark

[`perf-benchmark-result.json`](perf-benchmark-result.json) is the result file of this binding for draft 0.1 of the
[OSCAL performance benchmark](https://github.com/cairn-proofs/oscal-perf-benchmark), at commit `1529695` of that
repository. It holds `load`, `load-invalid` and `resolve-profile` in JSON and YAML. The result file names the host and
the commit of this binding.

The two rows of the Privacy baseline have the outcome `check-failed`. The binding includes the parents of the selected
controls, and the benchmark expects a result without them
([oscal-perf-benchmark#14](https://github.com/cairn-proofs/oscal-perf-benchmark/issues/14)).

To run the benchmark, stop other work on the host. Then run these commands in the root of this repository. The second
command needs Python 3.9 or later, and it downloads the inputs.

```sh
git clone https://github.com/cairn-proofs/oscal-perf-benchmark.git ../oscal-perf-benchmark
(cd ../oscal-perf-benchmark && git checkout 1529695 && python3 scripts/inputs.py)
npm run bench:oscal -- --benchmark ../oscal-perf-benchmark
```

The last command writes `docs/perf-benchmark-result.json`. Add `--out <file>` to write another file.
