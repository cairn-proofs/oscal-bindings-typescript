# Performance of oscal-bindings (TypeScript)
This file holds the performance numbers of the project. Most documents are the valid and invalid documents of the pinned spec artifact corpus, which are small. The "Large input" table uses the NIST SP 800-53 rev5 catalog and generated documents.
Times depend on the machine, so compare ratios, and measure again on your own machine before you decide. The numbers below are one run of `npm run bench`.
## Contents
- [Results](#results)
- [How to measure](#how-to-measure)
## Results
Node 26.13.0 on darwin arm64, Apple M4 Max. Spec artifact 0.13.0+oscal.1.2.3.

### Parse, valid input

| Case | Size | Median | Ops/s | Throughput | ±% | Allocated/op | Retained/doc |
|---|---:|---:|---:|---:|---:|---:|---:|
| minimal-catalog | 235 B | 63.4 µs | 15,783 | 3.7 MB/s | 6.1 | 186.5 KiB | 730 B |
| mapping-collection | 1.4 KiB | 73.1 µs | 13,671 | 20.0 MB/s | 3.5 | 204.0 KiB | 1.9 KiB |
| profile | 1.8 KiB | 73.6 µs | 13,591 | 24.7 MB/s | 4.6 | 199.9 KiB | 2.5 KiB |
| component-definition | 4.0 KiB | 95.6 µs | 10,465 | 42.6 MB/s | 6.2 | 266.4 KiB | 4.8 KiB |
| assessment-plan | 8.3 KiB | 121 µs | 8,242 | 70.2 MB/s | 6.0 | 315.1 KiB | 9.7 KiB |
| plan-of-action-and-milestones | 13.7 KiB | 134 µs | 7,470 | 105.1 MB/s | 6.0 | 325.9 KiB | 15.2 KiB |
| assessment-results | 13.8 KiB | 143 µs | 6,992 | 98.8 MB/s | 1.0 | 343.8 KiB | 15.2 KiB |
| catalog | 15.5 KiB | 200 µs | 4,996 | 79.4 MB/s | 6.6 | 548.9 KiB | 16.6 KiB |
| system-security-plan | 21.6 KiB | 283 µs | 3,538 | 78.2 MB/s | 4.8 | 751.0 KiB | 21.4 KiB |

### Serialize, valid input

| Case | Size | Median | Ops/s | Throughput | ±% | Allocated/op |
|---|---:|---:|---:|---:|---:|---:|
| minimal-catalog | 234 B | 0.2 µs | 4,113,996 | 962.7 MB/s | 1.0 | 257 B |
| mapping-collection | 1.4 KiB | 1.7 µs | 603,338 | 882.7 MB/s | 2.1 | 1.5 KiB |
| profile | 1.8 KiB | 1.7 µs | 596,837 | 1082.1 MB/s | 3.4 | 1.8 KiB |
| component-definition | 4.0 KiB | 2.7 µs | 364,016 | 1480.1 MB/s | 3.2 | 4.0 KiB |
| assessment-plan | 8.3 KiB | 6.7 µs | 149,245 | 1270.7 MB/s | 3.5 | 8.5 KiB |
| plan-of-action-and-milestones | 13.7 KiB | 9.5 µs | 105,652 | 1486.4 MB/s | 4.8 | 14.3 KiB |
| assessment-results | 13.8 KiB | 14.9 µs | 67,176 | 949.0 MB/s | 3.0 | 14.3 KiB |
| catalog | 15.5 KiB | 15.4 µs | 64,889 | 1031.6 MB/s | 0.6 | 32.0 KiB |
| system-security-plan | 21.6 KiB | 46.4 µs | 21,548 | 476.0 MB/s | 0.7 | 51.3 KiB |
| minimal-catalog (compact) | 177 B | 0.1 µs | 7,882,579 | 1395.2 MB/s | 3.0 | 201 B |
| mapping-collection (compact) | 894 B | 0.5 µs | 2,011,555 | 1798.3 MB/s | 0.9 | 914 B |
| profile (compact) | 1.1 KiB | 0.5 µs | 2,003,181 | 2171.4 MB/s | 0.8 | 1.1 KiB |
| component-definition (compact) | 2.8 KiB | 0.8 µs | 1,289,020 | 3734.3 MB/s | 1.1 | 2.9 KiB |
| assessment-plan (compact) | 5.9 KiB | 1.8 µs | 571,106 | 3432.3 MB/s | 1.1 | 6.0 KiB |
| plan-of-action-and-milestones (compact) | 10.4 KiB | 2.6 µs | 390,450 | 4175.9 MB/s | 1.1 | 10.7 KiB |
| assessment-results (compact) | 10.4 KiB | 2.5 µs | 395,506 | 4224.4 MB/s | 0.6 | 10.7 KiB |
| catalog (compact) | 10.4 KiB | 6.9 µs | 145,732 | 1548.1 MB/s | 1.3 | 21.4 KiB |
| system-security-plan (compact) | 13.6 KiB | 6.6 µs | 151,086 | 2105.8 MB/s | 1.1 | 28.5 KiB |

### Parse, invalid input

| Case | Size | Median | Ops/s | ±% | Allocated/op |
|---|---:|---:|---:|---:|---:|
| not-json | 69 B | 3.4 µs | 293,434 | 1.0 | 1.9 KiB |
| invalid-utf8 | 236 B | 3.3 µs | 303,214 | 0.9 | 1.4 KiB |
| unknown-root | 88 B | 2.2 µs | 463,713 | 0.8 | 2.0 KiB |
| missing-required-field | 201 B | 3.7 µs | 267,987 | 1.0 | 5.9 KiB |
| two-failures | 177 B | 4.0 µs | 251,052 | 2.9 | 6.9 KiB |
| many-failures | 4.5 KiB | 81.8 µs | 12,228 | 1.3 | 228.7 KiB |
| wrong-document-type (parseCatalog on a profile) | 1.8 KiB | 7.0 µs | 142,039 | 0.7 | 8.7 KiB |
| over-depth-limit (300 levels) | 600 B | 11.1 µs | 90,158 | 1.2 | 34.1 KiB |

### Validate

| Case | Size | Median | Ops/s | ±% | Allocated/op |
|---|---:|---:|---:|---:|---:|
| isValid catalog | 15.5 KiB | 201 µs | 4,970 | 5.9 | 550.5 KiB |
| isValid system-security-plan | 21.6 KiB | 281 µs | 3,560 | 6.3 | 744.9 KiB |
| isValid missing-required-field | 201 B | 1.3 µs | 761,576 | 1.1 | 3.2 KiB |
| isValid many-failures | 4.5 KiB | 17.6 µs | 56,859 | 2.6 | 34.4 KiB |
| validateElement control | 13.4 KiB | 139 µs | 7,186 | 7.5 | 492.9 KiB |
| validateElement control with 1 fault | 13 B | 0.4 µs | 2,225,525 | 1.1 | 2.3 KiB |
| validateElement control with 100 faults | 1.3 KiB | 41.5 µs | 24,100 | 0.6 | 172.8 KiB |
| checkRemoteConstraints (one remote target) | 1.9 KiB | 121 µs | 8,273 | 0.9 | 348.4 KiB |

### YAML

| Case | Size | Median | Ops/s | Throughput | ±% | Allocated/op |
|---|---:|---:|---:|---:|---:|---:|
| parseYaml catalog | 13.2 KiB | 1.22 ms | 820 | 11.0 MB/s | 11.6 | 2.9 MiB |
| serializeYaml catalog | 12.8 KiB | 30.9 µs | 32,341 | 425.4 MB/s | 0.6 | 113.8 KiB |
| parseYaml system-security-plan | 16.0 KiB | 2.15 ms | 465 | 7.6 MB/s | 8.0 | 5.4 MiB |
| serializeYaml system-security-plan | 17.1 KiB | 54.3 µs | 18,417 | 321.7 MB/s | 0.9 | 204.9 KiB |

### Resolve profile

| Case | Size | Median | Ops/s | ±% | Allocated/op |
|---|---:|---:|---:|---:|---:|
| nist-rev5-low-baseline | 10.0 MiB | 91.57 ms | 11 | 0.8 | 144.9 MiB |
| nist-rev5-low-baseline (stand-in catalog, no control) | 15.5 KiB | 82.0 µs | 12,196 | 1.4 | 161.7 KiB |

The first row resolves the corpus profile against the full NIST SP 800-53 rev5 catalog of usnistgov/oscal-content, and
the Size column gives the size of that catalog. The profile selects 149 control ids. The second row uses the corpus
`catalog.json`, which includes no control, so it shows the fixed cost of a call. The script downloads the full catalog
on the first run, into `.cache/nist-oscal-content/`, and checks its sha256 on each run.

### Large input

| Case | Size | Median | Ops/s | ±% | Allocated/op | Retained/doc |
|---|---:|---:|---:|---:|---:|---:|
| parse, NIST rev5 catalog | 10.0 MiB | 135.80 ms | 7 | 6.7 | 261.9 MiB | 8.6 MiB |
| isValid, NIST rev5 catalog | 10.0 MiB | 132.92 ms | 8 | 7.4 | 261.4 MiB |  |
| serialize, NIST rev5 catalog | 10.0 MiB | 13.00 ms | 77 | 0.6 | 20.0 MiB |  |
| parse, 1,000 faults | 12.9 KiB | 854 µs | 1,171 | 0.8 | 5.7 MiB |  |
| isValid, 1,000 faults | 12.9 KiB | 101 µs | 9,930 | 0.8 | 308.7 KiB |  |
| parse, 10,000 faults | 127.1 KiB | 20.79 ms | 48 | 2.0 | 447.9 MiB |  |
| isValid, 10,000 faults | 127.1 KiB | 991 µs | 1,009 | 0.3 | 3.0 MiB |  |
| resolveProfile, 20,000 resources | 2.0 MiB | 203.92 ms | 5 | 14.8 | 243.5 MiB |  |
| resolveProfile, 20,000 empty groups, as-is | 273.6 KiB | 6.16 ms | 162 | 4.8 | 22.5 MiB |  |
| resolveProfile, 20,000 groups of one id, custom merge | 1.3 MiB | 45.37 ms | 22 | 2.4 | 133.2 MiB |  |

### First call and process memory

| Measure | Value |
|---|---:|
| First parse in the process (catalog, compiles its validators) | 170.4 ms |
| First parse of a second document type (profile) | 10.4 ms |
| Peak resident memory of the process, before the large inputs | 373.8 MiB |
| Peak resident memory of the process, after the large inputs | 710.5 MiB |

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
