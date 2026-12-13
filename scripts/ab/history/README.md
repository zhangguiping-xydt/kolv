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

## Two native clients with scoped lessons

This separate experiment uses the same seven pre-change releases. Each Kolv run gets one compact response from `recallKnowledge`. The harness chooses a prior test, topic, condition, implementation anchor and description manually in `lessons.mjs`. This measures provision of curated knowledge. It does not measure automatic topic selection or MCP adoption. The seed test is run on the unpatched archive and approved in a disposable vault. Only the external grader has the new regression tests.

Use the isolated environment above, with the virtual environment activated so Node's `python3` resolves to the same Python. Prepare a fresh `KOLV_BENCH` and run `python3 scripts/ab/history.py prepare` once. The following setup step rechecks the archives, controls, test-backed lessons and mismatched conditions.

~~~bash
python3 scripts/ab/history/native.py prepare
~~~

The next two commands each consume quota for 28 live CLI sessions. They assume the seven public issues, trusted tools and the client configuration described in the [repair guide](../README.md). Each task uses both clients. Order is seeded and reversed in the second round. A model may edit only Python source in `src/`. Time includes copying the working tree, querying Kolv when applicable, the live session, diffing, replay on a clean tree, hidden tests and cleanup. The cold estimate adds one measured setup per query. Human curation, authentication, dependency installation, preflight checks and queueing are excluded.

~~~bash
python3 scripts/ab/history/native.py call-clis --workers 3
python3 scripts/ab/history/reverse.py --call-clis --workers 3
python3 scripts/ab/history/native_score.py "$KOLV_BENCH/anonymous" "$KOLV_BENCH/reverse"
~~~

Only `anonymous/` and `reverse/` contain the numeric replay records. Each ID corresponds to the position in `issues.json`. Caches and services are shared and uncontrolled. The score keeps failures, separates cache reads from ordinary input and uses a null amount when a client does not report a cost. Client cost estimates cannot confirm invoices. Keep raw temporary directories local. The scorer uses only the Python standard library.

`conditions.mjs` is a separate offline check for trusted function fixtures. Provide the previous private replay's `repeat-fixtures.json`, `repeat-project/` and `transfer/` fixtures under a new `PRIVATE_TMP` and an empty `RESULTS` directory. It records only ordinal IDs, booleans and byte counts. It never calls either client.
