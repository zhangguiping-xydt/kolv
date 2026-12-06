<div align="center">

<a href="#quick-start-30-seconds">
  <img src="./assets/hero-banner.svg" alt="Kolv — Local-First DeepWiki & Shared MCP Brain" width="100%" />
</a>

<br />

[![License: MIT](https://img.shields.io/badge/License-MIT-34d399?style=flat-square)](./LICENSE)
[![Node.js >=22.13](https://img.shields.io/badge/Node-%3E%3D22.13-818cf8?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![MCP Native](https://img.shields.io/badge/MCP-Claude%20Code%20%7C%20Cursor-c084fc?style=flat-square)](./packages/mcp)
[![Obsidian 100% Compatible](https://img.shields.io/badge/Obsidian-100%25%20Plain%20Markdown-a78bfa?style=flat-square)](./packages/core)
[![Zero Docker](https://img.shields.io/badge/Zero%20Docker-Built--in%20node%3Asqlite-38bdf8?style=flat-square)](#architecture)

**English** · [简体中文](./README_zh.md)

### Local-First DeepWiki & Shared MCP Brain for Claude Code, Cursor & Codex

Compile private codebases, PDFs, GitHub PRs, and videos into a **living, Obsidian-compatible Markdown Wiki** with **PageRank reading paths**, **Mermaid architecture graphs**, **Git-style Contradiction Diff Review**, and a **bi-directional MCP server** — 100% on your machine, zero Docker, zero cloud upload.

</div>

---

<p align="center">
  <img src="./assets/screenshots/graph-studio.png" alt="Kolv Studio — Interactive Force-Directed Knowledge Graph" width="100%" />
</p>

---

## Why Kolv?

> **Private repos can't go to cloud DeepWiki. `CLAUDE.md` rots after every sprint. Stateless RAG blends outdated docs with new ones.**

- **Private DeepWiki, 100% local**: Turn a 2,500-file repository into a PageRank-ordered architecture encyclopedia with Mermaid dependency graphs, module boundaries, and startup guides — without uploading a single line of proprietary code.
- **Shared memory across every coding agent**: One command (`npx kolv attach .`) compiles your repo, wires `.mcp.json` / `.cursor/mcp.json`, and updates `CLAUDE.md`. **Claude Code**, **Cursor**, and **Codex** read the same compiled truth and propose new gotchas back via `kolv_propose_knowledge`.
- **Anti-rot contradiction & drift gates**: `kolv drift` maps `git diff` straight to stale wiki pages; conflicting claims halt in the **Diff Review Inbox** with side-by-side contradiction cards and one-click Git snapshots.
- **Zero lock-in, zero external DBs**: Plain Markdown files you can open in Obsidian + embedded Node `node:sqlite` FTS5 + 384-dim / neural vector RRF index (rebuildable in milliseconds).

---

## Quick Start (30 Seconds)

> Requires **Node.js >= 22.13** (built-in unflagged `node:sqlite` — zero Docker, zero C++ builds).

### Option 1: Attach to any local codebase (Hero Workflow)

```bash
# 1. Auto-detect local LLM/Ollama (or run zero-key), compile repo, wire MCP & CLAUDE.md
npx kolv attach .

# 2. Launch the visual Knowledge Graph, DeepWiki & Diff Review UI
npx kolv serve --vault ./.wiki
# ➜ Open http://127.0.0.1:4789

# 3. After coding, check which compiled wiki pages drifted
npx kolv drift .
```

### Option 2: Explore zero-key built-in demo vaults immediately

```bash
npx kolv serve
# ➜ Open http://127.0.0.1:4789 (2 interactive demo vaults included, no API key required)
```

### Option 3: Build from source

```bash
pnpm install && pnpm build
pnpm test    # Runs @kolv/core, @kolv/mcp, and kolv CLI/HTTP suites
pnpm serve
```

---

## Visual Tour (Real App Screenshots)

| DeepWiki Architecture + Lazy-Loaded Mermaid | Contradiction Diff Review Gate |
| :---: | :---: |
| ![DeepWiki Mermaid](./assets/screenshots/deepwiki-mermaid.png) | ![Diff Review Inbox](./assets/screenshots/diff-review-inbox.png) |

| Cited Hybrid Q&A (SQLite FTS5 + Vector RRF + 1-Hop Graph) |
| :---: |
| ![Compile & Ask Q&A](./assets/screenshots/compile-ask-qa.png) |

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
| **`git diff` Architecture Drift Detection (`kolv drift`)** | **Yes** | No | No | No | No |
| **Bi-Directional MCP (Read + Agent Propose Back)** | **Yes (1-Click)** | Read-only | Manual | API only | Partial |
| **100% Obsidian-Compatible Plain Markdown** | **Yes** | No | Partial | Opaque DB | No |
| **Zero Docker / Zero External DB (`node:sqlite`)** | **Yes** | Cloud | Yes | External DBs | Heavy Docker |
| **Multi-Source (Codebase + PDF + PR + YT/Bilibili)** | **Yes** | GitHub only | Text only | Text/API | Docs only |

---

## CLI Reference

```bash
kolv attach [dir] [--vault <dir>] [--no-claude-md]     # Auto-detect LLM/Ollama, estimate cost, compile, wire MCP & CLAUDE.md
kolv serve [--port 4789] [--vault <dir>]               # Launch local HTTP/SSE Studio UI (127.0.0.1 only)
kolv drift [dir] [--vault <dir>] [--base <git-ref>]    # Report wiki pages impacted by git changes
kolv watch [dir] [--vault <dir>]                       # Silently watch files & auto-merge clean updates
kolv init [dir] [--schema personal|codebase] [--no-git]# Initialize a new Markdown vault
kolv compile <path|url|repo> [--vault <dir>] [--provider <p>] [--auto-accept] [--ci-report <file>]
kolv review [--accept <id> [--force] | --reject <id>]  # Review pending diff proposals from terminal
kolv search <query> [--vault <dir>]                    # Hybrid FTS5 + 384d vector RRF search
kolv mcp [vaultDir | --vault <dir>]                    # Start stdio MCP server (5 read + propose tools)
```

### 1-Click MCP Setup (Claude Code / Cursor / Codex)

Running `npx kolv attach .` writes both `.mcp.json` and `.cursor/mcp.json` automatically, or add manually:

```bash
claude mcp add kolv -- npx -y kolv mcp "/path/to/your/vault"
```

Exposed MCP tools: `kolv_search`, `kolv_read_page`, `kolv_graph_neighbors`, `kolv_list_contradictions`, `kolv_propose_knowledge`.

### Supported Models & Embeddings

Works out of the box with the **Zero-Key Offline Compiler & 384d Hybrid Vectors**, or auto-detects:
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
│   ├── core/   # Comment-safe codebase lexer, PageRank, PDF/YT/Bili/GitHub ingestors, SQLite FTS5+Vector RRF, Diff Gate
│   ├── mcp/    # Standard stdio MCP server (5 read + propose tools, auto cross-process refresh)
│   ├── cli/    # CLI (attach / serve / drift / watch / compile / review / search / mcp) + hardened loopback HTTP/SSE server
│   └── web/    # Dark-mode Studio UI (Force Graph, Wiki Editor, Lazy Mermaid SVG, Diff Inbox, Cmd+K, EN/ZH)
├── scripts/    # Reproducible benchmark (benchmark.mjs) & npm staging script
└── assets/     # Real UI screenshots, Hero Banner & Architecture diagram
```

---

## Security & Quality

- **Hardened local-first security**: Loopback-only `Host` / `Origin` / `Sec-Fetch-Site` guards, DNS-validated SSRF protection across redirect hops, strict credential isolation, and SVG CSS `url(#...)` allowlisting. See [SECURITY.md](./SECURITY.md).
- **Automated CI & regression suites**: Persistent test suites across `@kolv/core`, `@kolv/mcp`, and `kolv` CLI/HTTP verified on Node 22 & 24. See [CHANGELOG.md](./CHANGELOG.md).

---

## Roadmap

- [x] **v0.1**: Local-first DeepWiki & Markdown compiler, SQLite FTS5 + 384d/neural vector RRF, Smart Auto-Merge + Contradiction Diff Gate, `kolv attach` + `CLAUDE.md` sync + `kolv drift`, PDF/YouTube/Bilibili/GitHub PR ingestors, Native MCP Server, Hardened Local Studio UI
- [ ] **v0.2**: Tree-sitter WASM full AST call-graph extraction, incremental module-level LLM re-compilation, official GitHub Action PR reviewer
- [ ] **v0.3**: Tauri v2 lightweight native desktop app (macOS / Windows / Linux) & browser clipper extension
- [ ] **v1.0**: Team self-hosted mode, Feishu/Lark / Confluence / Notion / Slack connectors

---

## Contributing & License

Contributions are warmly welcomed — see [CONTRIBUTING.md](./CONTRIBUTING.md).

MIT © [Kolv Contributors](./LICENSE)
