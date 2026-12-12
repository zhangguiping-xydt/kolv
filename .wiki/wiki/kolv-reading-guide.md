---
kolvHash: 2d296e5e61cdcc55e92f240679c4073d9586dc42e805a034c498bf5fccc2e89f
title: kolv Reading Guide
category: Onboarding
tags: [reading-guide, quickstart, startup, cli, pagerank, codebase, kolv]
summary: PageRank-ordered reading guide and Git commit timeline for kolv.
updatedAt: "2026-12-12T07:52:57.161Z"
sources: [/home/runner/work/kolv/kolv]
---

# kolv — Start Here, Quick Start & Reading Guide

Recommended engineering onboarding, installation/startup guide, and reading path for [[kolv-architecture|kolv Architecture]], ordered by static import **PageRank centrality**. [^1]

## Quick Start & Startup Commands (安装与启动)

- **Package Scripts**:
  - `dev`: `pnpm --filter @kolv/web dev`
  - `serve`: `node packages/cli/dist/index.js serve`
  - `build`: `pnpm -r --sort build`
  - `test`: `pnpm -r test`
  - `typecheck`: `pnpm -r typecheck`
  - `clean`: `pnpm -r clean`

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
node "$cli" pack "Where do we retry a file upload after a timeout?" --vault "$vault" --budget 3000
```

Ask in English or Chinese, or include a symbol name. For a strong match, `pack` shows `file:line`, the function or method, and matching identifiers (`L42` means line 42 in that file) before overviews. For onboarding, ask for startup commands and entry points. The budget uses Kolv's local token estimate.

Recompile after upgrading or changing code. Check the accepted `wiki/*-source-locations.md` snapshot if a result is missing. It indexes common JS/TS, Python, Go and Rust declarations beyond the public export list, using the existing scan (up to 256 KiB per file, 96 declarations per file and 2,048 per project). This is a heuristic, not a call graph. `pack` does not reopen source files. The index sto

## High-Centrality Files (Read in Order)

1. `packages/core/src/types.ts` (**PR 13.5**) in [[kolv-packages-core|packages/core]] — Core hub exporting VaultSchema, LLMProvider, KolvConfig
2. `packages/web/src/api.ts` (**PR 7.438**) in [[kolv-packages-web|packages/web]] — Core hub exporting VaultListItem, GraphStats, GraphNode
3. `packages/core/src/language-profiles.ts` (**PR 6.555**) in [[kolv-packages-core|packages/core]] — Core hub exporting LanguageFamily, detectLanguageFamily, SUPPORTED_CODE_EXTENSIONS
4. `packages/core/src/embeddings.ts` (**PR 5.63**) in [[kolv-packages-core|packages/core]] — Core hub exporting EmbeddingProvider, EmbeddingRuntime, EmbeddingResult
5. `packages/web/src/i18n.tsx` (**PR 5.481**) in [[kolv-packages-web|packages/web]] — Core hub exporting Locale, I18nKey
6. `packages/core/src/memory-compiler.ts` (**PR 4.675**) in [[kolv-packages-core|packages/core]] — Core hub exporting TelemetrySource, HarnessFormat, MemoryTelemetryEvent
7. `packages/core/src/llm-client.ts` (**PR 4.662**) in [[kolv-packages-core|packages/core]] — Core hub exporting LLMRuntimeOptions, safeTruncate, sanitizeErrorMessage
8. `packages/core/src/markdown.ts` (**PR 4.629**) in [[kolv-packages-core|packages/core]] — Core hub exporting slugify, extractWikiLinks, extractCitations

## Tech Stack & Build Manifests

- **Languages**: `.ts` (25), `.tsx` (12), `.rs` (3), `.mjs` (2)
- **Manifests**: `packages/cli/package.json`, `packages/core/package.json`, `packages/mcp/package.json`, `packages/web/package.json`, `apps/desktop/package.json`, `apps/desktop/src-tauri/Cargo.toml`, `package.json`

## Recent Git Evolution

- `a1608c9 2026-12-12 feat(core): surface source locations in offline context packs`
- `5788f1e 2026-12-12 fix(core): protect reviewed pages and keep automatic compilation local`
- `201cfb3 2026-12-11 fix(core,cli): handle 0-commit git repos, discover multi-module sibling src/test, exclude doc/ from code graph, unify CLAUDE.md markers`
- `d433bf4 2026-12-11 fix(core): fix build(deps) regex boundary filter and exact module boundary matching in git drift detector`
- `5f00aa5 2026-12-11 fix(web,mcp,core): polish table header/column wrapping, fallback H1 for agent proposals, 8-tool MCP copy, citation schema hint, and manpage filter`
- `04d3822 2026-12-11 fix(core,cli,docs): uncap external test scoring, guard test-root symlinks, return 400 on bad subsystem/repo paths, sync READMEs`
- `f623240 2026-12-11 refactor(core,mcp): unify multi-language profiles and replace hardcoded bug rules with data-driven co-change clustering`
- `1e7ca09 2026-12-11 feat(core,mcp,cli): add large-scale Git bug-pattern hotspot miner and on-demand subsystem deep compiler`
- `2ad26de 2026-12-11 fix(mcp): declare MCP ToolAnnotations for Codex read-only auto-approval and add Codex CLI setup snippet`
- `30dff90 2026-12-11 fix(ux): return HTTP 400 for SSRF-blocked compile URLs & localize URL fetch errors in ZH UI`

## Sources & Citations

- [^1] kolv | Static Import PageRank | "Computed across 42 files and 2 inter-module dependency edges."
