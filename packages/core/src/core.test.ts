import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  KolvVault,
  analyzeCodebaseDeep,
  computeLineDiff,
  extractWikiLinks,
  seedDemoVault,
} from "./index.js";

test("extractWikiLinks parses standard and aliased Obsidian links", () => {
  const links = extractWikiLinks("See [[Compiled Knowledge Bases]] and [[mcp-bridge|MCP Bridge]] plus [[node#sec]].");
  assert.deepEqual(links, ["compiled-knowledge-bases", "mcp-bridge", "node"]);
});

test("computeLineDiff produces accurate additions and deletions", () => {
  const diff = computeLineDiff("line1\nold line\nline3", "line1\nnew line\nextra\nline3");
  assert.equal(diff.additions, 2);
  assert.equal(diff.deletions, 1);
  assert.ok(diff.lines.some((l) => l.type === "removed" && l.content === "old line"));
  assert.ok(diff.lines.some((l) => l.type === "added" && l.content === "new line"));
});

test("KolvVault full lifecycle: seed, search, graph, compile, diff review, accept", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-test-"));
  try {
    const vault = seedDemoVault(tmpDir, "ai-research");
    const pages = vault.listPages();
    assert.ok(pages.length >= 7, "Should seed demo pages");

    const hits = vault.search("SQLite");
    assert.ok(hits.length > 0, "Hybrid FTS5+vector search should return hits");
    assert.equal(hits[0].slug, "hybrid-sqlite-graph-index");
    assert.ok(["hybrid", "lexical", "vector"].includes(hits[0].matchMode ?? ""));

    // Fuzzy semantic vector search (partial/typo term that FTS5 prefix misses)
    const fuzzyHits = vault.search("sovereignty vendor lockin portable");
    assert.ok(fuzzyHits.length > 0, "Hybrid RRF search should retrieve semantically related entries");

    // Test base64 file upload ingestion
    const uploaded = await vault.compile([
      {
        kind: "file-base64",
        filename: "architecture-update.md",
        value: Buffer.from("# Streaming SSE Notes\n\nSSE streaming updates the Knowledge Graph live without polling.").toString("base64"),
      },
    ]);
    assert.equal(uploaded.processedSources, 1);
    assert.equal(uploaded.proposals.length, 1);

    const graph = vault.getGraph();
    assert.ok(graph.nodes.length >= 8);
    assert.ok(graph.edges.length >= 8);
    assert.ok(graph.stats.pendingProposals >= 1);
    assert.ok(graph.stats.contradictionCount >= 1);

    // Compile a new text note locally (zero API key)
    const result = await vault.compile([
      {
        kind: "text",
        title: "Obsidian Compatibility Note",
        value:
          "Kolv never locks your files in a proprietary database. It works natively with Hybrid SQLite + Graph Indexing and Local-First Data Sovereignty.",
      },
    ]);
    assert.equal(result.processedSources, 1);
    assert.equal(result.proposals.length, 1);

    // Second compile with identical content should be skipped by incremental hash cache
    const second = await vault.compile([
      {
        kind: "text",
        title: "Obsidian Compatibility Note",
        value:
          "Kolv never locks your files in a proprietary database. It works natively with Hybrid SQLite + Graph Indexing and Local-First Data Sovereignty.",
      },
    ]);
    assert.equal(second.skippedSources, 1);

    // Accept the new proposal and confirm page is written & indexed
    const propId = result.proposals[0].id;
    const accepted = vault.acceptProposal(propId);
    assert.equal(accepted.proposal.status, "accepted");
    assert.equal(accepted.page.slug, "obsidian-compatibility-note");
    assert.ok(vault.getPage("obsidian-compatibility-note"));

    // Grounded Q&A
    const answer = await vault.ask("How does Kolv avoid vendor lock-in?");
    assert.ok(answer.referencedPages.length > 0);
    assert.ok(answer.answer.length > 20);
    assert.ok(answer.embeddingModel, "Should report active embedding model");

    // Bilingual concept-cluster hybrid semantic retrieval (Chinese query matching English SQLite/WAL page)
    const zhHits = vault.search("数据库 并发 存储");
    assert.ok(zhHits.length > 0, "Cross-lingual semantic hybrid search should match storage/SQLite pages");

    // Mixed CJK+ASCII query without spaces ("怎么使用sqlite") must split and hit SQLite page lexically
    const mixedHits = vault.search("怎么使用sqlite");
    assert.ok(mixedHits.length > 0 && mixedHits[0].slug === "hybrid-sqlite-graph-index");

    vault.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("DeepWiki multi-pass codebase analyzer & compiler produces Mermaid architecture and PageRank reading path", async () => {
  const repoRoot = path.resolve(import.meta.dirname, "../../..");
  const analysis = analyzeCodebaseDeep(repoRoot, "kolv");

  assert.ok(analysis.totalFiles >= 10, "Should scan Kolv monorepo files");
  assert.ok(analysis.modules.length >= 3, "Should detect monorepo packages");
  assert.ok(analysis.moduleEdges.length >= 2, "Should resolve real cross-package imports (@kolv/core, @kolv/mcp)");
  assert.ok(analysis.readingPath.length >= 3, "Should rank PageRank reading path");
  assert.ok(analysis.architectureMermaid.includes("flowchart TD"), "Should generate Mermaid architecture flowchart");
  assert.ok(analysis.executionMermaid.includes("sequenceDiagram"), "Should generate Mermaid sequence diagram");

  const tmpVaultDir = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-deepwiki-"));
  try {
    const vault = new KolvVault(tmpVaultDir);
    vault.init({ schema: "codebase" });
    const stages: string[] = [];
    const compiled = await vault.compile([{ kind: "codebase", value: repoRoot, title: "kolv" }], {
      onEvent: (ev) => stages.push(ev.message),
    });

    assert.ok(compiled.proposals.length >= 5, "Multi-pass DeepWiki should compile Architecture + Modules + Reading Guide");
    const archProp = compiled.proposals.find((p) => p.targetSlug === "kolv-architecture");
    assert.ok(archProp, "Should generate kolv-architecture proposal");
    assert.ok(archProp.newContent.includes("```mermaid"), "Architecture page must include rendered Mermaid diagram");
    assert.ok(stages.some((m) => m.includes("Pass 1/3")) && stages.some((m) => m.includes("Pass 2/3")));

    // Verify Smart Auto-Merge merges clean updates straight into wiki/ without review fatigue
    const autoMergedRes = await vault.compile(
      [{ kind: "text", title: "Clean Note Auto Merge", value: "Simple clean note without any contradictions." }],
      { autoMergeClean: true }
    );
    assert.equal(autoMergedRes.autoMerged.length, 1);
    assert.equal(autoMergedRes.heldForReview.length, 0);
    assert.ok(vault.getPage("clean-note-auto-merge"), "Clean note should be auto-merged into wiki/");

    // Accept all initial codebase pages, then recompile unchanged repo -> must NOT trigger false-positive drift
    for (const p of vault.listProposals("pending")) {
      vault.acceptProposal(p.id);
    }
    const recompiled = await vault.compile([{ kind: "codebase", value: repoRoot, title: "kolv" }], {
      force: true,
      autoMergeClean: true,
    });
    assert.equal(recompiled.heldForReview.length, 0, "Recompiling unchanged codebase must not emit false-positive contradictions");

    // Mixed Chinese+English startup query must rank Reading Guide #1
    const startupHits = vault.search("怎么启动kolv", 5);
    assert.ok(startupHits.length > 0 && startupHits[0].slug === "kolv-reading-guide", `Expected kolv-reading-guide #1, got ${startupHits[0]?.slug}`);
    vault.close();
  } finally {
    fs.rmSync(tmpVaultDir, { recursive: true, force: true });
  }
});
