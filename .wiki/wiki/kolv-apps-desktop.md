---
kolvHash: 9d1f24894bfd6914059ded9487d99f4b9c6ed6b51f9c5d2e4ecd665f644933b1
title: "Module: apps/desktop"
category: Modules
tags: [module, mermaid, kolv, appsdesktop]
summary: "apps/desktop (@kolv/desktop): 3 files, 43 LOC, exports run."
updatedAt: "2026-12-12T07:52:57.161Z"
sources: [/home/runner/work/kolv/kolv, apps/desktop/src-tauri/src/main.rs]
---

# Module: apps/desktop (@kolv/desktop)

Core subsystem of [[kolv-architecture|kolv Architecture]] spanning **3 files** (**43 LOC**, PageRank centrality **2.718**). [^1]

## Module Dependency Map

```mermaid
flowchart LR
  mod_apps_desktop_a98dfc["Module: apps/desktop"]
  mod_apps_desktop_a98dfc -.-> file_apps_desktop_src_tauri_src_l_42caba["lib.rs (33L)"]
  mod_apps_desktop_a98dfc -.-> file_apps_desktop_src_tauri_build_2c3a5e["build.rs (4L)"]
  mod_apps_desktop_a98dfc -.-> file_apps_desktop_src_tauri_src_m_981e94["main.rs (6L)"]
```

## Architectural Boundaries

- **Entrypoints**: `apps/desktop/src-tauri/src/main.rs`
- **Depends On**: Leaf module (no internal workspace dependencies)
- **Depended By**: Top-level surface / entrypoint

## Exported Public Interface

- `run`

## Key Files (PageRank Ordered)

- `apps/desktop/src-tauri/src/lib.rs` (33 LOC, PR 1.106) — exports `run` [^1]
- `apps/desktop/src-tauri/build.rs` (4 LOC, PR 0.806) [^2]
- `apps/desktop/src-tauri/src/main.rs` (6 LOC, PR 0.806)

## Sources & Citations

- [^1] apps/desktop/src-tauri/src/lib.rs | lines 1-33 (PR 1.106) | "Exports run (33 LOC)"
- [^2] apps/desktop/src-tauri/build.rs | lines 1-4 (PR 0.806) | "Core module file (4 LOC)"
