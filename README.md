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

**Lessons bound to your code.** `kolv learn` turns a passing regression test into a reviewed lesson tied to the files and functions behind it, and withholds that lesson as soon as they change.

Turn messy PDFs, web pages, Obsidian notes, Git codebases, and local AI coding sessions into a **living, Obsidian-compatible Markdown Wiki** with **live-growing Knowledge Graphs**, **Git-style Contradiction Diff Review**, **line-level Citation Pinning**, and **1-click export to every AI** (Context Packs for ChatGPT / Claude / Gemini + native MCP for Claude Code / Cursor / Codex). Local inference by default; no Docker required.

</div>

---

<p align="center">
  <img src="./assets/demo-tour.gif" alt="Kolv 15-Second Tour — Knowledge Graph, DeepWiki + Citation Pinning, Contradiction Diff Gate, Grounded Q&A, and Use & Connect AI" width="100%" />
</p>

---

## Why Kolv?

> **Agent memory keeps quoting rules the code has already broken. Private repos can't go to cloud DeepWiki. `CLAUDE.md` rots after every sprint. Stateless RAG blends outdated docs with new ones. Notes you never connect to your AI turn into a graveyard.**

- **Lessons That Expire With the Code**: `kolv learn` runs one trusted regression test and stages a lesson for review, bound by SHA-256 to the test file, the functions it covers and the cross-file calls Kolv could resolve. Change any of them and Kolv withholds the lesson until `kolv recheck` reruns the unchanged test and you approve it again. Lookup never runs tests.
- **100% Local Private DeepWiki & Multi-Source Compiler**: Drag in PDFs, folders, URLs, GitHub PRs, YouTube/Bilibili videos, local Git repos, or Claude Code / Codex chat logs (automatically redacting API keys, passwords, and server IPs) to compile clean, linked Markdown pages with PageRank reading paths and Mermaid architecture diagrams.
- **Git-Style Contradiction & Drift Gate**: Clean updates auto-merge into your wiki; conflicting claims pause in the **Diff Review Inbox** with side-by-side contradiction cards and one-click Git snapshots. `kolv drift` maps `git diff` straight to stale wiki pages.
- **Interactive Line-Level Citation Pinning**: Hover inline `[^1]` badges for instant evidence previews, click to pin the matching source card, and expand **Peek source** to inspect real line-numbered local source files right inside the UI.
- **Use Your Knowledge Everywhere (`Use & Connect AI`)**:
  - **For any chat AI (writing, research, planning)**: Assemble a token-budgeted **Context Pack** (cutting up to 85%–99% context bloat) and copy it in 1 click into ChatGPT, Claude, Gemini, or Doubao.
  - **For coding agents**: **Auto-Attach Project** configures MCP and managed rules for Claude, Cursor and Codex. The CLI `attach` command writes the two MCP configurations and a managed `CLAUDE.md` section.
- **Zero Lock-In, Zero External DBs**: Plain Markdown files as the single source of truth + Node 22 built-in `node:sqlite` (FTS5 + 384d / neural vector RRF + 1-hop graph). `@kolv/core` has **7 runtime dependencies** (`unpdf`, `typescript` and the five `@lezer/*` packages it parses with), none of them native builds.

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

### Learn from a passing regression test

Run this from a trusted project root after compiling and reviewing its source locations, and install the project's test dependencies first. Name one pytest node ID or a Node test file with one named test. Kolv runs that test; only a pass stages a lesson, and nothing is approved without review.

```bash
# Infer the scope from a single tracked source change since HEAD
kolv learn tests/test_ledger.py::test_duplicate_is_ignored --vault "$vault"

# Or explain a multi-file fix yourself
kolv learn ledger.test.cjs --code 'src/ledger.js#settle,src/receipts.js#Receipt.save' \
  --topic 'Invoice redelivery' --solution 'Deduplicate by receipt ID before posting' --vault "$vault"

kolv review --vault "$vault"                # read the staged lesson and its evidence
kolv review --accept ID --vault "$vault"    # approve it by its proposal ID
```

- **What gets bound.** The digest of the test file, every `file` or `file#function` you list, and the cross-file calls Kolv resolved in Python and JS/TS.
- **What suspends reuse.** A changed test, tracked call or callee. Moving a function or editing an ordinary comment normally does not.
- **What it cannot prove.** One passing test is not full coverage, and static analysis can miss dynamic calls, unindexed dependencies and configuration. Lookup never runs tests.

### Recheck a lesson after a dependency changes

A changed dependency moves the lesson to `stale`, and recall withholds it. Reconfirm it with the original test, then approve the new proposal:

```bash
kolv recall "Invoice redelivery" --details --vault "$vault"    # the stale list holds the lesson slug
kolv recheck "$lesson_slug" tests/test_ledger.py::test_duplicate_is_ignored --vault "$vault"
kolv review --accept ID --vault "$vault"
```

A changed test file needs a fresh `learn` instead of `recheck`.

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

### Go further

Each link opens the full rules, limits and evaluation pointers in [Memory, lessons and code context](docs/memory-and-code-context.md).

- **Recall with conditions and aliases.** `kolv remember` takes `--aliases` and `--when`; `kolv recall` withholds a lesson when the conditions differ. ([rules](docs/memory-and-code-context.md#recall-a-lesson-under-the-right-conditions))
- **Locate an implementation offline.** `kolv pack "<question>" --mode brief --budget 400` names up to three declarations, and `kolv excerpt <path:line>` previews one of them. ([rules](docs/memory-and-code-context.md#find-an-implementation-offline))
- **Check the scope of a change.** `kolv impact "<task or path:line>"` lists up to three related places to inspect. ([rules](docs/memory-and-code-context.md#check-the-scope-of-a-change))
- **Trace calls and learn from history.** `kolv trace`, `kolv learn-history` and `kolv related`. ([rules](docs/memory-and-code-context.md#trace-calls-and-learn-local-business-terminology))
- **Search across languages.** `kolv index-semantic` builds an optional local index once the MiniLM encoder is installed. ([rules](docs/memory-and-code-context.md#optional-local-multilingual-search))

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

Measured on 2026-12-14 on Apple Silicon (Node 24.15) with the zero-key offline compiler and the embedded `node:sqlite` FTS5 + 384d vector RRF index. `openclaw` was measured at commit `2777468`. Full compile time is analysis plus compilation. Reproduce on any repository with `node scripts/benchmark.mjs <path-to-repo>`:

| Repository | Indexed Files | Lines of Code | Cross-Module Edges | Full Compile Time | Context Compression | Hybrid Search Latency |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **`kolv`** (this monorepo) | 111 | 33,777 | 3 | **576 ms** | **7.4×** (`1,253 KB → 169 KB`) | **2.54 ms** |
| **`openclaw`** (production monorepo) | 2,500 | 431,951 | 329 | **3.77 s** | **31.9×** (`16.0 MB → 503 KB`) | **6.18 ms** |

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

Every command accepts `--vault <dir>`; `kolv --help` prints the authoritative list.

```bash
# Lessons and memory
kolv remember "<topic>" --solution "<fix>" --verification "<test>" [--evidence a,b] [--code file[#function],…]
                           [--aliases x,y] [--when <JSON>] [--agent <name>] [--slug <slug>]
kolv learn <test.py::test_name|case.test.js> [--code file#function[,file]] [--topic <t>] [--solution <s>] [--agent <name>]
kolv recheck <lesson-slug> <original-test>                     # Rerun the unchanged test for review
kolv recall "<task>" [--when <JSON>] [--details]
kolv study start|report|stop                                  # 30-day local record of explicit recalls
kolv study rate <ID> useful|wrong|stale|miss

# Context for a task
kolv pack "<task>" [--mode brief|full] [--budget N] [--format claude|cursor|agents|markdown] [--when <JSON>] [--history]
               [--retrieval auto|semantic|lexical|rerank] [--intent "<text>"] [--symbols "A.m,other"] [--lang zh|en]
kolv pack-stream [--warm]                                      # Brief JSONL tasks from stdin
kolv excerpt <relative-path:line>                              # Up to 16 current lines of an accepted declaration
kolv impact "<task or path:line>" [--history] [--when <JSON>]
kolv trace <relative-path:line> [--depth 1..3] [--history]
kolv related "<task>"
kolv learn-history <repo> [--commits 500]
kolv forget-history <repo>
kolv index-semantic                                            # Optional local index (needs the MiniLM encoder)

# Compile, review and search
kolv init [dir] [--schema personal|codebase] [--no-git]       # Initialize a new Markdown vault
kolv compile <path|url|repo> [--provider <p>] [--auto-accept] [--force] [--ci-report <file>]
kolv watch [dir]                                               # Auto-merge clean updates, halt only on conflicts
kolv review [--accept <id> [--force] | --reject <id>]          # Inspect or approve pending proposals
kolv search <query>                                            # Hybrid FTS5 + 384d vector RRF search
kolv drift [dir] [--base <git-ref>]                            # Wiki pages impacted by git changes
kolv distill [dir] [--commits 200] [--sessions] [--lang zh|en] # Mine Git hotspots or local AI sessions (redacted)
kolv deep <dir> <subsystem> [--auto-accept] [--commits 160] [--lang zh|en]   # Deep-compile one subsystem

# Connect assistants and serve the UI
kolv attach [dir] [--provider <p>] [--learn-tests] [--no-claude-md]          # Compile repo, wire MCP & CLAUDE.md
kolv mcp [vaultDir] [--warm]                                   # stdio MCP server (8 tools)
kolv serve [--port 4789] [--warm]                              # Local Studio UI (127.0.0.1 only)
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

- **Hardened local-first security**: A local API that answers only the UI's own origin, loopback-only `Host` checks with no CORS grants, keys bound to the origin they were saved for, secret redaction at ingest and before every outbound call, SSRF protection that validates DNS on every redirect hop and then connects only to the address that passed, owner-only `0600` credential storage (`~/.kolv/credentials.json`), per-vault FIFO write serialization, workspace-bounded source preview, and MCP Git tools that read only repositories compiled into the vault. See [SECURITY.md](./SECURITY.md).
- **Automated CI & regression suites**: After building, run `pnpm test` for `@kolv/core`, `@kolv/mcp`, `kolv` CLI/HTTP and `@kolv/web`. CI runs on Node 22 & 24.

---

## Roadmap

- [x] **v0.1**: Local-first Knowledge Compiler & DeepWiki, SQLite FTS5 + 384d/neural vector RRF, Smart Auto-Merge + Contradiction Diff Gate, Interactive Line-Level Citation Pinning, Local AI Session Distillation (redacted), `Use & Connect AI` (Context Pack + 1-Click Project Auto-Attach), 8-tool Native MCP Server, `0600` Local Credentials, Per-Vault Write Lock, Dark-Mode EN/ZH Studio UI
- [ ] **v0.2**: Tree-sitter WASM full AST call-graph extraction, tiered fast/strong model scheduling, official GitHub Action PR reviewer
- [ ] **v0.3**: Signed Tauri v2 desktop installers (macOS / Windows / Linux) & browser clipper extension
- [ ] **v1.0**: Team self-hosted mode, Feishu/Lark / Confluence / Notion / Slack connectors

---

## Contributing & License

Contributions are warmly welcomed — see [CONTRIBUTING.md](./CONTRIBUTING.md).

MIT © [Kolv Contributors](./LICENSE)
