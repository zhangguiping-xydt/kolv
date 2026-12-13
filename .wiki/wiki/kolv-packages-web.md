---
kolvHash: e4b9a8d07c0ed3c18a4f1037a201f68e64a449850c15587c1ecc91357ab36252
title: "Module: packages/web"
category: Modules
tags: [module, mermaid, kolv, packagesweb]
summary: "packages/web (@kolv/web): 16 files, 7891 LOC, exports VaultListItem, GraphStats, GraphNode."
updatedAt: "2026-12-13T16:28:05.253Z"
sources: [/home/runner/work/kolv/kolv, packages/web/src/App.tsx, packages/web/src/main.tsx]
---

# Module: packages/web (@kolv/web)

Core subsystem of [[kolv-architecture|kolv Architecture]] spanning **16 files** (**7,891 LOC**, PageRank centrality **26.12**). [^1]

## Module Dependency Map

```mermaid
flowchart LR
  mod_packages_web_932264["Module: packages/web"]
  mod_packages_web_932264 -.-> file_packages_web_src_api_ts_39b48c["api.ts (713L)"]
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

- `packages/web/src/api.ts` (713 LOC, PR 7.029) — exports `VaultListItem`, `GraphStats`, `GraphNode`, `GraphEdge` [^1]
- `packages/web/src/i18n.tsx` (684 LOC, PR 4.853) — exports `Locale`, `I18nKey` [^2]
- `packages/web/src/components/MermaidDiagram.tsx` (261 LOC, PR 1.351) — exports `MermaidDiagram`
- `packages/web/src/components/MarkdownContent.tsx` (452 LOC, PR 1.317) — exports `MarkdownContent`
- `packages/web/src/App.tsx` (903 LOC, PR 1.182) — exports `App`

## Sources & Citations

- [^1] packages/web/src/api.ts | lines 1-75 (PR 7.029) | "Exports VaultListItem, GraphStats, GraphNode, GraphEdge, KnowledgeGraph (713 LOC)"
- [^2] packages/web/src/i18n.tsx | lines 1-75 (PR 4.853) | "Exports Locale, I18nKey (684 LOC)"
