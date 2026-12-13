# Cross-language source lookup

Build Kolv from the repository root with Node 24 and pnpm. Use Python 3.11 and a trusted directory outside the repository and vault. The installer downloads pinned, hash-checked ONNX files and creates its own Python environment. The MiniLM files use approximately 135 MB. The optional BGE reranker adds approximately 588 MB. Disk use for the Python environment is extra.

```bash
export KOLV_MODEL_HOME="$HOME/.kolv/minilm"
python3 scripts/setup-semantic.py --rerank
cli=packages/cli/dist/index.js
node "$cli" index-semantic --vault "$vault"
node "$cli" pack "如何查找过期的账单" --vault "$vault" --mode brief --lang zh
node "$cli" pack "如何查找过期的账单" --vault "$vault" --retrieval rerank
node "$cli" pack "如何查找过期的账单" --vault "$vault" \
  --intent "List unpaid invoices past their due date" --symbols "Invoice.overdue"
```

Use a compiled, accepted codebase vault. Repeat the index step after recompilation. The installer accepts an absolute model path. Use the same path for indexing and serving. Skip `--rerank` to install only MiniLM. No model is fetched by Kolv itself.

* The synchronous core API stays lexical. CLI, MCP and HTTP use `buildContextPackAsync`. The default `auto` policy keeps the existing lexical results and uses a local index for missing hits or supplied intent. `lexical` bypasses the model. `semantic` uses cosine similarity, lexical evidence, score separation and verified identifiers. A literal code identifier can bypass the model. Check the actual retrieval label in CLI stderr or the asynchronous API.
* Only CLI and the core API expose `rerank`. It reopens accepted declarations for up to 20 candidates and scores pairs of question and current documentation locally. Other search policies can use an offline snapshot. Source previews remain a separate operation. Missing weights, stale cache or failed inference can cause fallback. Brief packs can abstain. A score is a ranking heuristic, not a probability.
* The optional MCP and HTTP `intent` field takes an English `description` and up to three likely `symbols`. Leave out uncertain names. The caller supplies the hints. Kolv makes no request to a coding assistant to create them. Do not count a successful name lookup as independent discovery of the name.
* Indexing verifies current declarations against accepted pages and limits the total to 8,192 rows per vault. A cache contains the snapshot fingerprint, checksum and normalized vectors. Treat it as sensitive. Remove the relevant files in `$KOLV_MODEL_HOME/indexes` to clear it. A documentation-only edit can leave the accepted declaration unchanged, so refresh the index explicitly. Paths and identifiers remain visible in the vault.

## Reproduce retrieval

Use a fresh directory for each run. The 50 Chinese tasks cover ten pinned releases. The scorer requires the relative file, declaration line and qualified name to match. All tasks count in top-three recall. A wrong recommendation means the pack gave at least one candidate and none of the three matched. Review wrong/answered alongside wrong/all, first hits and coverage.

```bash
python3 -m pip install -r scripts/ab/requirements.txt
export KOLV_BENCH="$(mktemp -d)"
python3 scripts/ab/semantic.py prepare
node scripts/ab/index-sources.mjs
export KOLV_BENCH_RERANK=1  # omit for MiniLM only
node scripts/ab/semantic.mjs
python3 scripts/ab/semantic.py score
node scripts/ab/negative.mjs
```

The ten unrelated queries are each applied to every package. The CI job runs these model checks when the repository variable `KOLV_LOCAL_MODELS` is `true`. No assistant credentials are required. To compare a previously built workspace, first run `index-sources.mjs` with the older core entry point as its only argument. Pass that same argument to `semantic.mjs`.

### Optional reformulations

To reuse recorded reformulations, copy the saved `intents/` and `local-rewrites.jsonl` into the fresh run's `evidence/` before running `semantic.mjs`. The scorer also reports how often the proposed identifiers themselves contain the answer. The description and identifier fields were generated together. Removing names measures a scoring ablation, not an independent translation session.

To regenerate client hints, explicitly run `python3 scripts/ab/rewrite.py --call-codex "$KOLV_BENCH/evidence/controls.json"` in a disposable environment. This sends public package names and questions in batches of five to Codex and consumes quota. It rejects tool calls. Use the same provider configuration and keep its reported usage separate from repair usage.

For the optional offline rewrite comparison, copy `scripts/ab/local-rewrite.mjs` to an isolated directory with `node-llama-cpp@3.22.4` and a compatible prebuilt CPU binding. Place [Qwen3-1.7B-Q8_0.gguf](https://huggingface.co/Qwen/Qwen3-1.7B-GGUF/tree/90862c4b9d2787eaed51d12237eafdfe7c5f6077) there. Verify SHA-256 `061b54daade076b5d3362dac252678d17da8c68f07560be70818cace6590cb1a`. From that directory run `node local-rewrite.mjs "$KOLV_BENCH/evidence/controls.json" > "$KOLV_BENCH/evidence/local-rewrites.jsonl"`. Only the text after the separator is used. Generation time is recorded separately. This is a benchmark experiment. No Qwen dependency is required for Kolv.

### Compare policies on the 100 synthetic repair tasks

Set `KOLV_BENCH` to the completed directory printed by `pnpm bench:repair` and set the model directory as above. Run `node scripts/ab/model-repair.mjs`, then `node scripts/ab/model-repair.mjs --auto --reuse` and `python3 scripts/ab/score.py --check`. The comparison reuses the same fault-injected source trees. It does not run coding clients.
