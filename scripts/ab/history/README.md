# Seven historical repairs

The manifest pins seven upstream pull requests linked to actual GitHub issues. Each Chinese task summarizes the issue and clarifies accepted behavior using the upstream regression tests. This includes Click's reserved storage name. The instructions omit fix locations and solution patches. Four upstream changes touched multiple library files.

Run from the built repository root in a disposable Linux environment. Use Python 3.11, Git, GitHub CLI with read access to public repositories, and the optional MiniLM installation described in [the retrieval guide](../semantic/README.md). The benchmark runs third-party tests and model-edited code. Isolate the test runner from credentials, private files and production services.

```bash
export KOLV_MODEL_HOME="$HOME/.kolv/minilm"
export KOLV_BENCH="$(mktemp -d)"
python3 -m venv "$KOLV_BENCH/environment"
py="$KOLV_BENCH/environment/bin/python"
"$py" -m pip install -r scripts/ab/history/requirements.txt
"$py" scripts/ab/history.py prepare
node scripts/ab/index-sources.mjs
node scripts/ab/history/packs.mjs
```

Preparation verifies archive and patch hashes and runs both failing and fixed controls. The runner withholds the tests, reference edits and commit history. Each pair uses independent copies and alternates which arm starts first. Both arms can inspect the tree and edit Python files in `src/`. The Kolv arm receives one unedited brief pack using the semantic policy. No reformulations, reranking, MCP invocation, test feedback or retries are used. Client commands and limits are in `paired.py` and `history.py`. Each attempt has a 240-second limit.

**Live calls consume quota.** For one client per fresh directory run `"$py" scripts/ab/history.py call-cli --client codex` or use `--client claude`. Use clean client profiles that cannot access unrelated projects. To verify previously saved evidence without client calls, copy the archived `runs/`, `patches/` and original `packs/` into the prepared `evidence/` directory instead.

```bash
"$py" scripts/ab/history.py replay
"$py" scripts/ab/history_score.py
```

Only a clean client completion and a passing run of every selected test file counts as solved. The published counts refer to the full changed test files, not every upstream test. The scorer verifies prompt and patch digests and reconciles token counters. Warm time adds the pack request to client time. Cold time also adds snapshot compilation and vector indexing. Dependency setup and external test execution are excluded. Total tokens include cached reads. Subtracting cache reads does not estimate billing.

These are seven unique issues, even when two clients are tested. One attempt per arm does not control model and service variance. Public solutions may appear in training data.
