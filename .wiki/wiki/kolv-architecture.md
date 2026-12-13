---
kolvHash: 5d6ea9ba7757c84bbb057e0e967dd5c713d664df009497b886aca18d3788b2db
title: kolv Architecture
category: Architecture
tags: [codebase, architecture, mermaid, kolv]
summary: "> **Private repos can't go to cloud DeepWiki. `CLAUDE.md` rots after every sprint. Stateless RAG blends outdated docs with new ones. Notes you never connect to your AI turn into a graveyard.** (105 files, 7 modules)."
updatedAt: "2026-12-13T16:28:05.253Z"
sources: [/home/runner/work/kolv/kolv]
---

# kolv — Living Architecture

<!-- kolv-metrics: files=105 modules=7 -->
## Overview (项目简介)

> **Private repos can't go to cloud DeepWiki. `CLAUDE.md` rots after every sprint. Stateless RAG blends outdated docs with new ones. Notes you never connect to your AI turn into a graveyard.**

- **100% Local Private DeepWiki & Multi-Source Compiler**: Drag in PDFs, folders, URLs, GitHub PRs, YouTube/Bilibili videos, local Git repos, or Claude Code / Codex chat logs (automatically redacting API keys, passwords, and server IPs) to compile clean, linked Markdown pages with PageRank reading paths and Mermaid architecture diagrams. - **Git-Style Contradiction & Drift Gate**: Clean updates auto-merge into your wiki; conflicting claims pause in the **Diff Review Inbox** with side-by-side contradiction cards and one-click Git snapshots. `kolv drift` maps `git diff` straight to stale wiki pages. - **Interactive Line-Level Citation Pinning**: Hover inline `[^1]` badges for instant evidence previews, click to pin the matching source card, and expand **Peek source** to inspect real line-numbered local source files right inside the UI. - **Use Your Knowledge Everywhere (`Use & Connect AI`)**: - **For any chat AI (writing, research, planning)**: Assemble a token-budgeted **Context Pack** (cutting up to 85%–99% context bloat) and copy it in 1 click into ChatGPT, Claude, Gemini, or Doubao. - **For coding agents**: **Auto-Attach Project** configures MCP and managed rules for Claude, Cursor and Codex.

Repository snapshot: **105 source files** (**33,417 LOC**) across **7 modules** and **2 static cross-module edges**. [^1]

## System Dependency Topology

```mermaid
flowchart TD
  subgraph Repo["kolv Architecture"]
    mod_packages_core_e27f3f["packages/core (@kolv/core) · 35 files"]
    mod_scripts_ab_7fb4de["scripts/ab · 45 files"]
    mod_packages_web_932264["packages/web (@kolv/web) · 16 files"]
    mod_packages_cli_60cb0a["packages/cli (kolv) · 2 files"]
    mod_scripts_8c5967["scripts · 3 files"]
    mod_apps_desktop_a98dfc["apps/desktop (@kolv/desktop) · 3 files"]
    mod_packages_mcp_3212d4["packages/mcp (@kolv/mcp) · 1 file"]
  end
  mod_packages_cli_60cb0a --> mod_packages_mcp_3212d4
  mod_packages_mcp_3212d4 --> mod_packages_core_e27f3f
```

## Execution & Module Interaction Flow

```mermaid
sequenceDiagram
  participant mod_packages_core_e27f3f as @kolv/core
  participant mod_scripts_ab_7fb4de as scripts/ab
  participant mod_packages_web_932264 as @kolv/web
  participant mod_packages_cli_60cb0a as kolv
  mod_packages_core_e27f3f->>mod_scripts_ab_7fb4de: delegate workflow
  mod_scripts_ab_7fb4de->>mod_packages_web_932264: delegate workflow
  mod_packages_web_932264->>mod_packages_cli_60cb0a: delegate workflow
```

## Core Modules (Ranked by PageRank Centrality)

- [[kolv-packages-core|packages/core]] (35 files, 16657 LOC, PR 116.921) · exports `VaultSchema`, `LLMProvider`, `KolvConfig`, `Citation`
- [[kolv-scripts-ab|scripts/ab]] (45 files, 5256 LOC, PR 50.433) · exports `read`, `plan`, `policy`, `lesson`
- [[kolv-packages-web|packages/web]] (16 files, 7891 LOC, PR 26.12) · exports `VaultListItem`, `GraphStats`, `GraphNode`, `GraphEdge`
- [[kolv-packages-cli|packages/cli]] (2 files, 2734 LOC, PR 3.201) · exports `getMcpEntry`, `ServerOptions`, `startKolvServer`, `withVaultWriteLock` · depends on `packages/mcp`
- [[kolv-scripts|scripts]] (3 files, 197 LOC, PR 2.757) · exports `digest_of`, `install_weights`, `install`

See also [[kolv-reading-guide|Recommended Reading Path & Engineering History]] for top-centrality entrypoints. [^2]

## Sources & Citations

- [^1] kolv | packages/cli/package.json | "105 source files (33,417 LOC) across 7 modules with 2 static dependency edges."
- [^2] packages/core/src/types.ts | PageRank 13.5 | "Core hub exporting VaultSchema, LLMProvider, KolvConfig"
