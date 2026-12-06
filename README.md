<div align="center">

<a href="#quick-start">
  <img src="./assets/hero-banner.svg" alt="Kolv — The Local-First AI Knowledge Compiler" width="100%" />
</a>

<br />

[![License: MIT](https://img.shields.io/badge/License-MIT-34d399?style=flat-square)](./LICENSE)
[![Node.js >=22.13](https://img.shields.io/badge/Node-%3E%3D22.13-818cf8?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![MCP Ready](https://img.shields.io/badge/MCP-Native%20Server-c084fc?style=flat-square)](./packages/mcp)
[![Obsidian Compatible](https://img.shields.io/badge/Obsidian-100%25%20Compatible-a78bfa?style=flat-square)](./packages/core)
[![Zero Docker](https://img.shields.io/badge/Zero%20Docker-Built--in%20SQLite%20FTS5-38bdf8?style=flat-square)](#architecture)

**English** · [简体中文](./README_zh.md)

</div>

---

## Why Kolv?

> **Stateless RAG forgets to compound. Manual PKM burns you out. AI coding agents suffer from session amnesia.**

- **Chunk-based RAG** re-searches raw files from scratch on every prompt — silently blending outdated docs with new ones.
- **Traditional note apps** (Obsidian / Notion) require humans to file, tag, and link everything manually; 90% of vaults stall after 90 days.
- **Coding agents** (Claude Code, Cursor, Codex) repeatedly forget your architecture decisions, ADRs, and hard-won gotchas across sessions.

**Kolv works like an incremental compiler for knowledge:** drop in messy PDFs, web pages, YouTube/Bilibili videos, or Git repositories — Kolv compiles them into a **living, interlinked Markdown Wiki** with **Git-style diff review**, **contradiction detection**, **exact source citations**, and a **native MCP bridge** for every AI agent.

---

## How Kolv Compares

| Capability | **Kolv** | Heavy RAG (`RAGFlow` / `Dify`) | Note Apps (`Obsidian` / `Notion`) | Agent Memory SDKs (`Mem0` / `Cognee`) | Raw LLM Wiki Scripts |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Compounding Compiled Markdown Wiki** | **Yes** | No (flat chunks) | Manual only | Opaque DB | Basic |
| **Git-Style Diff Review & Rollback** | **Yes (Built-in UI)** | No | No | No | No |
| **Automated Contradiction Detection** | **Yes (Alert Cards)** | No | No | Limited | Manual prompt |
| **100% Obsidian Compatible (Zero Lock-in)** | **Yes** | No | Obsidian only | No | Partial |
| **Dual Mode: Personal PKM + Codebase Wiki** | **Yes** | Docs only | Manual | API only | Single-purpose |
| **Native MCP Server (Read + Propose Back)** | **Yes (1-Click)** | Partial | Plugin | Yes | Partial |
| **Zero Docker / Zero External DB Setup** | **Yes (`node:sqlite`)** | Heavy Docker | Desktop app | Requires DBs | CLI only |
| **Flagship Visual Graph & Cited Q&A UI** | **Yes** | Enterprise UI | Graph only | No UI | No UI |

---

## Key Features

- **Multi-Source Smart Ingestors**
  - **PDFs** with local page-by-page extraction (`[Page N/Total]` citation pinning) & browser drag-and-drop.
  - **Git Codebases, PRs & Issues** — scans local repos (modules, exports, commits) or public GitHub PR/Issue/Repo URLs into living architecture docs & ADRs.
  - **YouTube & Bilibili (B站)** — extracts transcripts/timestamps, chapters, and video metadata automatically.
- **Smart Auto-Merge + Git-Style Diff Review Gate & Contradiction Alerts**
  - Clean, conflict-free updates can **Smart Auto-Merge** directly into `wiki/` with an automatic Git snapshot (or switch to **Strict Review** mode so every update waits in the inbox). Any detected contradiction or conflicting claim automatically halts in the **Review Inbox** with line-numbered red/green diffs, inline source evidence, and side-by-side **Contradiction Detected** cards.
- **Hybrid Retrieval with Zero External Databases**
  - Built directly on Node's native `node:sqlite`: combines **`FTS5` BM25 lexical search** + **384-dim local semantic vectors or neural embeddings (OpenAI / Gemini / Ollama) via RRF** + **1-hop wikilink graph expansion**. Delete `.kolv/index.sqlite` anytime — it rebuilds deterministically from your Markdown files in milliseconds.
- **Real-Time SSE Streaming Compiler**
  - Watch the compiler scan, hash-check (skipping unchanged files), extract, synthesize cross-links, and detect contradictions live.
- **Bi-Directional Native MCP Server**
  - Connect **Claude Code**, **Cursor**, **Codex**, or **Antigravity** in one click. Agents can search, read, traverse the knowledge graph, inspect contradictions, and call `kolv_propose_knowledge` to stage new gotchas into your Review Inbox.
- **Zero-Friction Demo Mode**
  - Ships with **2 pre-compiled interactive demo vaults** (*AI Systems Research* & *Kolv Codebase Living Wiki*) — explore the Knowledge Graph, Contradiction Diffs, and Cited Q&A immediately with **no API key required**.

---

## Architecture

<p align="center">
  <img src="./assets/architecture.svg" alt="Kolv System Architecture" width="100%" />
</p>

```text
kolv/
├── packages/
│   ├── core/   # Multi-source ingestors (PDF/YT/Bili/GitHub/Repo), SQLite FTS5+Vector RRF, Diff Gate
│   ├── mcp/    # Standard stdio MCP server (5 read + propose tools for AI coding agents)
│   ├── cli/    # CLI (init / compile / attach / watch / review / search / serve / mcp) + HTTP/SSE local server
│   └── web/    # Dark-mode flagship UI (Live Graph, Wiki Editor, Diff Inbox, SSE Compiler & Q&A)
└── assets/     # Brand SVG logo, Hero Banner & Architecture visuals
```

---

## Quick Start (60 Seconds)

> Requires **Node.js >= 22.13** (uses built-in unflagged `node:sqlite` — zero Docker, zero native compilation).

```bash
# Option A: Zero-install via npx
npx kolv serve
# ➜ Open http://127.0.0.1:4789

# Option B: Build from local checkout
pnpm install && pnpm build
pnpm serve
```

### CLI Workflow

```bash
# Initialize a personal or codebase vault
npx kolv init ./my-vault --schema personal
npx kolv init ./repo-wiki --schema codebase

# Compile a PDF, folder, Git repo, YouTube/Bilibili video, or GitHub PR
npx kolv compile ./papers/hybrid-retrieval.pdf --vault ./my-vault
npx kolv compile https://github.com/owner/repo/pull/42 --vault ./repo-wiki
npx kolv compile /path/to/local/git-repo --vault ./repo-wiki

# Review & accept staged diffs from terminal (or in the Web UI)
npx kolv review --vault ./my-vault
npx kolv review --accept <proposal-id> --vault ./my-vault

# Hybrid FTS5 + Vector search
npx kolv search "SQLite WAL concurrency" --vault ./repo-wiki
```

### 1-Click MCP Setup (Claude Code / Cursor / Codex)

```bash
# Claude Code (one-line command)
claude mcp add kolv -- npx -y kolv mcp "/path/to/your/vault"
```

Or add to Cursor / Claude Desktop `mcp.json`:

```json
{
  "mcpServers": {
    "kolv": {
      "command": "npx",
      "args": ["-y", "kolv", "mcp", "/path/to/your/vault"]
    }
  }
}
```

### Supported LLM Providers

Works out of the box with the built-in **Zero-Key Offline Compiler**, or plug in your preferred model in Settings / env vars:
- **OpenAI / DeepSeek / OpenRouter** (`OPENAI_API_KEY` + custom Base URL)
- **Anthropic Claude** (`ANTHROPIC_API_KEY`)
- **Google Gemini** (`GEMINI_API_KEY`)
- **Local Ollama** (100% air-gapped & enterprise-safe)

---

## Roadmap

- [x] **v0.1**: Core local-first Markdown compiler, SQLite FTS5 + 384-dim/neural vector RRF hybrid search, Smart Auto-Merge + Git-style Diff Review & Contradiction Detection, PDF/YouTube/Bilibili/GitHub PR/Codebase ingestors, SSE streaming UI, Native MCP Server (`attach` / `watch` / `mcp`)
- [ ] **v0.2**: Official GitHub Action (`.github/workflows/kolv-wiki.yml`) to auto-update repo `.wiki/` on PR merge, Tree-sitter AST call-graph extraction, `npm publish` (`npx kolv`)
- [ ] **v0.3**: Tauri v2 lightweight native desktop app (macOS / Windows / Linux) & Chrome clipper extension
- [ ] **v1.0**: Team self-hosted Docker mode, Feishu/Lark / Confluence / Notion / Slack enterprise connectors, collaborative PR-based knowledge review

---

## Contributing

Contributions are warmly welcomed — especially new **Source Ingestors** (WeChat, Notion, Feishu, Podcasts, ArXiv) and **Domain Compilation Schemas** (Research, Codebase, Investment, SOPs).

## License

MIT © [Kolv Contributors](./LICENSE)
