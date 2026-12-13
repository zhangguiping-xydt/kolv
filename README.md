<div align="center">

<a href="#quick-start-30-seconds">
  <img src="./assets/hero-banner.svg" alt="Kolv — Local-First AI Knowledge Compiler & Shared MCP Brain" width="100%" />
</a>

<br />

[![License: MIT](https://img.shields.io/badge/License-MIT-34d399?style=flat-square)](./LICENSE)
[![Node.js >=22.13](https://img.shields.io/badge/Node-%3E%3D22.13-818cf8?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![MCP Native](https://img.shields.io/badge/MCP-8%20Tools%20%7C%20Claude%20%C2%B7%20Cursor%20%C2%B7%20Codex-c084fc?style=flat-square)](./packages/mcp)
[![Obsidian 100% Compatible](https://img.shields.io/badge/Obsidian-100%25%20Plain%20Markdown-a78bfa?style=flat-square)](./packages/core)
[![Zero Docker](https://img.shields.io/badge/Zero%20Docker-Built--in%20node%3Asqlite-38bdf8?style=flat-square)](#architecture)

**English** · [简体中文](./README_zh.md) · [Explore Kolv's code map](docs/code-map.md) · [How wiki updates work](docs/wiki-sync.md)

### Local-First AI Knowledge Compiler · Private DeepWiki · Shared Brain for Every AI

Turn messy PDFs, web pages, Obsidian notes, Git codebases, and local AI coding sessions into a **living, Obsidian-compatible Markdown Wiki** with **live-growing Knowledge Graphs**, **Git-style Contradiction Diff Review**, **line-level Citation Pinning**, and **1-click export to every AI** (Context Packs for ChatGPT / Claude / Gemini + native MCP for Claude Code / Cursor / Codex). Local inference by default; no Docker required.

</div>

---

<p align="center">
  <img src="./assets/demo-tour.gif" alt="Kolv 15-Second Tour — Knowledge Graph, DeepWiki + Citation Pinning, Contradiction Diff Gate, Grounded Q&A, and Use & Connect AI" width="100%" />
</p>

---

## Why Kolv?

> **Private repos can't go to cloud DeepWiki. `CLAUDE.md` rots after every sprint. Stateless RAG blends outdated docs with new ones. Notes you never connect to your AI turn into a graveyard.**

- **100% Local Private DeepWiki & Multi-Source Compiler**: Drag in PDFs, folders, URLs, GitHub PRs, YouTube/Bilibili videos, local Git repos, or Claude Code / Codex chat logs (automatically redacting API keys, passwords, and server IPs) to compile clean, linked Markdown pages with PageRank reading paths and Mermaid architecture diagrams.
- **Git-Style Contradiction & Drift Gate**: Clean updates auto-merge into your wiki; conflicting claims pause in the **Diff Review Inbox** with side-by-side contradiction cards and one-click Git snapshots. `kolv drift` maps `git diff` straight to stale wiki pages.
- **Interactive Line-Level Citation Pinning**: Hover inline `[^1]` badges for instant evidence previews, click to pin the matching source card, and expand **Peek source** to inspect real line-numbered local source files right inside the UI.
- **Use Your Knowledge Everywhere (`Use & Connect AI`)**:
  - **For any chat AI (writing, research, planning)**: Assemble a token-budgeted **Context Pack** (cutting up to 85%–99% context bloat) and copy it in 1 click into ChatGPT, Claude, Gemini, or Doubao.
  - **For coding agents**: **Auto-Attach Project** configures MCP and managed rules for Claude, Cursor and Codex. The CLI `attach` command writes the two MCP configurations and a managed `CLAUDE.md` section.
- **Zero Lock-In, Zero External DBs**: Plain Markdown files as the single source of truth + Node 22 built-in `node:sqlite` (FTS5 + 384d / neural vector RRF + 1-hop graph). `@kolv/core` ships with just **1 runtime dependency (`unpdf`)**.

---

## Quick Start (30 Seconds)

> Requires **Node.js >= 22.13** (built-in unflagged `node:sqlite` — zero Docker, zero native C++ builds).
> If the Node build lacks SQLite FTS5, Kolv uses substring matching with vector search instead of BM25.

### Build and explore the demo vaults

```bash
git clone https://github.com/zhangguiping-xydt/kolv.git
cd kolv
pnpm install --frozen-lockfile  # pnpm 9
pnpm build
pnpm serve
# ➜ Open http://127.0.0.1:4789 (2 interactive EN/ZH demo vaults included, zero API key required)
```

### Compare evidence and hand a lesson to the next assistant

From a built checkout, use a temporary local vault and two independent Markdown notes.

```bash
lab=$(mktemp -d)
mkdir "$lab/notes"
printf 'Current Orders database: MySQL\n' > "$lab/notes/runbook.md"
printf 'Planned Orders database: PostgreSQL\n' > "$lab/notes/plan.md"
kolv_demo() { node packages/cli/dist/index.js "$@" --vault "$lab/wiki"; }
kolv_demo init "$lab/wiki" --no-git
kolv_demo compile "$lab/notes" --provider local-heuristic --auto-accept
kolv_demo recall "Orders database"
kolv_demo remember "Orders database" --solution "Check replication lag before switching" --verification "Eight matching queries in rehearsal" --evidence runbook --agent assistant-A
kolv_demo review
# Inspect the proposal and replace ID with its identifier
kolv_demo review --accept ID
kolv_demo pack "Orders database" --mode brief
```

- **Changes and conflicts**. Recompile after editing, or run `node packages/cli/dist/index.js watch <notes-directory> --vault <vault>`. Plans leave current values in place. Replacing or removing a current assertion prompts review. New compiler drafts supersede earlier ones for the same source and page. Independent agent drafts remain separate. If accepted sources still disagree, packs withhold the disputed values.
- **Handoff**. Connect clients to the same vault. Call MCP `kolv_propose_knowledge` with `slug`, `title`, `reason`, `agentName` and `lesson: { solution, verification, evidence }`, omitting `body`. Supply one to eight accepted page slugs or indexed code paths in total. Verification is a submitted record. Kolv never runs the command. After approval, call `kolv_get_context_pack` with `mode=memory` and a `task`. Changed or disputed evidence and missing indexed documents suspend reuse. Reconfirm the evidence and resubmit under the same lesson slug.
- **Evidence**. In **Use & Connect AI**, enter a topic and expand **Compare evidence, history and reviewed lessons**. Or send `{"task":"Orders database"}` to `POST /api/memory/recall`. References use lines in the ingested text or authored wiki body. History covers accepted proposals. Direct disk edits do not create history. Explicit page reads still allow archival access.
- **Scope**. Offline matching recognizes short explicit English and Chinese statements, including `Retired Orders database: MySQL` and `Orders database has migrated to PostgreSQL.` Use different topic names for different environments. Synonyms, time qualifiers and arbitrary prose may be missed. Compile individual policy files separately from repository snapshots. Changes take effect on compilation or watch sync. Reimport remote sources to refresh them.

After building, run `pnpm bench:memory --check` for 30 simulated checkpoints. See the [evaluation protocol](scripts/ab/memory.md) for the separate Git history replay.

### Follow actual memory use over time

The offline compiler recognizes some English and Chinese descriptions of meeting venues, environment-specific services, minimum runtime versions and configuration defaults. It keeps `cache.limit defaults to 32` separate from an explicit live override of 64. Conditional or ambiguous statements may be skipped. Recompile existing local material once.

Opt in per vault for 30 days. Using `kolv_demo` from the example above, run the following commands.

```bash
kolv_demo study start
kolv_demo recall "Orders database"
# Replace ID with observationId and choose useful, wrong, stale or miss
kolv_demo study rate ID useful
kolv_demo study report
kolv_demo study stop
```

Explicit recall, Web evidence checks, MCP memory requests and direct recallKnowledge calls count. Use separate vaults for automated tests. Each lookup accepts one rating via Web or CLI while the study is active. Unrated lookups remain separate. The report shows dates with activity, repeated queries across dates and changes on return. Recording stops at expiry or on request and retains the local files. The study stores timestamps, channels, random IDs, keyed hashes and feedback under `.kolv/usage-study/`. It excludes raw questions, solutions and paths. Existing pack telemetry is separate. See the [study protocol and limits](scripts/ab/memory.md).

### Bind a lesson to code and recall it by a business alias

Use a compiled vault with accepted source locations. Replace the path with an indexed relative path and supply your own verification. With a local build, substitute node packages/cli/dist/index.js for kolv.

~~~bash
kolv remember "Invoice redelivery" --aliases "double charge,重复入账" --code "src/ledger.py" \
  --solution "Compare receipt IDs and check the idempotency record" --verification "Duplicate delivery test passed" --vault "$vault"
kolv review --vault "$vault"
# Review the proposal and replace ID with its identifier
kolv review --accept ID --vault "$vault"
kolv recall "Investigate a double charge" --vault "$vault"
~~~

- Combine `--code` with `--evidence` as needed. MCP lesson fields `code`, `evidence` and `aliases` are arrays of strings. Supply up to six aliases of 3–80 characters each. Use complete phrases. When multiple lessons match aliases, narrow the query to the canonical topic. Resubmit older lessons to add bindings.
- Each relative path must uniquely identify a file with an accepted declaration, at most 1 MiB. A plain path binds the full file on disk at that time. Approval and each knowledge state calculation check its SHA-256, reading each bound file once per calculation. Edits including comment changes, removal, ambiguity and unreadable files suspend reuse immediately. Restoring the exact file can make it match again.
- Manual lessons check the listed bindings. Test-backed lessons also track the evidence described below. Keep watching or recompiling ordinary documents. The lesson, aliases, relative paths and digests appear in wiki pages. Check sharing permissions before enabling Git commits or connecting an assistant.

### Recall a lesson under the right conditions

Recall returns a matching lesson's conclusion and code or page references by default. Add `--details` for verification, author, conditions, alias provenance and history. Document state and conflict warnings remain visible separately. Use an indexed project and replace ID after checking the proposal.

~~~bash
kolv remember "Invoice redelivery" --code 'src/ledger.py#Ledger.post' \
  --when '{"region":"EU","channel":"online"}' \
  --solution "Check the original receipt" --verification "Replay test passed" --vault "$vault"
kolv review --accept ID --vault "$vault"
kolv recall "Invoice redelivery" --when '{"channel":"online","region":"EU"}' --vault "$vault"
kolv recall "Invoice redelivery" --when '{"region":"EU","channel":"online"}' --details --vault "$vault"
~~~

Kolv can look up the original task without a topic. Try `kolv recall "Ledger.post region=EU channel=online" --vault "$vault"`. A file and function such as `src/ledger.py#Ledger.post` also works. An exact, unique snake_case or camelCase name of at least five characters can match within the accepted index. Code-only reuse requires verified conditions. A literal call preserves argument text. For prose, put `when: region=EU channel=online` on a separate final line. Use `--when` for values with spaces. Avoid sensitive inputs.

When conditions are missing or different, `sourceHint` gives a live file, declaration line and symbol only if all candidates agree on a single current function. Use it for navigation. Check the source before making a change. An ambiguous or stale binding suppresses that hint. Recompile moved declarations before using indexed source previews or call traces. Unindexed code, undeclared business constraints and unrelated dependencies are outside this check.

- Use `--when` with `remember`, `learn`, `recall` and `pack`. Supply one to eight non-sensitive string fields. Keys and values are case-sensitive, key order is irrelevant. Extra, missing or conflicting inputs withhold the lesson. Conditions are stored in local Markdown. Use a different page slug for each scope.
- MCP proposals accept `lesson.when`. Pass `when` and `details` to `kolv_get_context_pack`, HTTP `POST /api/memory/recall` and pack requests. Use `recallKnowledge(vault, task, "api", { when, details: true })` for the full response, including `verification`, `learnedAliases` and `past`. Ordinary search and fallback answers exclude raw lesson pages.
- A literal observation such as `fee("EU") returns 10` requires that exact call, even for older lessons. Asking for `fee` or changing arguments withholds it. Kolv compares text without evaluating expressions. Declare other constraints explicitly. Review whether the test supports the scope before accepting a lesson.
- The [native client comparison](scripts/ab/history/README.md) records anonymized test outcomes, cache reads and writes, output usage and elapsed time. Total tokens alone cannot establish a billing reduction.

### Learn from a passing regression test

Run from a trusted project root with accepted source locations. These examples are independent.

~~~bash
# Infer the scope from a single tracked source change since HEAD
kolv learn tests/test_ledger.py::test_duplicate_is_ignored --vault "$vault"

# Specify the scope and explain a multi-file fix
kolv learn ledger.test.cjs --code 'src/ledger.js#settle,src/receipts.js#Receipt.save' \
  --topic 'Invoice redelivery' --solution 'Deduplicate by receipt ID before posting' --vault "$vault"
kolv review --vault "$vault"
~~~

- **Scope**. CLI `remember` and MCP `lesson.code` also accept `file#function`, including `src/ledger.py#Ledger.post`. Use a unique indexed, parseable declaration in Python, JS/TS, Go or Rust. Checks include signatures, decorators, literals and bodies. Moving a function or changing an ordinary standalone comment or a sibling typically preserves the lesson. Missing, ambiguous, changed or unparseable targets suspend reuse. Plain paths still track the entire file. List additional indexed dependencies explicitly, especially same-file helpers and callers.
- **Terms**. Compile with `kolv compile terms.md --provider local-heuristic --vault "$vault"` and review the resulting definitions. Use lines such as `Invoice redelivery（重复入账）`, `post_receipt 又称 票据二投` or `Invoice redelivery also known as double charge`. Files named `glossary.json` or `glossary.zh-CN.json` may contain an array of records with exactly two strings, `source` and `target`. Accepted definitions match existing lesson topics or bound symbols. Use `kolv recall "double charge" --details` to check the source and line. Recompile changed documents. Conflicting terms suspend recommendations.
- **Review**. Provide one pytest node ID or a Node test file with one named test. Install the local test dependencies first. The runner limits time to 120 seconds and output to 2 MiB. Failed, skipped or empty runs and differences in the test or bound files between snapshots produce no proposal. Automatic inference sees tracked changes only. If a single function cannot explain the file diff, the whole file is bound. The test name supplies an initial expectation. Use `--topic` and `--solution` for a clearer explanation. A pass cannot establish full coverage. Kolv discards raw test logs and saves the test identifier, full file digest and resolved cross-file calls with the summary.
- **Assistants**. Optional `kolv attach . --learn-tests --vault "$vault"` performs the normal attach and updates Kolv instructions in CLAUDE.md and AGENTS.md to recommend `kolv learn` for authorized fixes. This relies on the assistant following the guide. No background session monitoring or global hook is installed. MCP never runs tests. Identical runs reuse the pending, accepted or rejected record. Bulk approval skips test lessons. Check coverage and approve each one with `kolv review --accept ID --vault "$vault"`.

### Recheck a lesson after a dependency changes

For new test-backed lessons, Kolv checks the original test file and follows supported Python and JS/TS imports between indexed functions. A changed test, tracked call or callee suspends reuse. Use `recall --details` for the calls behind a current lesson. Lookup never executes tests.

From the trusted project root, supply the slug from `stale` and the original test ID. Inspect the proposed evidence and replace ID with the returned proposal identifier.

~~~bash
kolv recheck "$lesson_slug" tests/test_ledger.py::test_duplicate_is_ignored --vault "$vault"
kolv review --vault "$vault"
kolv review --accept ID --vault "$vault"
~~~

A changed test file requires a fresh `learn` and review. The same applies to older generated lessons without a complete baseline. Static analysis can miss dynamic calls, unindexed dependencies and configuration. See the [technical roadmap, research references and reproducible checks](docs/lesson-revalidation.md).

### Attach a local codebase

Run these commands from the built checkout. Keep it in place: MCP launches this local CLI directly, without downloading an npm package.

```bash
# 1. Auto-detect local LLM/Ollama (or run zero-key), compile repo, wire MCP & CLAUDE.md
node packages/cli/dist/index.js attach /path/to/project

# 2. Launch the visual Knowledge Graph, DeepWiki, Diff Review & Use/Connect AI Studio
node packages/cli/dist/index.js serve --vault /path/to/project/.wiki

# 3. After coding, detect which compiled wiki pages drifted
node packages/cli/dist/index.js drift /path/to/project
```

`attach` only auto-selects local Ollama or the offline compiler, even if cloud API keys are set. Use `--provider local-heuristic` to skip model discovery. Explicitly selecting a remote provider sends source excerpts and context to it.

`compile --auto-accept` and `watch` leave conflicts and manually edited pages in the inbox. Compiled pages carry a `kolvHash` frontmatter field; an existing page without this fingerprint requires review before replacement.

### Find an implementation offline

From the built Kolv checkout, point the CLI at a local project and a separate vault. No model, API key, `attach` or manual subsystem selection is needed.

```bash
cli="$PWD/packages/cli/dist/index.js"
vault="$HOME/kolv-project-notes"
node "$cli" init "$vault" --schema codebase --no-git
node "$cli" compile /path/to/project --vault "$vault" --provider local-heuristic --auto-accept
node "$cli" pack "Where do we retry a file upload after a timeout?" --vault "$vault" --mode brief --budget 400
```

For an indexed project, code questions default to brief mode. Include a symbol name or describe the behavior in English or Chinese. Kolv suggests up to three declarations with matching identifiers, or asks you to search when confidence is low. A brief budget of 300–500 estimated tokens is a ceiling. Short answers stay short.

Use the returned declaration location in place of the example below. Standard lookups use the snapshot. A preview reads up to 16 current lines. Architecture and onboarding queries default to full mode. Without a mode, an explicit budget of 600 or more also selects full mode.

```bash
node "$cli" excerpt src/upload.ts:42 --vault "$vault"
node "$cli" pack "Project architecture" --mode full --budget 3000 --vault "$vault"
```

In the UI select **Locate**, then **Preview**. With MCP, call `kolv_get_context_pack` with `mode=source` and the returned `path:line` as `task`, or use `mode=full` for background. Recompile after code changes or upgrades. Check the accepted `wiki/*-source-locations.md` snapshot for missing results. It indexes common JS/TS, Python, Go and Rust declarations heuristically, up to 256 KiB and 256 declarations per file and 2,048 declarations per project. Review paths, identifiers and source previews before sharing.

For behavior-only queries, Kolv can match terms from adjacent documentation in English or Chinese. Source location pages store up to 12 terms per declaration from a fixed vocabulary. Raw documentation stays out of these fields. In crowded flat packages an additional bounded pass reads up to 512 JS/TS scripts, prioritizing root files (16 KiB each) for source indexing.

### Check the scope of a change

After locating an entry point, run `node "$cli" impact "src/ledger.py#Ledger.post" --vault "$vault"`. A task or an indexed `path:line` also works. In **Use & Connect AI**, expand **Check change impact** and select a declaration to load its source. The same query is available through `kolv_get_context_pack` with `mode=impact` or `POST /api/memory/impact` with `{"task":"src/ledger.py#Ledger.post"}`.

Kolv checks the entry against current source and suggests up to three places to inspect. Each suggestion has a reason. A similar API or inferred type can be wrong. Confirm the affected behavior before editing. This check is on demand and leaves the default brief unchanged. Add `--history` after `learn-history` to consider files previously edited together. See [ranking and limits](scripts/ab/chain/README.md#check-change-impact) and the [source preview](assets/screenshots/change-impact.png).

In a [paired study of seven public repairs](scripts/ab/history/results/README.md), including related locations raised reference file coverage from 7/13 to 12/13. Both clients passed 12/14 attempts in each arm. Time and token changes varied by client.

### Trace calls and learn local business terminology

Replace the example with an accepted declaration. Python, JS and TS support a subset of static imports. Each edge identifies the caller, call line and callee. With MCP use `kolv_get_context_pack` with `mode=trace`, a returned `path:line` as `task` and `depth=2`.

```bash
node "$cli" trace src/upload.ts:42 --depth 2 --vault "$vault"
node "$cli" learn-history /path/to/project --vault "$vault"
node "$cli" related "refund review" --vault "$vault"
node "$cli" pack "refund review" --history --vault "$vault"
node "$cli" trace src/upload.ts:42 --history --vault "$vault"
```

History is opt-in and requires one accepted Git project per vault. Refresh the local associations with `learn-history` after changes. It reads up to 500 first-parent non-merge commits by default. Clear the index with `forget-history /path/to/project --vault "$vault"`. Treat `coChanges` as suggestions based on past edits.

Compilation reuses unchanged declaration and call records. With the optional model installed, `index-semantic` encodes only new descriptions. Pass `--warm` to `mcp`, `serve` or `pack-stream` to load MiniLM at startup and keep it resident. Startup still incurs the model load. See [usage, privacy and evaluation](scripts/ab/chain/README.md).

### Optional local multilingual search

Use Python 3.11 in the source workspace and a vault with accepted source locations. Installation is explicit. Rebuild the private index outside the vault after recompiling.

```bash
python3 scripts/setup-semantic.py --rerank
node "$cli" index-semantic --vault "$vault"
node "$cli" pack "如何按条件批量撤销待处理记录" --vault "$vault" --retrieval rerank
```

The default `auto` policy keeps existing lexical hits and uses vectors when hits are missing or an English paraphrase is supplied. Use `semantic` to prioritize vectors with abstention. Use `rerank` to score current documentation for up to 20 candidates locally. MCP and HTTP accept a caller-supplied `intent.description` and up to three `intent.symbols`. Kolv makes no assistant request to generate them.

The [100-task repair and 30-query lookup benchmarks](scripts/ab/README.md) measure retrieval, prompt length and CLI usage separately. See also [50 multilingual tasks on ten packages](scripts/ab/semantic/README.md) and [seven historical issue pairs](scripts/ab/history/README.md). Vault compression alone does not measure model savings.

---

## Visual Tour (Real App Screenshots)

| DeepWiki + Mermaid + Line-Level Citation Pinning | Git-Style Contradiction Diff Review Gate |
| :---: | :---: |
| ![DeepWiki Mermaid & Citation Pinning](./assets/screenshots/deepwiki-mermaid.png) | ![Diff Review Inbox](./assets/screenshots/diff-review-inbox.png) |

| Cited Hybrid Q&A + Copy With Sources | Use & Connect AI (Context Pack + 1-Click MCP Attach) |
| :---: | :---: |
| ![Compile & Ask Q&A](./assets/screenshots/compile-ask-qa.png) | ![Use & Connect AI](./assets/screenshots/use-connect-ai.png) |

---

## Real-World Benchmarks

Measured locally on Apple Silicon (Node 24, zero-key static compilation + embedded `node:sqlite` FTS5 + 384d vector RRF). Reproduce on any repository with `node scripts/benchmark.mjs <path-to-repo>`:

| Repository | Indexed Files | Lines of Code | Cross-Module Edges | Full Compile Time | Context Compression | Hybrid Search Latency |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **`kolv`** (this monorepo) | 32 | 14,276 | 3 | **49 ms** | **29.5×** (`530 KB → 18 KB`) | **0.22 ms** |
| **`openclaw`** (production monorepo) | 2,500 | 433,675 | 328 | **558 ms** | **489.5×** (`16.1 MB → 33 KB`) | **0.21 ms** |

---

## How Kolv Compares

| Capability | **Kolv** | Cloud DeepWiki | Raw Folder / `CLAUDE.md` | Black-Box Agent Memory (`Mem0` / `Cognee`) | Heavy RAG (`RAGFlow` / `Dify`) |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Private Local Codebase DeepWiki (No Cloud Upload)** | **Yes** | Hosted only | Manual | No | No |
| **Git-Style Contradiction Diff Review & Rollback** | **Yes** | No | No | No | No |
| **Interactive Line-Level Source Citation Pinning** | **Yes** | Partial | No | No | Partial |
| **1-Click Context Pack for Any Chat AI + Bi-Directional MCP** | **Yes** | Read-only | Manual | API only | Partial |
| **Local AI Session Distillation (Claude Code / Codex)** | **Yes (Redacted)** | No | No | Partial | No |
| **100% Obsidian-Compatible Plain Markdown** | **Yes** | No | Partial | Opaque DB | No |
| **Zero Docker / Zero External DB (`node:sqlite`)** | **Yes** | Cloud | Yes | External DBs | Heavy Docker |

---

## CLI Reference

```bash
kolv serve [--port 4789] [--vault <dir>]               # Launch local Studio UI (127.0.0.1 only)
kolv attach [dir] [--vault <dir>] [--no-claude-md]     # Compile repo, wire .mcp.json/.cursor/mcp.json & CLAUDE.md
kolv pack <task> [--vault <dir>] [--mode brief|full] [--budget N]
kolv excerpt <path:line> [--vault <dir>]             # Preview an indexed declaration
kolv distill [dir] [--vault <dir>] [--commits 200] [--sessions] # Mine Git hotspots/co-change coupling or local AI sessions (redacted)
kolv deep <dir> <subsystem> [--vault <dir>] [--auto-accept]     # Deep-compile a subsystem (invariants, churn, file:line boundaries)
kolv drift [dir] [--vault <dir>] [--base <git-ref>]    # Report wiki pages impacted by git changes
kolv watch [dir] [--vault <dir>]                       # Silently watch files & auto-merge clean updates
kolv init [dir] [--schema personal|codebase] [--no-git]# Initialize a new Markdown vault
kolv compile <path|url|repo> [--vault <dir>] [--provider <p>] [--auto-accept] [--ci-report <file>]
kolv review [--accept <id> [--force] | --reject <id>]  # Review pending diff proposals from terminal
kolv search <query> [--vault <dir>]                    # Hybrid FTS5 + 384d vector RRF search
kolv mcp [vaultDir | --vault <dir>]                    # Start stdio MCP server (8 tools, Codex/Claude ready)
```

### 8 Built-in MCP Tools (`@kolv/mcp`, with `readOnlyHint` annotations)

Use **`Use & Connect AI`**, run the local `attach` command, or register manually from the built checkout:

```bash
# Claude Code
claude mcp add kolv -- node "$PWD/packages/cli/dist/index.js" mcp "/path/to/your/vault"

# OpenAI Codex CLI (all 7 read-only tools auto-run smoothly with readOnlyHint: true)
codex mcp add kolv -- node "$PWD/packages/cli/dist/index.js" mcp "/path/to/your/vault"
```

Exposed MCP tools (language-agnostic across TS/JS, Python, Go, Rust, Java/Kotlin, C/C++, Swift, Ruby, PHP):
- `kolv_search` — Hybrid FTS5 + semantic vector RRF search
- `kolv_read_page` — Read full Markdown entry, links, backlinks, and citations
- `kolv_graph_neighbors` — Traverse 1-hop knowledge graph neighborhood
- `kolv_list_contradictions` — List active unresolved contradiction alerts
- `kolv_propose_knowledge` — Stage new findings/gotchas into the human Diff Review Inbox
- `kolv_get_context_pack` — Assemble a task-scoped, token-budgeted Context Pack
- `kolv_mine_hotspots` — Mine recent Git fix-churn hotspots, cross-file co-change coupling, and data-driven commit clusters
- `kolv_inspect_subsystem` — On-demand subsystem deep inspection (high-churn files, language-aware `file:line` boundaries, and local test discovery)

### Supported Models & Local Credential Persistence

Works out of the box with the **Zero-Key Offline Compiler & Built-in Local Semantic Search**, or configure once in **System & Model Settings** (persisted locally at `~/.kolv/credentials.json` with `0600` owner-only permissions — never committed to Git, never returned in plaintext to the browser):
- **OpenAI / DeepSeek / OpenRouter** (`OPENAI_API_KEY` + custom Base URL)
- **Anthropic Claude** (`ANTHROPIC_API_KEY`)
- **Google Gemini** (`GEMINI_API_KEY`)
- **Local Ollama** (auto-detected on `127.0.0.1:11434` — 100% air-gapped)

---

## Architecture

<p align="center">
  <img src="./assets/architecture.svg" alt="Kolv System Architecture" width="100%" />
</p>

```text
kolv/
├── packages/
│   ├── core/   # Multi-language compiler (TS/JS/Py/Go/Rust/JVM/C++), co-change hotspot miner, subsystem deep-dive, SQLite FTS5+Vec, Diff Gate, credentials (0600)
│   ├── mcp/    # Standard stdio MCP server (8 tools with ToolAnnotations for Codex/Claude, auto cross-process disk refresh)
│   ├── cli/    # CLI + loopback HTTP/SSE server with per-vault FIFO write lock & safe citation preview
│   └── web/    # Dark-mode Studio UI (Live-Growing Graph, Wiki + Citation Pinning, Diff Inbox, Compile & Ask, Use & Connect AI, EN/ZH)
├── apps/
│   └── desktop/# Optional Tauri v2 native desktop shell
├── scripts/    # Reproducible benchmark (benchmark.mjs) & npm staging script
└── assets/     # 15s Demo GIF, HD screenshots, Hero Banner & Architecture diagram
```

---

## Security & Quality

- **Hardened local-first security**: Loopback-only `Host` / `Origin` / `Sec-Fetch-Site` guards, DNS-validated SSRF protection across redirect hops, owner-only `0600` credential storage (`~/.kolv/credentials.json`), per-vault FIFO write serialization, automatic redaction of API keys / EN & ZH passwords / server IPs, and strict workspace-bounded source preview. See [SECURITY.md](./SECURITY.md).
- **Automated CI & regression suites**: After building, run `pnpm test` for `@kolv/core`, `@kolv/mcp`, and `kolv` CLI/HTTP. CI runs on Node 22 & 24.

---

## Roadmap

- [x] **v0.1**: Local-first Knowledge Compiler & DeepWiki, SQLite FTS5 + 384d/neural vector RRF, Smart Auto-Merge + Contradiction Diff Gate, Interactive Line-Level Citation Pinning, Local AI Session Distillation (redacted), `Use & Connect AI` (Context Pack + 1-Click Project Auto-Attach), 6-tool Native MCP Server, `0600` Local Credentials, Per-Vault Write Lock, Dark-Mode EN/ZH Studio UI
- [ ] **v0.2**: Tree-sitter WASM full AST call-graph extraction, tiered fast/strong model scheduling, official GitHub Action PR reviewer
- [ ] **v0.3**: Signed Tauri v2 desktop installers (macOS / Windows / Linux) & browser clipper extension
- [ ] **v1.0**: Team self-hosted mode, Feishu/Lark / Confluence / Notion / Slack connectors

---

## Contributing & License

Contributions are warmly welcomed — see [CONTRIBUTING.md](./CONTRIBUTING.md).

MIT © [Kolv Contributors](./LICENSE)
