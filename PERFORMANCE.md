# Performance of oscal-bindings (TypeScript)
This file holds the performance numbers of the project. The documents are the valid and invalid documents of the pinned spec artifact corpus. The largest valid document is 21.6 KiB, so the numbers describe small and medium documents.
Times depend on the machine, so compare ratios, and measure again on your own machine before you decide. The numbers below are one run of `npm run bench`.
## Contents
- [Results](#results)
- [How to measure](#how-to-measure)
## Results
Node 26.13.0 on darwin arm64, Apple M4 Max. Spec artifact 0.13.0+oscal.1.2.3.

### Parse, valid input

| Case | Size | Median | Ops/s | Throughput | ±% | Allocated/op | Retained/doc |
|---|---:|---:|---:|---:|---:|---:|---:|
| minimal-catalog | 235 B | 63.0 µs | 15,868 | 3.7 MB/s | 3.1 | 186.5 KiB | 745 B |
| mapping-collection | 1.4 KiB | 72.7 µs | 13,764 | 20.2 MB/s | 2.8 | 203.7 KiB | 1.9 KiB |
| profile | 1.8 KiB | 72.2 µs | 13,843 | 25.1 MB/s | 3.7 | 200.1 KiB | 2.5 KiB |
| component-definition | 4.0 KiB | 92.6 µs | 10,799 | 43.9 MB/s | 6.1 | 265.8 KiB | 4.8 KiB |
| assessment-plan | 8.3 KiB | 119 µs | 8,392 | 71.5 MB/s | 2.8 | 317.2 KiB | 9.7 KiB |
| plan-of-action-and-milestones | 13.7 KiB | 132 µs | 7,598 | 106.9 MB/s | 5.7 | 324.2 KiB | 15.2 KiB |
| assessment-results | 13.8 KiB | 139 µs | 7,194 | 101.6 MB/s | 2.7 | 341.0 KiB | 15.4 KiB |
| catalog | 15.5 KiB | 190 µs | 5,261 | 83.7 MB/s | 5.4 | 543.8 KiB | 16.5 KiB |
| system-security-plan | 21.6 KiB | 269 µs | 3,721 | 82.2 MB/s | 5.8 | 743.1 KiB | 24.1 KiB |

### Serialize, valid input

| Case | Size | Median | Ops/s | Throughput | ±% | Allocated/op |
|---|---:|---:|---:|---:|---:|---:|
| minimal-catalog | 234 B | 0.2 µs | 4,205,564 | 984.1 MB/s | 0.8 | 257 B |
| mapping-collection | 1.4 KiB | 1.5 µs | 653,399 | 955.9 MB/s | 4.2 | 1.5 KiB |
| profile | 1.8 KiB | 1.6 µs | 618,949 | 1122.2 MB/s | 3.3 | 1.8 KiB |
| component-definition | 4.0 KiB | 2.6 µs | 380,277 | 1546.2 MB/s | 0.9 | 4.0 KiB |
| assessment-plan | 8.3 KiB | 6.3 µs | 159,713 | 1359.8 MB/s | 2.7 | 8.5 KiB |
| plan-of-action-and-milestones | 13.7 KiB | 8.7 µs | 115,525 | 1625.3 MB/s | 2.4 | 14.2 KiB |
| assessment-results | 13.8 KiB | 14.2 µs | 70,442 | 995.1 MB/s | 3.4 | 14.2 KiB |
| catalog | 15.5 KiB | 15.0 µs | 66,577 | 1058.4 MB/s | 1.0 | 32.0 KiB |
| system-security-plan | 21.6 KiB | 44.4 µs | 22,546 | 498.1 MB/s | 0.7 | 51.3 KiB |
| minimal-catalog (compact) | 177 B | 0.1 µs | 7,248,377 | 1283.0 MB/s | 2.7 | 200 B |
| mapping-collection (compact) | 894 B | 0.5 µs | 2,000,119 | 1788.1 MB/s | 1.0 | 914 B |
| profile (compact) | 1.1 KiB | 0.5 µs | 1,980,256 | 2146.6 MB/s | 1.1 | 1.1 KiB |
| component-definition (compact) | 2.8 KiB | 0.8 µs | 1,304,419 | 3778.9 MB/s | 0.8 | 2.9 KiB |
| assessment-plan (compact) | 5.9 KiB | 1.7 µs | 577,415 | 3470.3 MB/s | 0.7 | 6.0 KiB |
| plan-of-action-and-milestones (compact) | 10.4 KiB | 2.5 µs | 395,010 | 4224.6 MB/s | 0.8 | 10.7 KiB |
| assessment-results (compact) | 10.4 KiB | 2.5 µs | 398,091 | 4252.0 MB/s | 0.8 | 10.7 KiB |
| catalog (compact) | 10.4 KiB | 6.6 µs | 151,427 | 1608.6 MB/s | 0.8 | 21.4 KiB |
| system-security-plan (compact) | 13.6 KiB | 6.4 µs | 155,974 | 2174.0 MB/s | 0.6 | 28.5 KiB |

### Parse, invalid input

| Case | Size | Median | Ops/s | ±% | Allocated/op |
|---|---:|---:|---:|---:|---:|
| not-json | 69 B | 3.3 µs | 302,796 | 1.1 | 1.9 KiB |
| invalid-utf8 | 236 B | 3.2 µs | 308,842 | 1.1 | 1.4 KiB |
| unknown-root | 88 B | 2.2 µs | 451,797 | 0.9 | 2.0 KiB |
| missing-required-field | 201 B | 3.5 µs | 283,435 | 1.0 | 5.9 KiB |
| two-failures | 177 B | 3.8 µs | 262,532 | 2.3 | 6.9 KiB |
| many-failures | 4.5 KiB | 78.3 µs | 12,766 | 1.7 | 228.3 KiB |
| wrong-document-type (parseCatalog on a profile) | 1.8 KiB | 7.0 µs | 142,961 | 1.7 | 8.7 KiB |
| over-depth-limit (300 levels) | 600 B | 10.6 µs | 94,484 | 0.8 | 34.2 KiB |

### Resolve profile

| Case | Size | Median | Ops/s | ±% | Allocated/op |
|---|---:|---:|---:|---:|---:|
| nist-rev5-low-baseline | 10.0 MiB | 89.19 ms | 11 | 1.0 | 144.3 MiB |
| nist-rev5-low-baseline (stand-in catalog, no control) | 15.5 KiB | 77.9 µs | 12,839 | 1.4 | 162.0 KiB |

The first row resolves the corpus profile against the full NIST SP 800-53 rev5 catalog of usnistgov/oscal-content, and
the Size column gives the size of that catalog. The profile selects 149 control ids. The second row uses the corpus
`catalog.json`, which includes no control, so it shows the fixed cost of a call. The script downloads the full catalog
on the first run, into `.cache/nist-oscal-content/`, and checks its sha256 on each run.

### First call and process memory

| Measure | Value |
|---|---:|
| First parse in the process (catalog, compiles its validators) | 167.5 ms |
| First parse of a second document type (profile) | 10.0 ms |
| Peak resident memory of the process | 399.7 MiB |

Allocated/op is the V8 heap that one call allocates. Retained/doc is the heap that one parsed document keeps after a garbage collection. Peak resident memory covers the whole process, including this script. `serialize` has no error path.
## How to measure

`npm run bench` measures `parse` and `serialize` on the documents of the pinned corpus, and `resolveProfile` on the corpus profile of NIST SP 800-53 rev5 against the full catalog (a 10 MB download on the first run). It prints Markdown tables that
you can paste into a pull request. It is not part of `npm run check`, because the times depend on the machine.

For each case it reports the median time of one call, the throughput, and the V8 heap that one call allocates. For
`parse` of a valid document it also reports the heap that the parsed document keeps. It covers the happy path (the nine
valid documents, and `serialize` with and without `compact`) and the error path (the invalid documents of the corpus, a
document of the wrong type, and an input over the depth limit). `serialize` has no error path. The tables also give the
time of the first parse, which compiles the validators, and the peak memory of the process.

To measure the effect of a pull request, run both builds on the same machine with nothing else busy:

```sh
git switch main && npm run bench -- --json tmp/base.json
git switch my-branch && npm run bench -- --baseline tmp/base.json
```

The second run adds the change from the baseline to each row. A time change is bold when it is over 10% and over the
spread of both runs. An allocation change is bold when it is over 2%. Time varies from run to run on one machine, so
run again before you act on one bold time. Allocation does not vary, so it is the best signal for a small change. Add
`--json <file>` to save a run, and `--quick` for a short run that checks the script and gives no usable numbers.
