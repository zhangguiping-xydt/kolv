import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { KolvVault, buildContextPack, estimateTokens } from "./index.js";

function fixture(context: TestContext) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-compile-"));
  const source = path.join(root, "sample");
  fs.mkdirSync(source);
  const vault = new KolvVault(path.join(root, "vault"));
  vault.init({ autoGitCommit: false });
  context.after(() => {
    vault.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  return { vault, source };
}

test("same-named documents keep distinct targets in the inbox and on incremental updates", async (context) => {
  const { vault, source } = fixture(context);
  const files = ["alpha", "beta"].map((team) => {
    const folder = path.join(source, team);
    fs.mkdirSync(folder);
    const filename = path.join(folder, "README.md");
    fs.writeFileSync(filename, `${team} maintains this service and its configuration.`);
    return filename;
  });
  const result = await vault.compile([{ kind: "path", value: source }]);
  assert.equal(new Set(result.proposals.map((proposal) => proposal.targetSlug)).size, 2);
  for (const proposal of result.proposals) vault.acceptProposal(proposal.id);
  const original = vault.listPages().find((page) => page.sources.includes(files[0]))!;
  fs.writeFileSync(files[1], "Beta transferred ownership to another team.");
  const update = await vault.compile([{ kind: "path", value: source }], { autoMergeClean: true });
  assert.equal(update.skippedSources, 1);
  assert.equal(update.autoMerged.length, 1);
  assert.equal(vault.listPages().length, 2);
  assert.equal(vault.getPage(original.slug)?.rawMarkdown, original.rawMarkdown);
  assert.match(vault.getPage(update.autoMerged[0].slug)!.body, /transferred ownership/);
});

test("recompilation preserves external edits even after reindexing, but merges untouched pages", async (context) => {
  const { vault, source } = fixture(context);
  const file = path.join(source, "notes.md");
  const compile = async (version: number) => {
    fs.writeFileSync(file, `Our service is running release ${version} in staging.`);
    return vault.compile([{ kind: "path", value: file }], { autoMergeClean: true });
  };
  assert.equal((await compile(1)).autoMerged.length, 1);
  assert.equal((await compile(2)).autoMerged.length, 1);
  fs.appendFileSync(vault.getPage("notes")!.path, "\n## Owner notes\nKeep this manual addition.\n");
  vault.reindex();
  const result = await compile(3);
  assert.equal(result.autoMerged.length, 0);
  assert.equal(result.heldForReview.length, 1);
  assert.match(vault.getPage("notes")!.body, /Keep this manual addition/);
  const pending = result.heldForReview[0];
  vault.acceptProposal(pending.id, pending.newContent + "\nReviewed manual note.\n");
  assert.equal((await compile(4)).heldForReview.length, 1);
  assert.match(vault.getPage("notes")!.body, /Reviewed manual note/);
});

test("a failed model call is reported, never merged, never recorded, and leaves existing pages alone", async (context) => {
  const { vault, source } = fixture(context);
  const file = path.join(source, "notes.md");
  const write = (version: number) =>
    fs.writeFileSync(file, `# Notes\n\nOur service retries failed tasks ${version} times before alerting.`);
  const compile = () => vault.compile([{ kind: "path", value: file }], { autoMergeClean: true });
  const savedKey = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  try {
    // A page written by the local compiler
    write(1);
    assert.equal((await compile()).autoMerged.length, 1);
    const page = vault.getPage("notes")!;

    // The model cannot be reached: nothing replaces the page and nothing is recorded
    vault.updateConfig({ provider: "openai" });
    write(2);
    const failed = await compile();
    assert.equal(failed.failedSources.length, 1);
    assert.match(failed.failedSources[0].reason, /No API key configured/);
    assert.equal(failed.autoMerged.length, 0);
    assert.equal(failed.heldForReview.length, 0);
    assert.equal(failed.processedSources, 0);
    assert.equal(vault.getPage("notes")?.rawMarkdown, page.rawMarkdown);
    assert.equal(vault.listProposals("pending").length, 0);

    // The next run asks the model again instead of skipping the source
    const again = await compile();
    assert.equal(again.skippedSources, 0);
    assert.equal(again.failedSources.length, 1);
  } finally {
    if (savedKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = savedKey;
  }
});

test("a failed model call offers a new page for review, labelled as a local result", async (context) => {
  const { vault, source } = fixture(context);
  const file = path.join(source, "fresh.md");
  fs.writeFileSync(file, "# Fresh\n\nAlpha retries failed tasks three times before alerting.");
  const savedKey = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  try {
    vault.updateConfig({ provider: "openai" });
    const result = await vault.compile([{ kind: "path", value: file }], { autoMergeClean: true });
    assert.equal(result.autoMerged.length, 0, "A local stand-in is never merged on its own");
    assert.equal(result.heldForReview.length, 1);
    assert.equal(result.heldForReview[0].proposedBy, "local-heuristic");
    assert.match(result.heldForReview[0].reason, /model call failed/i);
    assert.equal(result.failedSources.length, 1);
  } finally {
    if (savedKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = savedKey;
  }
});

test("a source is skipped only for the same provider, model and compiler revision", async (context) => {
  const { vault, source } = fixture(context);
  const file = path.join(source, "notes.md");
  fs.writeFileSync(file, "# Notes\n\nOur service retries failed tasks three times before alerting.");
  const compile = () => vault.compile([{ kind: "path", value: file }], { autoMergeClean: true });
  assert.equal((await compile()).skippedSources, 0);
  assert.equal((await compile()).skippedSources, 1);
  vault.updateConfig({ model: "another-model" });
  assert.equal((await compile()).skippedSources, 0, "Another model gives another page, so the source is compiled again");
});

test("model output does not replace a page from other sources, or skip a conflict the source states, on its own word", async (context) => {
  const { vault, source } = fixture(context);
  const { serializeCompiledMarkdown } = await import("./markdown.js");
  const second = path.join(source, "second.md");
  const keepBehaviour =
    "## Behaviour\n\nThe scheduler retries failed tasks three times before alerting.\n\nThe scheduler publishes a queue depth metric each minute.";
  vault.savePage(
    "scheduler",
    serializeCompiledMarkdown(
      {
        slug: "scheduler",
        title: "Scheduler",
        category: "Concepts",
        tags: [],
        summary: "Scheduler behaviour",
        updatedAt: new Date().toISOString(),
        sources: [path.join(source, "first.md")],
      },
      "## Behaviour\n\nThe scheduler retries failed tasks three times before alerting."
    )
  );
  const modelPage = (body: string) => ({
    pages: [
      { targetSlug: "scheduler", title: "Scheduler", category: "Concepts", tags: [], summary: "s", reason: "model update", body, contradictions: [] },
    ],
  });
  let reply: ReturnType<typeof modelPage> = modelPage(keepBehaviour);
  const urls: string[] = [];
  const realFetch = globalThis.fetch;
  const savedKey = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "sk-test-offline-model-000000000000";
  globalThis.fetch = (async (input: string | URL) => {
    urls.push(String(input));
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  try {
    vault.updateConfig({ provider: "openai" });
    const compile = (text: string) => {
      fs.writeFileSync(second, `# Second\n\n${text}`);
      return vault.compile([{ kind: "path", value: second }], { autoMergeClean: true });
    };

    // The model rewrites a page written from another source and reports no conflict
    const foreign = await compile("The scheduler publishes a queue depth metric.");
    assert.equal(foreign.autoMerged.length, 0, "A first rewrite from a new source waits for review");
    assert.ok(foreign.heldForReview[0]?.contradictions.some((c) => c.id.startsWith("gate-origin-")));
    vault.acceptProposal(foreign.heldForReview[0].id);

    // Once the page cites this source, an update from it merges when nothing conflicts
    const clean = await compile("The scheduler publishes a queue depth metric every minute.");
    assert.equal(clean.autoMerged.length, 1, clean.heldForReview[0]?.contradictions.map((c) => c.id).join(","));
    assert.equal(clean.autoMerged[0].slug, "scheduler");

    // The model keeps silent about a conflict that the source states up front
    const silent = await compile("The scheduler no longer retries failed tasks; it alerts at once.");
    assert.equal(silent.autoMerged.length, 0);
    assert.ok(silent.heldForReview[0]?.contradictions.some((c) => c.id.startsWith("gate-local-")));

    // Every request went to the stubbed provider endpoint
    assert.ok(urls.length >= 3 && urls.every((url) => url.startsWith("https://api.openai.com/")));
  } finally {
    globalThis.fetch = realFetch;
    if (savedKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = savedKey;
  }
});

test("separate agents can submit competing proposals without deleting each other's work", (context) => {
  const { vault } = fixture(context);
  const common = { slug: "plan", title: "Plan", reason: "Please review" };
  const first = vault.proposeFromAgent({ ...common, agentName: "Agent A", body: "First proposal" });
  const second = vault.proposeFromAgent({ ...common, agentName: "Agent B", body: "Second proposal" });
  assert.equal(vault.listProposals("pending").length, 2);
  assert.match(vault.getProposal(first.id)!.newContent, /First proposal/);
  vault.acceptProposal(second.id);
  assert.throws(() => vault.acceptProposal(first.id), /Stale proposal/);
});

test("changing only a startup script invalidates the codebase reading guide", async (context) => {
  const { vault, source } = fixture(context);
  fs.writeFileSync(path.join(source, "index.ts"), "export const value = 1;\n");
  const compile = (command: string) => {
    fs.writeFileSync(path.join(source, "package.json"), JSON.stringify({ name: "sample", scripts: { dev: command } }));
    return vault.compile([{ kind: "path", value: source }], { autoMergeClean: true });
  };
  await compile("node old.js");
  assert.equal((await compile("node old.js")).skippedSources, 1);
  assert.equal((await compile("node new.js")).processedSources, 1);
  assert.match(vault.getPage("sample-reading-guide")!.body, /node new\.js/);
});

test("context packs cap long fenced code and retain balanced fences", (context) => {
  const { vault } = fixture(context);
  for (const marker of ["```", "~~~~"]) {
    vault.savePage("bravo", `# Bravo\n\n${marker}ts\n${"const entry = '编译测试';\n".repeat(400)}${marker}\n`);
    for (const format of ["markdown", "cursor", "agents"] as const) {
      const pack = buildContextPack(vault, { task: "bravo", maxTokens: 600, format, language: "zh" });
      assert.ok(estimateTokens(pack.content) <= 600);
      assert.equal(pack.content.split(marker).length, 3);
      assert.match(pack.content, /truncated/);
    }
  }
});

test("local review compares later claims, scopes negation and compares like-for-like quantities", async (t) => {
  const { detectLocalContradictions } = await import("./llm.js");
  const { vault } = fixture(t);
  const filler = "The queue publishes load metrics.\n".repeat(80);
  const claim = "The scheduler retries failed tasks three times before alerting.";
  vault.savePage("policy", "# Policy\n\n" + filler + claim + "\n订单服务在超时后默认重试3次再报警。");
  const page = vault.getPage("policy")!;
  const check = (text: string) => detectLocalContradictions(
    { id: "s", kind: "note", name: "policy", origin: "note://policy", contentHash: "fixture", text: filler + text },
    [page],
  );
  for (const text of [
    "The scheduler no longer retries failed tasks; it alerts at once.",
    "The scheduler does not retry failed tasks.",
    "The scheduler never retries failed tasks.",
    claim.replace("three", "five"),
    "订单服务在超时后默认重试5次再报警。",
  ]) assert.equal(check(text).length, 1, text);
  for (const text of [
    claim.replace("three", "3"),
    claim.replace("three times", "five seconds"),
    claim.replace("failed tasks three", "completed tasks five"),
    "The scheduler does not retry completed tasks, only failed ones.",
    "The scheduler never drops failed tasks while it retries them.",
    "Avoid restarting the scheduler; it retries failed tasks as described.",
    "~~~text\n" + claim.replace("three", "five") + "\n~~~",
  ]) assert.deepEqual(check(text), [], text);
});

test("a document and a source index sharing a slug retain separate pages and stable citations", async t => {
  const { vault, source } = fixture(t);
  const note = path.join(path.dirname(source), "sample-source-locations.md");
  fs.writeFileSync(note, "# Reference\n\nA literal pipe | must stay inside the citation excerpt.");
  fs.writeFileSync(path.join(source, "app.ts"), "export function checkout() { return 42; }");
  const inputs = [{ kind: "path" as const, value: note }, { kind: "codebase" as const, value: source }];
  const run = () => vault.compile(inputs, { autoMergeClean: true, runtime: { provider: "local-heuristic" } });
  await run();
  const doc = vault.getPage("sample-source-locations")!;
  const index = vault.getPage("sample-source-locations-2")!;
  assert.match(doc.body, /A literal pipe/);
  assert.match(doc.citations[0].excerpt, /pipe \/ must stay/);
  assert.match(index.body, /app\.ts:1.*checkout/);
  assert.deepEqual(index.sources, [source]);
  assert.equal((await run()).skippedSources, 2);
  assert.equal(vault.getPage(doc.slug)!.rawMarkdown, doc.rawMarkdown);
  assert.equal(vault.getPage(index.slug)!.rawMarkdown, index.rawMarkdown);
});

test("public session discovery and distillation pair local Claude and Codex records without publishing them", async t => {
  const { vault, source } = fixture(t);
  const { discoverAgentSessions, distillAgentSessions } = await import("./index.js");
  t.mock.method(os, "homedir", () => source);
  const claude = path.join(source, ".claude/projects/shop/one.jsonl");
  const codex = path.join(source, ".codex/sessions/two.jsonl");
  const write = (file: string, entries: unknown[]) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, entries.map(e => JSON.stringify(e)).join("\n") + "\n{incomplete");
  };
  write(claude, [
    { type: "user", message: { content: "Always check the shipping threshold before deployment." } },
    { type: "assistant", message: { content: "The regression should include the exact value at the lower boundary." } },
  ]);
  const message = (role: string, text: string) => ({
    type: "response_item", payload: { type: "message", role, content: [{ type: "text", text }] },
  });
  write(codex, [
    { type: "session_meta", payload: { cwd: "/example/payments" } },
    message("user", "How do we fix the duplicate invoice bug?"),
    message("assistant", "Reuse the invoice key when retrying a delayed payment."),
  ]);
  const sessions = discoverAgentSessions();
  assert.deepEqual(sessions.map(s => s.harness).sort(), ["claude-code", "codex"]);
  assert.equal(sessions.find(s => s.harness === "codex")?.project, "payments");
  const result = await distillAgentSessions(vault, sessions.map(s => s.path), { runtime: { provider: "local-heuristic" } });
  assert.equal(result.extractedSignals, 2);
  assert.equal(result.proposal?.status, "pending");
  assert.match(result.proposal!.newContent, /lower boundary/);
  assert.match(result.proposal!.newContent, /invoice key/);
  assert.equal(vault.listPages().length, 0);
});
