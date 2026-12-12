---
kolvHash: b7922c8c36b2fae818ef1bdd641c274326dfabd7ae5aff7c4e9d70f9681de508
title: "Module: packages/web"
category: Modules
tags: [module, mermaid, kolv, packagesweb]
summary: "packages/web (@kolv/web): 14 files, 7273 LOC, exports VaultListItem, GraphStats, GraphNode."
updatedAt: "2026-12-12T07:52:57.161Z"
sources: [/home/runner/work/kolv/kolv, packages/web/src/App.tsx, packages/web/src/main.tsx]
---

# Module: packages/web (@kolv/web)

Core subsystem of [[kolv-architecture|kolv Architecture]] spanning **14 files** (**7,273 LOC**, PageRank centrality **28.069**). [^1]

## Module Dependency Map

```mermaid
flowchart LR
  mod_packages_web_932264["Module: packages/web"]
  mod_packages_web_932264 -.-> file_packages_web_src_api_ts_39b48c["api.ts (644L)"]
  mod_packages_web_932264 -.-> file_packages_web_src_i18n_tsx_b4511f["i18n.tsx (684L)"]
  mod_packages_web_932264 -.-> file_packages_web_src_components__c6aff5["MermaidDiagram.tsx (261L)"]
  mod_packages_web_932264 -.-> file_packages_web_src_components__4b1a75["MarkdownContent.tsx (452L)"]
```

## Architectural Boundaries

- **Entrypoints**: `packages/web/src/App.tsx`, `packages/web/src/main.tsx`
- **Depends On**: Leaf module (no internal workspace dependencies)
- **Depended By**: Top-level surface / entrypoint

## Exported Public Interface

- `VaultListItem`
- `GraphStats`
- `GraphNode`
- `GraphEdge`
- `KnowledgeGraph`
- `WikiPageMeta`
- `PageListItem`
- `Citation`
- `WikiPage`
- `DiffLine`
- `Contradiction`
- `ReviewProposal`
- `KolvConfig`
- `VaultState`

## Key Files (PageRank Ordered)

- `packages/web/src/api.ts` (644 LOC, PR 7.438) — exports `VaultListItem`, `GraphStats`, `GraphNode`, `GraphEdge` [^1]
- `packages/web/src/i18n.tsx` (684 LOC, PR 5.481) — exports `Locale`, `I18nKey` [^2]
- `packages/web/src/components/MermaidDiagram.tsx` (261 LOC, PR 1.668) — exports `MermaidDiagram`
- `packages/web/src/components/MarkdownContent.tsx` (452 LOC, PR 1.624) — exports `MarkdownContent`
- `packages/web/src/components/Modals.tsx` (938 LOC, PR 1.514) — exports `McpModal`, `SettingsModal`

## Sources & Citations

- [^1] packages/web/src/api.ts | lines 1-75 (PR 7.438) | "Exports VaultListItem, GraphStats, GraphNode, GraphEdge, KnowledgeGraph (644 LOC)"
- [^2] packages/web/src/i18n.tsx | lines 1-75 (PR 5.481) | "Exports Locale, I18nKey (684 LOC)"
