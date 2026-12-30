# Offline evaluation

Run from the repository root after a locked install and `pnpm build`. The source lookup check and the repair trial measure different things. Neither modifies a user's vault. Run benchmarks in a disposable environment without private data or credentials.

## Source lookup

`lookup.mjs` creates a fresh temporary vault per repository. It uses local compilation and a brief lexical pack with no external model. Each positive row contains a project, file, one-based line, symbol, Chinese question and English question. A hit requires all three location fields in a single result. The last JSON line reports first-place and top-three counts, indexed targets, wrong nonempty responses and abstentions. Each unrelated question is evaluated once per project.

Use trusted, unpacked source trees without the outer archive directory. The runner reads source without installing or executing the packages.

- `node scripts/eval/lookup.mjs /path/to/releases` uses six subdirectories named by the keys in [releases.json](releases.json). Verify the SHA-256 of each archive before extraction.
- `node scripts/eval/lookup.mjs /path/to/sample stdlib` uses copies of the Python 3.11.15 standard library modules textwrap, shutil, calendar, statistics, glob, fnmatch, ipaddress and base64.
- `node scripts/eval/lookup.mjs /path/to/d3 d3` uses d3-array 3.2.4 from npm, tarball SHA-256 `6dbf3f2be39e48f86775be6e166a5d3e5a585ca7144453cd6ad1912f5ae4417f`.
- `node scripts/eval/lookup.mjs /path/to/sample2 transfer` uses random, posixpath, linecache, heapq, string and colorsys from Python 3.11.15 along with urllib/parse.py and json/{__init__,decoder,encoder}.py.
- `node scripts/eval/lookup.mjs /path/to/archive archive` uses [the archived transfer tasks](https://github.com/zhangguiping-xydt/kolv/tree/94f80886c70fc72739875b693d2161eb4fe1dbf9/scripts/ab/semantic). Place the pinned controls.json and all ten source folders from its repos.json under the archive directory. These questions are Chinese only.

Run the same driver, text files and source snapshots against the two builds. The driver checks source lines and the archived task digest. Treat these as regression suites once results have been inspected. For future tuning keep separate projects and question authors out of the feedback loop.

## Paired repair trial

Use a full Git checkout containing `13c417201ad8897a242fbbbaaa9123aca7aa9ca6`. The harness reads two SHA-256-checked TypeScript blobs from that commit and transpiles their functions. Six isolated regressions reproduce aspects of Kolv fixes in 74e699c, c2f83ad, 5f00aa5 and b1eaf97. These tasks use real code with controlled edits. Each task has prior checks and separate hidden assertions. The grader first verifies that the broken function passes the prior checks and fails a hidden check, while the reference passes both.

For every task, Kolv learns from a real passing Node test in each of three disposable vaults. Review approval is simulated. The applicable lesson preserves earlier behavior. The stale case introduces an older policy with a passing counterexample, then changes the implementation so the old expectation fails. The unrelated lesson belongs to a different function. The harness checks that each lesson was usable before the task and that only applicable advice reaches the model. CI runs this step without a model.

~~~sh
node scripts/eval/repairs.mjs --check
~~~

CI runs the same fixture checks through `test_paired.py` on Node 24 and Python 3.12. It also checks the QuickJS grader, pairing and recorded outcomes without downloading a model.

The optional model runner uses Python 3.12 on Apple silicon. Install the evaluation dependencies in a separate virtual environment. Download [the pinned local model](https://huggingface.co/mlx-community/Qwen2.5-Coder-1.5B-Instruct-4bit/tree/b3252a2f97102b1fb1571fec2c9b27219a8536be) separately, including its tokenizer and configuration. The runner checks the weights and performs inference offline.

~~~sh
python3.12 -m venv .venv
.venv/bin/python -m pip install quickjs==1.19.4
.venv/bin/python scripts/eval/test_paired.py
.venv/bin/python -m pip install mlx==0.33.0 mlx-lm==0.32.2 transformers==5.27.1 tokenizers==0.23.3
.venv/bin/python scripts/eval/paired.py --model /path/to/model --output /tmp/kolv-pairs.json
~~~

Each arm sees the same function and task. The pilot (`--pilot`) supplies numbered lines, an action format with an example and no edit location. The default localized protocol highlights the single changed line and asks for its replacement without showing an example or the reference edit. Only the Kolv arm receives the recalled solution, when present. Each independent session uses greedy decoding, two actions at most and 96 output tokens per action. The agent can read a helper or replace one line, receiving feedback on prior checks only. The grader runs each candidate in a fresh QuickJS context with no host callbacks and time and memory limits. It uses minimal path and length shims for the short test inputs. Invalid actions and failed repairs stay in the denominator.

Within each state, the first arm alternates by task. The agent has no history across trials. Input and output are measured by the model runtime including retries. Warm elapsed time includes generation, grading and the Kolv lookup where applicable. Setup, model loading, warmup and human curation are excluded. Lookup and setup are recorded separately. Token counts measure local inference, not billed usage.

The six tasks recur across states. They do not constitute 18 independent issues. This is a small, constrained repair experiment with curated regression lessons. It cannot measure autonomous discovery, large multi-file patches, general agent adoption or savings on hosted models.

## Results for the P1 changes

Baseline is 13c4172. The same offline driver and sources were used on both sides. All 234 references were present in both indexes. Columns count exact hits.

| Questions | Count | First before | First after | Top three before | Top three after |
|---|---:|---:|---:|---:|---:|
| Original six packages, Chinese | 30 | 22 | 27 | 27 | 30 |
| Original six packages, English | 30 | 18 | 25 | 25 | 30 |
| Review cases, Chinese | 18 | 4 | 18 | 6 | 18 |
| Review cases, English | 18 | 8 | 18 | 11 | 18 |
| Python sample, both languages | 24 | 9 | 19 | 16 | 22 |
| D3, both languages | 32 | 15 | 19 | 15 | 20 |
| Second Python sample, both languages | 32 | 12 | 18 | 15 | 22 |
| Ten archived projects, Chinese | 50 | 4 | 9 | 5 | 20 |
| **Total** | **234** | **92** | **153** | **120** | **180** |

The number of nonempty misses fell from 67 to 30. Abstentions fell from 47 to 24. None of the previous first-place hits lost first place, and none of the prior top-three hits dropped out. The ten unrelated prompts repeated across 19 snapshots returned pages in 5/190 checks before and 2/190 after. A separate 20-query MCP check on Kolv itself remained at 18 first-place hits.

These are development and regression scores. We fixed ranking problems found during evaluation and extended the bilingual vocabulary. Before adjustments for the additional repositories, D3 returned 17/32 first-place hits, the second Python sample returned 15/32 and the archived Chinese queries returned 4/50 with 10/50 in the top three. The archived suite still has 20 nonempty misses and 10 abstentions after tuning. The 36/36 review result does not predict accuracy on new projects.

## Measured repair outcomes

The [per-pair records](paired-results.jsonl) include an identifier, arm order, prompt and completion token counts, timing and candidate digest. Each protocol ran all six tasks in all three states, with and without Kolv. Both used Qwen2.5-Coder-1.5B-Instruct, 4-bit weights on an Apple M4.

The numbered-line pilot solved **0/6 on both arms** in each state. Diagnostic replay showed that the model often copied the example action. We retained the pilot and ran a second, localized protocol on both arms. Marking the edit location and removing the example changed two variables, so the difference between protocols cannot be attributed to either variable alone.

| Localized protocol | Lessons returned | Passed without / with | Total input without / with | Median ms without / with |
|---|---:|---:|---:|---:|
| Applicable | 6/6 | 2/6 · 2/6 | 4,708 · 4,943 | 1,014 · 1,026.5 |
| Stale | 0/6 | 2/6 · 2/6 | 4,708 · 4,708 | 987 · 983 |
| Unrelated | 0/6 | 2/6 · 2/6 | 4,708 · 4,708 | 989.5 · 992.5 |

In each state both arms repaired title extraction and BOM handling. Output totaled 80 tokens per arm per state. All paired candidate digests matched in the localized run. We observed zero gains and zero losses. Applicable advice added 235 input tokens across six tasks. No stale or unrelated lesson reached the agent. These results support the recall checks on these fixtures. They provide no evidence of an improvement in repair success, elapsed time or token consumption.

The runner divides the totals for all attempts, including failed edits, by the number of successes in each arm. In the applicable state each success cost 2,354 input tokens, 40 output tokens and 3,089.5 ms without Kolv, compared with 2,471.5 input tokens, 40 output tokens and 3,192.5 ms with Kolv. Cost per success is undefined for the pilot because neither arm solved a task.
