---
kolvHash: 4040f2a3b80dadf812a4e4dbee723a3fce62dab94650e2cc55d7ecbc9a149137
title: kolv Reading Guide
category: Onboarding
tags: [reading-guide, quickstart, startup, cli, pagerank, codebase, kolv]
summary: PageRank-ordered reading guide and Git commit timeline for kolv.
updatedAt: "2026-12-13T16:28:05.253Z"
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
  - `bench:repair`: `python3 scripts/ab/benchmark.py`
  - `bench:memory`: `node scripts/ab/evolution.mjs`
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
- **Scope**. Offline matching recognizes short explicit

## High-Centrality Files (Read in Order)

1. `packages/core/src/types.ts` (**PR 13.5**) in [[kolv-packages-core|packages/core]] — Core hub exporting VaultSchema, LLMProvider, KolvConfig
2. `packages/web/src/api.ts` (**PR 7.029**) in [[kolv-packages-web|packages/web]] — Core hub exporting VaultListItem, GraphStats, GraphNode
3. `packages/core/src/language-profiles.ts` (**PR 6.222**) in [[kolv-packages-core|packages/core]] — Core hub exporting LanguageFamily, detectLanguageFamily, SUPPORTED_CODE_EXTENSIONS
4. `packages/core/src/source-calls.ts` (**PR 5.711**) in [[kolv-packages-core|packages/core]] — Core hub exporting FileFacts, SourceCache, CallEdge
5. `packages/core/src/source-locations.ts` (**PR 5.642**) in [[kolv-packages-core|packages/core]] — Core hub exporting LOCATION_TAG, MAX_SOURCE_LOCATIONS, isLocationSource
6. `packages/core/src/memory-distiller.ts` (**PR 5.575**) in [[kolv-packages-core|packages/core]] — Core hub exporting DiscoveredAgentSession, GitAreaHotspot, GitBugPatternCluster
7. `packages/core/src/living-knowledge.ts` (**PR 5.175**) in [[kolv-packages-core|packages/core]] — Core hub exporting FACTS, extractStatements, statementSection
8. `packages/core/src/embeddings.ts` (**PR 5.02**) in [[kolv-packages-core|packages/core]] — Core hub exporting EmbeddingProvider, EmbeddingRuntime, EmbeddingResult

## Tech Stack & Build Manifests

- **Languages**: `.ts` (39), `.py` (22), `.tsx` (14), `.rs` (3), `.mjs` (27)
- **Manifests**: `packages/cli/package.json`, `packages/core/package.json`, `packages/mcp/package.json`, `packages/web/package.json`, `apps/desktop/package.json`, `apps/desktop/src-tauri/Cargo.toml`, `package.json`

## Recent Git Evolution

- `e0588df 2026-12-14 Merge pull request #3 from zhangguiping-xydt/fix/recheck-lesson-dependencies`
- `60b9b41 2026-12-14 fix(memory): recheck tested lessons against live cross-file dependencies`
- `b66057c 2026-12-13 Merge pull request #1 from zhangguiping-xydt/feat/reviewed-memory-and-code-context`
- `8f626e0 2026-12-13 docs(bench): publish de-identified public trial counts and offline checks`
- `0f69a1e 2026-12-13 feat(impact): check cross-file edit candidates on demand and grade historical repairs`
- `6c7c7d9 2026-12-13 feat(recall): find reviewed bindings from raw tasks and withhold uncertain advice`
- `10e1996 2026-12-13 feat(recall): check task conditions and load verification details on demand`
- `2ba7c5f 2026-12-13 feat(learning): derive reviewable lessons from passing tests and glossary terms`
- `91fbd22 2026-12-13 feat(memory): bind lessons to live code and track opt-in recall feedback`
- `532f869 2026-12-13 feat(memory): review evolving knowledge and hand off cited lessons across sessions`

## Sources & Citations

- [^1] kolv | Static Import PageRank | "Computed across 105 files and 2 inter-module dependency edges."
