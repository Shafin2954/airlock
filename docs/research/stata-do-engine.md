# A free engine for Stata `.do` files: research, part 2

*December 2026. Picks up from "an open-source engine that runs Stata `.do` files" in the first round of research.*

## Bottom line

The gap is real, but **someone has started filling it in the last few months**: an open reimplementation of Stata 14 called **OpenDTA**, plus **dofile**, a wrapper around it with 656 commits. Both are alpha and almost nobody knows about them yet (0 stars on dofile). So building yet another interpreter from scratch would mean competing with a project that has a head start of hundreds of commits.

Better options, best first:
1. **Build the thing they don't have: a "does my replication package run?" checker** on top of their engine. Details below. It's a small, launchable project with an obvious audience (journal data editors, grad students, referees).
2. **Contribute to OpenDTA/dofile** (commands, estimators, accuracy tests). It's good for a CV and gets you known in the econ-tools niche, but it's their project, not yours.
3. **Switch to the runner-up idea from round one** (a free GraphPad Prism alternative), where the free options are still very new and unproven.

## Demand: is this worth doing at all?

- **Stata dominates economics replication code.** Kranz's analysis of journal replication packages found `.do` scripts in **71.6%** of them (Matlab next at 24.5%), and that share is stable over time.
- **The regression core is narrow.** A study of 4,420 reproduction packages from leading economics journals found `regress`, `areg`, `xtreg` and `reghdfe` in **240,615 code lines**. The standard errors are **61% cluster-robust**, 17.1% heteroskedasticity-robust and 21.6% homoskedastic. So a small set of estimators plus correct clustered standard errors covers most applied work.
- **One user-written package matters most:** `estout`/`esttab` (regression tables), the most-loaded package in a large replication corpus (3,835 deposits).
- **Licenses are the pain:** students lose Stata when they graduate, replicators in poorer countries can't afford it, and data editors need a licensed seat to rerun every package.

## Who's already building it

| Project | What it is | State |
|---|---|---|
| **OpenDTA** (yaskepalhares/opendta) | A Python reimplementation of the Stata 14 language. Its goal is that a Stata 14 do-file runs unchanged, and it checks itself against Stata 14 reference logs. | Reached "1.0" with about **300 Stata 14 commands/options still missing**. The README (Portuguese) calls it a personal study project. Upstream version 0.14.1 was vendored by dofile. |
| **dofile** (jeffzyliu/dofile) | Wraps OpenDTA: a CLI (`dofile run analysis.do --json`), an MCP server so AI agents can run Stata code, and a browser version via Pyodide. MIT. | Alpha 0.1.x, 656 commits, 0 stars. Accuracy is checked against statsmodels/linearmodels to 1e-6 and against Stata 14 logs in CI. |
| **pdexplorer** | Stata-like commands on pandas/statsmodels; can run a `.do` file. BSD-2. | Small (11 stars); its README warns output "may differ slightly" from Stata. |
| **pyfixest** | A fast fixed-effects regression library (a port of R's fixest). A building block, not a Stata interpreter. | Mature. Matching Stata's numbers needs the right small-sample settings (`ssc`). |
| stata-mcp, stata-kernel, pytask-stata | Bridges to Stata | **Need a real Stata license**, so not alternatives. |

**Takeaway:** the hard part, an interpreter for the Stata language, already exists in open source. What's missing is everything that turns it into something people trust and use: coverage data, accuracy proof against real research code, distribution and awareness.

## The opening: a replication-package checker

**Pitch:** "Drop in a replication package; find out if it runs without Stata, and which commands are missing." It's like a compatibility checker for economics code.

How it would work:
1. **Static scan.** Read every `.do` file, list each command, user-written package (`ssc install …`) and estimator used. Report a **coverage score** against what OpenDTA/dofile supports. This works even without running anything.
2. **Run it.** Execute the package with dofile, capture outputs (tables, `.dta` files, logs) and flag where it stops.
3. **Compare.** Where the package ships its original Stata logs or tables (many do), diff the coefficients and standard errors automatically.
4. **A public leaderboard / "compatibility index".** Run it over open replication archives (openICPSR, the AEA Data Editor's materials, Harvard Dataverse) and publish which commands block the most packages. That becomes the roadmap for OpenDTA and a strong story for launching.

**Why it suits you:**
- It's Python and statistics, which matches your Applied Statistics and Data Science background.
- It complements the existing engine instead of competing with it, so its authors are likely to share it.
- The audience is easy to reach: the AEA Data Editor team, replication-focused researchers, r/econometrics, r/stata, and Econ Twitter/Bluesky.
- The first version is small: the static scanner plus the coverage report is a week or two of work.

**Risks:**
- The engine is alpha and may change a lot. Pin a version.
- Replication data is often restricted, so many packages can only be scanned, not run.
- The project rests on someone else's engine. If OpenDTA stalls, the checker still has value (the static scan and the compatibility data).

## If you still want to build your own engine

Then make it different, not a third interpreter:
- **Speed:** built on Polars/DuckDB for datasets that are slow in Stata.
- **Exact clustered standard errors and `reghdfe`/`esttab` output first.** Those cover most published applied-econ regressions.
- **Legal:** reimplementing the command language and the documented `.dta` format is generally fine. Don't copy Stata's manuals or its `.ado` source code. dofile carries a "not affiliated with StataCorp" notice; do the same.

## Sources

- [jeffzyliu/dofile](https://github.com/jeffzyliu/dofile) · [dofile on PyPI](https://pypi.org/project/dofile/) · [dofile PR #137 (vendors OpenDTA 0.14.1)](https://github.com/jeffzyliu/dofile/pull/137)
- [yaskepalhares/opendta](https://github.com/yaskepalhares/opendta) · [OpenDTA v1.0 PR #30](https://github.com/yaskepalhares/opendta/pull/30)
- [pandichef/pdexplorer](https://github.com/pandichef/pdexplorer)
- [pyfixest: Stata → pyfixest](https://py-econometrics.github.io/pyfixest/stata-2-pyfixest.html) · [fixest standard errors vignette](https://cran.r-project.org/web/packages/fixest/vignettes/standard_errors.html) · [FastHDFE manual (USITC)](https://www.usitc.gov/data/gravity/fasthdfe/FastHDFE%20manual.pdf)
- [From Replications to Revelations (4,420 packages, regression commands and SE types)](https://arxiv.org/html/2411.14763v1)
- [World Bank blog: Stata vs R in replication packages (Kranz)](https://blogs.worldbank.org/en/impactevaluations/weekly-links-january-12-2024-aea-keynotes-therapy-and-development-stata-vs-r)
- [Per-package counts of software loaded by replication code (Zenodo)](https://zenodo.org/records/22822940)
- [AEA Data Editor guidance on replication packages](https://github.com/AEADataEditor/aeadataeditor.github.io/blob/main/_guidance/preparing-replication-package-step3.md)
