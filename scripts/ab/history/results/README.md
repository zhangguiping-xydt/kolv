# Change impact on seven public repairs

On 2026-12-13, both clients fixed the same six of seven issues with and without Kolv. Supplying related declarations helped cover more reference files. The effect on time and tokens varied by client.

| Both rounds | Codex native | Codex + Kolv | Claude Code native | Claude Code + Kolv |
|---|---:|---:|---:|---:|
| Strict passes | 12/14 | 12/14 | 12/14 | 12/14 |
| Ordinary input | 91,614 | 95,592 | 152,581 | 177,565 |
| Cache reads | 750,592 | 617,344 | 464,640 | 447,744 |
| Output | 5,356 | 4,963 | 9,749 | 10,841 |
| Total tokens | 847,562 | 717,899 | 626,970 | 636,150 |
| Excluding cache reads | 96,970 | 100,555 | 162,330 | 188,406 |
| Elapsed seconds with prepared vault | 444.68 | 399.95 | 540.19 | 575.95 |
| Seconds including setup per query | 444.68 | 440.59 | 540.19 | 616.59 |
| Client estimate in USD | unavailable | unavailable | 1.238950 | 1.382722 |

Codex CLI 0.177.3 requested `gpt-6.3-astra`. Claude Code 2.1.226 used a relay reporting `gpt-6.2-sol`. These results cannot establish performance for Anthropic models. Codex read fewer cached tokens while its tokens excluding cache reads increased by 3.7%. The relay's estimated cost increased by 11.6%. Cache writes were zero or unreported. We did not have provider invoices.

## What was measured

Each of the [seven issues](../issues.json) ran twice on each client, reversing the order of the two arms in the second round. The 56 runs cover seven distinct tasks. The baseline saw only the task and pre-change source. The harness supplied the Kolv arm with a frozen navigation hint, including up to three additional declarations. Retrieval received the raw task. Each vault had three manually curated and approved lessons from passing pre-change tests. All seven queries withheld the historical solution because the task did not confirm its conditions. History lookup was off.

The clients could edit library Python sources. The external grader ran the complete upstream-modified test files. All runs returned usage within the 240-second client limit. Elapsed time includes copying, retrieval, client execution, diffing, validation and cleanup. The cold estimate adds measured setup for each Kolv query. Dependency installation, manual curation and the warning diagnostic are excluded. Caches and service load were uncontrolled. These public issues were used in earlier experiments. The trial did not measure autonomous MCP use or private task performance.

## What the hint covered

Count each file once per issue. Across the seven hints, the entry alone covered 7/13 modified files and 6/23 changed functions. Adding related locations covered 12/13 files and 11/23 functions. Of the 15 files and 22 functions suggested, 3 files and 11 functions were outside the reference edits. Functions are existing uniquely named implementations whose AST changed. The entry-only comparison uses subsets of the same hints. There was no third client arm.

All four groups touched every reference file on 10/14 attempts. A different repair can pass without editing the same files. H06 ([Click #2819](https://github.com/pallets/click/issues/2819)) failed strict grading in all eight runs, despite both edited methods appearing in the hint. In a separate [diagnostic](../diagnostic.py), only two warning-text matches absent from the task were removed. The warning type and other assertions remained. The original code still failed 10 tests, the upstream fix passed all 776 and all eight candidate patches passed all 776. The primary scores retain the eight failures.

## Recount offline

Download [the trial rows](impact-2026-12-13.csv) and [the coverage rows](coverage-2026-12-13.csv) or run `python3 scripts/ab/history/results/verify.py` in the checkout. The script checks the pairing, test counts, usage and timing with the Python standard library. H01 through H07 follow manifest order. Empty amounts mean unavailable. The last seven trial columns are tool-request counts. See the [protocol and counter definitions](../README.md#raw-task-discovery).

The [source snapshot](https://github.com/zhangguiping-xydt/kolv/tree/0f69a1e04fd8ee45ac83bf46d1cc84175847b6f4) reproduces the seven frozen hint hashes after subsequent ranking adjustments. The published data contains counts, timings and hashes from public tasks only. It supports recounting, without access to raw client sessions or candidate patches.
