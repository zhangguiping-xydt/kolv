# Changelog

All notable changes to Kolv are documented in this file.

## [0.1.0] - 2026-12-06

### Added
- **Local-First DeepWiki & Knowledge Compiler (`@kolv/core`)**:
  - Multi-pass codebase analyzer with PageRank centrality ranking, Mermaid architecture/sequence diagrams, README overview & Quick Start extraction, and automatic nested Git repository detection.
  - Multi-source ingestors for PDF (local page-by-page extraction), Markdown/text, web pages, YouTube, Bilibili, and GitHub repositories/PRs/issues.
  - Embedded `node:sqlite` hybrid search combining SQLite FTS5 BM25 + 384-dim local semantic vectors (or OpenAI / Gemini / Ollama neural embeddings) via Reciprocal Rank Fusion (RRF) + 1-hop wikilink graph expansion.
  - Smart Auto-Merge + Git-style Diff Review Gate with automated contradiction detection, optimistic concurrency checks (`409` stale protection), and automatic Git snapshots.
- **Bi-Directional Native MCP Server (`@kolv/mcp`)**:
  - Exposes `kolv_search`, `kolv_read_page`, `kolv_graph_neighbors`, `kolv_list_contradictions`, and `kolv_propose_knowledge` over stdio with automatic out-of-band disk change detection (`refreshIfStale`).
- **CLI & Local HTTP/SSE Studio (`kolv`, `@kolv/web`)**:
  - CLI commands: `serve`, `attach`, `watch`, `drift`, `init`, `compile`, `review`, `search`, `mcp`.
  - Dark-mode flagship Web UI with interactive Force Graph, Wiki Explorer & Markdown editor (dirty-draft protection), Mermaid SVG viewer with zoom/export, Contradiction Diff Inbox, SSE streaming compiler, `Cmd+K` Command Palette, and full EN/ZH i18n.
- **Security & Testing**:
  - 10 rounds of independent security & E2E audits plus persistent automated test suites across `@kolv/core`, `@kolv/mcp`, and `kolv` CLI/HTTP.
