# TestTrace

[Open the local browser workbench](https://testtrace.wiki-power.com/) · [中文](https://testtrace.wiki-power.com/zh) · [Formats](https://testtrace.wiki-power.com/formats) · [Guide](https://testtrace.wiki-power.com/guide)

Evidence-first failure triage for ATE engineers. Analyze selected STDF V4 records, structured CSV, and explicit serial log messages locally. Group failures by test, head/site and device attempt; compare runs; preserve original record locations; export a compact AI context with explicit omissions and full JSON for drill-down. This is not a yield dashboard, device release tool, or root-cause oracle.

**Workbench:** Filter reported failures separately from unknown/not-executed states; compare run-level outcome counts separately from anomaly events; switch original A/B records, view exact byte/line offsets, and inspect every selected record. For verified STDF PTR records, the R*4 measurement bytes are highlighted (both endians). The AI context preview reports omitted group ranges before copying. The interface and guide are available in English and [Chinese](https://testtrace.wiki-power.com/guide-zh).

## Local CLI and MCP

Requires Node.js 22+.

```sh
git clone https://github.com/linyuxuanlin/testtrace.git
cd testtrace && npm ci
node bin/testtrace.mjs analyze public/demo-candidate.stdf --format context
node bin/testtrace.mjs compare public/demo-baseline.stdf public/demo-candidate.stdf --format md --output comparison.md
node bin/testtrace.mjs evidence public/demo-candidate.stdf --offset 0 --length 6
```

Use --format json for full record/line index, tests, attempts, anomaly events, diagnostics and summary groups. Context mode lists first/last evidence and explicitly says how many groups were omitted. Source files are not rewritten. Outputs never overwrite existing files.

Local MCP configuration:

```json
{"command":"node","args":["/absolute/path/to/testtrace/bin/mcp.mjs"]}
```

Tools: analyze_test_log, compare_test_runs, read_original_evidence. Absolute authorized local paths only. The user must decide whether a separately configured AI client may receive the exported evidence.

## Supported formats and semantics

- Uncompressed STDF V4 for CPU_TYPE=1 (big-endian IEEE) or 2 (little-endian IEEE). FAR header length and version checked. CPU 0 and other representations refused.
- FAR, PIR, PRR, PTR, DTR; MIR context prefix and FTR test-number/head/site/flag prefix. Other records including MPR, bin summaries, vector/pin arrays and vendor records retained in index, not interpreted. Missing required records, malformed lengths, unmatched attempts and truncation diagnosed. No unsafe resync. Partial parser, no claim of complete vendor compatibility.
- PIR and PRR bracket device attempts by head/site, and PRR identity propagates to tests. Retest flags retained; attempts are not deduplicated or converted to actual production yield. Unknown pass/fail is never converted to PASS. PTR uses first-record default metadata where available; base-unit results retained; display scale not multiplied into comparison values.
- Explicit CSV headers test,status, optional device,result,low,high,unit,head,site,timestamp,severity,message. Quoted fields/multiline supported; malformed rows reported. Or severity-only rows with explicit severity. Text recognizes explicit key=value test/status and line-leading [ERROR]/[WARN]/[FATAL] markers (optional ISO timestamp); unstructured lines retained and not guessed.
- 25 MB input cap and 150,000 record/line cap, browser Web Worker runs locally with cancellation. No upload endpoint.

See [format notes](https://testtrace.wiki-power.com/formats) for full scope. Numeric differences only when confirmed test labels, same base units and consistent logged limits; no cross-unit conversion, Cpk or statistical inference. Compare flag ratios with denominators, missing/unknown groups, and metadata context.

## Reproducible synthetic verification

Original synthetic fixture in tests/fixture.mjs generates public/demo-baseline.stdf, demo-candidate.stdf, demo-serial.log and demo-expected.json. Baseline 28 test records, 28 device attempts, two interleaved sites and six test IDs. Candidate includes **107 expected event observations** across 24 explicitly injected high-limit failing attempts and four other test-state scenarios. All 107 observed events match ground truth exactly in both endians, including flags, device ID and test key. Synthetic serial example includes 73 expected events across 24 explicit errors/failures and one separate warning; all 73 match. Neither fixture is production data. Multiple events can refer to one test or part; event count is not failing-device count.

npm test and npm run build. Tests cover record boundaries, byte order, exact expected event sets, cross-site correlation, default limits, partial FTR and vendor record index, CSV quoting/malformed input, context budget, incompatible or missing comparisons, CLI/MCP. Commercial device or tester validation is not claimed.

## Research and source

Field layouts and byte/flag semantics were independently implemented from the published Teradyne STDF V4 specification ([public mirror](https://studylib.net/doc/29138335/stdf-v4-spec), pages FAR 16, PIR/PRR 40–42, PTR 45–49, FTR 55–57). No third-party implementation code incorporated. Existing [Semi-ATE/STDF](https://github.com/Semi-ATE/STDF), [PySTDF](https://github.com/cmars/pystdf), [STDF-Viewer](https://github.com/noonchen/STDF-Viewer), and [ATE-IQ](https://ateiq.io/features/stdf-analytics) are useful broader-format and analysis tools. TestTrace focuses narrowly on reversible failure triage and local context handoff; no claim of superior format coverage.

MIT license. Avoid sharing confidential tester logs, identifiers or device information externally. User controls export or copy to AI tools.
