import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { KolvVault, computeLineDiff, extractWikiLinks, seedDemoVault } from "./index.js";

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
    assert.ok(graph.nodes.length >= 7);
    assert.ok(graph.edges.length >= 8);
    assert.ok(graph.stats.pendingProposals >= 2);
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

    vault.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
