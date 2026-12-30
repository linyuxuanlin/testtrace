# TestTrace

[Open the local browser workbench](https://testtrace.wiki-power.com/) · [中文](https://testtrace.wiki-power.com/zh) · [Formats](https://testtrace.wiki-power.com/formats) · [Guide](https://testtrace.wiki-power.com/guide)

Evidence-first failure triage for ATE engineers. Analyze selected STDF V4 records, structured CSV, and explicit serial log messages locally. Group failures by test, head/site and device attempt; compare runs; preserve original record locations; export a compact AI context with explicit omissions and full JSON for drill-down. This is not a yield dashboard, device release tool, or root-cause oracle.

**Workbench:** Filter reported failures separately from unknown/not-executed states; compare run-level outcome counts separately from anomaly events; switch original A/B records, view exact byte/line offsets, and inspect every selected record. For verified STDF PTR records, the R*4 measurement bytes are highlighted (both endians). The AI context preview reports omitted group ranges before copying. The interface and guide are available in English and [Chinese](https://testtrace.wiki-power.com/guide-zh).

## Local CLI and MCP

### Install TestTrace 0.2.0 locally

Use Node.js 22+ and npm. Get `testtrace-0.2.0.tgz` and `testtrace-0.2.0.tgz.sha256` from [GitHub Releases](https://github.com/linyuxuanlin/testtrace/releases) or pack them from source below. Use the npm tarball for installation. GitHub’s source archives contain the full project.

In a writable directory containing both files, check the SHA-256 digest against a trusted copy. Continue only if the check passes. On Linux you can also use `sha256sum -c testtrace-0.2.0.tgz.sha256`.

```sh
shasum -a 256 -c testtrace-0.2.0.tgz.sha256
```

Install into a new directory in a POSIX shell. This installs only TestTrace, with no runtime dependencies, registry access, global setup or UI build.

```sh
TT_HOME="$(pwd -P)/testtrace-local"
mkdir "$TT_HOME" && npm install --offline --ignore-scripts --no-audit --no-fund --prefix "$TT_HOME" ./testtrace-0.2.0.tgz
TT="$TT_HOME/node_modules/.bin/testtrace"
DEMO="$TT_HOME/node_modules/testtrace/public"
```

### Try the bundled synthetic data

The paths above are absolute. Run these commands from any working directory in the same shell. In a new shell, set `TT_HOME` to the absolute install directory and repeat the `TT` and `DEMO` assignments.

```sh
"$TT" analyze "$DEMO/demo-candidate.stdf" --format context
"$TT" evidence "$DEMO/demo-candidate.stdf" --source '{"kind":"byte","offset":239,"length":53}'
"$TT" compare "$DEMO/demo-baseline.stdf" "$DEMO/demo-candidate.stdf" --format md
"$TT" analyze "$DEMO/demo-serial.log" --format context
"$TT" evidence "$DEMO/demo-serial.log" --source '{"kind":"line","charOffset":44,"charLength":99}'
```

The two evidence commands use the first `source=` in each context. Expect a PRR in hex for the candidate and the first ERROR line for the serial log. The serial example deliberately includes an unclassified line, so coverage is incomplete.

Use `--format json` for full record/line index, tests, attempts, anomaly events, diagnostics and summary groups. Context mode lists first/last evidence and explicitly says how many groups were omitted. Source files are not rewritten. Use `--output NEW_FILE` to save a report without overwriting an existing file.

### Configure local MCP

Use stdio with Node.js 22+ on the client's PATH. Replace `/absolute/path/to/testtrace-local` in both examples with the actual value of `TT_HOME`. MCP clients may start in any directory and may not expand shell variables. You can also launch `"$TT_HOME/node_modules/.bin/testtrace-mcp"` directly.

```json
{"command":"node","args":["/absolute/path/to/testtrace-local/node_modules/testtrace/bin/mcp.mjs"]}
```

Call `analyze_test_log` with an authorized absolute `input` path. The default context includes `source=` beside representative observations and diagnostics. Copy the JSON object after that marker unchanged into `read_original_evidence`. For example, the first PRR in the candidate context takes these arguments.

```json
{"input":"/absolute/path/to/testtrace-local/node_modules/testtrace/public/demo-candidate.stdf","source":{"kind":"byte","offset":239,"length":53}}
```

- Keep the original file unchanged. In `compare_test_runs`, use the baseline path for A and the candidate path for B, even if the names match. References carry no path or file identity. The user decides which evidence may reach an AI client.
- STDF offsets count bytes from zero and lengths include the header. The result is hex. The CLI also accepts `--offset 0 --length 6` for a byte range. Text and CSV count UTF-16 code units from zero after UTF-8 decoding and removal of an initial BOM. CRLF counts as two units. A row includes embedded newlines and excludes its final separator.
- Each read requires one complete range of 1 to 65,539 units inside the input. A truncated record cites only its explicitly available bytes and labels the declared size. Missing spans and oversized rows say why they cannot be read directly. Inspect those locally. Never derive a range from an excerpt or a line number.

## Supported formats and semantics

- Uncompressed STDF V4 for CPU_TYPE=1 (big-endian IEEE) or 2 (little-endian IEEE). The initial FAR establishes byte order and version. A second FAR makes coverage incomplete. The parser keeps its declared span, skips to that boundary and never searches the payload for another header.
- FAR, PIR, PRR, PTR, DTR; MIR context prefix and FTR test-number/head/site/flag prefix. Other records including MPR, bin summaries, vector/pin arrays and vendor records retained in index, not interpreted. Missing required records, malformed lengths, unmatched attempts and truncation diagnosed. No unsafe resync. Partial parser, no claim of complete vendor compatibility.
- PIR and PRR bracket device attempts by head/site, and PRR identity propagates to tests. Retest flags retained; attempts are not deduplicated or converted to actual production yield. Unknown pass/fail is never converted to PASS. PTR uses first-record default metadata where available; base-unit results retained; display scale not multiplied into comparison values.
- CSV requires `test,status` columns or a `severity` column. It accepts the optional fields listed below, quoted commas and multiline quoted fields.
- 25 MB input cap and 150,000 record/line cap, browser Web Worker runs locally with cancellation. No upload endpoint.

### Serial grammar

```text
2026-12-29T12:00:01Z [ERROR] device=D1 test="VREF 1" status=FAIL result=1.2 low=0 high=1 unit=V
```

- Test lines require `test` and `status`. Optional keys are `device`, `head`, `site`, `timestamp`, `severity`, `message`, `result`, `low`, `high` and `unit`. Keys and status words are case insensitive. Each field may occur once, including any timestamp or severity supplied by the prefix.
- Separate assignments with whitespace. Use `key=value` with no spaces around `=`. Enclose values containing whitespace, `=`, `|`, `,`, `;` or `/` in double quotes. Quoted values occupy one line and cannot contain embedded double quotes. An empty measurement before another assignment or at line end is blank.
- Supported statuses are PASS, PASSED, FAIL, FAILED, ABORT, ABORTED, TIMEOUT, SKIP, SKIPPED, NOT_EXECUTED, UNKNOWN and INVALID. A severity prefix accepts FATAL, ERROR, WARN, WARNING, INFO or DEBUG, optionally bracketed and preceded by an ISO-like timestamp. Severity messages without test fields can contain free text.
- Extra words on either side of the status, unknown fields on a test line and repeated nonmeasurement fields leave the outcome unresolved. A malformed or repeated measurement assignment makes coverage incomplete and invalidates that field. An independent explicit outcome still counts. For example, `test=V status=FAIL result= "INVALID"` retains the failure and the original line.

### Coverage and comparison

- `complete` describes coverage of the supported parser scope. In CSV and text, a wrong field count, missing or unsupported test/status, ambiguous token or unclassified row makes the run incomplete. Check `diagnostics` and `index` for original locations. Counts reflect recognized records only. Blank lines, explicit comments and recognized severity messages without test fields do not invalidate coverage. Broken CSV quoting fails closed.
- A recognized outcome survives a bad measurement. Invalid or blank supplied fields and inverted limits carry diagnostics. Per-group `knownCount` counts PASS and FAIL. `reportedFailRatio` describes those known outcomes only. `numeric.usableCount` counts usable readings before checking units and limits.
- Text and CSV decimals must round-trip through binary64. Safe integers are accepted. Other values have a 15 significant digit limit after stripping redundant zeros, with the canonical finite endpoint ±Number.MAX_VALUE retained. Integers outside the safe range also require explicit positive scientific scaling. Arithmetic uses floating point. Unequal large decimal medians outside the safe integer range have no delta, and unequal middle readings outside that range have no midpoint.
- At both test and test/site scope, incomplete runs, conflicting program metadata, uncertain identity or unequal group sizes withhold all deltas. Otherwise `reportedFailDelta` counts observed fail flags only, including when other outcomes are unknown. A lower count alone cannot establish improvement.
- Ratio and median deltas require every status to be known. Measured groups also require usable finite values throughout, one matching nonempty unit and the same finite low and high limits with low ≤ high. Two status-only groups can compare flag ratios. Check `ratioComparable` and `numericComparable` separately. Unavailable deltas are JSON `null` and displayed as ∅. Matching counts and labels cannot establish equivalent populations or detect rows missing from the original file.
- The JavaScript API accepts integer `maxChars` from 256 through 2,000,000 for `comparisonContext` and from 1,000 through 2,000,000 for `contextPack`. The comparison row budget `maxRows` accepts 0 through 150,000. Invalid budgets throw. Compact comparisons reserve space for coverage warnings and omission counts.

See [format notes](https://testtrace.wiki-power.com/formats) for full scope. No cross-unit conversion, Cpk or statistical inference.

## Pack and verify from source

From the root of the 0.2.0 source tree, run the following with Node.js 22+ and npm. Packing needs no dependency install. For byte comparisons, use Node.js 22.22.1 and npm 10.9.4 with unchanged file contents and executable bits.

```sh
mkdir -p reports
npm pack --offline --ignore-scripts --pack-destination reports
(cd reports && shasum -a 256 testtrace-0.2.0.tgz > testtrace-0.2.0.tgz.sha256)
```

The tarball contains the two commands, their shared modules, the `testtrace` and `testtrace/stdf` exports, synthetic data, README, license and package metadata. The UI and tests stay in the source tree. You can also run `node bin/testtrace.mjs --help` or `node bin/mcp.mjs` directly from source.

### Reproducible synthetic verification

The source generator `tests/fixture.mjs` creates all four bundled files in `public/` from original synthetic values. They are `demo-baseline.stdf`, `demo-candidate.stdf`, `demo-serial.log` and the injected ground truth in `demo-expected.json`. Baseline 28 test records, 28 device attempts, two interleaved sites and six test IDs. Candidate includes **107 expected event observations** across 24 explicitly injected high-limit failing attempts and four other test-state scenarios. All 107 observed events match ground truth exactly in both endians, including flags, device ID and test key. Synthetic serial example includes 73 expected events across 24 explicit errors/failures and one separate warning; all 73 match. Neither fixture is production data. Multiple events can refer to one test or part; event count is not failing-device count.

Run `npm test` from source for the engine and offline package checks. Only UI development and `npm run build` require the dev dependencies installed by `npm ci`. Tests cover record boundaries, byte order, exact expected event sets, cross-site correlation, default limits, partial FTR and vendor record index, CSV quoting/malformed input, context budget, incompatible or missing comparisons, CLI/MCP. Commercial device or tester validation is not claimed.

## Research and source

Field layouts and byte/flag semantics were independently implemented from the published Teradyne STDF V4 specification ([public mirror](https://studylib.net/doc/29138335/stdf-v4-spec), pages FAR 16, PIR/PRR 40–42, PTR 45–49, FTR 55–57). No third-party implementation code incorporated. Existing [Semi-ATE/STDF](https://github.com/Semi-ATE/STDF), [PySTDF](https://github.com/cmars/pystdf), [STDF-Viewer](https://github.com/noonchen/STDF-Viewer), and [ATE-IQ](https://ateiq.io/features/stdf-analytics) are useful broader-format and analysis tools. TestTrace focuses narrowly on reversible failure triage and local context handoff; no claim of superior format coverage.

MIT license. Avoid sharing confidential tester logs, identifiers or device information externally. User controls export or copy to AI tools.
