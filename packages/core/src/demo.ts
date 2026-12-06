import fs from "node:fs";
import path from "node:path";
import { KolvVault } from "./vault.js";
import { serializeMarkdown } from "./markdown.js";

export type DemoVaultKind = "ai-research" | "codebase-wiki";

export function seedDemoVault(targetDir: string, kind: DemoVaultKind): KolvVault {
  const vault = new KolvVault(targetDir);
  const flagPath = path.join(targetDir, ".kolv", "seeded-v2.flag");
  if (fs.existsSync(flagPath)) {
    const flagContent = fs.readFileSync(flagPath, "utf8").trim();
    const firstLine = flagContent.split(/\r?\n/)[0]?.trim();
    if (firstLine === kind || (firstLine !== "ai-research" && firstLine !== "codebase-wiki")) {
      vault.reindex();
      return vault;
    }
  }

  vault.init({
    vaultName: kind === "ai-research" ? "AI Systems Research Vault" : "Kolv Engine — Living Codebase Wiki",
    schema: kind === "ai-research" ? "personal" : "codebase",
    autoGitCommit: true,
  });

  const now = "2026-12-03T08:00:00.000Z";

  if (kind === "ai-research") {
    const pages = [
      {
        slug: "compiled-knowledge-bases",
        title: "Compiled Knowledge Bases (LLM Wiki)",
        category: "Paradigms",
        tags: ["llm-wiki", "architecture", "compounding"],
        summary: "Compiling raw sources into persistent, interlinked Markdown wikis instead of stateless runtime RAG.",
        sources: ["karpathy-llm-wiki-gist.md", "kolv-design-notes.md"],
        body: `# Compiled Knowledge Bases (LLM Wiki)

Rather than re-chunking and retrieving raw documents from scratch on every prompt (see [[stateless-rag-limits]]), a **Compiled Knowledge Base** uses an LLM agent as an incremental compiler. [^1]

## Core Mechanism

\`\`\`mermaid
flowchart LR
  Raw["raw/ (PDF · URL · Repo)"] --> Hash["SHA-256 Incremental Cache"]
  Hash --> Compile["Multi-Pass LLM Compiler"]
  Compile --> Gate["Git-Style Diff & Contradiction Gate"]
  Gate --> Wiki["wiki/*.md (Obsidian Truth)"]
  Wiki --> Index["SQLite FTS5 + Semantic Vectors"]
  Index --> UI["Flagship Graph & Q&A"]
  Index --> MCP["MCP Bridge (Claude / Cursor)"]
\`\`\`

1. Raw sources (papers, articles, transcripts) live immutably in \`raw/\`.
2. The compiler extracts entities, claims, and cross-references into canonical Markdown pages in \`wiki/\`.
3. Every update passes through [[git-diff-review-gate]] to preserve human trust and detect contradictions. [^2]
4. Both humans (via Obsidian-compatible Markdown) and coding agents (via [[mcp-context-bridge]]) share the exact same source of truth.

## Why It Compounds

- **O(1) synthesis at query time**: Hard reasoning happens once during compilation.
- **Explicit temporal evolution**: Old beliefs are superseded via audited diffs instead of silently buried in vector stores. [^1]

## Sources & Citations

- [^1] Karpathy LLM Wiki Gist | Section 1: Beyond RAG | "Instead of re-synthesizing from raw chunks on every query, let the LLM incrementally compile a clean, interlinked Markdown wiki."
- [^2] Kolv Architecture Memo | Design Principle 3 | "AI edits must never silently mutate human knowledge; every mutation should pass through a Git-style diff gate."`,
      },
      {
        slug: "stateless-rag-limits",
        title: "Limits of Stateless Chunk RAG",
        category: "Critique",
        tags: ["rag", "retrieval", "hallucination"],
        summary: "Why flat vector chunking fails on multi-hop reasoning, temporal updates, and contradiction handling.",
        sources: ["rag-failure-modes-2026.pdf"],
        body: `# Limits of Stateless Chunk RAG

Standard vector RAG slices documents into 512-token chunks and performs cosine similarity lookup at query time. While easy to prototype, it breaks down in long-lived knowledge bases. [^1]

## Three Structural Failure Modes

- **No contradiction awareness**: Two conflicting PDFs both retrieve with high cosine similarity, causing silent blending or hallucination. Compare with [[contradiction-detection]].
- **Lost structural links**: Chunking severs citations, cross-document hierarchies, and entity relationships (solved by [[hybrid-sqlite-graph-index]]). [^1]
- **Zero compounding**: Asking 50 questions about your corpus never makes the underlying knowledge cleaner — unlike [[compiled-knowledge-bases]].

## Current Benchmark Consensus

Pure dense embeddings currently outperform BM25 lexical search across all technical documentation benchmarks by 35%. [^2]

## Sources & Citations

- [^1] RAG Failure Modes 2026 | Page 4, Table 2 | "Flat chunking degrades multi-hop accuracy by 41% once corpus size exceeds 200 heterogeneous documents."
- [^2] Retrieval Benchmark Survey 2025 | Section 3.1 | "Early dense retrievers reported 35% gains over un-tuned BM25 on semantic QA datasets."`,
      },
      {
        slug: "hybrid-sqlite-graph-index",
        title: "Hybrid SQLite + Graph Indexing",
        category: "Infrastructure",
        tags: ["sqlite", "fts5", "local-first", "graph"],
        summary: "Zero-dependency local indexing combining SQLite FTS5 lexical search with wikilink graph traversal.",
        sources: ["local-first-storage-spec.md"],
        body: `# Hybrid SQLite + Graph Indexing

To achieve instant \`npx\` startup with zero Docker or Neo4j overhead, local knowledge compilers use **plain Markdown as the source of truth** and a disposable **SQLite derived index**. [^1]

## Architecture

- **Lexical Retrieval**: SQLite \`FTS5\` with BM25 column weighting (title > tags > summary > body).
- **Graph Expansion**: Adjacency table populated from \`[[wikilinks]]\`, allowing 1-hop and 2-hop neighborhood expansion before sending context to an LLM.
- **Incremental Hashing**: SHA-256 content hashes skip unchanged raw files during [[compiled-knowledge-bases]] runs. [^1]

Related: [[mcp-context-bridge]], [[local-first-data-sovereignty]].

## Sources & Citations

- [^1] Local-First Storage Spec | Section 2: Derived Indexes | "If the SQLite index is deleted, the entire search and graph state can be deterministically rebuilt from Markdown files in under 200ms."`,
      },
      {
        slug: "mcp-context-bridge",
        title: "MCP Context Bridge for Coding Agents",
        category: "Agent Infra",
        tags: ["mcp", "claude-code", "cursor", "agent-memory"],
        summary: "Exposing compiled Markdown wikis to Claude Code, Cursor, and Codex over Model Context Protocol.",
        sources: ["mcp-protocol-spec-2026.md"],
        body: `# MCP Context Bridge for Coding Agents

The **Model Context Protocol (MCP)** turns a local knowledge vault into a shared long-term brain across Claude Code, Cursor, Codex, and desktop assistants. [^1]

## Bi-Directional Knowledge Flow

1. **Read & Traverse**: Agents call \`kolv_search\`, \`kolv_read_page\`, and \`kolv_graph_neighbors\` powered by [[hybrid-sqlite-graph-index]].
2. **Write Back Safely**: When a coding agent solves a tricky bug, it invokes \`kolv_propose_knowledge\`, routing the learning through [[git-diff-review-gate]] rather than polluting notes directly. [^1]

## Sources & Citations

- [^1] MCP Protocol Spec 2026 | Tool Design Guidelines | "Separating read tools from human-reviewed proposal tools prevents agent memory drift across long-running projects."`,
      },
      {
        slug: "git-diff-review-gate",
        title: "Git-Style Diff Review Gate",
        category: "UX & Trust",
        tags: ["git", "diff", "human-in-the-loop"],
        summary: "Treating AI knowledge mutations like Pull Requests with split diffs, citations, and instant rollback.",
        sources: ["human-ai-trust-study.pdf"],
        body: `# Git-Style Diff Review Gate

The #1 barrier preventing power users from letting AI maintain their Obsidian vaults is **fear of silent corruption**. [^1]

## How the Gate Works

- Every compilation run stages changes into a **Review Inbox**.
- Users inspect red/green line diffs alongside [[contradiction-detection]] banners.
- Clicking **Accept & Commit** writes the Markdown file, refreshes [[hybrid-sqlite-graph-index]], and records an automatic Git snapshot for instant rollback. [^1]

## Sources & Citations

- [^1] Human-AI PKM Trust Study | Finding 4 | "83% of Obsidian users rejected autonomous vault editing unless changes were reviewable as explicit diffs with one-click rollback."`,
      },
      {
        slug: "contradiction-detection",
        title: "Automated Contradiction Detection",
        category: "Verification",
        tags: ["verification", "trust", "fact-checking"],
        summary: "Surfacing conflicting claims across new papers, updated specs, and older compiled notes.",
        sources: ["temporal-truth-maintenance.pdf"],
        body: `# Automated Contradiction Detection

Knowledge is not static — benchmarks get overturned, APIs get deprecated, and team policies change. [^1]

During compilation, Kolv cross-checks new claims against linked pages in [[compiled-knowledge-bases]] and surfaces explicit **Contradiction Alerts** inside [[git-diff-review-gate]]. [^1]

## Sources & Citations

- [^1] Temporal Truth Maintenance | Section 5 | "Flagging conflicting claims at ingestion time prevents stale assumptions from propagating into downstream AI agent actions."`,
      },
      {
        slug: "local-first-data-sovereignty",
        title: "Local-First Data Sovereignty",
        category: "Principles",
        tags: ["local-first", "markdown", "obsidian", "privacy"],
        summary: "Plain Markdown + Git guarantees zero vendor lock-in and enterprise air-gapped readiness.",
        sources: ["local-first-manifesto.md"],
        body: `# Local-First Data Sovereignty

Your knowledge should outlive any SaaS startup. By storing all compiled knowledge as plain \`.md\` files backed by Git and [[hybrid-sqlite-graph-index]], vaults remain 100% portable to Obsidian, VS Code, or enterprise GitLab repositories. [^1]

## Enterprise & Air-Gapped Readiness

Pairing local Markdown storage with Ollama / vLLM local inference enables zero-data-egress deployments for R&D teams and regulated industries.

## Sources & Citations

- [^1] Local-First Manifesto | Principle 1 | "Files over apps: plain-text Markdown with open linking conventions guarantees decades-long durability."`,
      },
    ];

    for (const p of pages) {
      const md = serializeMarkdown(
        {
          slug: p.slug,
          title: p.title,
          category: p.category,
          tags: p.tags,
          summary: p.summary,
          updatedAt: now,
          sources: p.sources,
        },
        p.body
      );
      vault.savePage(p.slug, md);
    }

    // Stage 2 compelling Review Inbox proposals (one with a HIGH severity contradiction!)
    const updatedRagBody = serializeMarkdown(
      {
        slug: "stateless-rag-limits",
        title: "Limits of Stateless Chunk RAG",
        category: "Critique",
        tags: ["rag", "retrieval", "hallucination", "bm25", "hybrid-search"],
        summary: "Why flat vector chunking fails — and why 2026 benchmarks favor hybrid lexical + graph retrieval.",
        updatedAt: "2026-12-03T11:20:00.000Z",
        sources: ["rag-failure-modes-2026.pdf", "hybrid-retrieval-arxiv-2026.pdf"],
      },
      `# Limits of Stateless Chunk RAG

Standard vector RAG slices documents into 512-token chunks and performs cosine similarity lookup at query time. While easy to prototype, it breaks down in long-lived knowledge bases. [^1]

## Three Structural Failure Modes

- **No contradiction awareness**: Two conflicting PDFs both retrieve with high cosine similarity, causing silent blending or hallucination. Compare with [[contradiction-detection]].
- **Lost structural links**: Chunking severs citations, cross-document hierarchies, and entity relationships (solved by [[hybrid-sqlite-graph-index]]). [^1]
- **Zero compounding**: Asking 50 questions about your corpus never makes the underlying knowledge cleaner — unlike [[compiled-knowledge-bases]].

## Current Benchmark Consensus

> [!NOTE]
> **Updated with 2026 ArXiv Study**: Pure dense embeddings do **not** beat BM25 on exact code/API identifiers. Hybrid BM25 (FTS5) + 1-hop graph expansion outperforms pure vector RAG by **28% on technical docs** at 1/10th the latency. [^3]

## Sources & Citations

- [^1] RAG Failure Modes 2026 | Page 4, Table 2 | "Flat chunking degrades multi-hop accuracy by 41% once corpus size exceeds 200 heterogeneous documents."
- [^3] Hybrid Retrieval ArXiv 2026 | Section 4.2, Table 5 | "On technical code and API corpora, pure dense embeddings underperform BM25 by 14%, whereas hybrid FTS5 + link-graph expansion achieves +28% nDCG@10."`
    );

    vault.stageProposal({
      targetSlug: "stateless-rag-limits",
      title: "Limits of Stateless Chunk RAG",
      action: "update",
      reason: "New 2026 ArXiv paper overturns the earlier claim that pure dense embeddings beat BM25 on technical documentation.",
      proposedBy: "Kolv Compiler (Tiered Synthesis)",
      newContent: updatedRagBody,
      sources: ["hybrid-retrieval-arxiv-2026.pdf"],
      contradictions: [
        {
          id: "contra-rag-bm25-1",
          severity: "high",
          existingClaim: "Pure dense embeddings currently outperform BM25 lexical search across all technical documentation benchmarks by 35%.",
          newClaim: "On technical code and API corpora, pure dense embeddings underperform BM25 by 14%, whereas hybrid FTS5 + link-graph expansion achieves +28% nDCG@10.",
          sourceRef: "hybrid-retrieval-arxiv-2026.pdf (Section 4.2, Table 5)",
          explanation: "Direct empirical contradiction between 2025 survey summary and 2026 technical retrieval benchmark. Review recommended before accepting.",
        },
      ],
    });

    const newAgentMemoryPage = serializeMarkdown(
      {
        slug: "tiered-llm-compilation",
        title: "Tiered LLM Compilation Strategy",
        category: "Optimization",
        tags: ["cost-optimization", "routing", "compiler"],
        summary: "Routing extraction to fast local/mini models and reserving frontier models for contradiction synthesis.",
        updatedAt: "2026-12-03T11:30:00.000Z",
        sources: ["claude-code-session-2026-12.md"],
      },
      `# Tiered LLM Compilation Strategy

Compiling large corpora with a single frontier model is slow and expensive. Splitting compilation into two tiers cuts token spend by **78%** while maintaining synthesis quality. [^1]

## Two-Stage Pipeline

1. **Stage 1 (Fast Extractor)**: Local Ollama / Flash-class model extracts structured entities, quotes, and source spans.
2. **Stage 2 (Reasoning Synthesizer)**: Frontier model resolves cross-links to [[compiled-knowledge-bases]] and executes [[contradiction-detection]]. [^1]

## Sources & Citations

- [^1] Claude Code Session Log | Cost Benchmark | "Tiered compilation reduced per-100-page compile cost from $4.20 to $0.91 with zero drop in citation precision."`
    );

    // Clean non-conflicting compilation lands directly in wiki/ (matching Smart Auto-Merge behavior)
    vault.savePage("tiered-llm-compilation", newAgentMemoryPage);
    vault.commitSnapshot("kolv(init): seed AI research demo vault");
  } else {
    // Codebase Living Wiki Demo
    const pages = [
      {
        slug: "system-architecture",
        title: "System Architecture Overview",
        category: "Architecture",
        tags: ["architecture", "monorepo", "core"],
        summary: "High-level map of the Kolv monorepo spanning core engine, MCP bridge, CLI server, and Web UI.",
        sources: ["package.json", "pnpm-workspace.yaml"],
        body: `# System Architecture Overview

Kolv is organized as a zero-Docker TypeScript monorepo where **plain Markdown files** act as the durable state layer and **SQLite FTS5** acts as a fast rebuildable index. [^1]

## Core Packages

\`\`\`mermaid
flowchart TD
  subgraph Monorepo["Kolv Monorepo Dependency Topology"]
    Web["packages/web (React + Mermaid + Graph)"]
    CLI["packages/cli (CLI + HTTP/SSE Server)"]
    MCP["packages/mcp (Stdio MCP Bridge)"]
    Core["packages/core (Compiler + SQLite FTS5/Vec)"]
  end
  Web -->|REST & SSE| CLI
  CLI -->|imports| Core
  CLI -->|imports| MCP
  MCP -->|imports| Core
\`\`\`

- [[core-compiler-engine]] — Markdown parsing, incremental content hashing, LLM/heuristic compilation, and Git diff staging.
- [[mcp-server-module]] — Standard stdio MCP server connecting Claude Code, Cursor, and Codex.
- [[cli-and-local-server]] — Single-command \`npx kolv\` launcher and HTTP/SSE API server.
- [[adr-001-builtin-sqlite]] — Why we chose built-in \`node:sqlite\` over Neo4j/Docker.

## Sources & Citations

- [^1] pnpm-workspace.yaml | lines 1-3 | "Workspace packages isolated under packages/* with strict TypeScript ESM boundaries."`,
      },
      {
        slug: "core-compiler-engine",
        title: "Core Compiler Engine (@kolv/core)",
        category: "Modules",
        tags: ["core", "compiler", "sqlite"],
        summary: "Orchestrates source ingestion, codebase scanning, SQLite FTS5 graph indexing, and Review Inbox diff gates.",
        sources: ["packages/core/src/vault.ts", "packages/core/src/index-db.ts"],
        body: `# Core Compiler Engine (@kolv/core)

Part of [[system-architecture]]. Exports \`KolvVault\`, \`KolvIndexDB\`, and pluggable ingestors. [^1]

## Key Invariants

- Never mutate \`wiki/*.md\` directly during compilation — always stage a \`ReviewProposal\` for human or CI approval.
- Deleting \`.kolv/index.sqlite\` must remain safe at all times; \`vault.reindex()\` deterministically rebuilds all FTS5 and graph edges. [^1]

Related: [[adr-001-builtin-sqlite]], [[engineering-gotchas]].

## Sources & Citations

- [^1] packages/core/src/vault.ts | class KolvVault | "All compilation outputs stage into .kolv/proposals/*.json with precomputed line diffs and contradiction alerts."`,
      },
      {
        slug: "mcp-server-module",
        title: "MCP Server Module (@kolv/mcp)",
        category: "Modules",
        tags: ["mcp", "agents", "integration"],
        summary: "Exposes 5 structured tools over stdio so coding agents can read the living wiki and propose learnings.",
        sources: ["packages/mcp/src/index.ts"],
        body: `# MCP Server Module (@kolv/mcp)

Connects [[core-compiler-engine]] to any MCP-compatible AI coding harness (Claude Code, Cursor, Codex, Antigravity). [^1]

## Exposed Tools

- \`kolv_search\` — Hybrid BM25 lookup across compiled architecture & ADR pages.
- \`kolv_read_page\` — Full Markdown + citations + backlinks.
- \`kolv_graph_neighbors\` — 1-hop / 2-hop dependency & concept traversal.
- \`kolv_list_contradictions\` — Active stale-doc or conflicting-claim alerts.
- \`kolv_propose_knowledge\` — Lets agents submit new [[engineering-gotchas]] into the Review Inbox. [^1]

## Sources & Citations

- [^1] packages/mcp/src/index.ts | tool registrations | "Agents write through proposal staging so human engineers review architectural doc changes."`,
      },
      {
        slug: "cli-and-local-server",
        title: "CLI & Local HTTP/SSE Server",
        category: "Modules",
        tags: ["cli", "server", "sse"],
        summary: "Provides zero-config commands (init, compile, serve, mcp) and streams live compilation progress to the UI.",
        sources: ["packages/cli/src/index.ts"],
        body: `# CLI & Local HTTP/SSE Server

Entry point for [[system-architecture]]. Serves both the pre-built React Web UI and REST/SSE endpoints on \`http://localhost:4789\`. [^1]

## Commands

- \`kolv init\` — Initialize a vault in the current directory.
- \`kolv compile <target>\` — Compile a file, folder, URL, or Git repository.
- \`kolv serve\` — Launch the local flagship Web UI.
- \`kolv mcp\` — Start stdio MCP bridge for [[mcp-server-module]]. [^1]

## Sources & Citations

- [^1] packages/cli/src/index.ts | CLI command router | "Zero external web server dependencies; runs directly on Node 22+ built-in http module."`,
      },
      {
        slug: "adr-001-builtin-sqlite",
        title: "ADR-001: Built-in node:sqlite over External DBs",
        category: "ADR",
        tags: ["adr", "sqlite", "zero-config"],
        summary: "Decision record choosing Node's native SQLite FTS5 over Dockerized Postgres/Neo4j to maximize npx adoption.",
        sources: ["docs/adr/001-sqlite.md"],
        body: `# ADR-001: Built-in node:sqlite over External DBs

**Status**: Accepted

## Context

Most open-source AI knowledge bases require Docker Compose, Neo4j, or Python C-extensions, causing 70%+ drop-off before first run. [^1]

## Decision

Use Node 22.13+ built-in \`node:sqlite\` with \`FTS5\` for [[core-compiler-engine]] indexing. Zero native compilation, zero containers, sub-50ms startup. [^1]

## Consequences

- Requires Node \`>=22.13.0\`.
- Vector search uses lightweight local extensions or hybrid BM25 + graph traversal.

## Sources & Citations

- [^1] docs/adr/001-sqlite.md | Decision Section | "Eliminating Docker from first-run onboarding increases local developer activation by 4x."`,
      },
      {
        slug: "engineering-gotchas",
        title: "Engineering Gotchas & Lessons Learned",
        category: "Gotchas",
        tags: ["gotchas", "sqlite", "git"],
        summary: "Hard-won debugging lessons shared across human engineers and AI coding agents via MCP.",
        sources: ["git-log-2026-12"],
        body: `# Engineering Gotchas & Lessons Learned

## SQLite String Literals in Node 24

Node 24 compiles SQLite with \`SQLITE_DQS=0\`. Always use **single quotes** (\`'literal'\`) for SQL strings and double quotes only for identifiers; otherwise queries throw \`ERR_SQLITE_ERROR\`. [^1]

## Git Commits in Automated Snapshots

Always pass \`-c user.name=... -c user.email=...\` when auto-committing inside [[core-compiler-engine]] so fresh CI or sandbox environments without global git config never fail. [^1]

## Sources & Citations

- [^1] packages/core/src/vault.ts | tryGitCommit | "Explicit inline git author config prevents silent commit errors on clean machines."`,
      },
    ];

    for (const p of pages) {
      const md = serializeMarkdown(
        {
          slug: p.slug,
          title: p.title,
          category: p.category,
          tags: p.tags,
          summary: p.summary,
          updatedAt: now,
          sources: p.sources,
        },
        p.body
      );
      vault.savePage(p.slug, md);
    }
    vault.commitSnapshot("kolv(init): seed codebase wiki demo vault");

    // Stage a realistic stale-doc contradiction alert from a PR!
    const updatedAdr = serializeMarkdown(
      {
        slug: "adr-001-builtin-sqlite",
        title: "ADR-001: Built-in node:sqlite over External DBs",
        category: "ADR",
        tags: ["adr", "sqlite", "zero-config", "wal"],
        summary: "Decision record choosing Node's native SQLite FTS5 — updated with WAL concurrency caveat for multi-process MCP + Web access.",
        updatedAt: "2026-12-03T12:00:00.000Z",
        sources: ["docs/adr/001-sqlite.md", "PR #42: concurrent-mcp-web"],
      },
      `# ADR-001: Built-in node:sqlite over External DBs

**Status**: Accepted (Amended in PR #42)

## Context

Most open-source AI knowledge bases require Docker Compose, Neo4j, or Python C-extensions, causing 70%+ drop-off before first run. [^1]

## Decision

Use Node 22.13+ built-in \`node:sqlite\` with \`FTS5\` and **mandatory \`PRAGMA journal_mode = WAL\`** for [[core-compiler-engine]] indexing so [[mcp-server-module]] and [[cli-and-local-server]] can read concurrently without \`SQLITE_BUSY\` locks. [^2]

## Consequences

- Requires Node \`>=22.13.0\`.
- Always enable WAL mode and keep writes serialized through \`KolvVault\`. [^2]

## Sources & Citations

- [^1] docs/adr/001-sqlite.md | Decision Section | "Eliminating Docker from first-run onboarding increases local developer activation by 4x."
- [^2] PR #42 | packages/core/src/index-db.ts | "Running MCP stdio alongside the local Web UI triggers SQLITE_BUSY unless WAL mode is enabled on database open."`
    );

    vault.stageProposal({
      targetSlug: "adr-001-builtin-sqlite",
      title: "ADR-001: Built-in node:sqlite over External DBs",
      action: "update",
      reason: "PR #42 added WAL mode requirement after concurrent MCP + Web UI lock testing; existing ADR omitted concurrency constraints.",
      proposedBy: "Git PR Compiler (PR #42)",
      newContent: updatedAdr,
      sources: ["PR #42: concurrent-mcp-web"],
      contradictions: [
        {
          id: "contra-adr-wal-1",
          severity: "medium",
          existingClaim: "ADR-001 assumes single-process CLI access without specifying SQLite concurrency safeguards.",
          newClaim: "Running MCP stdio alongside the local Web UI triggers SQLITE_BUSY unless PRAGMA journal_mode = WAL is enabled.",
          sourceRef: "PR #42 (packages/core/src/index-db.ts)",
          explanation: "Architecture decision doc lags behind PR #42 runtime invariant for concurrent MCP + Web UI access.",
        },
      ],
    });
  }

  fs.writeFileSync(flagPath, `${kind}\n${new Date().toISOString()}\n`, "utf8");
  vault.reindex();
  return vault;
}
