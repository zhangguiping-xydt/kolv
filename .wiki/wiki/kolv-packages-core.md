---
kolvHash: 1735ed764dbac8f644940baba1cb1114b21456338402762525827e66fbb48da3
title: "Module: packages/core"
category: Modules
tags: [module, mermaid, kolv, packagescore]
summary: "packages/core (@kolv/core): 20 files, 12287 LOC, exports VaultSchema, LLMProvider, KolvConfig."
updatedAt: "2026-12-12T07:52:57.161Z"
sources: [/home/runner/work/kolv/kolv, packages/core/src/vault.ts, packages/core/src/index.ts]
---

# Module: packages/core (@kolv/core)

Core subsystem of [[kolv-architecture|kolv Architecture]] spanning **20 files** (**12,287 LOC**, PageRank centrality **74.034**). [^1]

## Module Dependency Map

```mermaid
flowchart LR
  mod_packages_core_e27f3f["Module: packages/core"]
  in_packages_mcp_3212d4["packages/mcp"] --> mod_packages_core_e27f3f
  mod_packages_core_e27f3f -.-> file_packages_core_src_types_ts_4c2458["types.ts (181L)"]
  mod_packages_core_e27f3f -.-> file_packages_core_src_language_p_746a35["language-profiles.ts (519L)"]
  mod_packages_core_e27f3f -.-> file_packages_core_src_embeddings_180da2["embeddings.ts (354L)"]
  mod_packages_core_e27f3f -.-> file_packages_core_src_memory_com_53a848["memory-compiler.ts (667L)"]
```

## Architectural Boundaries

- **Entrypoints**: `packages/core/src/vault.ts`, `packages/core/src/index.ts`
- **Depends On**: Leaf module (no internal workspace dependencies)
- **Depended By**: [[kolv-packages-mcp|packages/mcp]]

## Exported Public Interface

- `VaultSchema`
- `LLMProvider`
- `KolvConfig`
- `Citation`
- `WikiPageMeta`
- `WikiPage`
- `GraphNode`
- `GraphEdge`
- `KnowledgeGraph`
- `DiffLine`
- `Contradiction`
- `ReviewProposal`
- `SearchHit`
- `IngestedSource`

## Key Files (PageRank Ordered)

- `packages/core/src/types.ts` (181 LOC, PR 13.5) — exports `VaultSchema`, `LLMProvider`, `KolvConfig`, `Citation` [^1]
- `packages/core/src/language-profiles.ts` (519 LOC, PR 6.555) — exports `LanguageFamily`, `detectLanguageFamily`, `SUPPORTED_CODE_EXTENSIONS`, `isTestFilePath` [^2]
- `packages/core/src/embeddings.ts` (354 LOC, PR 5.63) — exports `EmbeddingProvider`, `EmbeddingRuntime`, `EmbeddingResult`, `LOCAL_EMBEDDING_MODEL`
- `packages/core/src/memory-compiler.ts` (667 LOC, PR 4.675) — exports `TelemetrySource`, `HarnessFormat`, `MemoryTelemetryEvent`, `MemoryHealthReport`
- `packages/core/src/llm-client.ts` (583 LOC, PR 4.662) — exports `LLMRuntimeOptions`, `safeTruncate`, `sanitizeErrorMessage`, `formatFriendlyLlmError`

## Sources & Citations

- [^1] packages/core/src/types.ts | lines 1-75 (PR 13.5) | "Exports VaultSchema, LLMProvider, KolvConfig, Citation, WikiPageMeta (181 LOC)"
- [^2] packages/core/src/language-profiles.ts | lines 1-75 (PR 6.555) | "Exports LanguageFamily, detectLanguageFamily, SUPPORTED_CODE_EXTENSIONS, isTestFilePath, isNonProductionFile (519 LOC)"
