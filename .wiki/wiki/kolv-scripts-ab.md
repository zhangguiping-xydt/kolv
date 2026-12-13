---
kolvHash: b5675f4aab6874c99a61c79bf179bd77381bb88c79684c8ec5fc4b0106de816b
title: "Module: scripts/ab"
category: Modules
tags: [module, mermaid, kolv, scriptsab]
summary: "scripts/ab: 45 files, 5256 LOC, exports read, plan, policy."
updatedAt: "2026-12-13T16:28:05.253Z"
sources: [/home/runner/work/kolv/kolv, scripts/ab/history/native.py, scripts/ab/score.py]
---

# Module: scripts/ab

Core subsystem of [[kolv-architecture|kolv Architecture]] spanning **45 files** (**5,256 LOC**, PageRank centrality **50.433**). [^1]

## Module Dependency Map

```mermaid
flowchart LR
  mod_scripts_ab_7fb4de["Module: scripts/ab"]
  mod_scripts_ab_7fb4de -.-> file_scripts_ab_history_native_py_e39e96["native.py (268L)"]
  mod_scripts_ab_7fb4de -.-> file_scripts_ab_score_py_04ac01["score.py (283L)"]
  mod_scripts_ab_7fb4de -.-> file_scripts_ab_suite_py_88e55a["suite.py (185L)"]
  mod_scripts_ab_7fb4de -.-> file_scripts_ab_history_native_sc_531b79["native_score.py (207L)"]
```

## Architectural Boundaries

- **Entrypoints**: `scripts/ab/history/native.py`, `scripts/ab/score.py`
- **Depends On**: Leaf module (no internal workspace dependencies)
- **Depended By**: Top-level surface / entrypoint

## Exported Public Interface

- `read`
- `plan`
- `policy`
- `lesson`
- `prepare`
- `counters`
- `run`
- `pair`
- `retrieval`
- `replay`
- `merged`
- `change`
- `compare`
- `summarize`

## Key Files (PageRank Ordered)

- `scripts/ab/history/native.py` (268 LOC, PR 3.019) — exports `read`, `plan`, `policy`, `lesson` [^1]
- `scripts/ab/score.py` (283 LOC, PR 3.019) — exports `read`, `retrieval`, `replay`, `merged` [^2]
- `scripts/ab/suite.py` (185 LOC, PR 3.019) — exports `save`, `sha`, `download`, `cases`
- `scripts/ab/history/native_score.py` (207 LOC, PR 2.419) — exports `read`, `validate`, `audit`, `totals`
- `scripts/ab/paired.py` (284 LOC, PR 2.419) — exports `command`, `usage`, `diff`, `plan`

## Sources & Citations

- [^1] scripts/ab/history/native.py | lines 1-75 (PR 3.019) | "Exports read, plan, policy, lesson, prepare (268 LOC)"
- [^2] scripts/ab/score.py | lines 1-75 (PR 3.019) | "Exports read, retrieval, replay, merged, change (283 LOC)"
