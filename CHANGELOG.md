# Changelog

All notable changes to Kolv are documented in this file.

## [Unreleased]

### Added
- **Reviewed memory and code-bound lessons**: `kolv remember`, `learn`, `recall`, `recheck` and `study`. A lesson approved from a passing regression test is bound by SHA-256 to the test file, the listed functions and the cross-file calls Kolv resolved. A changed test, tracked call or callee suspends reuse until `kolv recheck` and a new approval. `--when` conditions and `--aliases` scope recall, and `recall --details` shows the verification record.
- **Code context on demand**: `kolv excerpt`, `impact`, `trace`, `related`, `learn-history`, `forget-history` and the optional `index-semantic`. Offline context packs rank source declarations and answer brief code questions.
- **Two more MCP tools**, `kolv_mine_hotspots` and `kolv_inspect_subsystem`, backed by `kolv deep` and `kolv distill` (8 tools in total).
- A Vitest setup and the first 32 tests for `@kolv/web`: translation tables, the API client and the Markdown renderer.

### Changed
- READMEs lead with lessons that expire with the code. The full memory and code-context protocol moved from the READMEs into `docs/memory-and-code-context.md`.
- `@kolv/core` parses imports with `@lezer/*` grammars and `typescript`, which raises its runtime dependencies from 1 to 7. CI now verifies workspace imports across 15 pinned revisions.
- Automated tests grew from 19 to 107 across `@kolv/core` (93), `@kolv/mcp` (3) and the CLI/HTTP server (11), plus the 32 new web tests.
- README numbers were brought back in line with the code: the complete CLI list, the runtime dependencies and the benchmark table.

### Fixed
- Reviewed pages are protected from automatic compilation, and `recheck` follows live cross-file imports through aliases and import cycles.
- MCP tools declare `ToolAnnotations`, so Codex can auto-approve the 7 read-only tools.
- `kolv` handles repositories without commits, discovers sibling `src` and `test` modules, and returns HTTP 400 for bad subsystem or repository paths.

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
