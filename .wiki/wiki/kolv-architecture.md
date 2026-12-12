---
kolvHash: 60a2dc5d2b230acf3dabccbe320090b33f29e030c0af3d5c4c04bc669567ed28
title: kolv Architecture
category: Architecture
tags: [codebase, architecture, mermaid, kolv]
summary: "> **Private repos can't go to cloud DeepWiki. `CLAUDE.md` rots after every sprint. Stateless RAG blends outdated docs with new ones. Notes you never connect to your AI turn into a graveyard.** (42 files, 6 modules)."
updatedAt: "2026-12-12T07:52:57.161Z"
sources: [/home/runner/work/kolv/kolv]
---

# kolv — Living Architecture

<!-- kolv-metrics: files=42 modules=6 -->
## Overview (项目简介)

> **Private repos can't go to cloud DeepWiki. `CLAUDE.md` rots after every sprint. Stateless RAG blends outdated docs with new ones. Notes you never connect to your AI turn into a graveyard.**

- **100% Local Private DeepWiki & Multi-Source Compiler**: Drag in PDFs, folders, URLs, GitHub PRs, YouTube/Bilibili videos, local Git repos, or Claude Code / Codex chat logs (automatically redacting API keys, passwords, and server IPs) to compile clean, linked Markdown pages with PageRank reading paths and Mermaid architecture diagrams. - **Git-Style Contradiction & Drift Gate**: Clean updates auto-merge into your wiki; conflicting claims pause in the **Diff Review Inbox** with side-by-side contradiction cards and one-click Git snapshots. `kolv drift` maps `git diff` straight to stale wiki pages. - **Interactive Line-Level Citation Pinning**: Hover inline `[^1]` badges for instant evidence previews, click to pin the matching source card, and expand **Peek source** to inspect real line-numbered local source files right inside the UI. - **Use Your Knowledge Everywhere (`Use & Connect AI`)**: - **For any chat AI (writing, research, planning)**: Assemble a token-budgeted **Context Pack** (cutting up to 85%–99% context bloat) and copy it in 1 click into ChatGPT, Claude, Gemini, or Doubao. - **For coding agents**: **Auto-Attach Project** configures MCP and managed rules for Claude, Cursor and Codex.

Repository snapshot: **42 source files** (**22,645 LOC**) across **6 modules** and **2 static cross-module edges**. [^1]

## System Dependency Topology

```mermaid
flowchart TD
  subgraph Repo["kolv Architecture"]
    mod_packages_core_e27f3f["packages/core (@kolv/core) · 20 files"]
    mod_packages_web_932264["packages/web (@kolv/web) · 14 files"]
    mod_packages_cli_60cb0a["packages/cli (kolv) · 2 files"]
    mod_apps_desktop_a98dfc["apps/desktop (@kolv/desktop) · 3 files"]
    mod_packages_mcp_3212d4["packages/mcp (@kolv/mcp) · 1 file"]
    mod_scripts_8c5967["scripts · 2 files"]
  end
  mod_packages_cli_60cb0a --> mod_packages_mcp_3212d4
  mod_packages_mcp_3212d4 --> mod_packages_core_e27f3f
```

## Execution & Module Interaction Flow

```mermaid
sequenceDiagram
  participant mod_packages_core_e27f3f as @kolv/core
  participant mod_packages_web_932264 as @kolv/web
  participant mod_packages_cli_60cb0a as kolv
  participant mod_apps_desktop_a98dfc as @kolv/desktop
  mod_packages_core_e27f3f->>mod_packages_web_932264: delegate workflow
  mod_packages_web_932264->>mod_packages_cli_60cb0a: delegate workflow
  mod_packages_cli_60cb0a->>mod_apps_desktop_a98dfc: delegate workflow
```

## Core Modules (Ranked by PageRank Centrality)

- [[kolv-packages-core|packages/core]] (20 files, 12287 LOC, PR 74.034) · exports `VaultSchema`, `LLMProvider`, `KolvConfig`, `Citation`
- [[kolv-packages-web|packages/web]] (14 files, 7273 LOC, PR 28.069) · exports `VaultListItem`, `GraphStats`, `GraphNode`, `GraphEdge`
- [[kolv-packages-cli|packages/cli]] (2 files, 2349 LOC, PR 4.154) · exports `getMcpEntry`, `ServerOptions`, `startKolvServer`, `withVaultWriteLock` · depends on `packages/mcp`
- [[kolv-apps-desktop|apps/desktop]] (3 files, 43 LOC, PR 2.718) · exports `run`
- [[kolv-packages-mcp|packages/mcp]] (1 files, 576 LOC, PR 1.748) · exports `createKolvMcpServer`, `startKolvMcpStdio` · depends on `packages/core`

See also [[kolv-reading-guide|Recommended Reading Path & Engineering History]] for top-centrality entrypoints. [^2]

## Sources & Citations

- [^1] kolv | packages/cli/package.json | "42 source files (22,645 LOC) across 6 modules with 2 static dependency edges."
- [^2] packages/core/src/types.ts | PageRank 13.5 | "Core hub exporting VaultSchema, LLMProvider, KolvConfig"
