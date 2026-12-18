import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { buildContextPack, buildContextPackAsync, estimateTokens, KolvVault, proposeLesson } from "./index.js";
import { makeHistory, relatedProjectFiles } from "./project-history.js";

const task = "tariff rounding";
const options = { task, mode: "brief", useHistory: true, maxTokens: 300 } as const;
const candidates = {
  "display.py": "def tariff_rounding_display(): pass",
  "export.py": "def tariff_rounding_export(): pass",
  "preview.py": "def tariff_rounding_preview(): pass",
};

async function fixture(t: TestContext, sources: Record<string, string>, files = ["policy.py"]) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-brief-"));
  const project = path.join(root, "repo");
  const vault = new KolvVault(path.join(root, "vault"));
  const previous = process.env.KOLV_HISTORY_HOME;
  process.env.KOLV_HISTORY_HOME = root;
  t.after(() => {
    if (previous === undefined) delete process.env.KOLV_HISTORY_HOME;
    else process.env.KOLV_HISTORY_HOME = previous;
    vault.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  vault.init({ schema: "codebase", autoGitCommit: false });
  fs.mkdirSync(project);
  for (const [file, body] of Object.entries({ "policy.py": "PRECISION = 2", ...sources })) {
    fs.writeFileSync(path.join(project, file), body + "\n");
  }
  await vault.compile([{ kind: "codebase", value: project }], {
    autoMergeClean: true, runtime: { provider: "local-heuristic" },
  });

  // Seed the local cache with synthetic changes, without a Git repository.
  const key = createHash("sha256").update(JSON.stringify([vault.rootDir, project])).digest("hex");
  const history = makeHistory([{ parent: "", subject: task, files }], new Set(files));
  fs.writeFileSync(path.join(root, key + ".json"), JSON.stringify(history));
  assert.deepEqual(relatedProjectFiles(vault, task), files);
  return vault;
}

test("brief reserves the third distinct file for the top history result on a single lexical page", async t => {
  const vault = await fixture(t, candidates, ["policy.py", "preview.py"]);
  const plain = buildContextPack(vault, { ...options, useHistory: false });
  assert.match(plain.content, /display\.py[\s\S]*export\.py[\s\S]*preview\.py/);
  assert.doesNotMatch(plain.content, /policy\.py/);
  const pack = await buildContextPackAsync(vault, { ...options, retrieval: "lexical" });
  assert.equal(pack.retrieval, "lexical");
  assert.equal(pack.includedPages.length, 1);
  assert.match(pack.content, /display\.py:1[\s\S]*export\.py:1[\s\S]*Past changes \(verify\) policy\.py\n$/);
  assert.doesNotMatch(pack.content, /preview\.py|PRECISION|policy\.py:/);
  assert.equal(pack.packTokens, estimateTokens(pack.content));
  assert.ok(pack.packTokens <= options.maxTokens);
});

test("brief keeps matching declarations if the top history file is already present", async t => {
  const vault = await fixture(t, candidates, ["preview.py", "policy.py"]);
  assert.equal(buildContextPack(vault, options).content,
    buildContextPack(vault, { ...options, useHistory: false }).content);
});

test("brief keeps a shorter third declaration when the history path exceeds the remaining budget", async t => {
  const file = "策略".repeat(40) + ".py";
  const vault = await fixture(t, {
    ["display_" + "x".repeat(80) + ".py"]: candidates["display.py"],
    "export.py": candidates["export.py"],
    "preview.py": candidates["preview.py"],
    [file]: "PRECISION = 2",
  }, [file]);
  vault.stageProposal({
    targetSlug: "conflict-" + "x".repeat(39), title: "Conflict", reason: "Check", proposedBy: "local", newContent: "# Conflict",
    contradictions: [1, 2, 3].map(i => ({
      id: "check-" + i, severity: "high", existingClaim: "待核实".repeat(27), newClaim: "Pending",
      sourceRef: "export.py", explanation: "Verify this.",
    })),
  });
  const pack = buildContextPack(vault, options);
  assert.equal(pack.content.match(/^⚠/gm)?.length, 3);
  assert.match(pack.content, /preview\.py:1/);
  assert.doesNotMatch(pack.content, /Past changes/);
  assert.ok(pack.packTokens <= options.maxTokens);
});

test("two declarations in one file share a slot and history skips duplicates", async t => {
  const vault = await fixture(t, {
    "display.py": candidates["display.py"] + "\n" + candidates["preview.py"],
    "export.py": candidates["export.py"],
  }, ["display.py", "policy.py"]);
  const { content } = buildContextPack(vault, options);
  assert.equal(content.match(/^- /gm)?.length, 3);
  assert.match(content, /Past changes \(verify\) policy\.py/);
  assert.doesNotMatch(content, /Past changes .*display\.py/);
});

test("brief counts a verified live hint once across lexical and history results", async t => {
  const vault = await fixture(t, candidates, ["policy.py", "preview.py"]);
  vault.acceptProposal(proposeLesson(vault, {
    topic: task, code: ["preview.py#tariff_rounding_preview"], when: { region: "EU" },
    solution: "Check regional precision", verification: "Regional test",
  }).id);
  const { content } = buildContextPack(vault, options);
  assert.match(content, /preview\.py:1 tariff_rounding_preview/);
  assert.equal(content.match(/preview\.py/g)?.length, 1);
  assert.match(content, /display\.py:1[\s\S]*Past changes .*policy\.py/);
  assert.doesNotMatch(content, /export\.py|regional precision/);
});

test("named declarations and their callers retain the lexical brief and static trace", async t => {
  const vault = await fixture(t, {
    "base.py": "def tariff_rounding(): pass",
    "display.py": "from base import tariff_rounding\ndef display(): return tariff_rounding()",
    "export.py": "from base import tariff_rounding\ndef export(): return tariff_rounding()",
  });
  for (const query of ["tariff_rounding", "tariff rounding call chain"]) {
    const { content } = buildContextPack(vault, { ...options, task: query });
    assert.equal(content.match(/^- /gm)?.length, 3);
    assert.match(content, /Static call .* → base\.py:1 tariff_rounding/);
    assert.doesNotMatch(content, /policy\.py/);
  }
});

test("ranked intent still reserves one history file in candidate order", async t => {
  const vault = await fixture(t, candidates);
  const pack = await buildContextPackAsync(vault, {
    ...options,
    intent: { description: task, symbols: ["tariff_rounding_preview", "tariff_rounding_export", "tariff_rounding_display"] },
  });
  assert.equal(pack.retrieval, "intent");
  assert.match(pack.content, /preview\.py[\s\S]*export\.py[\s\S]*Past changes .*policy\.py/);
  assert.doesNotMatch(pack.content, /display\.py/);
});

test("history-only briefs omit the search fallback in both languages", async t => {
  const vault = await fixture(t, {});
  for (const language of ["en", "zh"] as const) {
    const pack = buildContextPack(vault, { ...options, language });
    assert.deepEqual(pack.includedPages, []);
    assert.match(pack.content, /policy\.py/);
    const fallback = language === "zh" ? /直接搜索/ : /Search the repository/;
    assert.doesNotMatch(pack.content, fallback);
    assert.match(buildContextPack(vault, { ...options, language, task: "unrelated nebula" }).content, fallback);
  }
});

test("history briefs cite a unique live business phrase without copying source or changing candidates", async t => {
  const files = ["policy.py", "other.py", "form.py"];
  const vault = await fixture(t, {
    "other.py": "LABEL = '境内退税'",
    "form.py": "ID = 1\nLABEL = '跨境退税凭证（内部示例）'",
  }, files);
  const query = "tariff rounding 核对跨境退税凭证";
  const brief = () => buildContextPack(vault, { ...options, task: query, language: "zh" });
  const pack = brief();
  assert.match(pack.content, /policy\.py\n.*other\.py\n.*form\.py · 词组出处 L2/);
  assert.doesNotMatch(pack.content, /内部示例|跨境|form\.py:/);
  assert.ok(pack.packTokens <= options.maxTokens);
  assert.deepEqual(relatedProjectFiles(vault, query), files);
  assert.doesNotMatch(buildContextPack(vault, { ...options, task: query, useHistory: false }).content, /form\.py/);
  const [root] = vault.getCompiledSourceRoots();
  fs.writeFileSync(path.join(root, "form.py"), "\n\nLABEL = '跨境退税凭证'\n");
  assert.match(brief().content, /form\.py · 词组出处 L3/);
  fs.writeFileSync(path.join(root, "form.py"), "A = '跨境退税凭证'\nB = '跨境退税凭证'\n");
  assert.doesNotMatch(brief().content, /词组出处/);
  fs.writeFileSync(path.join(root, "form.py"), "password = 'example'  # 跨境退税凭证\n");
  assert.doesNotMatch(brief().content, /词组出处/);
  fs.writeFileSync(path.join(root, "form.py"), "LABEL = '其他文字'\n");
  assert.doesNotMatch(brief().content, /词组出处/);
});

test("business citations abstain on ties, short fragments, secrets and unrelated files", async t => {
  const vault = await fixture(t, {
    "policy.py": "LABEL = '票据冲销'\nKEY = 'local'\npassword = '蓝桉结算规则'\n",
    "other.py": "TEXT = '票据冲销'\n",
    "unrelated.py": "TEXT = '冻结账户凭证'\n",
  }, ["policy.py", "other.py"]);
  for (const phrase of ["票据冲销", "票据 冲销", "蓝桉结算规则", "冻结账户凭证"]) {
    const pack = buildContextPack(vault, { ...options, task: task + " " + phrase });
    assert.doesNotMatch(pack.content, /Phrase match|unrelated\.py/);
    assert.match(pack.content, /policy\.py[\s\S]*other\.py/);
  }
});

test("an explicitly quoted message is checked verbatim and has no effect on call traces", async t => {
  const vault = await fixture(t, { "policy.py": "LABEL = 'Pending tariff exemption'\n" });
  const query = task + ' "Pending tariff exemption"';
  const pack = await buildContextPackAsync(vault, { ...options, task: query, retrieval: "lexical" });
  assert.match(pack.content, /policy\.py · Phrase match L1/);
  assert.doesNotMatch(pack.content, /Pending tariff exemption/);
  assert.doesNotMatch(buildContextPack(vault, { ...options, task: query + " call chain" }).content, /Phrase match/);
});
