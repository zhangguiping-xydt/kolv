import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { analyzeCodebaseDeep, buildContextPack, estimateTokens, KolvIndexDB, KolvVault, sha256 } from "./index.js";

function fixture(context: TestContext) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-locations-"));
  const project = path.join(root, "sample");
  const vault = new KolvVault(path.join(root, "vault"));
  vault.init({ schema: "codebase", autoGitCommit: false });
  context.after(() => {
    vault.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const write = (file: string, contents: string) => {
    const target = path.join(project, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, contents);
  };
  write("package.json", JSON.stringify({ scripts: { start: "node main.js" } }));
  const compile = (autoMergeClean = true) => vault.compile([{ kind: "path", value: project }], {
    autoMergeClean,
    runtime: { provider: "local-heuristic" },
  });
  return { root, project, vault, write, compile };
}

test("offline packs prioritize late declarations and their references in either query language", async (context) => {
  const { vault, project, write, compile } = fixture(context);
  const prefix = Array.from({ length: 35 }, (_, index) => `export function handler${index}() {}`).join("\n");
  write("src/helpers.ts", `${prefix}\n/*${"padding".repeat(4000)}*/\nexport function validateCache(record: string) {\n  return record.length > 0;\n}`);
  write("src/read.ts", "function loadEntry(raw: string) {\n  return validateCache(raw);\n}\n");
  write("src/setup.ts", "export function validateOptions() {}\n");
  write("bundle/output.js", "function validateCache(record) { return record.length > 0; }\nfunction loadEntry(raw) { return validateCache(raw); }\n");
  await compile();
  const index = vault.listPages().find((page) => page.body.includes("src/helpers.ts:37"));
  assert.ok(index);
  assert.match(index.body, /validateCache/);
  fs.renameSync(project, `${project}-offline`);
  vault.reindex();
  for (const task of ["缓存是在哪里校验的？", "Where do we check the cache?", "validateCache"]) {
    for (const format of ["markdown", "claude", "agents", "cursor"] as const) {
      const pack = buildContextPack(vault, { task, format, maxTokens: 3000 });
      assert.equal(pack.includedPages[0].slug, index.slug);
      assert.match(pack.content.slice(0, 850), /src\/helpers\.ts:37[^\n]*validateCache/);
      assert.match(pack.content, /src\/read\.ts:1[^\n]*loadEntry[^\n]*L2[^\n]*validateCache/);
      assert.doesNotMatch(pack.content, /bundle\/output\.js:\d/);
      assert.equal(estimateTokens(pack.content), pack.packTokens);
      assert.ok(pack.packTokens <= 3000);
    }
  }
});

test("Chinese redaction queries distinguish masking from other text operations", async (context) => {
  const { vault, write, compile } = fixture(context);
  write("src/export.py", "def format_message(): pass\ndef mask_contact(): pass\n");
  await compile();
  for (const task of ["哪里对联系方式脱敏？", "Where is contact information redacted?"]) {
    const { content } = buildContextPack(vault, { task });
    assert.match(content, /src\/export\.py:2.*mask_contact/);
  }
});

test("identifiers that distinguish an action outweigh repeated words from the declaration", async (context) => {
  const { vault, write, compile } = fixture(context);
  write("service.py", [
    "def upload_file():",
    ...Array.from({ length: 12 }, (_, index) => `    file.prepare_${index}()`),
    "    job.retry()",
    "    job.timeout()",
  ].join("\n"));
  write("fallback.py", "def upload_file():\n    return transfer()\n");
  await compile();
  for (const task of ["上传文件超时后哪里重试？", "Where is the file upload retry on timeout?"]) {
    const { content } = buildContextPack(vault, { task });
    const first = content.split("\n").find((line) => line.startsWith("- `"));
    assert.match(first ?? "", /service\.py:1.*upload_file.*L14 `job\.retry`.*L15 `job\.timeout`/);
  }
});

test("qualified Python methods outside the top modules respect review, incremental changes and budgets", async (context) => {
  const { vault, write, compile } = fixture(context);
  for (let index = 0; index < 8; index++) write(`src/area${index}/main.py`, `def setup_${index}(): pass`);
  const service = [
    "class InvoiceStore:",
    "    async def _save_record(",
    "        self, entry,",
    "    ):",
    "        transaction.rollback(entry)",
    "",
    "def _save_record(): pass",
  ].join("\r\n");
  write("src/worker/storage.py", service);
  const task = "Where does the invoice transaction roll back?";
  const result = await compile(false);
  const proposal = result.proposals.find((item) => item.newContent.includes("InvoiceStore._save_record"));
  assert.ok(proposal);
  assert.doesNotMatch(buildContextPack(vault, { task }).content, /storage\.py:2/);
  for (const item of result.proposals) vault.acceptProposal(item.id);
  assert.equal((await compile()).skippedSources, 1);
  const byOperation = buildContextPack(vault, { task: "在哪里回滚事务？" });
  assert.match(byOperation.content, /storage\.py:2.*InvoiceStore\._save_record.*L5 `transaction\.rollback`/);
  vault.stageProposal({
    targetSlug: "handover", title: "Handover", reason: "Review", proposedBy: "local", newContent: "# Handover",
    contradictions: [{
      id: "conflict", severity: "high", existingClaim: "Check before editing", newClaim: "Pending change",
      sourceRef: "handover", explanation: "The change needs review.",
    }],
  });
  for (const language of ["en", "zh"] as const) {
    for (const format of ["markdown", "claude", "agents", "cursor"] as const) {
      const pack = buildContextPack(vault, { task, language, format, maxTokens: 600 });
      assert.match(pack.content, /src\/worker\/storage\.py:2[^\n]*InvoiceStore\._save_record[^\n]*L5[^\n]*rollback/);
      assert.match(pack.content, /Check before editing[\s\S]*storage\.py:2/);
      assert.ok(estimateTokens(pack.content) <= 600);
    }
  }
  write("src/worker/storage.py", service.replace("transaction.rollback", "transaction.commit"));
  assert.equal((await compile()).processedSources, 1);
  const updated = vault.getPage(proposal.targetSlug)!;
  assert.doesNotMatch(updated.body, /rollback|storage\.py:7.*InvoiceStore/);
  assert.match(updated.body, /transaction.commit/);
  write("src/worker/storage.py", "");
  await compile();
  assert.doesNotMatch(buildContextPack(vault, { task }).content, /InvoiceStore\._save_record/);
});

test("location collection stays inside the source head and the per-file and project limits", (context) => {
  const { project, write } = fixture(context);
  write("src/first.py", `def first(): pass\n#${"x".repeat(256 * 1024)}\ndef beyond_head(): pass`);
  const declarations = Array.from({ length: 120 }, (_, index) => `def work_${index}(): pass`).join("\n");
  for (let index = 0; index < 24; index++) write(`src/worker${index}.py`, declarations);
  const { sourceLocations } = analyzeCodebaseDeep(project);
  assert.equal(sourceLocations?.length, 2048);
  assert.ok(sourceLocations.some((row) => row.includes("first.py:1")));
  assert.ok(sourceLocations.every((row) => !/beyond_head|work_96\b/.test(row)));
});

test("the first compile after upgrade populates locations without --force and leaves unrelated pages intact", async (context) => {
  const { project, vault, write, compile } = fixture(context);
  write("tasks.py", "def schedule_job(): pass\n");
  const { sourceLocations, ...legacyAnalysis } = analyzeCodebaseDeep(project);
  assert.ok(sourceLocations?.length);
  const db = new KolvIndexDB(vault.dbPath);
  try {
    db.setSourceHash(project, sha256(JSON.stringify(legacyAnalysis)));
  } finally {
    db.close();
  }
  const other = vault.savePage("sample-source-locations", "# My notes\nKeep this.");
  const result = await compile();
  assert.equal(result.processedSources, 1);
  assert.equal(result.heldForReview.length, 0);
  assert.equal(vault.getPage(other.slug)?.rawMarkdown, other.rawMarkdown);
  const index = vault.listPages().find((page) => page.body.includes("tasks.py:1"));
  assert.ok(index);
  assert.equal((await compile()).skippedSources, 1);
  fs.appendFileSync(index.path, "\nMy manual note.\n");
  write("tasks.py", "");
  const empty = await compile();
  assert.ok(empty.heldForReview.some((item) => item.targetSlug === index.slug && !item.newContent.includes("tasks.py:1")));
  assert.match(vault.getPage(index.slug)!.body, /My manual note/);
});

test("empty scans do not create an index; removing the last declaration clears the accepted snapshot", async (context) => {
  const { vault, write, compile } = fixture(context);
  const slug = "sample-source-locations";
  write("store.ts", "export const defaultLimit = 100;");
  assert.ok(!(await compile()).proposals.some((item) => item.targetSlug === slug));
  write("store.ts", "export const defaultLimit = 100;\nclass Store {\n  private loadCache() { return new Map() }\n}");
  assert.ok((await compile()).autoMerged.some((item) => item.slug === slug && item.action === "create"));
  assert.match(vault.getPage(slug)!.body, /store\.ts:3.*Store\.loadCache/);
  write("store.ts", "export const defaultLimit = 100;");
  assert.ok((await compile()).autoMerged.some((item) => item.slug === slug && item.action === "update"));
  assert.doesNotMatch(vault.getPage(slug)!.body, /store\.ts:3|Store\.loadCache/);
  assert.ok(!buildContextPack(vault, { task: "Where is the cache loaded?" }).includedPages.some((page) => page.slug === slug));
  assert.equal((await compile()).skippedSources, 1);
});

test("location extraction omits literals, comments, ignored files and symlinks; onboarding keeps the guide", async (context) => {
  const { root, vault, write, project, compile } = fixture(context);
  write("src/main.ts", [
    "/*\nfunction ghostComment() {}\n*/",
    "const text = `\nfunction ghostTemplate() {}\n`;",
    "const installPackage = () => {",
    "  const password = 'privateValueDoNotCopy';",
    "  return retryDownload(password);",
    "};",
  ].join("\n"));
  write("src/jobs.py", "\"\"\"Example:\n  def ghostDoc(): pass\n\"\"\"\ndef run_jobs(): pass\n");
  for (const filename of [".private.ts", "src/main.test.ts", "node_modules/deps.ts", "dist/out.ts", "docs/intro.ts"]) {
    write(filename, "function ghostIgnored() {}");
  }
  const outside = path.join(root, "outside.ts");
  fs.writeFileSync(outside, "function ghostLink() {}");
  fs.symlinkSync(outside, path.join(project, "src/link.ts"));
  await compile();
  const index = vault.listPages().find((page) => page.body.includes("src/main.ts:7"));
  assert.ok(index);
  assert.match(index.body, /installPackage/);
  assert.doesNotMatch(index.body, /ghost|privateValueDoNotCopy|password|outside\.ts/);
  const pack = buildContextPack(vault, { task: "刚接手，如何安装和启动？主要入口是什么？", maxTokens: 3000 });
  assert.equal(pack.includedPages[0].slug, "sample-reading-guide");
  assert.match(pack.content, /node main\.js/);
  assert.match(pack.content, /src\/main\.ts/);
  assert.doesNotMatch(pack.content, /privateValueDoNotCopy|src\/main\.ts:7/);
  assert.ok(!buildContextPack(vault, { task: "unrelated nebula" }).includedPages.some((page) => page.slug === index.slug));
});
