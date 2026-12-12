---
kolvHash: 030d61beeae06051cb225b613785af5056fb1a89333c8649bfba748fb317eef5
title: "Module: packages/cli"
category: Modules
tags: [module, mermaid, kolv, packagescli]
summary: "packages/cli (kolv): 2 files, 2349 LOC, exports getMcpEntry, ServerOptions, startKolvServer."
updatedAt: "2026-12-12T07:52:57.161Z"
sources: [/home/runner/work/kolv/kolv, packages/cli/src/server.ts, packages/cli/src/index.ts]
---

# Module: packages/cli (kolv)

Core subsystem of [[kolv-architecture|kolv Architecture]] spanning **2 files** (**2,349 LOC**, PageRank centrality **4.154**). [^1]

## Module Dependency Map

```mermaid
flowchart LR
  mod_packages_cli_60cb0a["Module: packages/cli"]
  mod_packages_cli_60cb0a --> out_packages_mcp_3212d4["packages/mcp"]
  mod_packages_cli_60cb0a -.-> file_packages_cli_src_server_ts_e2600c["server.ts (1602L)"]
  mod_packages_cli_60cb0a -.-> file_packages_cli_src_index_ts_2fb448["index.ts (747L)"]
```

## Architectural Boundaries

- **Entrypoints**: `packages/cli/src/server.ts`, `packages/cli/src/index.ts`
- **Depends On**: [[kolv-packages-mcp|packages/mcp]]
- **Depended By**: Top-level surface / entrypoint
- **HTTP / API Routes**: `/api/env-status`, `/api/credentials`

## Exported Public Interface

- `getMcpEntry`
- `ServerOptions`
- `startKolvServer`
- `withVaultWriteLock`

## Key Files (PageRank Ordered)

- `packages/cli/src/server.ts` (1602 LOC, PR 3.348) — exports `getMcpEntry`, `ServerOptions`, `startKolvServer`, `withVaultWriteLock` [^1]
- `packages/cli/src/index.ts` (747 LOC, PR 0.806) [^2]

## Sources & Citations

- [^1] packages/cli/src/server.ts | lines 1-75 (PR 3.348) | "Exports getMcpEntry, ServerOptions, startKolvServer, withVaultWriteLock (1602 LOC)"
- [^2] packages/cli/src/index.ts | lines 1-75 (PR 0.806) | "Core module file (747 LOC)"
