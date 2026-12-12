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
