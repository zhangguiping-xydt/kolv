<div align="center">

# Kolv

**The Local-First AI Knowledge Compiler**

Turn messy PDFs, web pages, notes, and Git codebases into a self-evolving, Obsidian-compatible Markdown Wiki & MCP Brain — with Git-style diff review, contradiction detection, and live knowledge graphs.

[English](./README.md) · [中文文档](./README_zh.md)

</div>

---

## Why Kolv?

- **Traditional RAG forgets to compound.** It chunks raw files and re-synthesizes answers from scratch on every prompt.
- **Manual PKM burns you out.** Almost everyone abandons Obsidian/Notion vaults once organizing takes more effort than learning.
- **AI Agents suffer from amnesia.** Switching between Claude Code, Cursor, and Codex means repeating architecture decisions and past lessons over and over.

**Kolv compiles raw knowledge into durable, interlinked Markdown pages** — readable by humans (100% Obsidian-compatible) and queryable by any AI Agent via built-in **MCP**.

## Key Features

- **Dual-Mode Compiler**: Works equally well for **Personal Knowledge Vaults** (papers, articles, notes) and **Living Codebase Wikis** (architecture, module maps, ADRs, gotchas).
- **Git-Style Diff Review & Contradiction Detection**: AI never silently overwrites your notes. Every proposed edit lands in the Review Inbox with split diffs, inline source citations, and contradiction alerts — one-click **Accept & Commit** or **Reject**.
- **100% Plain Markdown + Zero External Databases**: Pure `.md` files with `[[wikilinks]]`, Git snapshots, and built-in Node SQLite (`FTS5` + graph index). No Docker, no Neo4j, no vendor lock-in.
- **Native MCP Server**: Connect Claude Code, Cursor, Codex, or Antigravity in one click to search, traverse the knowledge graph, and propose new learnings back into your vault.
- **Zero-Friction Onboarding**: Includes pre-compiled interactive demo vaults so you can explore the Knowledge Graph, Diff Review, and Cited Q&A immediately — no API key required.

## Quick Start

```bash
# Install dependencies & build
pnpm install
pnpm build

# Launch the local web UI with built-in interactive demo vaults
pnpm serve

# Or use the CLI directly
npx kolv init ./my-vault --schema personal
npx kolv compile ./raw-notes ./my-repo
npx kolv serve
npx kolv mcp
```

## Architecture

```text
kolv/
├── packages/
│   ├── core/   # Knowledge compiler, codebase scanner, SQLite FTS5/graph index, Git diff gate
│   ├── mcp/    # Standard stdio MCP server for Claude Code / Cursor / Codex / Antigravity
│   ├── cli/    # CLI (init, compile, review, search, serve, mcp) + local HTTP/SSE API server
│   └── web/    # Dark-mode flagship Web UI (Graph, Wiki Editor, Diff Review Inbox, Q&A)
```

## License

MIT
