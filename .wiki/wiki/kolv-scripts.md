---
kolvHash: dde44d928c837a3ebfc8d2e1fa7f277ddf04a9caaf1441269ecdc17d8269ae23
title: "Module: scripts"
category: Modules
tags: [module, mermaid, kolv, scripts]
summary: "scripts: 3 files, 197 LOC, exports digest_of, install_weights, install."
updatedAt: "2026-12-13T16:28:05.253Z"
sources: [/home/runner/work/kolv/kolv, scripts/setup-semantic.py, scripts/benchmark.mjs]
---

# Module: scripts

Core subsystem of [[kolv-architecture|kolv Architecture]] spanning **3 files** (**197 LOC**, PageRank centrality **2.757**). [^1]

## Module Dependency Map

```mermaid
flowchart LR
  mod_scripts_8c5967["Module: scripts"]
  mod_scripts_8c5967 -.-> file_scripts_setup_semantic_py_90a44e["setup-semantic.py (80L)"]
  mod_scripts_8c5967 -.-> file_scripts_benchmark_mjs_950c7f["benchmark.mjs (91L)"]
  mod_scripts_8c5967 -.-> file_scripts_stage_cli_bundle_mjs_8ac820["stage-cli-bundle.mjs (26L)"]
```

## Architectural Boundaries

- **Entrypoints**: `scripts/setup-semantic.py`, `scripts/benchmark.mjs`
- **Depends On**: Leaf module (no internal workspace dependencies)
- **Depended By**: Top-level surface / entrypoint

## Exported Public Interface

- `digest_of`
- `install_weights`
- `install`

## Key Files (PageRank Ordered)

- `scripts/setup-semantic.py` (80 LOC, PR 1.519) — exports `digest_of`, `install_weights`, `install` [^1]
- `scripts/benchmark.mjs` (91 LOC, PR 0.619) [^2]
- `scripts/stage-cli-bundle.mjs` (26 LOC, PR 0.619)

## Sources & Citations

- [^1] scripts/setup-semantic.py | lines 1-75 (PR 1.519) | "Exports digest_of, install_weights, install (80 LOC)"
- [^2] scripts/benchmark.mjs | lines 1-75 (PR 0.619) | "Core module file (91 LOC)"
