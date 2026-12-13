---
kolvHash: 2c5166cab908ae21264b8d4cb1c3586fd17d0bcc9c7652708a08623c260c8fd7
title: "Module: packages/cli"
category: Modules
tags: [module, mermaid, kolv, packagescli]
summary: "packages/cli (kolv): 2 files, 2734 LOC, exports getMcpEntry, ServerOptions, startKolvServer."
updatedAt: "2026-12-13T16:28:05.253Z"
sources: [/home/runner/work/kolv/kolv, packages/cli/src/server.ts, packages/cli/src/index.ts]
---

# Module: packages/cli (kolv)

Core subsystem of [[kolv-architecture|kolv Architecture]] spanning **2 files** (**2,734 LOC**, PageRank centrality **3.201**). [^1]

## Module Dependency Map

```mermaid
flowchart LR
  mod_packages_cli_60cb0a["Module: packages/cli"]
  mod_packages_cli_60cb0a --> out_packages_mcp_3212d4["packages/mcp"]
  mod_packages_cli_60cb0a -.-> file_packages_cli_src_server_ts_e2600c["server.ts (1701L)"]
  mod_packages_cli_60cb0a -.-> file_packages_cli_src_index_ts_2fb448["index.ts (1033L)"]
```

## Architectural Boundaries

- **Entrypoints**: `packages/cli/src/server.ts`, `packages/cli/src/index.ts`
- **Depends On**: `packages/mcp`
- **Depended By**: Top-level surface / entrypoint
- **HTTP / API Routes**: `/api/env-status`

## Exported Public Interface

- `getMcpEntry`
- `ServerOptions`
- `startKolvServer`
- `withVaultWriteLock`

## Key Files (PageRank Ordered)

- `packages/cli/src/server.ts` (1701 LOC, PR 2.582) — exports `getMcpEntry`, `ServerOptions`, `startKolvServer`, `withVaultWriteLock` [^1]
- `packages/cli/src/index.ts` (1033 LOC, PR 0.619) [^2]

## Sources & Citations

- [^1] packages/cli/src/server.ts | lines 1-75 (PR 2.582) | "Exports getMcpEntry, ServerOptions, startKolvServer, withVaultWriteLock (1701 LOC)"
- [^2] packages/cli/src/index.ts | lines 1-75 (PR 0.619) | "Core module file (1033 LOC)"
