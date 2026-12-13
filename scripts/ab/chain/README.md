# Calls, incremental indexing and local history

Build from the repository root. Use a dedicated vault and one project. Review source location changes after compiling. The examples assume `cli=packages/cli/dist/index.js`, an absolute project directory in `repo` and a vault path in `vault`.

## Follow a declaration

```bash
node "$cli" compile "$repo" --vault "$vault" --provider local-heuristic
node "$cli" review --vault "$vault"
node "$cli" pack "Who calls validateOrder?" --vault "$vault"
node "$cli" trace src/orders.ts:42 --depth 2 --vault "$vault"
node "$cli" excerpt src/orders.ts:42 --vault "$vault"
```

Replace the location with a returned declaration. A brief pack can include two immediate calls if the top match is named or the task asks about callers. Trace walks upstream and downstream separately, defaults to two hops, accepts one to three, and returns at most 16 distinct edges. The `line` field belongs to the caller file. Trace uses accepted wiki pages, so an unapproved edit has no effect. Check the live file before editing. Ambiguous locations fail.

* MCP uses `kolv_get_context_pack` with `{"mode":"trace","task":"src/orders.ts:42","depth":2,"useHistory":true}`.
* HTTP accepts `POST /api/memory/call-chain` with `{"location":"src/orders.ts:42","depth":2,"useHistory":true}`. The context pack endpoint also accepts the optional boolean `useHistory`.
* Edges are heuristic. The compiler looks for calls to imports such as Python module-level imports and relative JS/TS imports including some CommonJS patterns. It records the first call per imported target per caller, at most 16 per function and 4,096 per snapshot. Dynamic dispatch, aliases, re-exports, nested scopes, generated code and strings with interpolations can be incomplete or wrong. Go and Rust still support declarations only. The Python AST benchmark covers only Python.
* Compilation still scans the tree and recomputes architecture. SQLite reuses per-file declaration and call facts when the analyzed prefix has the same SHA-256. Compilation relinks all edges. A forced compile refreshes the cache. For crowded projects the declaration budget is shared across files in rounds.

## Check change impact

Use this after finding a likely entry point. Replace the example with a declaration from one accepted project. A task, a unique symbol or a reviewed experience can also supply the entry.

```bash
node "$cli" impact 'src/ledger.py#Ledger.post' --vault "$vault"
node "$cli" impact 'Invoice redelivery' --when '{"region":"EU"}' --vault "$vault"
node "$cli" impact src/orders.ts:42 --history --vault "$vault"
```

Send `{"task":"src/orders.ts:42","useHistory":true}` to `POST /api/memory/impact` or add `"mode":"impact"` to the same arguments for MCP `kolv_get_context_pack`. Both support optional `when`. The core API is `predictImpact(vault, task, { when, useHistory })`. The task must contain 1 to 1,000 characters. This query returns no source text or lesson conclusion. Preview a location separately.

* `entry` is a declaration checked against the live file. A current navigation hint can supply the entry even if the lesson's conditions are unconfirmed. A stale binding, ambiguous match, missing project or weak signal can yield `withheld` and no entry. Refresh the index and review changes after moving declarations.
* `checks` includes at most three candidates. `caller` and `callee` use direct imports rechecked against both files or simple calls in the same file, including `self` and `this`. `at` identifies the line in the caller or usage file. `typed-use` infers a possible Python method from a simple imported constructor, parameter annotation or comparison. `named` comes from a distinctive identifier in the request, `task-match` from lexical retrieval and `parallel` from names in sibling modules. The last four are hypotheses. Verify each candidate.
* `--history` uses the optional cache described below. Explicitly named cross-file targets and direct cross-file calls get priority. Previously co-edited files can take remaining slots before same-file helpers. A file supported only by history is listed in `coChanges` without a guessed function. The two lists share the three-item limit.
* Validation considers up to nine candidate files and only analyzes eligible files up to 256 KiB. It checks indexed locations, so a new caller cannot always be discovered. Nested declarations, runtime dispatch, aliases, type-only changes and large refactors can be missed.

## Local history

```bash
node "$cli" learn-history "$repo" --commits 500 --vault "$vault"
node "$cli" related "refund review" --vault "$vault"
node "$cli" pack "refund review" --history --vault "$vault"
node "$cli" trace src/orders.ts:42 --history --vault "$vault"
node "$cli" forget-history "$repo" --vault "$vault"
```

Only the explicit learning command reads Git for this feature. It rebuilds a bounded, first-parent history of up to 2,000 non-merge commits. Root commits and changes to more than 12 supported production files are excluded. Repeat after a branch switch or new commits. The query uses English terms, Chinese bigrams and document frequency. Similar past changes vote for files. The top three files are constrained to existing files with accepted declarations. Brief mode preserves lexical suggestions and uses remaining file slots for history. If three inferred candidates occupy all three files, the best missing history match takes the third slot. Trace keeps past joint changes in a separate `coChanges` list. Always verify these leads.

The history cache defaults to `~/.kolv/history`, or set an absolute `KOLV_HISTORY_HOME` outside the project and vault. Files are scoped by vault and project and created with mode 0600 on POSIX. Each stores a random salt and keyed fingerprints of terms and paths. Anyone with the cache can guess common names. Protect it as sensitive data. This feature stores no raw subjects, authors, diffs or source in that cache. The existing compiler can include paths, identifiers, excerpts and Git context elsewhere in the vault. Ordinary pack queries can be logged locally. Packs requested with history enabled omit the query from pack telemetry. MCP clients may forward any returned content to a provider. Only use approved clients for private projects.

## Resident CPU inference

Install the [optional local encoder](../semantic/README.md) first. Re-index after accepting changes and after editing documentation, even if no locations moved.

```bash
node "$cli" index-semantic --vault "$vault"
node "$cli" mcp --vault "$vault" --warm
# Alternatively, use one JSON object per line on stdin.
printf '%s\n' '{"task":"Find expired invoices","retrieval":"semantic"}' '{"task":"重试上传","language":"zh"}' |
  node "$cli" pack-stream --vault "$vault" --warm --history
```

The v2 file stores per-description SHA-256 digests and normalized vectors with a snapshot fingerprint and checksum. A legacy file can be searched until it is rebuilt. Indexing verifies current declarations, copies unchanged vectors, deduplicates identical inputs and replaces the file atomically. `encoded` counts distinct new inputs, `reused` counts declarations found in the old cache and `removed` counts obsolete input digests. An identical description can occur more than once. These counts need not sum to the declaration count. A missing or invalid index permits lexical fallback. Quantized batch inference can vary slightly with batch composition.

The default worker exits after 30 seconds idle. A warm server keeps MiniLM loaded after startup. An explicit warm request fails if the model is unavailable. Use `serve --warm`, `mcp --warm` or `pack-stream --warm`. A stream returns brief JSONL with content, estimated tokens and actual policy, or an error for a rejected request, until EOF. The stream accepts up to 8,192 characters per line, a task up to 1,000 characters, optional intent, en/zh language and auto/semantic/lexical retrieval.

## Reproduction

Use Node 24 and Python 3.11. Set `KOLV_BENCH` to the prepared [multilingual test directory](../semantic/README.md). For the ten other Python packages, run the AST script again against the directory prepared by the [repair benchmark](../README.md).

```bash
python3 scripts/ab/calls.py
node scripts/ab/incremental.mjs /absolute/path/to/previous/packages/core/dist/index.js
node scripts/ab/fresh-history.mjs
node scripts/ab/private-history.mjs "$repo"
```

* The AST script checks module-level imports and uniquely resolved, indexed Python definitions, including class methods. A match requires a matching caller declaration, target declaration and call line. This is a second static parser with limited scope. It cannot establish runtime behavior or measure coverage of declarations outside the index.
* The timing script copies the public release trees into a disposable directory. It alternates version order, preloads both encoders and measures compilation and indexing separately for creation, unchanged content, insertion at the beginning of one file and removal. It compares incremental declarations and edges to clean extraction. It also compares a separate CLI process with a warm core query. The optional previous build must expose the same MiniLM encoder. Omit it to run just this version.
* The fresh test generates a disposable Git repository with 64 random business codes and unrelated files, one assignment per commit. It uses the same local MiniLM pack with and without history. The assignment is deliberately available only through history. It also queries 64 unknown codes.
* The private replay reads local Git objects without checkout or application execution. Use complete clones. A shallow or partial clone can lack required blobs. Only aggregate counts are printed. For each repository it uses the latest 2,000 non-merge mainline commits, splits eligible changes in half, and rolls forward from the midpoint. Each task uses the title with explicit paths, links and issue numbers stripped where recognized. Duplicate and empty normalized titles are excluded. Earlier changes form the only learning data. A hit means a top-three file was edited. Unindexed targets remain in the denominator. Commit titles may mention functions and are easier than some issue descriptions.
* The replay reconstructs declarations in the parent tree from Git blobs using the same extraction and ranking functions. The evaluation reads up to 2,500 supported files in Git order, excluding files over 1 MiB, with a 256 KiB prefix per file. Normal compilation uses a different traversal and module caps. The replay omits review workflow, rendering budgets and model calls. For the multi-file metric, give each method one known edited file and test the other edited files. Co-editing is a proxy for scope, not ground truth for a call edge.
