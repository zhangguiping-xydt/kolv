import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { KolvVault } from "@kolv/core";

const cli = fileURLToPath(new URL("index.js", import.meta.url));

test("a changed rule suspends a lesson until its original test passes and a reviewer accepts", async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-recheck-"));
  const project = path.join(home, "shop");
  fs.mkdirSync(project);
  const root = path.join(home, "vault");
  const vault = new KolvVault(root);
  t.after(() => {
    vault.close();
    fs.rmSync(home, { recursive: true, force: true });
  });
  const write = (name: string, body: string) => fs.writeFileSync(path.join(project, name), body);
  const run = (...args: string[]) =>
    execFileSync(process.execPath, [cli, ...args, "--vault", root], {
      cwd: project,
      encoding: "utf8",
      stdio: "pipe",
    });
  const name = "points.test.cjs";
  const original = `require("node:test")("ordinary order", () => {
    require("node:fs").appendFileSync("runs", ".");
    require("node:assert/strict").equal(require("./credits")(), 10);
  });`;
  const runs = () => fs.readFileSync(path.join(project, "runs"), "utf8");
  write(name, original);
  write(
    "credits.js",
    `const rule = require("./rules");
function awardPoints() { return rule(); }
module.exports = awardPoints;
`,
  );
  const rule = (expr: string) =>
    write("rules.js", `function standardPoints() { return ${expr}; }\nmodule.exports = standardPoints;\n`);
  rule("10");
  vault.init({ autoGitCommit: false, schema: "codebase" });
  await vault.compile([{ kind: "codebase", value: project }], {
    autoMergeClean: true,
    runtime: { provider: "local-heuristic" },
  });

  const topic = "Standard order points";
  const solution = "Award ten loyalty points";
  const scope = ["--when", '{"tier":"standard"}'];
  const code = "credits.js#awardPoints";
  const first = JSON.parse(
    run("learn", name, "--code", code, "--topic", topic, "--solution", solution, ...scope),
  );
  const recall = () => JSON.parse(run("recall", topic, ...scope));
  const brief = () => run("pack", topic, "--mode", "brief", ...scope);
  const recheck = () => JSON.parse(run("recheck", first.targetSlug, name));
  const initial = vault.getProposal(first.id)!.newContent;
  for (const row of [/^- Call: .+\n/m, /^- Test: .+\n/m]) {
    assert.throws(
      () => vault.acceptProposal(first.id, initial.replace(row, ""), { force: true }),
      /verification record/,
    );
  }
  vault.acceptProposal(first.id);
  assert.deepEqual(recall().lessons, [{ solution, code: [code] }]);
  assert.deepEqual(JSON.parse(run("recall", topic, "--details", ...scope)).lessons[0].calls, [
    { from: code, to: "rules.js#standardPoints" },
  ]);
  assert.equal(JSON.parse(run("recall", "rules.js#standardPoints", ...scope)).lessons.length, 0);
  assert.ok(brief().includes(solution));
  rule("20");
  assert.deepEqual(recall().lessons, []);
  assert.equal(recall().stale[0].slug, first.targetSlug);
  assert.ok(!brief().includes(solution));
  assert.equal(runs(), ".");
  assert.throws(recheck, /did not pass/);
  assert.equal(runs(), "..");
  assert.equal(vault.listProposals("pending").length, 0);

  // A passing replacement assertion must never confirm the old expectation.
  write(name, original.replace("(), 10", "(), 20"));
  assert.throws(recheck, /test.*changed/i);
  assert.throws(() => run("recheck", first.targetSlug, "other.test.cjs"), /original test ID/);
  assert.equal(runs(), "..");
  rule("10");
  assert.equal(recall().lessons.length, 0);
  write(name, original);
  assert.equal(recall().lessons.length, 1);
  rule("5 + 5");
  assert.equal(recall().lessons.length, 0);
  const next = recheck();
  assert.equal(next.status, "pending");
  assert.equal(next.targetSlug, first.targetSlug);
  assert.notEqual(next.id, first.id);
  assert.equal(recheck().id, next.id);
  assert.equal(runs(), "....");
  assert.ok(!brief().includes(solution));
  const raw = vault.getProposal(next.id)!.newContent;
  assert.match(raw, /rules\.js#standardPoints/);
  assert.doesNotMatch(raw, /appendFileSync/);
  write(name, original + "\n");
  assert.throws(() => vault.acceptProposal(next.id, undefined, { force: true }), /Stale/);
  write(name, original);
  rule("20");
  assert.throws(() => vault.acceptProposal(next.id, undefined, { force: true }), /Stale/);
  rule("5 + 5");
  run("review", "--accept", next.id);
  assert.deepEqual(recall().lessons, [{ solution, code: [code] }]);
  assert.deepEqual(JSON.parse(run("recall", topic)).lessons, []);
  assert.equal(runs(), "....");

  // A historical acceptance cannot silently replace the current review.
  rule("10");
  const rollback = recheck();
  assert.equal(rollback.status, "pending");
  assert.notEqual(rollback.id, first.id);
  vault.acceptProposal(rollback.id);
  assert.equal(recheck().status, "accepted");
  assert.equal(recall().lessons.length, 1);
  // An older vault cannot establish these dependencies retroactively.
  vault.savePage(first.targetSlug, initial.replace(/^- (?:Test|Call): .+\n/gm, ""));
  assert.equal(recall().stale.length, 1);
  assert.throws(recheck, /original test ID/);
});

test("lookup and approval follow imported values and local dispatch tables without running tests", async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-values-"));
  const project = path.join(home, "shop");
  fs.mkdirSync(project);
  const vault = new KolvVault(path.join(home, "vault"));
  t.after(() => {
    vault.close();
    fs.rmSync(home, { recursive: true, force: true });
  });
  const write = (name: string, body: string) => fs.writeFileSync(path.join(project, name), body);
  const config = 'module.exports = { BASE: 10 };\n';
  const rules = `const cfg = require("./config");
const unused = 100;
const extras = { standard: () => 0 };
function lookup(key) { return extras[key]; }
function points() { return cfg.BASE + lookup("standard")(); }
module.exports = points;
`;
  write("config.js", config);
  write("rules.js", rules);
  write("credits.js", 'const rule = require("./rules");\nfunction award() { return rule(); }\nmodule.exports = award;\n');
  write("points.test.cjs", `require("node:test")("ordinary order", () => {
    require("node:fs").appendFileSync("runs", ".");
    require("node:assert/strict").equal(require("./credits")(), 10);
  });`);
  vault.init({ autoGitCommit: false, schema: "codebase" });
  await vault.compile([{ kind: "codebase", value: project }], {
    autoMergeClean: true,
    runtime: { provider: "local-heuristic" },
  });
  const { learnFromTest, recallKnowledge, buildContextPack } = await import("@kolv/core");
  const topic = "Standard order points";
  const { proposal } = learnFromTest(vault, {
    root: project, topic, solution: "Award ten points", code: ["credits.js#award"], test: "points.test.cjs",
  });
  const recall = () => recallKnowledge(vault, topic);
  write("config.js", config.replace("10", "20"));
  assert.throws(() => vault.acceptProposal(proposal.id, undefined, { force: true }), /Stale/);
  write("config.js", config);
  assert.doesNotMatch(proposal.newContent, /BASE|extras|standard:|cfg\./);
  const legacy = proposal.newContent.replace(/^- Values: .+\n/m, "");
  assert.throws(() => vault.acceptProposal(proposal.id, legacy, { force: true }), /verification record/);
  vault.acceptProposal(proposal.id);
  assert.equal(recall().lessons.length, 1);
  for (const [file, body, changed] of [
    ["config.js", config, config.replace("10", "20")],
    ["rules.js", rules, rules.replace("=> 0", "=> 2")],
    ["rules.js", rules, rules.replace("extras[key]", "extras.other")],
  ]) {
    write(file, changed);
    assert.deepEqual(recall().lessons, [], file);
    assert.equal(recall().stale.length, 1);
    for (const mode of ["brief", "full"] as const)
      assert.doesNotMatch(buildContextPack(vault, { task: topic, mode }).content, /Award ten points/);
    write(file, body);
    assert.equal(recall().lessons.length, 1);
  }
  write("rules.js", rules.replace("100", "200").replace("=> 0", "=> /* same */ 0"));
  assert.equal(recall().lessons.length, 1);
  fs.unlinkSync(path.join(project, "config.js"));
  assert.equal(recall().stale.length, 1);
  write("config.js", config);
  vault.savePage(proposal.targetSlug, legacy);
  assert.equal(recall().stale.length, 1);
  assert.equal(fs.readFileSync(path.join(project, "runs"), "utf8"), ".");
});

test("one trusted watch handles initial compile and later fixes without a manual review", { timeout: 45000 }, async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-cli-watch-"));
  const project = path.join(home, "project");
  const vault = path.join(home, "vault");
  fs.mkdirSync(project);
  const write = (expr: string) => fs.writeFileSync(path.join(project, "price.js"),
    "function price() { return " + expr + "; }\nmodule.exports = price;\n");
  write("20");
  fs.writeFileSync(path.join(project, "price.test.cjs"),
    'require("node:test")("price", () => {require("node:assert/strict").equal(require("./price")(), 20);});\n');
  const child = spawn(process.execPath, [cli, "watch", ".", "--vault", vault, "--learn-tests", "price.test.cjs"],
    { cwd: project, stdio: ["ignore", "pipe", "inherit"] });
  const exited = once(child, "exit");
  t.after(async () => {
    child.kill();
    await exited;
    fs.rmSync(home, { recursive: true, force: true });
  });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const next = async (outcome: string, expected: number) => {
    for (;;) {
      const line = await lines.next();
      assert.ok(!line.done, "watch stopped");
      if (!line.value.startsWith("[kolv watch] tests ")) continue;
      assert.equal(JSON.parse(line.value.slice(line.value.indexOf("{")))[outcome], 1);
      const report = execFileSync(process.execPath, [cli, "recall", "price()", "--vault", vault],
        { cwd: project, stdio: "pipe", encoding: "utf8" });
      assert.equal(JSON.parse(report).lessons.length, expected);
      return;
    }
  };
  await next("verified", 1);
  write("21");
  await next("failed", 0);
  write("10 + 10");
  await next("verified", 1);
});
