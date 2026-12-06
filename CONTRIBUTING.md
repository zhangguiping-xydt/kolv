# Contributing to Kolv

Thanks for your interest in **Kolv** — the local-first AI Knowledge Compiler! We love pull requests of all sizes, especially new **Source Ingestors**, **Compilation Schemas**, and **UI refinements**.

## Development Setup

Requires **Node.js >= 22.13** (built-in unflagged `node:sqlite`) and **pnpm 9**.

```bash
pnpm install
pnpm build
pnpm test

# Run the local server + built-in demo vaults (http://127.0.0.1:4789)
pnpm serve

# Or run Vite HMR frontend dev server alongside the API server
pnpm dev
```

## High-Impact Ways to Contribute

### 1. Add a New Source Ingestor (`packages/core/src/ingestors.ts`)
We want Kolv to compile knowledge from anywhere:
- ArXiv papers, Podcasts (RSS/transcripts), Notion exports, Feishu/Lark Docs, Confluence, WeChat articles, Twitter/X threads, Slack channels.
- Add a clean `ingest<Source>()` function returning an `IngestedSource` with deterministic `contentHash`, structured text, and precise location metadata for citation pinning.

### 2. Add a Domain Compilation Schema (`packages/core/src/llm.ts`)
Help Kolv tailor wiki structure for new workflows (e.g., `research-paper`, `investment-memo`, `team-sop`, `worldbuilding`).

### 3. Improve Retrieval & Contradiction Detection (`packages/core/src/index-db.ts`)
Keep our golden rule: **zero Docker and zero mandatory external databases**, with plain Markdown always remaining the single source of truth.

## Pull Request Guidelines

- Run `pnpm build && pnpm test` before opening a PR.
- Keep commits focused and descriptive (`feat:`, `fix:`, `docs:`).
- For UI changes, attach a quick screenshot or GIF of the affected view.
