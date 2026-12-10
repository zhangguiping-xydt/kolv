# Changelog

All notable changes to Kolv are documented in this file.

## [0.1.0] - 2026-12-11

### Added
- **Local-First Knowledge Compiler & Private DeepWiki (`@kolv/core`)**:
  - Modularized compilation engine (`llm-client.ts`, `qa.ts`, `llm.ts`) with unified human-readable provider error handling.
  - Multi-pass codebase analyzer with PageRank centrality ranking, Mermaid architecture/sequence diagrams, README overview & Quick Start extraction, and automatic nested Git repository detection.
  - Multi-source ingestors for PDF (local page-by-page extraction), Markdown/text, web pages, YouTube, Bilibili, GitHub repositories/PRs/issues, plus local Claude Code & Codex CLI session distillation with automatic redaction of API keys, EN/ZH passwords, and server IPs.
  - Embedded `node:sqlite` hybrid search combining SQLite FTS5 BM25 + 384-dim local semantic vectors (or OpenAI / Gemini / Ollama neural embeddings) via Reciprocal Rank Fusion (RRF) + 1-hop wikilink graph expansion.
  - Smart Auto-Merge + Git-style Diff Review Gate with automated contradiction detection, optimistic concurrency checks (`409` stale protection), and automatic Git snapshots.
  - Task-scoped, token-budgeted Context Pack compiler (`buildContextPack`) & idempotent harness rule sync (`CLAUDE.md`, `.cursor/rules/kolv-memory.mdc`, `AGENTS.md`).
  - Owner-only (`0600`) local credentials persistence at `~/.kolv/credentials.json` with server-side secret injection (never returned in plaintext to the browser).
  - Case-insensitive macOS/Windows local source deduplication in `discoverLocalSources`.
- **Bi-Directional Native MCP Server (`@kolv/mcp`)**:
  - Exposes 6 stdio tools (`kolv_search`, `kolv_read_page`, `kolv_graph_neighbors`, `kolv_list_contradictions`, `kolv_propose_knowledge`, `kolv_get_context_pack`) with automatic out-of-band disk refresh (`refreshIfStale`).
- **CLI & Local HTTP/SSE Studio (`kolv`, `@kolv/web`)**:
  - CLI commands: `serve`, `attach`, `pack`, `distill`, `drift`, `watch`, `init`, `compile`, `review`, `search`, `mcp`.
  - Per-vault FIFO async write lock (`withVaultWriteLock`) serializing all concurrent vault mutations.
  - Workspace-bounded interactive Citation Pinning endpoints (`/api/citation-preview`, `/api/reveal-source`) and 1-click project auto-attach (`/api/attach-project`).
  - Dark-mode 4-pillar Studio UI: Live-Growing Force Graph (drop-to-grow neon node halos), Wiki Explorer with inline `^n` hover popovers & expandable line-numbered source preview, Contradiction Diff Inbox, streamlined Compile & Ask with vault-aware starter prompts & copy-with-sources, and the unified **Use & Connect AI** modal (Context Pack for any chat AI + 1-click Coding AI auto-attach), with full EN/ZH localization.
- **Security & Testing**:
  - 19 persistent automated tests across `@kolv/core` (13), `@kolv/mcp` (1), and `kolv` CLI/HTTP (5), verified on Node 22 & 24.
