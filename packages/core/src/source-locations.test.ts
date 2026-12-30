import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import {
  traceSourceCalls,
  learnProjectHistory,
  forgetProjectHistory,
  refreshProjectHistory,
  relatedProjectFiles,
} from "./project-history.js";
import { execFileSync } from "node:child_process";
import {
  analyzeCodebaseDeep,
  buildContextPack,
  buildContextPackAsync,
  estimateTokens,
  indexSourceSemantics,
  KolvIndexDB,
  KolvVault,
  predictImpact,
  proposeLesson,
  readIndexedSource,
  sha256,
} from "./index.js";

function historyFixture(context: TestContext) {
  const setup = fixture(context);
  const { project, root } = setup;
  const old = process.env.KOLV_HISTORY_HOME;
  const dir = path.join(root, "private");
  process.env.KOLV_HISTORY_HOME = dir;
  context.after(() => {
    if (old === undefined) delete process.env.KOLV_HISTORY_HOME;
    else process.env.KOLV_HISTORY_HOME = old;
  });
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.email=sample@example.invalid",
        "-c",
        "user.name=Example",
        "-c",
        "commit.gpgsign=false",
        "-c",
        "core.hooksPath=" + path.join(root, "no-hooks"),
        ...args,
      ],
      { cwd: project, stdio: "pipe" },
    );
  git("init", "-q");
  return { ...setup, git, dir };
}

test("one-shot learning stays manual, explicit refresh survives reopen and respects its depth", async context => {
  const { vault, git, project, dir, write, compile } = historyFixture(context);
  const change = (n: number, subject: string) => {
    write("policy.py", "LIMIT = " + n);
    git("add", ".");
    git("commit", "-m", subject);
  };
  change(1, "initial");
  change(2, "regional pricing");
  await compile();
  assert.equal(fs.existsSync(dir), false);
  learnProjectHistory(vault, project);
  change(3, "domestic tariff");
  await compile();
  assert.deepEqual(relatedProjectFiles(vault, "domestic tariff"), []);
  learnProjectHistory(vault, project, 1, { autoRefresh: true });
  const store = path.join(dir, fs.readdirSync(dir)[0]);
  if (process.platform !== "win32") assert.equal(fs.statSync(store).mode & 0o777, 0o600);
  assert.deepEqual(relatedProjectFiles(vault, "domestic tariff"), ["policy.py"]);
  const before = fs.readFileSync(store);
  assert.equal((await compile()).skippedSources, 1);
  assert.deepEqual(fs.readFileSync(store), before);
  change(4, "international discount");
  assert.deepEqual(relatedProjectFiles(vault, "international discount"), []);
  const next = new KolvVault(vault.rootDir);
  try {
    await next.compile([{ kind: "codebase", value: project }], { autoMergeClean: true, runtime: { provider: "local-heuristic" } });
    assert.deepEqual(relatedProjectFiles(next, "international discount"), ["policy.py"]);
    assert.deepEqual(relatedProjectFiles(next, "domestic tariff"), []);
    assert.doesNotMatch(fs.readFileSync(store, "utf8"), /international|discount|policy\.py/);
    git("checkout", "--detach", "HEAD~1");
    await compile();
    assert.deepEqual(relatedProjectFiles(next, "international discount"), []);
    assert.deepEqual(relatedProjectFiles(next, "domestic tariff"), ["policy.py"]);
  } finally {
    next.close();
  }
});

test("corrupt automatic history data is withheld and rebuilt with unchanged inputs", async context => {
  const { vault, git, project, dir, write, compile } = historyFixture(context);
  git("add", ".");
  git("commit", "-m", "initial");
  write("rules.py", "RULE = 1");
  git("add", ".");
  git("commit", "-m", "payout calendar");
  await compile();
  learnProjectHistory(vault, project, 500, { autoRefresh: true });
  const store = new DatabaseSync(path.join(dir, fs.readdirSync(dir)[0]));
  try {
    store.exec("UPDATE history SET payload='{}'");
  } finally {
    store.close();
  }
  assert.deepEqual(relatedProjectFiles(vault, "payout calendar"), []);
  assert.equal((await compile()).skippedSources, 1);
  assert.deepEqual(relatedProjectFiles(vault, "payout calendar"), ["rules.py"]);
});

test("an in-flight refresh cannot publish a superseded location snapshot", async context => {
  const { vault, git, project, dir, write, compile } = historyFixture(context);
  git("add", ".");
  git("commit", "-m", "initial");
  write("old.py", "RULE = 1");
  git("add", ".");
  git("commit", "-m", "payout calendar");
  await compile();
  learnProjectHistory(vault, project, 500, { autoRefresh: true });
  const file = path.join(dir, fs.readdirSync(dir)[0]);
  const original = fs.readFileSync(file);
  write("added.py", "RULE = 2");
  git("add", ".");
  git("commit", "-m", "special dates");
  const job = refreshProjectHistory(vault, [project]);
  await Promise.resolve();
  const other = new KolvVault(vault.rootDir);
  try {
    const page = vault.listPages().find(p => p.tags.includes("kolv-source-locations"))!;
    other.savePage(page.slug, page.rawMarkdown.trimEnd() + "\n- File: `added.py`\n");
    await job;
    assert.deepEqual(fs.readFileSync(file), original);
    await refreshProjectHistory(vault, [project]);
    assert.deepEqual(relatedProjectFiles(other, "special dates"), ["added.py"]);
  } finally {
    other.close();
  }
});

test("only an accepted file can join history, including after a manual location approval", async context => {
  const { vault, git, project, write, compile } = historyFixture(context);
  write("main.py", "def alpha(): pass");
  git("add", ".");
  git("commit", "-m", "initial");
  await compile();
  learnProjectHistory(vault, project, 500, { autoRefresh: true });
  write("new.py", "VALUE = 2");
  git("add", ".");
  git("commit", "-m", "garden prices");
  const pending = await compile(false);
  assert.deepEqual(relatedProjectFiles(vault, "garden prices"), []);
  const proposal = pending.proposals.find(p => p.newContent.includes("- File: `new.py`"));
  assert.ok(proposal);
  vault.acceptProposal(proposal.id);
  // Acceptance remains synchronous. Its optional refresh completes in the background.
  for (let i = 0; i < 100 && !relatedProjectFiles(vault, "garden prices").length; i++)
    await new Promise(resolve => setTimeout(resolve, 25));
  assert.deepEqual(relatedProjectFiles(vault, "garden prices"), ["new.py"]);
});

test("a failed Git refresh withholds stale history, retries on an unchanged compile and honors revocation", async context => {
  const { vault, project, write, compile, git, dir } = historyFixture(context);
  write("a.py", "def a(): pass");
  git("add", ".");
  git("commit", "-m", "initial");
  write("a.py", "def a(): return 1");
  git("add", ".");
  git("commit", "-m", "receipt totals");
  await compile();
  learnProjectHistory(vault, project, 1, { autoRefresh: true });
  const task = "receipt totals";
  const home = process.env.PATH;
  try {
    process.env.PATH = path.join(dir, "missing");
    assert.deepEqual(relatedProjectFiles(vault, task), ["a.py"]);
    assert.equal((await compile()).failedSources.length, 0);
    assert.deepEqual(relatedProjectFiles(vault, task), []);
  } finally {
    process.env.PATH = home;
  }
  await compile();
  assert.deepEqual(relatedProjectFiles(vault, task), ["a.py"]);
  write("a.py", "def a(): return 2");
  git("add", ".");
  git("commit", "-m", "other feature");
  const updating = refreshProjectHistory(vault, [project]);
  await Promise.resolve();
  forgetProjectHistory(vault, project);
  await updating;
  await compile();
  assert.deepEqual(fs.readdirSync(dir), []);
  assert.deepEqual(relatedProjectFiles(vault, "other feature"), []);
});

test("files without declarations participate in accepted history only with supporting terms", async context => {
  const { project, vault, write, compile, git, dir } = historyFixture(context);
  git("add", ".");
  git("commit", "-m", "initial");
  write("src/tariff.ts", "export const threshold = 340;");
  write("src/tariff.test.ts", "export const dummy = 1;");
  git("add", ".");
  git("commit", "-m", "tariff rounding display");
  const pending = await compile(false);
  assert.throws(() => learnProjectHistory(vault, project));
  pending.proposals.forEach(item => vault.acceptProposal(item.id));
  assert.deepEqual(learnProjectHistory(vault, project), { changes: 1, files: 1 });
  assert.doesNotMatch(fs.readFileSync(path.join(dir, fs.readdirSync(dir)[0]), "utf8"), /tariff|rounding|threshold|(?<![0-9a-f])340(?![0-9a-f])/i);
  const task = "tariff rounding";
  assert.deepEqual(relatedProjectFiles(vault, task), ["src/tariff.ts"]);
  assert.deepEqual(relatedProjectFiles(vault, "tariff delivery"), []);
  assert.deepEqual(relatedProjectFiles(vault, "tariff tariff tariff"), []);
  assert.deepEqual(relatedProjectFiles(vault, "tariff rounding postal region shipping sales invoice"), ["src/tariff.ts"]);
  assert.doesNotMatch(buildContextPack(vault, { task, mode: "brief" }).content, /tariff\.ts/);
  assert.equal(buildContextPack(vault, { task }).mode, "full");
  const brief = buildContextPack(vault, { task, useHistory: true });
  assert.equal(brief.mode, "brief");
  assert.match(brief.content, /Past changes .*src\/tariff\.ts/);
  assert.doesNotMatch(brief.content, /tariff\.ts:|340|threshold/);
  assert.throws(() => readIndexedSource(vault, "src/tariff.ts:1"));
  assert.throws(() => traceSourceCalls(vault, "src/tariff.ts:1"));
  fs.renameSync(path.join(project, "src/tariff.ts"), path.join(project, "src/price.ts"));
  assert.deepEqual(relatedProjectFiles(vault, task), []);
  await compile();
  const page = vault.listPages().find(p => p.tags.includes("kolv-source-locations"))!;
  assert.match(page.body, /src\/price\.ts/);
  assert.doesNotMatch(page.body, /tariff/);
  // An old cache cannot reinstate a removed entry, even if it reappears on disk.
  write("src/tariff.ts", "export const threshold = 300;");
  assert.deepEqual(relatedProjectFiles(vault, task), []);
});

test("opt-in Git learning isolates history, filters removed files and keeps queries out of telemetry", async (context) => {
  const { project, root, write, compile, vault, git, dir } = historyFixture(context);
  for (const name of ["first_guess", "second_guess", "third_guess"]) {
    write("src/" + name + ".py", "def " + name + "(): pass");
  }
  git("add", ".");
  git("commit", "-m", "initial");
  write("src/one.py", "def alpha(): pass");
  write("src/two.py", "def beta(): pass");
  write("tests/test_case.py", "def gamma(): pass");
  git("add", ".");
  git("commit", "-m", "蓝桉业务结算 specialtitle");
  const pending = await compile(false);
  assert.throws(() => learnProjectHistory(vault, project));
  pending.proposals.forEach((p) => vault.acceptProposal(p.id));
  assert.throws(() => learnProjectHistory(vault, root));
  assert.throws(() => learnProjectHistory(vault, project, 0));
  assert.deepEqual(learnProjectHistory(vault, project), { changes: 1, files: 2 });
  const cache = path.join(dir, fs.readdirSync(dir)[0]);
  if (process.platform !== "win32") assert.equal(fs.statSync(cache).mode & 0o777, 0o600);
  assert.doesNotMatch(fs.readFileSync(cache, "utf8"), /蓝桉|specialtitle|one.py|two.py|alpha|Example/);
  const task = "蓝桉业务结算私有问题";
  assert.deepEqual(relatedProjectFiles(vault, task), ["src/one.py", "src/two.py"]);
  assert.deepEqual(relatedProjectFiles(vault, "飞鸟巡航"), []);
  const pack = buildContextPack(vault, { task, useHistory: true, mode: "brief" });
  assert.match(pack.content, /Past changes.*one\.py/);
  const crowded = await buildContextPackAsync(vault, {
    task, useHistory: true, mode: "brief",
    intent: {description: "guessed candidates", symbols: ["first_guess","second_guess","third_guess"]},
  });
  assert.match(crowded.content,/first_guess/);
  assert.match(crowded.content,/Past changes.*one\.py/);
  assert.doesNotMatch(crowded.content,/third_guess/);
  assert.doesNotMatch(pack.content, /test_case|specialtitle/);
  assert.doesNotMatch(fs.readFileSync(path.join(vault.rootDir, ".kolv/telemetry.jsonl"), "utf8"), /私有问题/);
  assert.doesNotMatch(buildContextPack(vault, { task: "蓝桉业务", mode: "brief" }).content, /Past changes/);
  const traced = traceSourceCalls(vault, "src/one.py:1", 1, true);
  assert.deepEqual(traced.edges, []);
  assert.deepEqual("coChanges" in traced && traced.coChanges, ["src/two.py"]);
  assert.equal(predictImpact(vault, "alpha").coChanges, undefined);
  assert.deepEqual(predictImpact(vault, "alpha", { useHistory:true }).coChanges, ["src/two.py"]);
  fs.unlinkSync(path.join(project, "src/two.py"));
  assert.equal(predictImpact(vault, "alpha", { useHistory:true }).coChanges, undefined);
  assert.deepEqual(relatedProjectFiles(vault, task), ["src/one.py"]);
  fs.writeFileSync(cache, "corrupt");
  assert.deepEqual(relatedProjectFiles(vault, task), []);
  forgetProjectHistory(vault, project);
  assert.equal(fs.existsSync(cache), false);
});

test("trace follows only approved imported calls, preserves lines and invalidates changes", async (context) => {
  const { project, write, compile, vault } = fixture(context);
  write("src/a.py", "from .b import check_order as check\ndef create_order():\n    return check()\n");
  write("src/b.py", "from . import c\ndef check_order():\n    return c.validate()\n");
  write("src/c.py", "from src.a import create_order\ndef validate():\n    return create_order()\n");
  write("src/other.py", "def validate(): pass\n");
  write(
    "src/no.py",
    "from .c import validate\ndef ignore(validate): return validate()\ndef skip():\n    # validate()\n    return 'validate()'\n",
  );
  const pending = await compile(false);
  const loc = "src/b.py:2";
  assert.throws(() => traceSourceCalls(vault, loc));
  pending.proposals.forEach((p) => vault.acceptProposal(p.id));
  const edges = traceSourceCalls(vault, loc, 1).edges;
  assert.deepEqual(
    edges.map((e) => [e.caller, e.line, e.callee]),
    [
      [loc, 3, "src/c.py:2"],
      ["src/a.py:2", 3, loc],
    ],
  );
  assert.equal(traceSourceCalls(vault, loc, 3).edges.length, 3);
  assert.throws(() => traceSourceCalls(vault, loc, 4));
  const pack = buildContextPack(vault, { task: "check_order 调用链", language: "zh", maxTokens: 300 });
  assert.match(pack.content, /静态调用 src\/b.py:2 check_order @L3 → src\/c.py:2 validate/);
  assert.ok(pack.packTokens <= 300);
  vault.acceptProposal(proposeLesson(vault, {
    topic:"Order review", code:["src/b.py#check_order"], when:{region:"EU"},
    solution:"check the EU invoice", verification:"regional test",
  }).id);
  const brief = () => buildContextPack(vault, {task:"check_order 调用链", language:"zh",maxTokens:300}).content;
  assert.match(brief(), /静态调用 src\/b.py:2 check_order @L3 → src\/c.py:2 validate/);
  assert.doesNotMatch(brief(), /EU invoice/);
  const file = path.join(project,"src/b.py");
  const source = fs.readFileSync(file,"utf8");
  fs.writeFileSync(file, "\n"+source);
  assert.match(brief(), /src\/b.py:3 check_order/);
  assert.doesNotMatch(brief(), /src\/b.py:2/);
  fs.writeFileSync(file, source);
  write("src/c.py", "def renamed(): pass\n");
  const edits = await compile(false);
  assert.equal(traceSourceCalls(vault, loc).edges.length, 3);
  edits.proposals.forEach((p) => vault.acceptProposal(p.id));
  assert.equal(traceSourceCalls(vault, loc).edges.length, 1);
  fs.unlinkSync(path.join(project, "src/a.py"));
  await compile();
  assert.deepEqual(traceSourceCalls(vault, loc).edges, []);
});

test("nested Python calls are attributed to the inner function and never exported by accident", async (context) => {
  const { write, compile, vault } = fixture(context);
  write(
    "alpha.py",
    "from beta import run\ndef outer():\n    def inner():\n        return run()\n    return inner\n",
  );
  write("beta.py", "def run(): pass");
  write("gamma.py", "from alpha import inner\ndef wrong(): return inner()");
  await compile();
  assert.deepEqual(traceSourceCalls(vault, "alpha.py:2").edges, []);
  const edges = traceSourceCalls(vault, "alpha.py:3").edges;
  assert.deepEqual(
    edges.map((e) => [e.line, e.callee]),
    [[4, "beta.py:1"]],
  );
  assert.deepEqual(traceSourceCalls(vault, "gamma.py:2").edges, []);
});

test("JS/TS import aliases and default exports are resolved only when unambiguous", async (context) => {
  const { write, compile, vault } = fixture(context);
  write(
    "src/tasks.ts",
    "export default function processTask() {}\nexport function scan() {}\nfunction hidden() {}",
  );
  write(
    "src/client.ts",
    [
      "import run, { scan as locate, hidden } from './tasks.js';",
      "export function invoke() {",
      "  run(); locate(); hidden();",
      "  return 'run()';",
      "}",
      "export function shadow(run: () => void) { run(); }",
    ].join("\n"),
  );
  write("src/driver.js", "const api = require('./tasks');\nconst launch = () => api.scan();");
  await compile();
  const loc = "src/client.ts:2";
  assert.deepEqual(
    traceSourceCalls(vault, loc).edges.map((e) => [e.line, e.calleeSymbol]),
    [
      [3, "processTask"],
      [3, "scan"],
    ],
  );
  assert.equal(traceSourceCalls(vault, "src/driver.js:2").edges[0]?.calleeSymbol, "scan");
  assert.deepEqual(traceSourceCalls(vault, "src/client.ts:6").edges, []);
  write("src/tasks.js", "export function scan() {}");
  await compile();
  assert.deepEqual(traceSourceCalls(vault, loc).edges, []);
});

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

test("file paths survive a module parse cap without extra declarations", context => {
  const { project, write } = fixture(context);
  for (let i = 0; i < 130; i++) write("rule" + i + ".py", "def compute(): pass");
  const scan = analyzeCodebaseDeep(project);
  assert.equal(scan.sourceLocations?.length, 120);
  assert.equal(scan.fileOnlyPaths?.length, 10);
  assert.equal(new Set(scan.fileOnlyPaths).size, 10);
});

test("location collection stays inside the source head and the per-file and project limits", (context) => {
  const { project, write } = fixture(context);
  write("src/first.py", `def first(): pass\n#${"x".repeat(256 * 1024)}\ndef beyond_head(): pass`);
  const declarations = Array.from({ length: 270 }, (_, index) => `def work_${index}(): pass`).join("\n");
  write("src/worker0.py", declarations);
  const alone = analyzeCodebaseDeep(project).sourceLocations!;
  assert.equal(alone.length, 257);
  assert.ok(alone.some((row) => row.includes("work_255")));
  for (let index = 0; index < 24; index++) write(`src/worker${index}.py`, declarations);
  const { sourceLocations } = analyzeCodebaseDeep(project);
  assert.equal(sourceLocations?.length, 2048);
  assert.ok(sourceLocations.some((row) => row.includes("first.py:1")));
  for (let i = 0; i < 24; i++)
    assert.ok(sourceLocations.some((row) => row.includes("worker" + i + ".py:85")));
  assert.ok(sourceLocations.every((row) => !/beyond_head|work_256\b/.test(row)));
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

test("empty scans skip indexing and paths transition between file-only and declared records", async (context) => {
  const { vault, write, compile } = fixture(context);
  const slug = "sample-source-locations";
  assert.ok(!(await compile()).proposals.some((item) => item.targetSlug === slug));
  write("store.ts", "export const defaultLimit = 100;");
  assert.ok((await compile()).autoMerged.some((item) => item.slug === slug && item.action === "create"));
  assert.match(vault.getPage(slug)!.body, /- File: `store\.ts`/);
  assert.equal((await compile()).skippedSources, 1);
  write("store.ts", "export const defaultLimit = 100;\nclass Store {\n  private loadCache() { return new Map() }\n}");
  assert.ok((await compile()).autoMerged.some((item) => item.slug === slug && item.action === "update"));
  assert.doesNotMatch(vault.getPage(slug)!.body, /- File:/);
  assert.match(vault.getPage(slug)!.body, /store\.ts:3.*Store\.loadCache/);
  write("store.ts", "export const defaultLimit = 100;");
  assert.ok((await compile()).autoMerged.some((item) => item.slug === slug && item.action === "update"));
  assert.doesNotMatch(vault.getPage(slug)!.body, /store\.ts:3|Store\.loadCache/);
  assert.match(vault.getPage(slug)!.body, /- File: `store\.ts`/);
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
  assert.doesNotMatch(index.body, /private\.ts|main\.test|deps\.ts|out\.ts|intro\.ts|link\.ts/);
  assert.doesNotMatch(index.body, /ghost|privateValueDoNotCopy|password|outside\.ts/);
  const pack = buildContextPack(vault, { task: "刚接手，如何安装和启动？主要入口是什么？", maxTokens: 3000 });
  assert.equal(pack.includedPages[0].slug, "sample-reading-guide");
  assert.match(pack.content, /node main\.js/);
  assert.match(pack.content, /src\/main\.ts/);
  assert.doesNotMatch(pack.content, /privateValueDoNotCopy|src\/main\.ts:7/);
  assert.ok(!buildContextPack(vault, { task: "unrelated nebula" }).includedPages.some((page) => page.slug === index.slug));
});

test("brief code hints rank qualified names, keep warnings and skip wiki padding", async context => {
  const { vault, write, compile } = fixture(context);
  write("src/store.py", "class BlobStore:\n    def load_data(self): pass\nclass JobStore:\n    def load_data(self): pass");
  write("examples/sample.py", "class JobStore:\n    def load_data(self): pass");
  await compile();
  vault.stageProposal({
    targetSlug: "conflict", title: "Conflict", reason: "Check", proposedBy: "local", newContent: "# Conflict",
    contradictions: [{ id: "check", severity: "high", existingClaim: "Review first", newClaim: "Pending",
      sourceRef: "store.py", explanation: "Verify this." }],
  });
  const task = "Correct JobStore.load_data when the cache is empty";
  const pack = buildContextPack(vault, { task });
  assert.equal(pack.mode, "brief");
  assert.equal(pack.maxTokens, 400);
  assert.match(pack.content, /Review first[\s\S]*src\/store\.py:4.*JobStore\.load_data/);
  assert.doesNotMatch(pack.content, /node main|examples\/sample|Module Dependency Map/);
  assert.equal(pack.packTokens, estimateTokens(pack.content));
  const weak = buildContextPack(vault, { task: "找不到星云的轨道", maxTokens: 300, language: "zh" });
  assert.deepEqual(weak.includedPages, []);
  assert.match(weak.content, /Review first[\s\S]*直接搜索/);
  assert.ok(weak.packTokens < 100);
  assert.equal(buildContextPack(vault, { task: "project architecture" }).mode, "full");
  assert.equal(buildContextPack(vault, { task, mode: "full" }).mode, "full");
  assert.equal(buildContextPack(vault, { task, maxTokens: 600 }).mode, "full");
});

test("brief mode reserves the token ceiling even for long paths and warnings", async context => {
  const { vault, write, compile } = fixture(context);
  for (let i = 0; i < 5; i++) write(`src/${"worker_".repeat(19)}${i}.py`, "def rebuild_ledger(): return sync_ledger()");
  await compile();
  for (const maxTokens of [300, 400, 500]) {
    const pack = buildContextPack(vault, { task: "rebuild_ledger", mode: "brief", maxTokens, format: "cursor" });
    assert.match(pack.content, /alwaysApply: true/);
    assert.ok(pack.packTokens <= maxTokens);
    assert.ok(pack.content.split("\n").filter(l => l.startsWith("- ")).length <= 3);
    assert.match(pack.content, /\.py:1.*rebuild_ledger/);
  }
});

test("source preview requires an accepted live declaration and rejects traversal, drift and symlinks", async context => {
  const { vault, project, write, compile } = fixture(context);
  const location = "src/store.py:1";
  write("src/store.py", "def load_data():\n    return 42\n# -----BEGIN PRIVATE KEY-----\n" +
    "# do-not-copy\n".repeat(24) + "# -----END PRIVATE KEY-----\n");
  const pending = await compile(false);
  assert.throws(() => readIndexedSource(vault, location));
  pending.proposals.forEach(p => vault.acceptProposal(p.id));
  const result = readIndexedSource(vault, location);
  assert.equal(result.lines.length, 16);
  assert.match(result.lines[1].text, /return 42/);
  assert.doesNotMatch(JSON.stringify(result.lines), /do-not-copy/);
  for (const invalid of ["../store.py:1", "/src/store.py:1", "src/store.py:2", "src/store.py:0"]) {
    assert.throws(() => readIndexedSource(vault, invalid));
  }
  write("src/store.py", "def other_name(): pass");
  assert.throws(() => readIndexedSource(vault, location), /Recompile/);
  const source = path.join(project, "src/store.py");
  fs.renameSync(source, source + ".old");
  fs.symlinkSync(source + ".old", source);
  assert.throws(() => readIndexedSource(vault, location), /symlink/);
});

test("bilingual intent uses a small vocabulary from adjacent documentation without copying prose", async context => {
  const { vault, project, write, compile } = fixture(context);
  write("src/actions.py", [
    "def other(): pass",
    "def dispatch(",
    "    job,",
    "):",
    '    """Retry an upload after timeout. customerNoteNeverPersist',
    '',
    '    Examples: schedule a database transaction',
    '    """',
    '    return job()',
  ].join("\n"));
  write("src/queue.ts", [
    "/**",
    " * 并行处理队列中的任务。sensitiveUniqueLabel",
    " * @example delete all users",
    " */",
    "export function advance() { return 1 }",
  ].join("\n"));
  await compile();
  const page = vault.listPages().find(p => p.tags.includes("kolv-source-locations"))!;
  assert.doesNotMatch(page.body, /customerNoteNeverPersist|sensitiveUniqueLabel|database|transaction|delete|users/);
  assert.doesNotMatch(page.body.split("\n").find(row => row.includes("actions.py:1"))!, /topics/);
  fs.renameSync(project, project + "-offline");
  const hints = buildContextPack(vault, {task: "上传超时后在哪里重试？"});
  assert.match(hints.content, /actions\.py:2.*dispatch/);
  assert.doesNotMatch(hints.content, /topics:|customerNoteNeverPersist/);
  assert.match(buildContextPack(vault, {task: "Where are tasks queued for parallel processing?"}).content, /queue\.ts:5.*advance/);
});

test("a shared incidental term cannot establish a match for an unrelated operation", async context => {
  const {vault, write, compile} = fixture(context);
  write("part.py", "def chunk_data(start, size): return start + size\ndef format_text(text): return text");
  await compile();
  const pack = buildContextPack(vault, {task: "分块上传失败后从上次位置开始", mode: "brief"});
  assert.deepEqual(pack.includedPages, []);
  assert.match(buildContextPack(vault, {task: "chunk_data"}).content, /part\.py:1/);
});

test("prefer an annotated implementation over typing overloads and index nearby CommonJS exports", async context => {
  const {vault, write, compile} = fixture(context);
  write("src/lookup.py", [
    "@typing.overload", "def locate_user(name: str) -> int: ...",
    "@overload", "def locate_user(name: int) -> str: ...",
    "def locate_user(name):", "    return name",
  ].join("\n"));
  write("src/wrapped.js", "var internalFlag = loadFlag();\nvar fetchBatch = wrap(worker);\nmodule.exports = fetchBatch;\n");
  await compile();
  const index = vault.listPages().find(p => p.tags.includes("kolv-source-locations"))!;
  assert.doesNotMatch(index.body, /lookup\.py:[24]|internalFlag/);
  assert.match(buildContextPack(vault, {task: "locate_user"}).content, /lookup\.py:5/);
  assert.throws(() => readIndexedSource(vault, "src/lookup.py:2"));
  assert.match(readIndexedSource(vault, "src/wrapped.js:2").lines[0].text, /fetchBatch/);
});

test("flat packages keep later public JS entry points within the declaration cap", context => {
  const {project,write} = fixture(context);
  for (let i = 0; i < 130; i++) write("a" + i + ".js", "function run" + i + "() {}");
  write("z-last.js", "module.exports = flush;\nfunction flush() {}");
  write("z-ignore.test.js", "function ignoreTest() {}");
  const scan = analyzeCodebaseDeep(project);
  assert.equal(scan.totalFiles, 120);
  assert.ok(scan.sourceLocations?.some(row => row.includes("z-last.js:2")));
  assert.ok(!scan.sourceLocations?.some(row => row.includes("ignoreTest")));
});

test("nested class scopes, regex quotes and default-exported JS wrappers retain exact locations", async context => {
  const { write, compile, vault } = fixture(context);
  write("logic.py", "class Catalog:\n    class Result:\n        def display(self): pass\n    def select_item(self): pass\n");
  write("search.js", "const symbol = /[\u0060'\"]/;\nexport default function findItem() {}\n");
  write("apply.js", "var foldItems = /*#__PURE__*/curry(callback);\nexport default foldItems;");
  await compile();
  const rows = vault.listPages().filter(p => p.tags.includes("kolv-source-locations")).map(p => p.body).join("\n");
  assert.match(rows, /logic\.py:4.*Catalog\.select_item/);
  assert.match(rows, /logic\.py:3.*Result\.display/);
  assert.match(rows, /search\.js:2.*findItem/);
  assert.match(rows, /apply\.js:1.*foldItems/);
  assert.equal(readIndexedSource(vault, "search.js:2").lines[0].line, 2);
});

test("intent only lists accepted declarations, ignores nonexistent symbols and validates identifiers", async context => {
  const { write, compile, vault } = fixture(context);
  write("src/feed.py", "def fetch_alerts(): pass\ndef queue_alerts(): pass");
  await compile();
  const search = (symbols: string[]) => buildContextPackAsync(vault, {
    task: "通知", intent: { description: "foo bar", symbols },
  });
  assert.doesNotMatch((await search(["does_not_exist"])).content, /src\/feed|does_not_exist/);
  const pack = await search(["fetch_alerts"]);
  assert.match(pack.content, /feed\.py:1/);
  assert.doesNotMatch(pack.content, /foo bar|queue_alerts/);
  await assert.rejects(search(["a", "b", "c", "d"]), /three/);
  await assert.rejects(search(["../repo"]), /identifiers/);
});

test("semantic cache verifies content, abstains on ties, supports offline packs and rejects stale snapshots",
  { skip: process.platform === "win32" }, async context => {
    const { root, project, write, compile, vault } = fixture(context);
    const old = process.env.KOLV_MODEL_HOME;
    const dir = path.join(root, "models");
    process.env.KOLV_MODEL_HOME = dir;
    context.after(() => {
      if (old === undefined) delete process.env.KOLV_MODEL_HOME;
      else process.env.KOLV_MODEL_HOME = old;
    });
    write("demo.py", 'def north():\n    """PRIVATE_DESC"""\n    pass\ndef south(): pass');
    await compile();
    const fake = path.join(dir, "env/bin/python");
    fs.mkdirSync(path.dirname(fake), { recursive: true });
    // Model stub speaks the exact same JSONL / normalized Float32 protocol.
    fs.writeFileSync(fake, `#!/usr/bin/env node
      require("node:readline").createInterface({ input: process.stdin }).on("line", line => {
        const texts = JSON.parse(line);
        if (!Array.isArray(texts)) {
          const logits = Buffer.alloc(texts.texts.length * 4);
          logits.writeFloatLE(2, 4);
          process.stdout.write(logits);
          return;
        }
        const data = Buffer.alloc(384 * 4 * texts.length);
        for (const [i, text] of texts.entries()) {
          if(text==="平局") {
            data.writeFloatLE(Math.SQRT1_2,i*1536);
            data.writeFloatLE(Math.SQRT1_2,i*1536+4);
          } else data.writeFloatLE(1,i*1536+(text.includes("PRIVATE_DESC")||text==="北边" ? 0 : 4));
        }
        process.stdout.write(data);
      });
    `, { mode: 0o700 });
    assert.equal((await indexSourceSemantics(vault)).declarations, 2);
    const again = await indexSourceSemantics(vault);
    assert.deepEqual([again.encoded, again.reused, again.removed], [0, 2, 0]);
    const cache = path.join(dir, "indexes", fs.readdirSync(path.join(dir, "indexes"))[0]);
    const binary = fs.readFileSync(cache);
    assert.equal(binary.includes("PRIVATE_DESC"), false);
    const ask = (task: string) => buildContextPackAsync(vault, { task, mode: "brief" });
    fs.mkdirSync(path.join(dir, "rank"));
    fs.writeFileSync(path.join(dir, "rank/model_quantized.onnx"), "test marker");
    const cross = await buildContextPackAsync(vault, { task: "北边", retrieval: "rerank" });
    assert.equal(cross.retrieval, "rerank");
    assert.match(cross.content.split("\n")[1], /south/);
    assert.doesNotMatch(cross.content, /PRIVATE_DESC/);
    fs.renameSync(project, project + "-offline");
    const [one, two, tie] = await Promise.all([ask("北边"), ask("南边"), ask("平局")]);
    assert.equal(one.retrieval, "semantic");
    assert.equal((await ask("north")).retrieval, "lexical");
    assert.equal((await buildContextPackAsync(vault, { task: "北边", retrieval: "lexical" })).retrieval, "lexical");
    assert.match(one.content, /north/);
    assert.match(two.content, /south/);
    assert.doesNotMatch(one.content, /PRIVATE_DESC|south/);
    assert.doesNotMatch(tie.content, /demo\.py/);
    const damaged = Buffer.from(binary);
    damaged[damaged.length - 2] ^= 1;
    fs.writeFileSync(cache, damaged);
    assert.equal((await ask("北边")).retrieval, "lexical");
    fs.renameSync(project + "-offline", project);
    assert.equal((await indexSourceSemantics(vault)).encoded, 2);
    write("demo.py", 'def north():\n    """PRIVATE_DESC_B"""\n    pass\ndef south(): pass');
    const edited = await indexSourceSemantics(vault);
    assert.deepEqual([edited.encoded, edited.reused, edited.removed], [1, 1, 1]);
    write("demo.py", '\ndef north():\n    """PRIVATE_DESC_B"""\n    pass\ndef south(): pass');
    await compile();
    assert.equal((await indexSourceSemantics(vault)).reused, 2);
    write("demo.py", "def elsewhere(): pass");
    await compile();
    assert.equal((await ask("北边")).retrieval, "lexical");
    const replaced = await indexSourceSemantics(vault);
    assert.deepEqual([replaced.encoded, replaced.reused, replaced.removed], [1, 0, 2]);
    write("demo.py", "# deleted all declarations");
    await compile();
    await assert.rejects(indexSourceSemantics(vault), /accept/);
    assert.equal(fs.existsSync(cache), false);
  });

test("brief hints prefer a named declaration and keep protocol values out of identifier matching", async t => {
  const { vault, write, compile } = fixture(t);
  write("src/records.py", "def parse_record_from_headers(): pass\ndef parse_record_from_file(): pass\ndef image(): pass\n");
  await compile();
  const hint = (task: string) => buildContextPack(vault, { task, mode: "brief" }).content;
  const named = hint("Where is parse_record_from_file implemented?");
  assert.match(named, /parse_record_from_file/);
  assert.doesNotMatch(named, /parse_record_from_headers/);
  const protocol = hint("Where do we parse a record for image/png headers?");
  assert.match(protocol, /parse_record_from_headers/);
  assert.doesNotMatch(protocol, /· .image./);
});

test("stale history files do not hide a live fourth result in brief mode", async context => {
  const { vault, git, project, write, compile } = historyFixture(context);
  const task = "tariff rounding";
  const paths = ["one.py", "two.py", "three.py", "four.py"];
  write("initial.py", "LIMIT = 0");
  git("add", ".");
  git("commit", "-m", "initial");
  for (const file of paths) write(file, "LIMIT = 1");
  git("add", ".");
  git("commit", "-m", task);
  await compile();
  learnProjectHistory(vault, project);
  const first = relatedProjectFiles(vault, task);
  assert.equal(first.length, 3);
  const remaining = paths.filter(file => !first.includes(file));
  assert.equal(remaining.length, 1);
  for (const file of first) fs.unlinkSync(path.join(project, file));
  assert.deepEqual(relatedProjectFiles(vault, task), remaining);
  fs.symlinkSync(remaining[0], path.join(project, first[0]));
  assert.deepEqual(relatedProjectFiles(vault, task), remaining);
  const pack = buildContextPack(vault, { task, mode: "brief", useHistory: true });
  assert.ok(pack.content.includes("Past changes (verify) " + remaining[0]));
  for (const file of first) assert.ok(!pack.content.includes(file));
});

test("bilingual behavior queries distinguish a state predicate, a retry and competing diagram builders", async t => {
  const { vault, write, compile } = fixture(t);
  write("src/logic.ts", [
    "export function checkLesson(lesson) { return isFresh(lesson); }",
    "export function recheckLesson(lesson) { return runTest(lesson); }",
    "export function isFresh(lesson) { return lesson.expiresAt > Date.now(); }",
    "export function buildModuleMermaid(module) { return module.name; }",
    "export function buildArchitectureMermaid(modules, edges) { return edges; }",
    "export function buildExecutionSequenceMermaid(modules, calls) { return calls; }",
    "export function detectLocalContradictions(items) { return compare(items); }",
    "export function detectEnvironment() { return {}; }",
  ].join("\n"));
  await compile();
  const cases = [
    ["isFresh", "怎么判断一条经验已经过期？", "How do we check whether a lesson is stale?"],
    ["recheckLesson", "怎么重新验证经验？", "Where do we revalidate a lesson?"],
    ["buildExecutionSequenceMermaid", "模块调用图是在哪里生成的？", "Where is the module call diagram generated?"],
    ["buildArchitectureMermaid", "在哪里绘制模块依赖图？", "How to draw the module dependency diagram?"],
    ["buildArchitectureMermaid", "项目架构图在哪里生成？", "Where is the architecture diagram generated?"],
    ["detectLocalContradictions", "知识库怎么检测冲突？", "How do we detect conflicting statements?"],
  ];
  for (const [name, ...queries] of cases) {
    for (const task of queries) {
      const pack = await buildContextPackAsync(vault, { task, maxTokens: 300 });
      assert.equal(pack.content.match(/^-.+? · `([^`]+)`/m)?.[1], name, task);
      assert.ok(pack.packTokens <= 300);
    }
  }
});

test("a computed quantity outranks incidental nouns without overriding explicit identifiers", async t => {
  const { vault, write, compile, project } = fixture(t);
  write("src/fees.py", [
    "def tokens(): pass",
    "def estimate_tokens(text): return len(text)",
    "def render(invoice):",
    "    tokens_saved = invoice.original - invoice.actual",
    "    return tokens_saved",
    "def summary(report): return report.tokensSaved",
    "def process_payment(): pass",
    "def refund_payment(): pass",
    "def notify_duplicate_delivery(): pass",
  ].join("\n"));
  await compile();
  fs.renameSync(project, project + "-offline");
  const query = (task: string) => buildContextPack(vault, { task, mode: "brief" }).content;
  for (const task of ["如何计算节省了多少 Token？", "How to estimate tokens saved?"]) {
    const first = query(task).split("\n").find(line => line.startsWith("- "));
    assert.match(first ?? "", /fees.py:3.*render.*L4 `tokens_saved`/, task);
    assert.doesNotMatch(first!, /` =/);
  }
  for (const task of ["tokens", "Where is `tokens` used to estimate a payment?", "调用 tokens() 计算费用"]) {
    assert.match(query(task).split("\n")[1], /fees.py:1.*tokens/, task);
  }
  for (const task of ["哪里对付款退款？", "Where is a payment refunded?"]) {
    assert.match(query(task).split("\n")[1], /fees.py:8.*refund_payment/, task);
  }
  assert.match(query("重复投递时哪里通知？"), /fees.py:9.*notify_duplicate_delivery/);
});

test("nested JS templates never create false declarations or hide the implementation below them", async t => {
  const { vault, write, compile } = fixture(t);
  write("src/templates.ts", [
    'const info = `prefix ${names.map(name => `inner ${name}',
    "function phantomCall() {}",
    '`).join(",")} done`;',
    'export function detectConflicts() { return []; }',
  ].join("\n"));
  await compile();
  const locations = vault.listPages().find(page => page.tags.includes("kolv-source-locations"))!;
  assert.doesNotMatch(locations.body, /phantomCall/);
  assert.match(locations.body, /templates\.ts:4.*detectConflicts/);
  assert.equal(readIndexedSource(vault, "src/templates.ts:4").lines[0].line, 4);
});

test("brief lookup separates domain evidence from a repeated generic operation", async t => {
  const { vault, write, compile } = fixture(t);
  write("src/tools.ts", [
    "// Retry a function with a delay.",
    "export function retry(fn) { return fn(); }",
    "// Split a list into chunks of the requested size.",
    "export function chunk(items, size) { return items.slice(0, size); }",
    "export function parseDecimal(text) { return Number(text); }",
    "export function parseDecimalFormats(text) { return parseDecimal(text); }",
  ].join("\n"));
  await compile();
  const query = (task: string) => buildContextPack(vault, { task, mode: "brief" });
  for (const task of ["数据库事务发生死锁之后如何重试？", "How do we retry a database transaction after a lock timeout?",
      "对象存储分块上传失败后从哪里开始？", "Where do we start a failed chunk upload?"]) {
    assert.deepEqual(query(task).includedPages, [], task);
  }
  for (const task of ["如何解析小数？", "How do we parse decimals?"]) {
    assert.match(query(task).content.split("\n")[1], /tools.ts:5.*`parseDecimal`/, task);
  }
  assert.match(query("How to split a list into chunks of a given length?").content, /tools.ts:4.*chunk/);
  assert.match(query("Where is retry() used in database transactions?").content, /tools.ts:2.*retry/);
});

test("image operations retain literal lookups while ranking the requested transformation first", async t => {
  const { vault, write, compile } = fixture(t);
  write("src/image.py", [
    "class Image:",
    "    def rotate(self, angle):",
    '        """Rotate an image by the specified angle."""',
    "        pass",
    "def expand(image): pass",
    "def exif_transpose(image):",
    '    """Apply the image orientation."""',
    "    pass",
    "def read_exif(data): pass",
  ].join("\n"));
  await compile();
  const first = (task: string) => buildContextPack(vault, { task, mode: "brief" }).content.split("\n")[1];
  assert.match(first("How do we rotate an image by an angle and expand the canvas?"), /Image\.rotate/);
  assert.match(first("照片如何根据 EXIF 方向自动调整？"), /exif_transpose/);
  assert.match(first("Where is expand() defined for an image?"), /expand/);
});

test("bilingual lookup resolves compound intent against competing concrete implementations", async t => {
  const { vault, write, compile } = fixture(t);
  write("src/calendar.ts", [
    "export function validateWeekDate(date) { return checkWeek(date); }",
    "export function isWeekend(date) { return date.getDay() % 6 === 0; }",
    "export function addDays(date, days) { return date.plus(days); }",
    "export function addBusinessDays(date, days) { return addDays(date, skipWeekend(days)); }",
    "export function parseLocale(input) { return input.locale; }",
    "export function formatDate(date, locale) { return locale.format(date); }",
    "export function parseDate(text, locale) { return locale.parse(text); }",
  ].join("\n"));
  write("src/collection.py", [
    "def unique_id(): return 1",
    "def uniq(array): return list(set(array))",
    "def uniq_by(array, key): return deduplicate(array, key)",
    "def intersection(arrays): return common(arrays)",
    "def compact(array): return [item for item in array if item]",
    "def to_list(value): return list(value)",
    "def sort(items): return sorted(items)",
    "def sort_by(items, key, reverse): return sorted(items, key=key, reverse=reverse)",
  ].join("\n"));
  await compile();
  const first = (task: string) => buildContextPack(vault, { task, mode: "brief" })
    .content.match(/^-.+? · `([^`]+)`/m)?.[1];
  for (const [symbol, ...tasks] of [
    ["isWeekend", "如何判断日期是不是周末？", "How to check whether a date falls on a weekend?"],
    ["addBusinessDays", "日期往后推两个工作日", "Add working days to a date, skipping weekends"],
    ["parseDate", "按当地格式把文本读成日期", "Parse a date with a locale-specific format"],
    ["uniq_by", "按属性对数组去重", "Remove duplicate objects by a property"],
    ["intersection", "求几个数组的共同元素", "Find items shared by all lists"],
    ["compact", "从列表中过滤掉假值", "Remove falsy entries from the array"],
    ["sort_by", "按键给记录降序排序", "Sort items in descending order by a key"],
    ["validateWeekDate", "在 validateWeekDate 里判断周末日期"],
    ["unique_id", "How does unique_id handle deduplicating an array by key?"],
  ]) for (const task of tasks) assert.equal(first(task), symbol, task);
});

test("domain mismatches cannot rely solely on a colloquial verb or a type", async t => {
  const { vault, write, compile } = fixture(t);
  write("src/response.ts", [
    "export function isConnectionDropped(connection) { return !connection.connected; }",
    "export function readChunked(response) { return response.chunk(); }",
    "export function retry(request) { return request(); }",
  ].join("\n"));
  await compile();
  for (const task of ["蓝牙设备断开连接后停止音乐播放", "对象存储分块上传失败后从断点继续",
    "Retry a database transaction after a deadlock"]) {
    assert.deepEqual(buildContextPack(vault, { task, mode: "brief" }).includedPages, [], task);
  }
});

test("language for locating a definition must not override a directly named operation", async t => {
  const { vault, write, compile } = fixture(t);
  write("src/compare.js", [
    "export function ascendingDefined(a, b) { return ascending(a, b); }",
    "export function descendingDefined(a, b) { return descending(a, b); }",
    "export function reverse(values) { return values.reverse(); }",
    "export function ascending(a, b) { return a - b; }",
    "export function descending(a, b) { return b - a; }",
  ].join("\n"));
  await compile();
  for (const name of ["ascending", "descending", "ascendingDefined"]) {
    const task = "Where is the " + name + " comparator defined?";
    const pack = buildContextPack(vault, { task, mode: "brief" });
    assert.equal(pack.content.match(/^-.+? · `([^`]+)`/m)?.[1], name);
  }
});

test("Python imported calls respect closures, comprehension targets and local definitions", async t => {
  const { vault, write, compile } = fixture(t);
  write("beta.py", "def run(): return 1");
  write("alpha.py", [
    "from beta import run",
    "def outer():",
    "    def run(): return 2",
    "    return run()",
    "def closure(run):",
    "    def inner(): return run()",
    "    return inner()",
    "def scoped(items):",
    "    values = [run() for run in items]",
    "    values += list(map(lambda run: run(), items))",
    "    return run()",
    "def late():",
    "    run()",
    "    run = None",
  ].join("\n"));
  await compile();
  const edges = traceSourceCalls(vault, "beta.py:1").edges;
  assert.deepEqual(edges.map(e => [e.caller, e.line]), [["alpha.py:8", 11]]);
});

test("Python uses only bound names and evaluates the first comprehension iterable outside its scope", async t => {
  const { vault, write, compile } = fixture(t);
  write("beta.py", "def run(): return []");
  write("alpha.py", [
    "from beta import run",
    "def alias():",
    "    from other import run as local",
    "    return run()",
    "def values():",
    "    pair = run, None",
    "    return run()",
    "def sequence():",
    "    return [run() for run in",
    "            run()]",
    "def generator():",
    "    return list(run() for run in",
    "                run())",
    "def walrus(items):",
    "    [item for item in items if (run := item)]",
    "    return run()",
    "def local_alias():",
    "    from other import local as run",
    "    return run()",
    "def outer(run):",
    "    def inner():",
    "        global run",
    "        return run()",
    "    return inner()",
    "def unpack(items):",
    "    run, other = items",
    "    return run()",
  ].join("\n"));
  await compile();
  const edges = traceSourceCalls(vault, "beta.py:1").edges;
  assert.deepEqual(edges.map(e => e.line), [4, 7, 10, 13, 23]);
});
