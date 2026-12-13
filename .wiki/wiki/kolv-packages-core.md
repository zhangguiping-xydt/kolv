---
kolvHash: 536ac40a2707e95790e4e771a8e1cd2135e676f633c4e972e8ee35a77f44d11b
title: "Module: packages/core"
category: Modules
tags: [module, mermaid, kolv, packagescore]
summary: "packages/core (@kolv/core): 35 files, 16657 LOC, exports VaultSchema, LLMProvider, KolvConfig."
updatedAt: "2026-12-13T16:28:05.253Z"
sources: [/home/runner/work/kolv/kolv, packages/core/src/index.ts, packages/core/src/vault.ts]
---

# Module: packages/core (@kolv/core)

Core subsystem of [[kolv-architecture|kolv Architecture]] spanning **35 files** (**16,657 LOC**, PageRank centrality **116.921**). [^1]

## Module Dependency Map

```mermaid
flowchart LR
  mod_packages_core_e27f3f["Module: packages/core"]
  in_packages_mcp_3212d4["packages/mcp"] --> mod_packages_core_e27f3f
  mod_packages_core_e27f3f -.-> file_packages_core_src_types_ts_4c2458["types.ts (187L)"]
  mod_packages_core_e27f3f -.-> file_packages_core_src_language_p_746a35["language-profiles.ts (519L)"]
  mod_packages_core_e27f3f -.-> file_packages_core_src_source_cal_159dd1["source-calls.ts (381L)"]
  mod_packages_core_e27f3f -.-> file_packages_core_src_source_loc_50278b["source-locations.ts (271L)"]
```

## Architectural Boundaries

- **Entrypoints**: `packages/core/src/index.ts`, `packages/core/src/vault.ts`
- **Depends On**: Leaf module (no internal workspace dependencies)
- **Depended By**: `packages/mcp`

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

- `packages/core/src/types.ts` (187 LOC, PR 13.5) — exports `VaultSchema`, `LLMProvider`, `KolvConfig`, `Citation` [^1]
- `packages/core/src/language-profiles.ts` (519 LOC, PR 6.222) — exports `LanguageFamily`, `detectLanguageFamily`, `SUPPORTED_CODE_EXTENSIONS`, `isTestFilePath` [^2]
- `packages/core/src/source-calls.ts` (381 LOC, PR 5.711) — exports `FileFacts`, `SourceCache`, `CallEdge`, `bindings`
- `packages/core/src/source-locations.ts` (271 LOC, PR 5.642) — exports `LOCATION_TAG`, `MAX_SOURCE_LOCATIONS`, `isLocationSource`, `documentationSummary`
- `packages/core/src/memory-distiller.ts` (1524 LOC, PR 5.575) — exports `DiscoveredAgentSession`, `GitAreaHotspot`, `GitBugPatternCluster`, `GitCoChangePair`

## Sources & Citations

- [^1] packages/core/src/types.ts | lines 1-75 (PR 13.5) | "Exports VaultSchema, LLMProvider, KolvConfig, Citation, WikiPageMeta (187 LOC)"
- [^2] packages/core/src/language-profiles.ts | lines 1-75 (PR 6.222) | "Exports LanguageFamily, detectLanguageFamily, SUPPORTED_CODE_EXTENSIONS, isTestFilePath, isNonProductionFile (519 LOC)"
