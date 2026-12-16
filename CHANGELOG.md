# Changelog

All notable changes to Kolv are documented in this file.

## [Unreleased]

### Added
- **Reviewed memory and code-bound lessons**: `kolv remember`, `learn`, `recall`, `recheck` and `study`. A lesson approved from a passing regression test is bound by SHA-256 to the test file, the listed functions and the cross-file calls Kolv resolved. A changed test, tracked call or callee suspends reuse until `kolv recheck` and a new approval. `--when` conditions and `--aliases` scope recall, and `recall --details` shows the verification record.
- **Code context on demand**: `kolv excerpt`, `impact`, `trace`, `related`, `learn-history`, `forget-history` and the optional `index-semantic`. Offline context packs rank source declarations and answer brief code questions.
- **Two more MCP tools**, `kolv_mine_hotspots` and `kolv_inspect_subsystem`, backed by `kolv deep` and `kolv distill` (8 tools in total).
- A Vitest setup and the first 32 tests for `@kolv/web`: translation tables, the API client and the Markdown renderer.
- An offline evidence harness (`scripts/ab/lesson-evidence.mjs`) and benchmark suite, now archived on branch `archive/ab-benchmarks` ([recorded result](https://github.com/zhangguiping-xydt/kolv/blob/archive/ab-benchmarks/scripts/ab/lesson-evidence/README.md)). Thirteen edits to a synthetic project show two erroneous reuses, both through dependencies that are not static calls, and four unnecessary suspensions.

### Security
- The local API answers only the UI's own origin, a same-origin development proxy and local non-browser clients. No CORS headers are granted, and every response carries `frame-ancestors 'self'`.
- A key saved in Settings belongs to the origin it was saved for. Moving the provider to another origin drops the key, and environment keys are attached only to the provider's official host.
- Secrets are removed when sources are ingested, before prompts are sent to a model, before embedding input leaves the machine, and before a query is written to the local usage log. Patterns now cover quoted keys, environment-style names, credentials inside URLs and more vendor token prefixes.
- `attach`, `sync-harness` and vault creation refuse the filesystem root and the home directory. The server's working directory is no longer a root for source previews.
- A URL fetch connects only to the addresses that passed the SSRF check, so a later DNS answer cannot send the request elsewhere. A TLS certificate is checked against the URL's host name, never against that address.
- The `Authorization` header used for the GitHub API is dropped for good once a redirect leaves the origin it was written for. Every redirect hop used to carry it.
- `kolv_mine_hotspots` and `kolv_inspect_subsystem` read only a repository the vault was compiled from, a directory inside it, or the Git repository around such a folder. Any other `repoDir` is refused.

### Changed
- READMEs lead with the local-first knowledge compiler & shared MCP brain workflow; full memory and code-context protocol lives in `docs/memory-and-code-context.md`, and `kolv --help` groups commands into Core vs Advanced Code-Memory sections.
- `@kolv/core` parses imports with `@lezer/*` grammars and `typescript`, which raises its runtime dependencies from 1 to 7. CI now verifies workspace imports across 15 pinned revisions.
- Automated tests grew from 19 to 132 across `@kolv/core` (116), `@kolv/mcp` (4) and the CLI/HTTP server (12), plus the 32 new web tests.
- README numbers were brought back in line with the code: the complete CLI list, the runtime dependencies and the benchmark table.
- `kolv compile` without `--vault` uses `.wiki` next to the repository root, and asks for `--vault` outside a repository. A vault kept inside a project no longer becomes a nested Git repository.
- A failed model call is reported in `failedSources` and retried on the next run. It no longer replaces a page, merges on its own or record the source as compiled.
- The incremental skip key includes the provider, the model and the compiler revision, so unchanged sources are compiled again after any of them changes. Existing vaults recompile once.
- `compile` and `watch` use the key saved in Studio when the vault is configured for that provider.
- Blocks synced to `CLAUDE.md`, `AGENTS.md` and Cursor rules carry a notice that they are reference material, not instructions.

### Fixed
- Reviewed pages are protected from automatic compilation, and `recheck` follows live cross-file imports through aliases and import cycles.
- The lesson check compares indexed roots through their real path, so it also works under the symlinked temp directory macOS uses by default.
- A stray `KOLV-MEMORY` start marker no longer swallows the text after it on a later sync, and text between two stale blocks is kept.
- Model-written updates no longer rest on the model's word alone. A first rewrite of a page that came from other sources, and a conflict the source states up front, hold the update for review.
- MCP tools declare `ToolAnnotations`, so Codex can auto-approve the 7 read-only tools.
- `kolv` handles repositories without commits, discovers sibling `src` and `test` modules, and returns HTTP 400 for bad subsystem or repository paths.
- When the vault was compiled from a folder of a larger repository, the two MCP mining tools resolve that repository when `repoDir` is omitted, instead of failing on the folder.
- A URL request that is lost because the server closed an idle connection is sent once more on a new connection.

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
