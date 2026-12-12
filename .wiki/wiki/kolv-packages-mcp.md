---
kolvHash: 577bab5fb204e8b9e4f88e1588918d471be78b6de967e61de90cfb4ef7c4f2ba
title: "Module: packages/mcp"
category: Modules
tags: [module, mermaid, kolv, packagesmcp]
summary: "packages/mcp (@kolv/mcp): 1 files, 576 LOC, exports createKolvMcpServer, startKolvMcpStdio."
updatedAt: "2026-12-12T07:52:57.161Z"
sources: [/home/runner/work/kolv/kolv, packages/mcp/src/index.ts]
---

# Module: packages/mcp (@kolv/mcp)

Core subsystem of [[kolv-architecture|kolv Architecture]] spanning **1 files** (**576 LOC**, PageRank centrality **1.748**). [^1]

## Module Dependency Map

```mermaid
flowchart LR
  mod_packages_mcp_3212d4["Module: packages/mcp"]
  in_packages_cli_60cb0a["packages/cli"] --> mod_packages_mcp_3212d4
  mod_packages_mcp_3212d4 --> out_packages_core_e27f3f["packages/core"]
  mod_packages_mcp_3212d4 -.-> file_packages_mcp_src_index_ts_5deaef["index.ts (576L)"]
```

## Architectural Boundaries

- **Entrypoints**: `packages/mcp/src/index.ts`
- **Depends On**: [[kolv-packages-core|packages/core]]
- **Depended By**: [[kolv-packages-cli|packages/cli]]

## Exported Public Interface

- `createKolvMcpServer`
- `startKolvMcpStdio`

## Key Files (PageRank Ordered)

- `packages/mcp/src/index.ts` (576 LOC, PR 1.748) — exports `createKolvMcpServer`, `startKolvMcpStdio` [^1]

## Sources & Citations

- [^1] packages/mcp/src/index.ts | lines 1-75 (PR 1.748) | "Exports createKolvMcpServer, startKolvMcpStdio (576 LOC)"
