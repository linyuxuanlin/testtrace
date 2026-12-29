# Why this workflow

Primary public project docs reviewed 2026-12-29:
- PySTDF (https://github.com/cmars/pystdf) documents stream parsing and record offsets; the broader ecosystem already solves low-level format extraction.
- Semi-ATE/STDF (https://github.com/Semi-ATE/STDF) targets robust STDF read/write across a broad record set and links to analysis tooling.
- STDF-Viewer (https://github.com/noonchen/STDF-Viewer) provides a mature GUI with merging, fail markers, plots and spreadsheet output.
- ATE-IQ (https://ateiq.io/features/stdf-analytics) describes site yield, bin pareto, failing tests, Cpk and limit drift with engineering traceability.

We do not claim those projects lack a given feature, and we do not replace them. The targeted job is much narrower: when the engineer gets a failing log, see which repeated reported conditions dominate, preserve original evidence index, compare the same test scope between two runs, and produce a bounded AI prompt that explicitly lists omissions and uncertainty. A malformed data source must not generate false failures or missing passes.

Source format: published Teradyne STDF V4 specification public mirror https://studylib.net/doc/29138335/stdf-v4-spec ; FAR p16; PIR/PRR p40–42; PTR p45–49; FTR p55–57. Public STDF V4 2007 spec also available at https://www.roos.com/roos/documentation.nsf/3d6a93a7e05462cf85256a9c007dcaf3/92102f712ce51df48825783800832332/%24FILE/STDF%20Spec%20V4%202007.pdf . Implementation is a bounded original V4 subset, not the 2007 scan extensions.
