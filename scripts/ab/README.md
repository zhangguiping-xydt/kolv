# Paired Python repair benchmark

This suite separates three questions. Does a hint name the correct declaration? How long is the hint? Do coding clients solve the same task with less time or fewer tokens when given the hint?

See the [optional local model comparison](semantic/README.md) and [historical GitHub issue replays](history/README.md) for separate transfer and repair experiments.

## Reproduce the retrieval check

Use a disposable Linux environment with Git, Node 24, pnpm 9 and a current Python 3.11 patch release with tar extraction filters. Run from the repository root.

```bash
pnpm install --frozen-lockfile
pnpm build
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install -r scripts/ab/requirements.txt
pnpm bench:repair
```

The command prints a new temporary directory. It downloads ten SHA-256 pinned public PyPI source releases and the o200k_base tokenizer data on first use. No model access or keys are needed. Review `cases.txt` before running it. Its probe expressions execute Python.

Each of the 100 Chinese requests has a different target function. Each project contributes ten tasks. The harness removes test directories, checks the original behavior, changes one fragment within the target declaration and verifies the difference on at least one input. The 411 expected observations stay outside the project seen by the clients. These are synthetic regressions on public library snapshots. They do not cover arbitrary feature work, historical issues or complete upstream test suites.

Kolv receives just the task and the broken source tree. A hit requires the exact relative path, declaration line and qualified function name among the first three suggestions. Abstentions count as misses. A named task contains the literal function name, matched case-insensitively as an ASCII identifier. The token check covers the added hint only. Use `--prior /path/to/old/packages/core/dist/index.js` to compare the previous full pack with a budget of 3,000 against the current brief pack. Build the old checkout independently first.

The PR and push workflow checks the fixed manifest, minimum hits (including unnamed tasks), the maximum number of tasks with suggestions but no hit, the three-candidate limit and the 500-token ceiling. Change `baseline.json` only after reviewing individual failures and documenting any changes in scope.

## Check transfer to six other packages

Run `pnpm bench:repair --locations` for 30 additional Chinese source lookup questions on intact Python and JavaScript releases. The suite downloads pinned source archives from PyPI and npm. It never executes the downloaded code. Pass `--prior /path/to/previous/packages/core/dist/index.js` to compare brief mode on both revisions. The separate repair suite retains its original full-pack comparison for `--prior`.

The 30 prompts contain no literal target name. The scorer checks target declarations against the original files, looks for an exact path, line and qualified name in the accepted index, then scores the first three locations in each answer. It retains misses when the target was never indexed. The source references for wrapper exports point to the assigned public binding and Python overload targets point to the implementation. The suite has no mutation, model call or repair pass rate.

## Compare actual clients

This opt-in command runs **200 live CLI sessions** and consumes quota. Use a disposable runner with credentials limited to the benchmark. Keep other secrets and private files off the machine. Both clients receive public source and task text. The harness runs model-edited code locally. A temporary working directory by itself provides no security isolation.

```bash
# First authenticate both clients and choose a model your provider supports.
export KOLV_CODEX_MODEL="your-model-id"
pnpm bench:repair --call-clis --workers 8
```

Codex uses the workspace-write sandbox and low reasoning effort. The local default model identifier is `gpt-6.3-astra`. Claude Code uses the configured provider, low effort and Read, Grep, Glob and Edit. Confirm the backend reported in the results before interpreting a client label as a model. Both arms have 150 seconds per attempt. Claude Code has a 16-turn limit.

Seed 1212 assigns five tasks per project to each client and balances which arm runs first. Each pair runs sequentially on fresh copies. Both arms get the same instructions and tools. The Kolv arm also receives the unedited brief text. Neither arm gets the reference values or test feedback. This measures hint injection. It does not exercise automatic MCP invocation or assistant-driven test retries.

The release workflow `repair-comparison.yml` is opt-in. For trusted releases configure repository variables `KOLV_LIVE_BENCH=true` and `KOLV_CODEX_MODEL`, plus Actions secrets `OPENAI_API_KEY` and `ANTHROPIC_API_KEY`. Publishing a GitHub release or manually dispatching the workflow then runs the comparison and retains the evidence artifact for 30 days. PR jobs have no live client step. Use the same models and settings across versions. Never publish the whole temporary directory. Raw client logs outside `evidence/` may contain private configuration.

## Verify an existing run without model access

For a completed local run, set `KOLV_BENCH` to the printed directory and run the final command below. For a downloaded artifact, prepare fresh fixtures before copying the evidence. Only replay trusted patches in an isolated environment.

```bash
export KOLV_BENCH="$(mktemp -d)"
python3 scripts/ab/suite.py
cmp "$KOLV_BENCH/evidence/controls.json" /path/to/evidence/controls.json
cp -R /path/to/evidence/. "$KOLV_BENCH/evidence/"
python3 scripts/ab/score.py --check --replay
```

The scorer verifies task order, prompt and patch hashes, expected outputs and usage accounting. Incomplete CLI sessions fail the live check. A completed but incorrect repair remains in the results. Each patch is applied with Git to a fresh broken tree and retested. `summary.json` reports client-specific paired means, relative changes, medians and 95% intervals from 10,000 paired resamples by repository. Ten clusters give limited precision. Service latency and cache state can vary.

Warm time adds local pack generation to CLI wall time. Cold time also adds initialization and compilation. Both exclude installation and external scoring. Total tokens include cached reads and output. Codex counts cached reads inside input. Claude Code reports cache creation and reads separately. The second token measure subtracts cached reads. Neither measure is an invoice.

## First brief-mode run on 2026-12-12

Compared with full packs at `a1608c9`, exact top-three hits increased from 48 to 54 of 100 and mean hint length fell from 2,093 to 70 tokens. The new version offered candidates on 74 tasks, missed 20 of those, and abstained on 26. Just 9 of 55 tasks without a literal function name matched. The live comparison below used the new brief hints only.

| Client and configured model | Passed, native → with hint | Mean warm seconds | Mean total tokens | Change excluding cache reads |
|---|---:|---:|---:|---:|
| Codex 0.172.0 · gpt-6.3-astra | 50 → 50 of 50 | 22.04 → 20.97 | 42,343 → 40,798 | +3.1% |
| Claude Code 2.1.226 · relay reporting gpt-6.2-sol | 49 → 49 of 50 | 22.99 → 19.35 | 18,783 → 13,849 | −16.8% |

Both time intervals spanned zero. Total token change intervals were −7.5% to +0.2% for Codex and −31.4% to −21.2% for the configured relay. The latter result cannot be attributed to Anthropic models. The suite found no increase in repair pass rate.

## Behavior retrieval revision, 2026-12-12

The original 100 repair tasks informed the bilingual vocabulary and scoring work. Treat these results as **development-set** measurements. Top-three hits rose from 54 to 89, including 44 of 55 unnamed tasks (previously 9). There were 8 misleading answers and 3 abstentions. The mean hint grew from 70 to 94 tokens. The longest new hint was 187 tokens.

The separate 30 behavior questions were written before the ranking changes, with the first evaluation after ranking was frozen. The previous brief mode found 1 of 30 targets. The first new run found 5 of 30, with 22 targets in the index. After addressing the observed scan limits and Python overloads, 30 targets were indexed and 6 ranked in the top three. This last measurement is a retest. The new tasks now form a regression suite. The 89% development result does not predict performance on new domains.

A new paired CLI run used the same task allocation and client settings as above. With timeouts retained, the unassisted and assisted patches passed 99 and 98 tasks. One 150-second timeout per arm in Claude Code left two pairs without complete usage. Both pairs were rerun in full. The table below uses the complete pairs after those reruns. The R04 failure persisted in both arms.

| Client | Passed, native → with hint | Warm seconds | Total tokens | Change excluding cache reads |
|---|---:|---:|---:|---:|
| Codex | 50 → 50 of 50 | 22.51 → 22.16 | 42,105 → 37,717 | −1.5% |
| Claude Code with gpt-6.2-sol relay | 49 → 49 of 50 | 23.29 → 20.94 | 18,696 → 11,339 | −31.7% |

Both speed intervals include zero. For total tokens the cluster bootstrap intervals were −13.7% to −7.0% for Codex and −44.1% to −34.7% for the relay. The Codex interval excluding cache reads includes zero. Treat these as measurements on this task mix and client configuration only.
