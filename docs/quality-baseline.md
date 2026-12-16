# Kolv quality baseline, 2026-12-16

## Offline source location

The comparison starts at `1459296`. Both versions received the same 100 Chinese tasks on ten open-source Python releases. Each task has its own mutated tree and fresh vault. A hit requires the expected source path, definition line and qualified symbol in the same declaration row. A reference inside another row does not count. Only the task and project reach the local compiler and brief retrieval. The tasks informed tuning, so these are regression results. They do not measure generalization, completed repairs or assistant billing.

| Metric | Before | After |
|---|---:|---:|
| First declaration correct | 78/100 | 85/100 |
| Correct in first three | 89/100 | 99/100 |
| First three when the prompt names the function | 45/45 | 45/45 |
| First three without the function name | 44/55 | 54/55 |
| Tasks receiving a declaration | 97/100 | 100/100 |
| Mean tokens in brief text, o200k_base | 100.35 | 67.68 |
| Median fresh vault and compile, ms | 241.39 | 238.22 |
| Median first pack, ms | 12.59 | 12.70 |

The first lookup was effectively flat. H02 still received a wrong suggestion. A short hint requires checking live code. The brief text measurement excludes the assistant's prompt, subsequent tools and generated answer.

### Every original first-choice miss

Ranks are one-based. A dash means the expected declaration was outside the first three. The explanations summarize the observed competing names and vocabulary. No case ID or expected location enters the ranker.

| ID | Target | Before → after | What affected ranking |
|---|---|---|---|
| A04 | Arrow.fromdate | – → 1 | Joined constructor and input type |
| A06 | Arrow.weekday | 3 → 3 | Next weekday competes with weekday numbering |
| A08 | Arrow.for_json | 2 → 2 | ISO parsing outranks serialization |
| B08 | chunked | – → 1 | Rare chunk term supported by local documentation |
| H02 | apnumber | – → – | The Chinese press style name does not resolve to AP. intword wins |
| H10 | naturaldelta | 3 → 3 | Calendar days outrank elapsed duration |
| I06 | pluralize | – → 1 | Noun and inflection terms provide support |
| I10 | underscore | 3 → 2 | Dash replacement competes with snake case |
| J02 | do_default | 3 → 3 | Template listing competes with a default filter |
| L04 | Color.from_rgb | – → 1 | Constructor direction and the color representation |
| L06 | Text.rstrip | – → 1 | Directional whitespace removal |
| L08 | Text.align | 2 → 2 | Centering helper competes with text alignment |
| L10 | chop_cells | – → 3 | Terminal columns indicate cells, but width calculation ranks first |
| M02 | nth_or_last | – → 1 | Index bounds and fallback semantics |
| M06 | always_iterable | 2 → 2 | Iterator indexing competes with scalar conversion |
| M08 | powerset | – → 2 | A set-valued variant also matches tuple and set terms |
| M10 | first_true | 2 → 2 | Simple first element competes with predicate selection |
| R04 | get_encoding_from_headers | – → 3 | MIME context helps, but Response.json still leads |
| R06 | to_key_val_list | 3 → 3 | Inverse conversion ranks first |
| T06 | topk | – → 1 | Joined ranking shorthand and score terms |
| W04 | parse_range_header | 2 → 2 | Content-Range competes with Range |
| W08 | MultiDict.getlist | 2 → 2 | Ordered implementation has the same method name |

## Maintenance after one opt-in

The [revalidation experiment](lesson-revalidation.md) uses one synthetic order rule. Each edit started from the same files in its own watcher session. The CLI compiled the project and verified the exact call at startup. After an edit, the harness waited for the watcher, queried the call and ran the test independently. There were no per-edit learn, compile, recheck, review or rating commands. This comparison concerns a narrower claim than the human explanation in the passive run.

| Edits | Passive reviewed explanation | Watched call |
|---|---|---|
| E1, E7, E8, E9 changed output | 4 withheld | 4 withheld |
| E2, E10, E11, E12 equivalent rewrite, file rename, move, symbol rename | 4 withheld | 4 restored |
| E6 changed test file | Withheld | Withheld |
| E3, E4, E5, E13 comments, formatting, documentation, sibling | 4 retained | 4 retained |

## Installation and first useful hint

Five alternating pairs used fresh consumer directories, npm with cached dependencies and scripts disabled, and the three local package tarballs. The project was the L02 Rich fixture in a new Git root. The clock included installation, local-heuristic attach and lexical brief lookup. Every run had to return the expected symbol and line. These are stage medians, so they need not sum to the median total. Public registry downloads, assistant startup and model inference are excluded.

| Median ms | Before | After |
|---|---:|---:|
| Install | 3676 | 3740 |
| First attach | 2144 | 1494 |
| First lookup | 582 | 565 |
| Install through correct hint | 6425 | 5810 |
| Second attach | 1558 | 612 |
| Third attach | 1468 | 599 |

## Continuous checks

After `pnpm build`, run `python3 scripts/quality.py` with a full checkout and Python 3.12 or newer. The runner reads case data from commit `94f8088`, verifies the ten release archives and checks the aggregate digest of all 100 mutated files. Downloaded code and archived probe expressions are never executed. Set `KOLV_RELEASE_CACHE` to a directory of verified archives for offline use.

CI requires at least 85 first hits, 99 top-three hits, zero regenerated proposals on unchanged compiles and a mean of at most 55 tokens **by Kolv's local estimator** (observed 49.25). The local estimator differs from o200k_base above. The workflow reports median times and enforces a five-minute job-step timeout to catch stalls. The separate `node scripts/first-hint.mjs` smoke check installs all three tarballs in a temporary directory and checks an original one-file fixture. Workspace tests cover changed outcomes, four equivalent refactors, changed tests, human decisions and automatic verification without manual ratings.
