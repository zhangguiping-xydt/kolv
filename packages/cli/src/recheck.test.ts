import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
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
