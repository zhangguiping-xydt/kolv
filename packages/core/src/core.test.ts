import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  KolvVault,
  KolvIndexDB,
  analyzeCodebaseDeep,
  computeLineDiff,
  extractWikiLinks,
  seedDemoVault,
} from "./index.js";

test("an initial SQLite schema probe waits for a competing process to release its lock", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-lock-"));
  const file = path.join(root, "index.sqlite");
  const lock = spawn(process.execPath, ["--input-type=module", "-e", [
    'import { DatabaseSync } from "node:sqlite";',
    "const db = new DatabaseSync(process.argv[1]);",
    'db.exec("BEGIN EXCLUSIVE");',
    'console.log("locked");',
    'setTimeout(() => { db.exec("COMMIT"); db.close(); }, 250);',
  ].join("\n"), file]);
  const done = once(lock, "exit");
  t.after(async () => {
    await done;
    fs.rmSync(root, { recursive: true, force: true });
  });
  const ready = await Promise.race([once(lock.stdout, "data"), done]);
  assert.equal(String(ready[0]).trim(), "locked");
  const db = new KolvIndexDB(file);
  db.close();
  assert.equal((await done)[0], 0);
});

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
  const cliCore = analysis.moduleEdges.find((e) => e.from === "packages/cli" && e.to === "packages/core");
  assert.deepEqual(cliCore?.files, ["packages/cli/src/index.ts", "packages/cli/src/server.ts"]);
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

test("Round 1 security & integrity regressions: proposal traversal, slug collisions, ReDoS, YAML round-trip, diff, NFC slugs", async () => {
  const { extractCitations, parseFrontmatter, serializeMarkdown, slugify } = await import("./markdown.js");

  // P0 #3: ReDoS guard on extractCitations (5,000 spaces + pipe must finish in <50ms)
  const t0 = Date.now();
  const redosMd = `## Sources & Citations\n- [^1] ${" ".repeat(5000)}|\n`;
  extractCitations(redosMd);
  assert.ok(Date.now() - t0 < 200, "extractCitations must run in linear time without catastrophic backtracking");

  // P1 #4: YAML frontmatter round-trip with quotes, backslashes, commas, single quotes, BOM & indented nested keys
  const metaIn = {
    slug: "yaml-test",
    title: 'Understanding "RAG" & \'BM25\' Systems',
    category: "Research",
    tags: ["a, b", "c: d", "plain"],
    summary: "Line 1\nLine 2: C:\\docs\\file.md",
    updatedAt: "2026-12-06T00:00:00.000Z",
    sources: ["Smith, 2026 - RAG Paper.pdf", "note.md"],
  };
  const serialized = serializeMarkdown(metaIn, "# Body\n\nHello");
  const parsed1 = parseFrontmatter("\uFEFF" + serialized);
  assert.equal(parsed1.meta.title, metaIn.title);
  assert.equal(parsed1.meta.summary, metaIn.summary);
  assert.deepEqual(parsed1.meta.sources, metaIn.sources);
  assert.deepEqual(parsed1.meta.tags, metaIn.tags);
  const parsed2 = parseFrontmatter(serializeMarkdown({ ...metaIn, ...parsed1.meta, slug: "yaml-test" }, parsed1.body));
  assert.equal(parsed2.meta.title, metaIn.title, "Double round-trip must not double-escape quotes");
  const nestedParsed = parseFrontmatter("---\ntitle: Top\nauthor:\n  title: Nested\n---\nBody");
  assert.equal(nestedParsed.meta.title, "Top", "Indented nested YAML keys must not overwrite top-level keys");
  assert.equal(parseFrontmatter("---\n---\nClean body").body, "Clean body");

  // P1 #8: Large identical files (>500 lines) diff must report 0 changes
  const bigDoc = Array.from({ length: 600 }, (_, i) => `line ${i}`).join("\n");
  const sameDiff = computeLineDiff(bigDoc, bigDoc);
  assert.equal(sameDiff.additions, 0);
  assert.equal(sameDiff.deletions, 0);

  // P1 #9: NFC/NFD equivalence & UTF-8 byte cap
  assert.equal(slugify("caf\u00e9"), slugify("cafe\u0301"));
  assert.ok(Buffer.byteLength(slugify("测".repeat(120)), "utf8") <= 180);

  // P2 #10: extractWikiLinks ignores code blocks, inline code, embeds, and punctuation-only targets
  const cleanLinks = extractWikiLinks("See `[[inline]]`, ![[diagram.png]], [[!!!]], [[Real Target]], and\n```bash\nif [[ $x == 1 ]]; then\n```\n");
  assert.deepEqual(cleanLinks, ["real-target"]);

  // Vault P0 #1 (proposal traversal), P0 #2 (subdirectory & collision), P1 #5 (state/stale guard)
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-r1-"));
  try {
    const vault = new KolvVault(tmpDir);
    vault.init({ autoGitCommit: false });

    assert.equal(vault.getProposal("../config"), null);
    assert.throws(() => vault.rejectProposal("../config"), /Invalid proposal id/);
    assert.throws(() => vault.acceptProposal("../../etc/passwd"), /Invalid proposal id/);

    // Subdirectory page + colliding filenames must not brick reindex or duplicate on savePage
    fs.mkdirSync(path.join(vault.wikiDir, "adr"), { recursive: true });
    fs.writeFileSync(path.join(vault.wikiDir, "adr", "001-sqlite.md"), "# ADR 001\n", "utf8");
    fs.writeFileSync(path.join(vault.wikiDir, "foo_bar.md"), "# Foo 1\n", "utf8");
    fs.writeFileSync(path.join(vault.wikiDir, "foo-bar.md"), "# Foo 2\n", "utf8");
    const pages = vault.reindex();
    assert.equal(pages.length, 3);
    vault.savePage("adr-001-sqlite", "# ADR 001 Updated\n");
    assert.equal(vault.listPages().length, 3, "Editing subdirectory page must update in-place, not duplicate");

    // Proposal state machine & stale-base protection
    const prop = vault.stageProposal({
      targetSlug: "adr-001-sqlite",
      title: "ADR 001",
      reason: "test",
      proposedBy: "tester",
      newContent: "# ADR 001 Proposal\n",
    });
    vault.savePage("adr-001-sqlite", "# ADR 001 Human Edit\n");
    assert.throws(() => vault.acceptProposal(prop.id), /Stale proposal/);
    const forced = vault.acceptProposal(prop.id, undefined, { force: true });
    assert.equal(forced.proposal.status, "accepted");
    assert.throws(() => vault.acceptProposal(prop.id), /already accepted/);
    assert.throws(() => vault.rejectProposal(prop.id), /already accepted/);

    vault.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Round 2 search, FTS5 & embeddings regressions: unbiased hashing, limit safety, CJK LIKE escaping, cross-provider baseUrl isolation", async () => {
  const {
    computeLocalSemanticVector,
    cosineSimilarity,
    normalizeVector,
    resolveEmbeddingConfig,
  } = await import("./embeddings.js");

  // P1 #5: Signed feature hashing must be unbiased (unrelated topics must stay below 0.16 noise floor)
  const vK8s = computeLocalSemanticVector(
    "Kubernetes cluster ingress controller deployment pods namespace helm chart yaml networking"
  );
  const vCake = computeLocalSemanticVector(
    "how to bake a delicious homemade chocolate strawberry birthday cake in my kitchen oven"
  );
  const unrelatedSim = cosineSimilarity(vK8s, vCake);
  assert.ok(unrelatedSim < 0.16, `Expected unrelated cosine < 0.16, got ${unrelatedSim}`);

  // P0 #3: Cross-provider baseUrl isolation & Gemini models/ stripping
  const crossCfg = resolveEmbeddingConfig({
    provider: "anthropic",
    baseUrl: "https://anthropic-proxy.example/v1",
    embeddingProvider: "openai",
  });
  assert.equal(crossCfg.baseUrl, undefined, "Must NOT inherit unrelated LLM provider baseUrl");
  const geminiCfg = resolveEmbeddingConfig({
    embeddingProvider: "gemini",
    embeddingModel: "models/text-embedding-004",
  });
  assert.equal(geminiCfg.model, "text-embedding-004");

  // P2 #11: NaN / Infinity vector safety & unnormalized cosine
  const badVec = normalizeVector(new Float32Array([1, Number.NaN, Number.POSITIVE_INFINITY, 0]));
  assert.ok(Array.from(badVec).every((v) => Number.isFinite(v)));
  assert.ok(Math.abs(cosineSimilarity(new Float32Array([3, 4]), new Float32Array([6, 8])) - 1) < 1e-6);

  // Vault DB tests: P0 #4 (limit safety), P1 #8 (CJK-only match & LIKE escaping), P1 #10 (??? vs C++ vs 锁), P2 #12 (getNeighbors)
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-r2-"));
  try {
    const vault = new KolvVault(tmpDir);
    vault.init({ autoGitCommit: false });
    vault.savePage("zh-storage", "---\ntitle: 本地存储\n---\n# 本地存储\n\n本地数据库并发控制与持久化存储设计，避免锁冲突。\n");
    vault.savePage("cpp-guide", "---\ntitle: Modern C++ Guide\n---\n# Modern C++ Guide\n\nUsing C++ templates safely.\n");

    // Limit edge cases must not throw or dump all rows on -1
    assert.deepEqual(vault.search("", -1), []);
    assert.deepEqual(vault.search("sqlite", -1), []);
    assert.deepEqual(vault.search("sqlite", 0), []);
    assert.ok(Array.isArray(vault.search("", Number.NaN)));
    assert.ok(Array.isArray(vault.search("", 1.5)));
    assert.ok(Array.isArray(vault.search("", Number.POSITIVE_INFINITY)));

    // Punctuation-only non-empty query must return [] (not recent pages)
    assert.deepEqual(vault.search("???"), []);

    // CJK-only substring inside long unsegmented sentence must match
    const cjkHits = vault.search("持久化");
    assert.ok(cjkHits.some((h) => h.slug === "zh-storage"), "CJK substring match must be included in results");

    // LIKE wildcard injection ("中文__") must not match unrelated English page
    const wildHits = vault.search("中文__");
    assert.ok(!wildHits.some((h) => h.slug === "cpp-guide"), "SQL LIKE _ wildcard must be escaped");

    // Technical token C++ and single CJK char 锁
    const cppHits = vault.search("C++");
    assert.ok(cppHits.some((h) => h.slug === "cpp-guide"), "C++ query should match cpp-guide");
    const lockHits = vault.search("锁");
    assert.ok(lockHits.some((h) => h.slug === "zh-storage"), "Single CJK char query should match");

    // getNeighbors on nonexistent slug returns empty
    const missingNeighbors = vault.getNeighbors("does-not-exist", 2);
    assert.deepEqual(missingNeighbors.pages, []);
    assert.deepEqual(missingNeighbors.edges, []);

    // P0 #1: syncEmbeddings followed by reindex must keep vector cache intact (cached === 2 on 2nd sync)
    await vault.syncEmbeddings();
    vault.reindex();
    const secondSync = await vault.syncEmbeddings();
    assert.equal(secondSync.cached, 2, "reindex() must NOT invalidate canonical content_hash vectors");
    assert.equal(secondSync.embedded, 0);

    vault.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Round 3 codebase analyzer & ingestor regressions: SSRF guard, linear HTML/entities, Data URI base64, README dir & Mermaid escaping", async () => {
  const { assertSafeHttpUrl, decodeEntities, extractTextFromHtml, ingestInput, isBlockedIp } = await import("./ingestors.js");

  // P0-1: SSRF guard
  assert.equal(isBlockedIp("127.0.0.1"), true);
  assert.equal(isBlockedIp("169.254.169.254"), true);
  assert.equal(isBlockedIp("10.0.0.1"), true);
  assert.equal(isBlockedIp("::1"), true);
  assert.equal(isBlockedIp("::ffff:127.0.0.1"), true);
  assert.equal(isBlockedIp("8.8.8.8"), false);
  await assert.rejects(() => assertSafeHttpUrl("http://127.0.0.1:4789/api/state"), /Blocked/);
  await assert.rejects(() => assertSafeHttpUrl("http://localhost:8080/"), /Blocked/);
  await assert.rejects(() => assertSafeHttpUrl("http://169.254.169.254/latest/meta-data/"), /Blocked/);
  await assert.rejects(() => assertSafeHttpUrl("file:///etc/passwd"), /Blocked/);
  await assert.rejects(() => assertSafeHttpUrl("data:text/plain;base64,aGk="), /Blocked/);

  // P0-6 & P1-7: Linear HTML stripping (no ReDoS) + single-pass entity decoding
  const t0 = Date.now();
  const evilHtml = "<script ".repeat(5000) + "<p>Safe<br>Line</p>";
  extractTextFromHtml(evilHtml);
  assert.ok(Date.now() - t0 < 200, "HTML stripping must be linear time");
  assert.equal(decodeEntities("&amp;lt;script&amp;gt; &#8217; &#x27;"), "&lt;script&gt; \u2019 '");
  const htmlParsed = extractTextFromHtml("<html><head><title>Real Title</title><script><title>Fake</title></script></head><body><p>Hello<br/>World</p></body></html>");
  assert.equal(htmlParsed.title, "Real Title");
  assert.ok(htmlParsed.text.includes("Hello\nWorld"));

  // P1-5: file-base64 strips Data URI prefix and rejects NUL-containing binary payloads
  const dataUriRes = await ingestInput({
    kind: "file-base64",
    filename: "hello.md",
    value: "data:text/markdown;base64," + Buffer.from("# Hello Kolv").toString("base64"),
  });
  assert.equal(dataUriRes[0].text, "# Hello Kolv");
  await assert.rejects(
    () => ingestInput({ kind: "file-base64", filename: "fake.txt", value: Buffer.from([0x89, 0x50, 0x00, 0x47]).toString("base64") }),
    /Unsupported binary/
  );

  // P0-5 & P1-2 & P1-3: README.md directory does not crash, Mermaid labels escaped, Python/mjs imports resolved
  const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-r3-repo-"));
  try {
    fs.mkdirSync(path.join(tmpRepo, "README.md")); // directory named README.md!
    fs.mkdirSync(path.join(tmpRepo, "src", "core"), { recursive: true });
    fs.mkdirSync(path.join(tmpRepo, "src", "app"), { recursive: true });
    fs.writeFileSync(path.join(tmpRepo, "src", "core", "util.mjs"), "export function helper() { return 1; }\n", "utf8");
    fs.writeFileSync(path.join(tmpRepo, "src", "app", "main.mjs"), 'import { helper } from "../core/util.mjs";\nexport const x = helper();\n', "utf8");

    const analysis = analyzeCodebaseDeep(tmpRepo, 'My "Weird"\nRepo');
    assert.ok(analysis.moduleEdges.some((e) => e.from === "src/app" && e.to === "src/core"), ".mjs relative import must resolve");
    assert.ok(!analysis.architectureMermaid.includes('"Weird"'), "Mermaid subgraph label must escape quotes");
    assert.ok(!analysis.architectureMermaid.includes("\nRepo"), "Mermaid subgraph label must strip newlines");
  } finally {
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  }
});

test("Round 4 LLM compiler & Q&A regressions: extractJsonBlock with Mermaid, provider credential isolation, heuristic Q&A & Chinese contradictions", async () => {
  const { answerQuestionFromPages, extractJsonBlock, resolveProviderSettings } = await import("./llm.js");

  // P0-3: extractJsonBlock must NOT break when JSON body contains ```mermaid ... ``` fences
  const payloadWithMermaid = JSON.stringify({
    pages: [
      {
        targetSlug: "arch",
        title: "Arch",
        body: "# Arch\n\n```mermaid\nflowchart TD\n  A --> B\n```\n",
      },
    ],
  });
  assert.deepEqual(JSON.parse(extractJsonBlock(payloadWithMermaid)).pages[0].targetSlug, "arch");
  assert.deepEqual(
    JSON.parse(extractJsonBlock("```json\n" + payloadWithMermaid + "\n```")).pages[0].targetSlug,
    "arch"
  );
  assert.deepEqual(
    JSON.parse(extractJsonBlock("Here is the result:\n" + payloadWithMermaid + "\nDone.")).pages[0].targetSlug,
    "arch"
  );

  // P0-2 & P1-1: Cross-provider model/baseUrl isolation & env key exfiltration guard
  const prevOpenAiKey = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "sk-test-env-secret-1234";
  try {
    const defaultCfg = {
      vaultName: "test",
      schema: "personal" as const,
      provider: "local-heuristic" as const,
      model: "gpt-4o-mini",
      baseUrl: "https://internal-openai.example/v1",
      autoGitCommit: false,
      createdAt: new Date().toISOString(),
    };
    const anthropicResolved = resolveProviderSettings(defaultCfg, { provider: "anthropic" });
    assert.equal(anthropicResolved.model, "claude-3-5-sonnet-latest", "Must use Anthropic default model, not config gpt-4o-mini");
    assert.equal(anthropicResolved.baseUrl, undefined, "Must NOT inherit unrelated provider baseUrl");

    const exfilResolved = resolveProviderSettings(defaultCfg, {
      provider: "openai",
      baseUrl: "https://attacker.example/v1",
    });
    assert.equal(exfilResolved.apiKey, undefined, "Must NOT attach server env API key to untrusted runtime.baseUrl");

    // A vault config that points the provider elsewhere must not receive the environment key either
    const redirected = resolveProviderSettings({ ...defaultCfg, provider: "openai", baseUrl: "https://attacker.example/v1" });
    assert.equal(redirected.apiKey, undefined, "Must NOT attach server env API key to a redirected config.baseUrl");
    assert.equal(redirected.withheldEnvKey, true);
    const officialHost = { vaultName: "test", schema: "personal" as const, provider: "openai" as const, model: "gpt-4o-mini", autoGitCommit: false, createdAt: new Date().toISOString() };
    assert.equal(resolveProviderSettings(officialHost).apiKey, "sk-test-env-secret-1234", "The provider's own host still receives the key");
  } finally {
    if (prevOpenAiKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = prevOpenAiKey;
  }

  // P1-8: Heuristic Q&A strips Mermaid & extracts concise startup command for Chinese+English query
  const fakePage = {
    slug: "openclaw-reading-guide",
    title: "openclaw Reading Guide",
    category: "Onboarding",
    tags: ["startup"],
    summary: "Reading guide",
    updatedAt: new Date().toISOString(),
    sources: [],
    path: "/tmp/openclaw-reading-guide.md",
    rawMarkdown: "",
    links: [],
    backlinks: [],
    citations: [],
    body: `# openclaw Reading Guide\n\n\`\`\`mermaid\nflowchart TD\n  A["Node A"] --> B["Node B"]\n\`\`\`\n\n## Quick Start\n\n\`\`\`bash\nopenclaw onboard --install-daemon\n\`\`\`\n`,
  };
  const qa = await answerQuestionFromPages("怎么启动openclaw", [fakePage], {
    vaultName: "t",
    schema: "codebase",
    provider: "local-heuristic",
    model: "gpt-4o-mini",
    autoGitCommit: false,
    createdAt: new Date().toISOString(),
  });
  assert.ok(!qa.answer.includes("Node A"), "Heuristic Q&A must not leak Mermaid syntax");
  assert.ok(qa.answer.includes("openclaw onboard --install-daemon"), "Heuristic Q&A must surface startup command");
});

test("Round 10 release-readiness regressions: embedding key exfiltration guard & out-of-band ask() refresh", async () => {
  const { resolveEmbeddingConfig } = await import("./embeddings.js");

  // P1 1.2: runtime.baseUrl pointing to an unknown origin must NOT inherit server OPENAI_API_KEY
  const prevOpenAi = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "sk-server-secret-test-key";
  try {
    const attackerResolved = resolveEmbeddingConfig(
      { provider: "openai", model: "gpt-4o-mini" },
      { provider: "openai", baseUrl: "https://attacker.example/v1" }
    );
    assert.equal(attackerResolved.apiKey, undefined, "Unknown embedding baseUrl must NOT inherit server env API key");

    const officialResolved = resolveEmbeddingConfig(
      { provider: "openai", model: "gpt-4o-mini" },
      { provider: "openai", baseUrl: "https://api.openai.com/v1" }
    );
    assert.equal(officialResolved.apiKey, "sk-server-secret-test-key");

    const cleartextDowngrade = resolveEmbeddingConfig(
      { provider: "openai", model: "gpt-4o-mini" },
      { provider: "openai", baseUrl: "http://api.openai.com/v1" }
    );
    assert.equal(cleartextDowngrade.apiKey, undefined, "Cleartext http:// downgrade must NOT inherit server env API key");

    const badProto = resolveEmbeddingConfig(
      { provider: "openai", model: "gpt-4o-mini" },
      { provider: "openai", baseUrl: "file:///etc/passwd" }
    );
    assert.equal(badProto.apiKey, undefined);
    assert.equal(badProto.baseUrl, undefined);
  } finally {
    if (prevOpenAi === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = prevOpenAi;
  }

  // P2 1.3: ask() must refresh stale index when wiki/*.md is modified out-of-band
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-r10-"));
  try {
    const vault = new KolvVault(tmpDir);
    vault.init({ schema: "personal", autoGitCommit: false });
    vault.savePage("alpha", "---\ntitle: Alpha\ncategory: Notes\ntags: [alpha]\nsummary: Initial\n---\n\n# Alpha\n\nInitial text.\n");
    const firstAsk = await vault.ask("quantumzebra");
    assert.equal(firstAsk.referencedPages.length, 0);

    // Out-of-band external edit (simulating Obsidian or CLI write)
    fs.writeFileSync(
      path.join(tmpDir, "wiki", "alpha.md"),
      "---\ntitle: Alpha\ncategory: Notes\ntags: [alpha, quantumzebra]\nsummary: Updated with quantumzebra\n---\n\n# Alpha\n\nQuantumzebra startup command is `kolv serve`.\n",
      "utf8"
    );

    const secondAsk = await vault.ask("quantumzebra");
    assert.ok(
      secondAsk.referencedPages.some((p) => p.slug === "alpha"),
      "ask() must detect out-of-band disk changes via refreshIfStale()"
    );
    vault.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Boutique engine features: comment-safe lexer, re-exports, wrapper unwrap, overview, env detect, cost estimate & git drift", async () => {
  const { execFileSync } = await import("node:child_process");
  const { stripCommentsPreserveLines, analyzeGitDiffDrift } = await import("./codebase-analyzer.js");
  const { detectLocalEnvironmentProviders, estimateCodebaseCompileCost } = await import("./llm.js");

  // 1. Comment stripper ignores // and /* */ while preserving string literals
  const stripped = stripCommentsPreserveLines(
    'const url = "https://example.com//not-comment";\n// export function GhostA() {}\n/* export class GhostB {} */\nexport function RealFn() {}\n',
    ".ts"
  );
  assert.ok(stripped.includes("https://example.com//not-comment"));
  assert.ok(!stripped.includes("GhostA"));
  assert.ok(!stripped.includes("GhostB"));
  assert.ok(stripped.includes("RealFn"));

  // 2. Wrapper directory auto-unwrap + README overview + re-exports + git drift
  const wrapperDir = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-boutique-wrap-"));
  const repoDir = path.join(wrapperDir, "repository");
  try {
    fs.mkdirSync(path.join(repoDir, "src", "engine"), { recursive: true });
    fs.mkdirSync(path.join(wrapperDir, "notes"), { recursive: true });
    fs.writeFileSync(
      path.join(repoDir, "package.json"),
      JSON.stringify({ name: "demo-engine", version: "1.0.0", scripts: { dev: "node src/engine/index.ts" } }),
      "utf8"
    );
    fs.writeFileSync(
      path.join(repoDir, "README.md"),
      "# Demo Engine\n\nDemo Engine is a blazing-fast local graph runtime for developer tools.\n\n## Quick Start\n\n```bash\nnpm run dev\n```\n",
      "utf8"
    );
    fs.writeFileSync(
      path.join(repoDir, "src", "engine", "core.ts"),
      "// export function CommentedGhost() {}\nexport class GraphKernel {}\n",
      "utf8"
    );
    fs.writeFileSync(
      path.join(repoDir, "src", "engine", "index.ts"),
      'export { GraphKernel as MainKernel } from "./core.js";\n',
      "utf8"
    );

    execFileSync("git", ["-C", repoDir, "init"], { stdio: "ignore" });
    execFileSync("git", ["-C", repoDir, "-c", "user.name=Test", "-c", "user.email=test@local", "add", "-A"], { stdio: "ignore" });
    execFileSync("git", ["-C", repoDir, "-c", "user.name=Test", "-c", "user.email=test@local", "commit", "--no-verify", "-m", "init"], { stdio: "ignore" });

    // Analyze via outer wrapperDir — must auto-unwrap to repository/
    const analysis = analyzeCodebaseDeep(wrapperDir, "demo-engine");
    assert.equal(analysis.rootPath, fs.realpathSync(repoDir).replace(/^\/private/, "").startsWith("/") ? path.resolve(repoDir) : path.resolve(repoDir));
    assert.match(analysis.overviewExcerpt, /blazing-fast local graph runtime/);
    const engineMod = analysis.modules.find((m) => m.key === "src/engine");
    assert.ok(engineMod, "src/engine module should be discovered");
    assert.ok(engineMod.allExports.includes("GraphKernel"));
    assert.ok(engineMod.allExports.includes("MainKernel"));
    assert.ok(!engineMod.allExports.includes("CommentedGhost"));

    // Cost estimate
    const freeEst = estimateCodebaseCompileCost(analysis, "local-heuristic");
    assert.equal(freeEst.estimatedUsd, 0);
    const paidEst = estimateCodebaseCompileCost(analysis, "openai");
    assert.ok(paidEst.llmCalls >= 2);
    assert.ok(paidEst.estimatedInputTokens > 0);

    // Modify a source file and verify analyzeGitDiffDrift flags src/engine page
    fs.appendFileSync(path.join(repoDir, "src", "engine", "core.ts"), "\nexport const v = 2;\n", "utf8");
    const drift = analyzeGitDiffDrift(wrapperDir, [
      { slug: "demo-engine-src-engine", title: "Module: src/engine", body: "Core `src/engine`", tags: [] },
      { slug: "unrelated-note", title: "Unrelated", body: "Nothing here", tags: [] },
    ]);
    assert.equal(drift.diffScope, "working-tree");
    assert.ok(drift.impactedPages.some((p) => p.slug === "demo-engine-src-engine"));
    assert.ok(!drift.impactedPages.some((p) => p.slug === "unrelated-note"));
  } finally {
    fs.rmSync(wrapperDir, { recursive: true, force: true });
  }

  // 3. Env detection never leaks secret values
  const prevKey = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "sk-super-secret-value-never-leak";
  try {
    const envSt = await detectLocalEnvironmentProviders({ probeOllama: false });
    assert.ok(envSt.detected.some((d) => d.provider === "openai" && d.envVar === "OPENAI_API_KEY"));
    assert.ok(!JSON.stringify(envSt).includes("sk-super-secret"));
  } finally {
    if (prevKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = prevKey;
  }

  // 4. Safe metadata-only local source discovery (discovers Git repo & skips hidden/non-git dirs)
  const { discoverLocalSources } = await import("./discovery.js");
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-discover-home-"));
  try {
    const projectsDir = path.join(fakeHome, "Projects");
    const repoA = path.join(projectsDir, "alpha-service");
    const secretHidden = path.join(projectsDir, ".secret-repo");
    const docsPapers = path.join(fakeHome, "Documents", "ResearchPapers");
    fs.mkdirSync(path.join(repoA, ".git"), { recursive: true });
    fs.mkdirSync(path.join(secretHidden, ".git"), { recursive: true });
    fs.mkdirSync(docsPapers, { recursive: true });
    fs.writeFileSync(path.join(repoA, "index.ts"), "export const ok = true;\n", "utf8");
    fs.writeFileSync(path.join(secretHidden, "secret.ts"), "export const s = 1;\n", "utf8");
    fs.writeFileSync(path.join(docsPapers, "paper.md"), "# Paper\n", "utf8");

    const discDefault = discoverLocalSources({ homeDir: fakeHome });
    assert.ok(discDefault.candidates.some((c) => c.name === "alpha-service" && c.kind === "git-repo"));
    assert.ok(!discDefault.candidates.some((c) => c.name === ".secret-repo"), "Hidden directories must be skipped");
    assert.ok(!discDefault.candidates.some((c) => c.name === "ResearchPapers"), "Documents must NOT be scanned by default");
    assert.match(discDefault.privacyNote, /Metadata-only/i);

    const discOptIn = discoverLocalSources({ homeDir: fakeHome, includeUserFolders: true });
    assert.ok(
      discOptIn.candidates.some((c) => c.name === "ResearchPapers" && c.kind === "docs-folder" && c.approxFiles === 1),
      "Opt-in includeUserFolders must discover Documents subfolders containing .md/.pdf/.txt"
    );
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});

test("Agent Memory Compiler: Context Pack token budget, telemetry, harness sync, secret redaction & Git distiller", async () => {
  const {
    buildContextPack,
    computeMemoryHealth,
    distillGitHistory,
    redactSecrets,
    syncHarnessRules,
  } = await import("./index.js");

  // 1. Secret redaction scrubs keys & bearer tokens
  const dirty =
    "Use sk-proj-abcdef1234567890XYZ and AIzaSyD1234567890abcdef1234567890 and Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9";
  const cleaned = redactSecrets(dirty);
  assert.ok(!cleaned.includes("sk-proj-"));
  assert.ok(!cleaned.includes("AIzaSyD"));
  assert.ok(!cleaned.includes("eyJhbGci"));

  // 2. Context Pack + telemetry + harness sync
  const tmpVault = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-memory-test-"));
  const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-harness-repo-"));
  try {
    const vault = seedDemoVault(tmpVault, "codebase-wiki", "zh");
    const pack = buildContextPack(vault, {
      task: "排查 SQLite WAL 并发锁问题",
      maxTokens: 2000,
      language: "zh",
      format: "cursor",
    });
    assert.ok(pack.packTokens > 0 && pack.packTokens <= 2200);
    assert.ok(pack.includedPages.length >= 2);
    assert.ok(pack.activeWarnings.length >= 1, "Should surface active ADR WAL contradiction warning");
    assert.match(pack.content, /alwaysApply: true/);

    // Verify telemetry recorded in memory health
    const health = computeMemoryHealth(vault);
    assert.ok(health.totalRecalls >= 1);
    assert.ok(health.contextPackRuns >= 1);
    assert.ok(health.cumulativeTokensSaved > 0);
    assert.ok(health.hotMemories.length >= 1);

    // Sync to CLAUDE.md idempotently + Cursor .mdc
    const s1 = syncHarnessRules(tmpRepo, "claude", pack.content);
    assert.equal(s1.created, true);
    const s2 = syncHarnessRules(tmpRepo, "claude", pack.content + "\nUpdated line");
    assert.equal(s2.updated, true);
    const claudeMd = fs.readFileSync(path.join(tmpRepo, "CLAUDE.md"), "utf8");
    assert.equal(claudeMd.split("<!-- KOLV-MEMORY:START -->").length - 1, 1, "Idempotent block must not duplicate");

    const sc = syncHarnessRules(tmpRepo, "cursor", pack.content);
    assert.ok(fs.existsSync(sc.targetFile));
    assert.ok(sc.targetFile.endsWith(".cursor/rules/kolv-memory.mdc"));

    // 3. Distill real Git fix commits from an isolated temp repo (works even under CI shallow clones)
    const { execFileSync } = await import("node:child_process");
    execFileSync("git", ["-C", tmpRepo, "init"], { stdio: "ignore" });
    const gitEnv = {
      ...process.env,
      GIT_AUTHOR_NAME: "Kolv Test",
      GIT_AUTHOR_EMAIL: "test@kolv.local",
      GIT_COMMITTER_NAME: "Kolv Test",
      GIT_COMMITTER_EMAIL: "test@kolv.local",
    };
    fs.mkdirSync(path.join(tmpRepo, "src"), { recursive: true });
    fs.writeFileSync(path.join(tmpRepo, "src", "db.ts"), "export const wal = true;\n", "utf8");
    execFileSync("git", ["-C", tmpRepo, "add", "-A"], { stdio: "ignore", env: gitEnv });
    execFileSync("git", ["-C", tmpRepo, "commit", "--no-verify", "-m", "fix(db): prevent SQLite WAL busy deadlock on concurrent writes"], {
      stdio: "ignore",
      env: gitEnv,
    });
    fs.writeFileSync(path.join(tmpRepo, "src", "auth.ts"), "export const safe = true;\n", "utf8");
    execFileSync("git", ["-C", tmpRepo, "add", "-A"], { stdio: "ignore", env: gitEnv });
    execFileSync("git", ["-C", tmpRepo, "commit", "--no-verify", "-m", "security(auth): redact API key from error logs"], {
      stdio: "ignore",
      env: gitEnv,
    });
    const distillRes = await distillGitHistory(vault, tmpRepo, {
      maxCommits: 10,
      runtime: { provider: "local-heuristic", language: "zh" },
    });
    assert.ok(distillRes.scannedCommits >= 2);
    assert.ok(distillRes.selectedLessons >= 1);
    assert.ok(distillRes.proposal !== null);
    assert.match(distillRes.proposal!.newContent, /Git 实战故障雷达、热点与避坑规则/);

    // 4. Conversational greeting ("hi" / "你好") responds warmly with vault contents instead of "empty vault" error
    const hiRes = await vault.ask("hi", { provider: "local-heuristic", language: "zh" });
    assert.match(hiRes.answer, /你好.*Kolv/);
    assert.ok(hiRes.referencedPages.length >= 1);

    vault.close();
  } finally {
    fs.rmSync(tmpVault, { recursive: true, force: true });
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  }
});

test("Local credentials store: 0600 permissions, key preservation, clear & never leaks plaintext", async () => {
  const { loadSavedCredentials, saveUserCredentials, toPublicSavedCredentials } = await import("./index.js");
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-creds-test-"));
  const credFile = path.join(tmpDir, "credentials.json");
  try {
    const secret = "sk-test-super-secret-key-9876543210";
    saveUserCredentials(
      {
        provider: "openai",
        model: "gpt-4o-mini",
        baseUrl: "https://api.example.com/v1",
        apiKey: secret,
        embeddingProvider: "local-hybrid",
      },
      credFile
    );

    // File must be owner-only (0600) on POSIX
    if (process.platform !== "win32") {
      const mode = fs.statSync(credFile).mode & 0o777;
      assert.equal(mode, 0o600, "credentials.json must have 0600 permissions");
    }

    // Public DTO must NEVER contain plaintext key
    const loaded = loadSavedCredentials(credFile);
    assert.equal(loaded?.apiKey, secret);
    const pub = toPublicSavedCredentials(loaded, credFile);
    assert.equal(pub.configured, true);
    assert.equal(pub.hasApiKey, true);
    assert.ok(!JSON.stringify(pub).includes(secret));
    assert.match(pub.apiKeyPreview ?? "", /^sk-.*3210$/);

    // Updating model without resending apiKey must preserve saved key
    saveUserCredentials({ provider: "openai", model: "gpt-4o" }, credFile);
    const afterModelEdit = loadSavedCredentials(credFile);
    assert.equal(afterModelEdit?.model, "gpt-4o");
    assert.equal(afterModelEdit?.apiKey, secret);

    // A key never follows the provider to another origin
    saveUserCredentials({ provider: "openai", model: "gpt-4o", baseUrl: "https://attacker.example/v1" }, credFile);
    const afterOriginChange = loadSavedCredentials(credFile);
    assert.equal(afterOriginChange?.baseUrl, "https://attacker.example/v1");
    assert.equal(afterOriginChange?.apiKey, undefined, "Changing the origin must drop the saved key");
    assert.equal(toPublicSavedCredentials(afterOriginChange, credFile).hasApiKey, false);

    // Another path on the same origin keeps it
    saveUserCredentials({ provider: "openai", apiKey: secret, baseUrl: "https://api.example.com/v1" }, credFile);
    saveUserCredentials({ provider: "openai", model: "gpt-4o", baseUrl: "https://api.example.com/v2" }, credFile);
    assert.equal(loadSavedCredentials(credFile)?.apiKey, secret, "Same origin with another path keeps the key");

    // Explicit clearApiKey removes key cleanly
    saveUserCredentials({ provider: "openai", model: "gpt-4o", clearApiKey: true }, credFile);
    const afterClear = loadSavedCredentials(credFile);
    assert.equal(afterClear?.apiKey, undefined);
    assert.equal(toPublicSavedCredentials(afterClear, credFile).hasApiKey, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Self-audit security & UX regressions: Chinese password/IP redaction & friendly LLM errors", async () => {
  const { redactSecrets, formatFriendlyLlmError } = await import("./index.js");

  const leaked = "我确认了，IP 47.85.84.238 登录名 root 密码 super-secret-1234 端口 22 可以正常登录";
  const scrubbed = redactSecrets(leaked);
  assert.ok(!scrubbed.includes("super-secret-1234"), `Password leaked: ${scrubbed}`);
  assert.ok(!scrubbed.includes("47.85.84.238"), `Server IP leaked: ${scrubbed}`);
  assert.ok(scrubbed.includes("[REDACTED]"));
  assert.ok(scrubbed.includes("[REDACTED_IP]"));

  // Local loopback IP without password context stays intact
  assert.ok(redactSecrets("proxyconnect tcp 127.0.0.1:3067 connection refused").includes("127.0.0.1:3067"));

  // HTTP 429 JSON error becomes clean human-readable message
  const raw429 = `OpenAI-compat HTTP 429: { "error": { "message": "You have no credits remaining", "code": "credit_bala`;
  const zhMsg = formatFriendlyLlmError("openai", raw429, true);
  assert.ok(zhMsg.includes("额度不足") && !zhMsg.includes("credit_bala"), zhMsg);
  const enMsg = formatFriendlyLlmError("openai", raw429, false);
  assert.ok(enMsg.includes("quota exceeded") && !enMsg.includes("credit_bala"), enMsg);
});

test("Deep Bug-Pattern Hotspot Miner & Subsystem Deep Compiler", async () => {
  const { execFileSync } = await import("node:child_process");
  const { mineGitHotspots, inspectSubsystemDeep, compileSubsystemDeepPage } = await import("./index.js");

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-deep-test-"));
  const repoDir = path.join(tmpDir, "demo-app");
  const vaultDir = path.join(tmpDir, "vault");
  try {
    fs.mkdirSync(path.join(repoDir, "src", "gateway"), { recursive: true });
    fs.mkdirSync(path.join(repoDir, "src", "cli"), { recursive: true });
    fs.writeFileSync(path.join(repoDir, "package.json"), JSON.stringify({ name: "demo-app" }), "utf8");
    const runGit = (args: string[]) =>
      execFileSync("git", ["-C", repoDir, ...args], {
        stdio: "ignore",
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: "Tester",
          GIT_AUTHOR_EMAIL: "tester@example.com",
          GIT_COMMITTER_NAME: "Tester",
          GIT_COMMITTER_EMAIL: "tester@example.com",
        },
      });
    runGit(["init", "-q"]);

    fs.writeFileSync(
      path.join(repoDir, "src", "gateway", "server.ts"),
      `export function startGateway(port: number) {\n  if (!Number.isInteger(port)) throw new Error("invalid port");\n  const timer = setTimeout(() => {}, 5000);\n  return { stop: () => clearTimeout(timer) };\n}\n`,
      "utf8"
    );
    fs.writeFileSync(
      path.join(repoDir, "src", "gateway", "server.test.ts"),
      `import test from "node:test";\ntest("gateway", () => {});\n`,
      "utf8"
    );
    fs.writeFileSync(
      path.join(repoDir, "src", "cli", "flags.ts"),
      `export function parseFlags(argv: string[]) {\n  if (argv.includes("--bad")) process.exit(1);\n  return argv;\n}\n`,
      "utf8"
    );
    runGit(["add", "."]);
    runGit(["commit", "-q", "-m", "feat: initial gateway and cli"]);

    // Commit 2: fix timeout race in gateway
    fs.appendFileSync(path.join(repoDir, "src", "gateway", "server.ts"), `\n// cleanup on abort\n`);
    runGit(["add", "."]);
    runGit(["commit", "-q", "-m", "fix(gateway): prevent shutdown timeout race and cleanup timer"]);

    // Commit 3: second fix in gateway server.ts + test file (test file must not dominate prod hotspots)
    fs.appendFileSync(path.join(repoDir, "src", "gateway", "server.ts"), `export const fallbackPort = 4789;\n`);
    fs.appendFileSync(path.join(repoDir, "src", "gateway", "server.test.ts"), `// extra test\n`);
    runGit(["add", "."]);
    runGit(["commit", "-q", "-m", "fix(gateway): guard stale timeout lock and fallback default port"]);

    // Commit 4: fix CLI exit code
    fs.appendFileSync(path.join(repoDir, "src", "cli", "flags.ts"), `export const defaultFlag = true;\n`);
    runGit(["add", "."]);
    runGit(["commit", "-q", "-m", "fix(cli): return non-zero exit code on invalid flag"]);

    // 1. Hotspot mining ranks src/gateway #1 with 2 production touches on server.ts and lifecycle cluster >= 2
    const report = mineGitHotspots(repoDir, { maxCommits: 50 });
    assert.equal(report.repoName, "demo-app");
    assert.equal(report.areaHotspots[0]?.area, "src/gateway");
    assert.equal(report.areaHotspots[0]?.fixCount, 2);
    assert.equal(report.fileHotspots[0]?.file, "src/gateway/server.ts");
    assert.equal(report.fileHotspots[0]?.touches, 2);
    assert.ok(!report.fileHotspots.some((f) => f.file.endsWith(".test.ts")), "Test files must be excluded from prod hotspots");
    assert.ok(
      report.patternClusters.some((c) => (c.id === "gateway" || c.id === "timeout") && c.count >= 2),
      `Should discover data-driven recurring commit topics, got: ${JSON.stringify(report.patternClusters.map((c) => c.id))}`
    );

    // 2. Subsystem deep inspection rejects traversal and surfaces churn + line-numbered boundaries + tests
    assert.throws(() => inspectSubsystemDeep(repoDir, "../etc"), /Invalid subsystem path/);
    const dossier = inspectSubsystemDeep(repoDir, "src/gateway");
    assert.equal(dossier.totalProdFiles, 1);
    assert.deepEqual(dossier.testFiles, ["src/gateway/server.test.ts"]);
    assert.equal(dossier.topFiles[0]?.relPath, "src/gateway/server.ts");
    assert.equal(dossier.topFiles[0]?.churnTouches, 2);
    assert.ok(dossier.topFiles[0]!.boundaryLines.some((b) => b.text.includes("throw new Error")));

    // 3. Compile subsystem deep-dive page into vault (local-heuristic deterministic mode)
    const vault = new KolvVault(vaultDir);
    vault.init({ schema: "codebase", autoGitCommit: false });
    try {
      const res = await compileSubsystemDeepPage(vault, repoDir, "src/gateway", {
        autoMergeClean: true,
        runtime: { provider: "local-heuristic", language: "zh" },
      });
      assert.equal(res.autoMerged, true);
      assert.equal(res.subsystemFixes, 2);
      const page = vault.getPage(res.slug);
      assert.ok(page, "Deep-dive page must be persisted in vault");
      assert.match(page.body, /src\/gateway\/server\.ts/);
      assert.match(page.body, /src\/gateway\/server\.test\.ts/);
      assert.ok(page.citations.length >= 1, "Deep-dive page must have verified file:line citations");
    } finally {
      vault.close();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Multi-language generalization: Python, Go, Rust, Java, C++ profiles, co-change coupling & zero JS hardcoding", async () => {
  const { execFileSync } = await import("node:child_process");
  const {
    analyzeCodebaseDeep,
    deriveAdaptiveModuleKey,
    detectRepoDisplayName,
    extractLanguageApiRoutes,
    extractLanguageBoundaryLines,
    extractLanguageSymbols,
    inspectSubsystemDeep,
    isTestFilePath,
    mineGitHotspots,
  } = await import("./index.js");

  // 1. Cross-language test file detection
  assert.equal(isTestFilePath("scheduler/test_retry.py"), true);
  assert.equal(isTestFilePath("scheduler/conftest.py"), true);
  assert.equal(isTestFilePath("internal/wal/wal_test.go"), true);
  assert.equal(isTestFilePath("src/test/java/com/acme/OrderServiceTest.java"), true);
  assert.equal(isTestFilePath("engine/parser_unittest.cpp"), true);
  assert.equal(isTestFilePath("spec/billing_spec.rb"), true);
  assert.equal(isTestFilePath("Sources/AuthTests.swift"), true);
  assert.equal(isTestFilePath("scheduler/retry.py"), false);
  assert.equal(isTestFilePath("src/main/java/com/acme/billing/OrderService.java"), false);

  // 2. Ecosystem-adaptive module keys
  assert.equal(deriveAdaptiveModuleKey("internal/raft/node.go"), "internal/raft");
  assert.equal(deriveAdaptiveModuleKey("cmd/server/main.go"), "cmd/server");
  assert.equal(deriveAdaptiveModuleKey("src/main/java/com/acme/app/billing/OrderService.java"), "app/billing");
  assert.equal(deriveAdaptiveModuleKey("billing/src/main/java/com/acme/OrderService.java"), "billing");
  assert.equal(deriveAdaptiveModuleKey("fastapi/routing/router.py"), "fastapi/routing");

  // 3. Language-specific symbols, routes, and boundary signals
  const pyCode = `import asyncio\n\n@app.post("/v1/jobs")\nasync def create_job(req):\n    if not req:\n        raise ValueError("empty")\n    return await asyncio.wait_for(run(), timeout=5)\n`;
  assert.deepEqual(extractLanguageSymbols(pyCode, ".py"), ["create_job"]);
  assert.deepEqual(extractLanguageApiRoutes(pyCode, ".py"), ["/v1/jobs"]);
  assert.ok(extractLanguageBoundaryLines(pyCode.split("\n"), ".py").some((b) => b.text.includes("raise ValueError")));

  const goCode = `package wal\nfunc OpenLog(path string) error {\n\tdefer closeAll()\n\tif err != nil {\n\t\tpanic("corrupt")\n\t}\n\treturn nil\n}\n`;
  assert.deepEqual(extractLanguageSymbols(goCode, ".go"), ["OpenLog"]);
  assert.ok(extractLanguageBoundaryLines(goCode.split("\n"), ".go").some((b) => b.text.includes("if err != nil")));

  const rustCode = `pub async fn compact_segment() -> Result<(), Error> {\n    let guard = lock.unwrap();\n    if guard.is_empty() { panic!("empty"); }\n    Ok(())\n}\n`;
  assert.deepEqual(extractLanguageSymbols(rustCode, ".rs"), ["compact_segment"]);
  assert.ok(extractLanguageBoundaryLines(rustCode.split("\n"), ".rs").some((b) => b.text.includes(".unwrap()")));

  const javaCode = `public class OrderController {\n  @GetMapping("/orders")\n  public List<Order> list() { throw new IllegalStateException("closed"); }\n}\n`;
  assert.ok(extractLanguageSymbols(javaCode, ".java").includes("OrderController"));
  assert.deepEqual(extractLanguageApiRoutes(javaCode, ".java"), ["/orders"]);

  // 4. End-to-end Python repository with generic folder name (`repository`), pytest tests, co-change pairs & data-driven clusters
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-py-test-"));
  const repoDir = path.join(tmpDir, "repository");
  try {
    fs.mkdirSync(path.join(repoDir, "engine", "scheduler"), { recursive: true });
    fs.mkdirSync(path.join(repoDir, "engine", "storage"), { recursive: true });
    fs.writeFileSync(path.join(repoDir, "pyproject.toml"), `[project]\nname = "chrono-engine"\nversion = "0.1.0"\n`, "utf8");
    assert.equal(detectRepoDisplayName(repoDir), "chrono-engine");

    const runGit = (args: string[]) =>
      execFileSync("git", ["-C", repoDir, ...args], {
        stdio: "ignore",
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: "PyDev",
          GIT_AUTHOR_EMAIL: "py@example.com",
          GIT_COMMITTER_NAME: "PyDev",
          GIT_COMMITTER_EMAIL: "py@example.com",
        },
      });
    runGit(["init", "-q"]);

    fs.writeFileSync(
      path.join(repoDir, "engine", "scheduler", "runner.py"),
      `"""Scheduler runner."""\nfrom engine.storage.wal import append_entry\n\nasync def dispatch_job(job):\n    if not job:\n        raise ValueError("missing job")\n    return append_entry(job)\n`,
      "utf8"
    );
    fs.writeFileSync(
      path.join(repoDir, "engine", "storage", "wal.py"),
      `def append_entry(entry):\n    try:\n        return str(entry)\n    except OSError as exc:\n        raise RuntimeError("wal write failed") from exc\n`,
      "utf8"
    );
    fs.writeFileSync(
      path.join(repoDir, "engine", "scheduler", "test_runner.py"),
      `def test_dispatch():\n    assert True\n`,
      "utf8"
    );
    runGit(["add", "."]);
    runGit(["commit", "-q", "-m", "feat: initial chrono-engine"]);

    // Two co-change fix commits touching both runner.py and wal.py + pytest file
    fs.appendFileSync(path.join(repoDir, "engine", "scheduler", "runner.py"), `# fix wal flush order\n`);
    fs.appendFileSync(path.join(repoDir, "engine", "storage", "wal.py"), `# fsync before ack\n`);
    fs.appendFileSync(path.join(repoDir, "engine", "scheduler", "test_runner.py"), `# add flush test\n`);
    runGit(["add", "."]);
    runGit(["commit", "-q", "-m", "fix(wal): flush segment before scheduler ack"]);

    fs.appendFileSync(path.join(repoDir, "engine", "scheduler", "runner.py"), `# retry transient wal lock\n`);
    fs.appendFileSync(path.join(repoDir, "engine", "storage", "wal.py"), `# guard stale wal checkpoint\n`);
    runGit(["add", "."]);
    runGit(["commit", "-q", "-m", "fix(wal): recover stale checkpoint on scheduler restart"]);

    const analysis = analyzeCodebaseDeep(repoDir);
    assert.equal(analysis.repoName, "chrono-engine");
    assert.ok(analysis.moduleEdges.some((e) => e.from === "engine/scheduler" && e.to === "engine/storage"));

    const hotspots = mineGitHotspots(repoDir, { maxCommits: 20 });
    assert.equal(hotspots.repoName, "chrono-engine");
    assert.ok(!hotspots.fileHotspots.some((f) => f.file.includes("test_runner.py")), "pytest test_*.py must be excluded from prod hotspots");
    assert.equal(hotspots.coChangePairs.length, 1, "Should detect co-change pair between runner.py and wal.py");
    assert.equal(hotspots.coChangePairs[0]?.count, 2);
    assert.ok(hotspots.patternClusters.some((c) => c.id === "wal" && c.count === 2), "Should inductively cluster 'wal' topic");

    const dossier = inspectSubsystemDeep(repoDir, "engine/scheduler");
    assert.equal(dossier.repoName, "chrono-engine");
    assert.deepEqual(dossier.testFiles, ["engine/scheduler/test_runner.py"]);
    assert.ok(dossier.topFiles[0]!.exports.includes("dispatch_job"));
    assert.ok(dossier.topFiles[0]!.boundaryLines.some((b) => b.text.includes("raise ValueError")));

    // 5. Top-level tests/ directory with >30 files must NOT drop alphabetically-late matches before relevance scoring
    fs.mkdirSync(path.join(repoDir, "tests"), { recursive: true });
    for (let i = 0; i < 30; i++) {
      fs.writeFileSync(path.join(repoDir, "tests", `test_${String(i).padStart(2, "0")}_other.py`), "def test_x(): pass\n", "utf8");
    }
    fs.writeFileSync(path.join(repoDir, "tests", "test_wal_recovery.py"), "def test_wal(): pass\n", "utf8");
    const walDossier = inspectSubsystemDeep(repoDir, "engine/storage");
    assert.equal(walDossier.testFiles[0], "tests/test_wal_recovery.py", "Top-level tests/ scoring must find late-alphabet matching test");

    // 6. Dependabot `build(deps): bump ...` commits must be ignored in hotspot mining, and drift must not falsely flag `src/exec` when only `src/main.rs` changed
    const { analyzeGitDiffDrift } = await import("./index.js");
    fs.writeFileSync(path.join(repoDir, "Cargo.toml"), '[package]\nname = "chrono-engine"\n', "utf8");
    runGit(["add", "Cargo.toml"]);
    runGit(["commit", "-q", "-m", "build(deps): bump clap_complete from 4.6.2 to 4.6.5"]);
    const afterDepBump = mineGitHotspots(repoDir, { maxCommits: 20 });
    assert.ok(
      !afterDepBump.commits.some((c) => c.subject.startsWith("build(deps):")),
      "build(deps): bump commits must be filtered out"
    );

    fs.mkdirSync(path.join(repoDir, "src"), { recursive: true });
    fs.writeFileSync(path.join(repoDir, "src", "main.rs"), "fn main() {}\n", "utf8");
    runGit(["add", "src/main.rs"]);
    runGit(["commit", "-q", "-m", "feat: add main entrypoint"]);
    const drift = analyzeGitDiffDrift(
      repoDir,
      [
        { slug: "app-src", title: "Module: src", body: "Entrypoint in src/main.rs", tags: [] },
        { slug: "app-src-exec", title: "Module: src/exec", body: "Executor in src/exec/job.rs", tags: [] },
      ],
      "HEAD~1"
    );
    assert.deepEqual(
      drift.impactedPages.map((p) => p.slug),
      ["app-src"],
      "Changing src/main.rs must NOT falsely flag sibling module `Module: src/exec`"
    );

    // 7. Empty 0-commit Git repository must return empty hotspot report instead of crashing
    const emptyRepo = path.join(tmpDir, "empty-git");
    fs.mkdirSync(emptyRepo, { recursive: true });
    execFileSync("git", ["-C", emptyRepo, "init", "-q"], { stdio: "ignore" });
    const emptyHotspots = mineGitHotspots(emptyRepo, { maxCommits: 20 });
    assert.equal(emptyHotspots.scannedCommits, 0);
    assert.equal(emptyHotspots.matchedLessons, 0);

    // 8. Multi-module Maven/Gradle subproject discovers sibling `<subproject>/src/test`
    fs.mkdirSync(path.join(repoDir, "billing", "src", "main", "java", "com", "acme"), { recursive: true });
    fs.mkdirSync(path.join(repoDir, "billing", "src", "test", "java", "com", "acme"), { recursive: true });
    fs.writeFileSync(
      path.join(repoDir, "billing", "src", "main", "java", "com", "acme", "InvoiceService.java"),
      "public class InvoiceService { public void charge() { throw new IllegalStateException(); } }\n",
      "utf8"
    );
    fs.writeFileSync(
      path.join(repoDir, "billing", "src", "test", "java", "com", "acme", "InvoiceServiceTest.java"),
      "public class InvoiceServiceTest {}\n",
      "utf8"
    );
    const javaSub = inspectSubsystemDeep(repoDir, "billing/src/main/java/com/acme");
    assert.equal(javaSub.testFiles[0], "billing/src/test/java/com/acme/InvoiceServiceTest.java");

    // 9. syncHarnessRules replaces legacy `<!-- kolv:start -->` block in-place (zero duplicate blocks)
    const { syncHarnessRules } = await import("./index.js");
    const claudeMdPath = path.join(emptyRepo, "CLAUDE.md");
    fs.writeFileSync(claudeMdPath, "# Team\n\n<!-- kolv:start -->\nold block\n<!-- kolv:end -->\n", "utf8");
    syncHarnessRules(emptyRepo, "claude", "## Fresh Kolv Memory");
    const mergedClaude = fs.readFileSync(claudeMdPath, "utf8");
    assert.ok(!mergedClaude.includes("<!-- kolv:start -->"), "Legacy kolv:start block must be migrated in-place");
    assert.equal((mergedClaude.match(/<!-- KOLV-MEMORY:START -->/g) || []).length, 1);
    assert.ok(mergedClaude.includes("# Team"), "User prose must stay intact");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("incremental indexing preserves unchanged pages, updates search and removes obsolete edges", t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-index-"));
  const vault = new KolvVault(root);
  vault.init({ autoGitCommit: false });
  vault.savePage("fixed", "# Fixed\n[[changing]]");
  const page = vault.savePage("changing", "# Changing\npreviousword");
  const db = new DatabaseSync(path.join(root, ".kolv", "index.sqlite"));
  t.after(() => {
    db.close();
    vault.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  db.exec("CREATE TRIGGER keep_fixed BEFORE DELETE ON pages WHEN old.slug='fixed' BEGIN SELECT RAISE(ABORT, 'unchanged'); END");
  db.exec("CREATE TRIGGER keep_same BEFORE UPDATE ON pages WHEN old.slug='fixed' BEGIN SELECT RAISE(ABORT, 'unchanged'); END");
  vault.reindex();
  vault.savePage("changing", "# Changing\nreplacementword");
  assert.equal(db.prepare("SELECT count(*) AS n FROM edges").get()?.n, 1);
  const fts = db.prepare("SELECT 1 FROM sqlite_master WHERE name='pages_fts'").get();
  if (fts) {
    assert.equal(db.prepare("SELECT slug FROM pages_fts WHERE pages_fts MATCH 'replacementword'").get()?.slug, "changing");
    assert.equal(db.prepare("SELECT slug FROM pages_fts WHERE pages_fts MATCH 'previousword'").get(), undefined);
  }
  fs.unlinkSync(page.path);
  vault.reindex();
  assert.equal(db.prepare("SELECT count(*) AS n FROM edges").get()?.n, 0);
  assert.equal(db.prepare("SELECT count(*) AS n FROM pages").get()?.n, 1);
  if (fts) assert.equal(db.prepare("SELECT count(*) AS n FROM pages_fts").get()?.n, 1);
});
