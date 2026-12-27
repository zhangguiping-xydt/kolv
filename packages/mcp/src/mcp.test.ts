import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { KolvVault, usageStudy } from "@kolv/core";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mcpEntry = path.resolve(__dirname, "index.js");

function getFirstText(result: unknown): string {
  const obj = result && typeof result === "object" ? (result as { content?: unknown }) : {};
  const arr = Array.isArray(obj.content) ? obj.content : [];
  const first = arr[0] as { type?: string; text?: string } | undefined;
  return first?.text ?? "";
}

test("two independent MCP processes share only approved, still-supported lessons", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-handoff-"));
  const vault = new KolvVault(dir);
  vault.init({ autoGitCommit: false });
  t.after(() => {
    vault.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  vault.savePage("handbook", "# Recovery\n\nCurrent Invoice store: Ledger");
  vault.savePage("terms", "# Billing\n\nInvoice timeout（发票超时）");
  const connect = async (name: string) => {
    const client = new Client({ name, version: "1.0.0" });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [mcpEntry, "--vault", dir],
        stderr: "pipe",
      })
    );
    return client;
  };
  const author = await connect("writer");
  const request = {
    name: "kolv_propose_knowledge",
    arguments: {
      slug: "invoice-timeout",
      title: "Invoice timeout",
      agentName: "writer",
      reason: "reproduced and fixed",
      lesson: {
        solution: "rollback then retry",
        verification: "recovery test passed",
        evidence: ["handbook"],
      },
    },
  };
  const scoped = await author.callTool({name: request.name, arguments: {
    ...request.arguments, title:"Ledger replay", slug:"ledger-replay",
    lesson:{...request.arguments.lesson, when:{kind:"refund"}, solution:"use refund branch"}
  }});
  assert.notEqual(scoped.isError,true);
  vault.acceptProposal(JSON.parse(getFirstText(scoped)).proposalId);
  const proposed = await author.callTool(request);
  await author.close();
  assert.notEqual(proposed.isError, true);
  const { proposalId } = JSON.parse(getFirstText(proposed));
  const reader = await connect("reader");
  try {
    const query = async (mode: string, details = false) =>
      getFirstText(
        await reader.callTool({
          name: "kolv_get_context_pack",
          arguments: { task: "怎么处理发票超时", mode, details },
        })
      );
    assert.doesNotMatch(await query("memory"), /rollback then retry/);
    vault.acceptProposal(proposalId);
    const compact = JSON.parse(await query("memory"));
    assert.deepEqual(compact.lessons, [{solution: "rollback then retry", evidence: ["handbook"]}]);
    assert.equal(compact.past, undefined);
    const scopedQuery = async (mode: string, kind?: string, details = false) => getFirstText(await reader.callTool({
      name:"kolv_get_context_pack", arguments:{task:"Ledger replay",mode,details,when:kind?{kind}:undefined}
    }));
    assert.doesNotMatch(await scopedQuery("memory"),/use refund branch/);
    assert.doesNotMatch(await scopedQuery("memory","sale",true),/use refund branch/);
    assert.match(await scopedQuery("memory","refund"),/use refund branch/);
    assert.match(await scopedQuery("memory","refund",true),/recovery test passed/);
    assert.match(await scopedQuery("brief","refund"),/use refund branch/);
    for (const mode of ["memory","brief"]) {
      const inline = (task: string) => reader.callTool({name:"kolv_get_context_pack",arguments:{task,mode}});
      assert.match(getFirstText(await inline("Ledger replay kind=refund")), /use refund branch/);
      assert.doesNotMatch(getFirstText(await inline("Ledger replay kind=sale")), /use refund branch/);
    }
    assert.doesNotMatch(await scopedQuery("full","sale"),/use refund branch/);
    usageStudy(dir, "start");
    const lesson = JSON.parse(await query("memory", true)).lessons[0];
    assert.equal(lesson.agent, "writer");
    assert.equal(lesson.learnedAliases[0].slug, "terms");
    assert.equal(lesson.learnedAliases[0].line, 3);
    assert.match(await query("brief"), /rollback then retry/);
    vault.savePage("handbook", "# Recovery\n\nCurrent Invoice store: Archive");
    assert.equal(JSON.parse(await query("memory")).stale.length, 1);
    assert.doesNotMatch(await query("brief"), /rollback then retry/);
    const report = usageStudy(dir, "report");
    assert.equal(report.observations, 2);
    assert.equal(report.withLesson, 1);
    assert.equal(report.withheld, 1);
    assert.ok(report.receipts.every(receipt => receipt.channel === "mcp"));
  } finally {
    await reader.close();
  }
});

test("MCP stdio server: tools/list, search, read, graph, contradictions, propose & cross-process refresh", async () => {
  const tmpVault = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-mcp-test-"));
  const seedVault = new KolvVault(tmpVault);
  seedVault.init({ schema: "codebase", autoGitCommit: false });
  seedVault.savePage(
    "core-architecture",
    "---\ntitle: Core Architecture\ncategory: Architecture\ntags: [architecture, sqlite]\nsummary: Core system uses SQLite WAL mode.\n---\n\n# Core Architecture\n\nLinks to [[storage-engine]].\n"
  );
  seedVault.savePage(
    "storage-engine",
    "---\ntitle: Storage Engine\ncategory: Architecture\ntags: [storage, wal]\nsummary: Embedded SQLite FTS5 storage.\n---\n\n# Storage Engine\n\nBacked by [[core-architecture]].\n"
  );
  seedVault.close();

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [mcpEntry, "--vault", tmpVault],
    stderr: "pipe",
  });
  const client = new Client({ name: "kolv-mcp-test-client", version: "1.0.0" });

  try {
    await client.connect(transport);

    // 1. Verify all 8 tools are exposed with accurate MCP ToolAnnotations (required by Codex/strict clients)
    const listed = await client.listTools();
    const names = listed.tools.map((t) => t.name).sort();
    assert.deepEqual(names, [
      "kolv_get_context_pack",
      "kolv_graph_neighbors",
      "kolv_inspect_subsystem",
      "kolv_list_contradictions",
      "kolv_mine_hotspots",
      "kolv_propose_knowledge",
      "kolv_read_page",
      "kolv_search",
    ]);
    const toolByName = new Map(listed.tools.map((t) => [t.name, t]));
    for (const roName of [
      "kolv_search",
      "kolv_read_page",
      "kolv_graph_neighbors",
      "kolv_list_contradictions",
      "kolv_get_context_pack",
      "kolv_mine_hotspots",
      "kolv_inspect_subsystem",
    ]) {
      const ann = toolByName.get(roName)?.annotations;
      assert.equal(ann?.readOnlyHint, true, `${roName} must declare readOnlyHint: true`);
      assert.equal(ann?.destructiveHint, false, `${roName} must declare destructiveHint: false`);
      assert.equal(ann?.openWorldHint, false, `${roName} must declare openWorldHint: false`);
    }
    assert.equal(toolByName.get("kolv_propose_knowledge")?.annotations?.readOnlyHint, false);
    assert.equal(toolByName.get("kolv_propose_knowledge")?.annotations?.destructiveHint, false);

    // 2. Hybrid search returns seeded page
    const searchRes = await client.callTool({
      name: "kolv_search",
      arguments: { query: "SQLite WAL", limit: 5 },
    });
    assert.notEqual(searchRes.isError, true);
    assert.match(getFirstText(searchRes), /core-architecture/);

    // 3. Read page works; missing page returns structured isError:true without crashing
    const readRes = await client.callTool({
      name: "kolv_read_page",
      arguments: { slug: "core-architecture" },
    });
    assert.notEqual(readRes.isError, true);
    assert.match(getFirstText(readRes), /Links to \[\[storage-engine\]\]/);

    const missingRead = await client.callTool({
      name: "kolv_read_page",
      arguments: { slug: "does-not-exist" },
    });
    assert.equal(missingRead.isError, true);

    // 4. Graph neighbors returns linked neighbor; missing center returns isError:true
    const neighbors = await client.callTool({
      name: "kolv_graph_neighbors",
      arguments: { slug: "core-architecture", depth: 1 },
    });
    assert.notEqual(neighbors.isError, true);
    assert.match(getFirstText(neighbors), /storage-engine/);

    const missingNeighbors = await client.callTool({
      name: "kolv_graph_neighbors",
      arguments: { slug: "nonexistent-node", depth: 1 },
    });
    assert.equal(missingNeighbors.isError, true);

    // 5. Cross-process out-of-band disk edit is automatically detected via refreshIfStale()
    fs.writeFileSync(
      path.join(tmpVault, "wiki", "live-hotfix.md"),
      "---\ntitle: Live Hotfix\ncategory: Ops\ntags: [hotfix, nebulacode]\nsummary: Added externally while MCP server was running.\n---\n\n# Live Hotfix\n\nUnique token: nebulacode.\n",
      "utf8"
    );
    const liveSearch = await client.callTool({
      name: "kolv_search",
      arguments: { query: "nebulacode", limit: 5 },
    });
    assert.notEqual(liveSearch.isError, true);
    assert.match(getFirstText(liveSearch), /live-hotfix/);

    // 6. Agent proposal stages into Review Inbox and shows up in contradictions check if conflicting
    const proposeRes = await client.callTool({
      name: "kolv_propose_knowledge",
      arguments: {
        slug: "core-architecture",
        title: "Core Architecture",
        category: "Architecture",
        tags: ["architecture", "concurrency"],
        body: "# Core Architecture\n\nDeprecated SQLite WAL mode in favor of single-writer lock.",
        reason: "Document concurrency finding",
        agentName: "test-agent",
      },
    });
    assert.notEqual(proposeRes.isError, true);
    assert.match(getFirstText(proposeRes), /"staged": true/);

    // 7. Token-budgeted Context Pack tool compiles relevant context and logs telemetry
    const packRes = await client.callTool({
      name: "kolv_get_context_pack",
      arguments: { task: "SQLite WAL concurrency", maxTokens: 1500, format: "claude" },
    });
    assert.notEqual(packRes.isError, true);
    const packJson = JSON.parse(getFirstText(packRes)) as {
      packTokens: number;
      includedPages: Array<{ slug: string }>;
      content: string;
    };
    assert.ok(packJson.packTokens > 0 && packJson.packTokens <= 1700);
    assert.ok(packJson.includedPages.some((p) => p.slug === "core-architecture"));
    assert.match(packJson.content, /Kolv Compiled Context Pack/);
    const brief = await client.callTool({
      name: "kolv_get_context_pack", arguments: { task: "nebula", mode: "brief", maxTokens: 400 },
    });
    assert.equal(JSON.parse(getFirstText(brief)).mode, "brief");
    assert.doesNotMatch(getFirstText(brief), /core-architecture|tokensSaved/);
    const badIntent = await client.callTool({
      name: "kolv_get_context_pack", arguments: { task: "test", intent: { description: "test", symbols: ["path/to/code"] } },
    });
    assert.equal(badIntent.isError, true);
    const missingSource = await client.callTool({
      name: "kolv_get_context_pack", arguments: { task: "../outside.py:1", mode: "source" },
    });
    assert.equal(missingSource.isError, true);
    fs.writeFileSync(path.join(tmpVault,"wiki","trace-sample.md"),
      "---\ntitle: Trace sample\ntags: [kolv-source-locations]\n---\n\n# Trace sample\n\n" +
      "- \x60a.py:1\x60 · \x60call_job\x60\n- \x60b.py:2\x60 · \x60run_job\x60\n  call a.py:1 @3 -> b.py:2\n");
    const trace = await client.callTool({
      name: "kolv_get_context_pack", arguments: { task: "a.py:1", mode: "trace", depth: 1 },
    });
    assert.equal(JSON.parse(getFirstText(trace)).edges[0].callee, "b.py:2");
    for (const depth of [1, 4]) {
      const missingTrace = await client.callTool({
        name: "kolv_get_context_pack", arguments: { task: "outside.py:1", mode: "trace", depth },
      });
      assert.equal(missingTrace.isError, true);
    }

    const contradictions = await client.callTool({
      name: "kolv_list_contradictions",
      arguments: {},
    });
    assert.notEqual(contradictions.isError, true);
    assert.match(getFirstText(contradictions), /core-architecture/);
  } finally {
    await client.close();
    fs.rmSync(tmpVault, { recursive: true, force: true });
  }
});

test("impact mode shows only live related declarations through MCP",async(t)=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"kolv-impact-mcp-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const project=path.join(dir,"source");
  const root=path.join(dir,"vault");
  fs.mkdirSync(project);
  fs.writeFileSync(path.join(project,"api.py"),"from ledger import post_entry\ndef invoice():\n    return post_entry()\n");
  fs.writeFileSync(path.join(project,"ledger.py"),"def post_entry():\n    return 736298\n");
  const vault=new KolvVault(root);
  vault.init({schema:"codebase",autoGitCommit:false});
  try {
    await vault.compile([{kind:"codebase",value:project}],{
      autoMergeClean:true,runtime:{provider:"local-heuristic"},
    });
  } finally { vault.close(); }
  const client = new Client({name:"scope",version:"1.0.0"});
  await client.connect(new StdioClientTransport({command:process.execPath,args:[mcpEntry,"--vault",root],stderr:"pipe"}));
  try{
    const query=async (task:string)=>getFirstText(await client.callTool({
      name:"kolv_get_context_pack",arguments:{task,mode:"impact"},
    }));
    const result=await query("post_entry");
    assert.doesNotMatch(result,/736298/);
    assert.deepEqual(JSON.parse(result).checks,[{location:"api.py:2",symbol:"invoice",reason:"caller",at:3}]);
    fs.unlinkSync(path.join(project,"api.py"));
    assert.deepEqual(JSON.parse(await query("ledger.py:1")).checks,[]);
  } finally { await client.close(); }
});

test("MCP mining tools reach only the repositories this vault was compiled from", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-mcp-repo-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const make = (name: string, subject: string, files: string[]) => {
    const repo = path.join(dir, name);
    for (const file of files) {
      fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
      fs.writeFileSync(path.join(repo, file), "export function a() { return 736298; }\n");
    }
    for (const args of [["init", "-q"], ["add", "."], ["commit", "-q", "-m", subject]]) {
      execFileSync("git", ["-c", "user.email=test@example.com", "-c", "user.name=test", ...args], { cwd: repo, stdio: "pipe" });
    }
    return repo;
  };
  const held = make("held", "fix: guard the entry", ["src/a.js"]);
  const outer = make("outer", "fix: outer change", ["packages/core/src/a.js", "packages/other/b.js"]);
  const unrelated = make("unrelated", "fix: private-project-token", ["src/a.js"]);

  // A vault compiled from `source`, served by an MCP process of its own.
  const serve = async (name: string, source: string) => {
    const root = path.join(dir, `${name}-vault`);
    const vault = new KolvVault(root);
    vault.init({ schema: "codebase", autoGitCommit: false });
    try {
      await vault.compile([{ kind: "codebase", value: source }], { autoMergeClean: true, runtime: { provider: "local-heuristic" } });
    } finally {
      vault.close();
    }
    const client = new Client({ name: "scope", version: "1.0.0" });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [mcpEntry, "--vault", root], stderr: "pipe" }));
    return client;
  };
  const tools = (client: Client, subsystem: string) => [
    ["kolv_mine_hotspots", (repoDir?: string) => ({ maxCommits: 20, ...(repoDir ? { repoDir } : {}) })],
    ["kolv_inspect_subsystem", (repoDir?: string) => ({ subsystem, maxCommits: 20, ...(repoDir ? { repoDir } : {}) })],
  ] as const;
  const accepted = async (client: Client, subsystem: string, repoDir: string | undefined, repoName: string) => {
    for (const [name, argumentsFor] of tools(client, subsystem)) {
      const result = await client.callTool({ name, arguments: argumentsFor(repoDir) });
      assert.notEqual(result.isError, true, `${name} with ${repoDir}: ${getFirstText(result)}`);
      assert.equal(JSON.parse(getFirstText(result)).repoName, repoName);
    }
  };
  const refused = async (client: Client, subsystem: string, repoDir: string, reason: RegExp) => {
    for (const [name, argumentsFor] of tools(client, subsystem)) {
      const result = await client.callTool({ name, arguments: argumentsFor(repoDir) });
      assert.equal(result.isError, true, `${name} accepted ${repoDir}`);
      assert.match(getFirstText(result), reason);
      assert.doesNotMatch(getFirstText(result), /private-project-token/);
    }
  };

  const whole = await serve("whole", held);
  const folder = await serve("folder", path.join(outer, "packages", "core"));
  try {
    // A repository compiled from its root: itself, and nothing beside it.
    await accepted(whole, "src", undefined, "held");
    await accepted(whole, "src", held, "held");
    await refused(whole, "src", unrelated, /Not known to this vault/);
    await refused(whole, "src", outer, /Not known to this vault/);
    await refused(whole, "src", dir, /Not known to this vault/);
    await refused(whole, "src", path.join(dir, "nowhere"), /repoDir does not exist/);

    // A folder compiled out of a larger repository: the Git tools read that repository and no other.
    await accepted(folder, "packages/core/src", undefined, "outer");
    await accepted(folder, "packages/core/src", outer, "outer");
    await refused(folder, "packages/core/src", path.join(outer, "packages", "other"), /Not known to this vault/);
    await refused(folder, "packages/core/src", held, /Not known to this vault/);
    await refused(folder, "packages/core/src", dir, /Not known to this vault/);
  } finally {
    await whole.close();
    await folder.close();
  }
});

test("MCP full packs use a single repository baseline and never connect unrelated modules", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-mcp-architecture-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const project = path.join(dir, "shop");
  const root = path.join(dir, "vault");
  for (const name of ["billing", "mailer"]) {
    const mod = path.join(project, "packages", name);
    fs.mkdirSync(mod, { recursive: true });
    fs.writeFileSync(path.join(mod, "index.ts"), "// filler\n".repeat(999) + "export const value = 1;");
  }
  const vault = new KolvVault(root);
  vault.init({ schema: "codebase", autoGitCommit: false });
  try {
    await vault.compile([{ kind: "codebase", value: project }], {
      autoMergeClean: true, runtime: { provider: "local-heuristic" },
    });
  } finally {
    vault.close();
  }

  const client = new Client({ name: "architecture", version: "1.0.0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [mcpEntry, "--vault", root], stderr: "pipe" }));
  try {
    const result = await client.callTool({
      name: "kolv_get_context_pack", arguments: { task: "shop architecture", mode: "full", maxTokens: 8000 },
    });
    assert.notEqual(result.isError, true);
    const pack = JSON.parse(getFirstText(result));
    assert.equal(pack.baselineTokens, 18000);
    assert.equal(pack.tokensSaved, 18000 - pack.packTokens);
    assert.match(pack.content, /Architecture coverage: 2 \/ 2 .*100%/);
    assert.match(pack.content, /0 static cross-module edges/);
    assert.doesNotMatch(pack.content, /delegate workflow|->>|mod_\w+ -\.-> mod_/);
  } finally {
    await client.close();
  }
});
