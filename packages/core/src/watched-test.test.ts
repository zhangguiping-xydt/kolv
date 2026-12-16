import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { KolvVault, learnFromTest, recallKnowledge, usageStudy, watchTestLessons } from "./index.js";

const id = "shipping.test.cjs";
const assertion = 'require("node:test")("private label", () => {\n' +
  '  require("node:assert/strict").equal(require("./ship")(2), 12);\n});\n';
const entry = 'const rule = require("./rule");\nfunction fee(units) { return rule() * units; }\nmodule.exports = fee;\n';
const rule = 'const base = require("./base");\nfunction price() { return base(); }\nmodule.exports = price;\n';
const base = 'const config = require("./config");\nfunction cost() { return config.RATE; }\nmodule.exports = cost;\n';

function setup(t: TestContext) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-watch-"));
  const project = path.join(home, "project");
  fs.mkdirSync(project);
  const vault = new KolvVault(path.join(home, "vault"));
  vault.init({ schema: "codebase", autoGitCommit: false });
  t.after(() => {
    vault.close();
    fs.rmSync(home, { recursive: true, force: true });
  });
  const write = (file: string, data: string) => fs.writeFileSync(path.join(project, file), data);
  write(id, assertion);
  write("ship.js", entry);
  write("rule.js", rule);
  write("base.js", base);
  write("config.js", "module.exports = { RATE: 6 };\n");
  const compile = () => vault.compile([{ kind: "codebase", value: project }], {
    autoMergeClean: true, runtime: { provider: "local-heuristic" },
  });
  const answer = (task = "fee(2)") => recallKnowledge(vault, task).lessons[0]?.solution;
  return { vault, project, write, compile, answer };
}

test("watch recovers four refactors, holds behavior and test changes, and separates checks from ratings", async t => {
  const { vault, project, write, compile, answer } = setup(t);
  const check = watchTestLessons(vault, project, [id]);
  usageStudy(vault.rootDir, "start");
  const sync = async () => {
    await compile();
    return check();
  };
  const verified = async () => {
    assert.equal((await sync()).verified, 1);
    assert.equal(answer(), "fee(2) returns 12");
    assert.equal(vault.listProposals("pending").length, 0);
  };
  await verified();
  assert.equal(answer("fee(3)"), undefined);
  assert.equal(answer("fee"), undefined);
  write("notes.md", "No behavior change");
  assert.equal((await sync()).unchanged, 1);
  write("base.js", base.replace("config.RATE", "config.RATE + 0"));
  assert.equal(answer(), undefined);
  await verified();
  fs.renameSync(path.join(project, "base.js"), path.join(project, "amount.js"));
  write("rule.js", rule.replace("./base", "./amount"));
  await verified();
  write("rule.js", rule.replace("./base", "./amount").replaceAll("price", "renamed"));
  await verified();
  write("rule.js", "function unused() { return 0; }\n");
  write("ship.js", entry.replace('const rule = require("./rule");',
    'const amount = require("./amount");\nfunction rule() { return amount(); }'));
  await verified();
  write("config.js", "module.exports = { RATE: 7 };\n");
  assert.equal((await sync()).failed, 1);
  assert.equal(answer(), undefined);
  write("config.js", "module.exports = { RATE: 6 };\n");
  await verified();
  write(id, assertion + 'require("node:fs").writeFileSync("unexpected", "ran");\n');
  assert.equal((await sync()).withheld, 1);
  assert.equal(answer(), undefined);
  assert.equal(fs.existsSync(path.join(project, "unexpected")), false);
  const report = usageStudy(vault.rootDir, "report");
  assert.deepEqual(report.checks, { verified: 6, failed: 1, withheld: 1 });
  assert.equal(report.unrated, report.observations);
  const dir = path.join(vault.metaDir, "usage-study");
  for (const file of fs.readdirSync(dir))
    assert.doesNotMatch(fs.readFileSync(path.join(dir, file), "utf8"), /private label|shipping\.test|fee\(/);
});

test("watch respects rejected proposals, manually edited lessons and changed expectations", async t => {
  const { vault, project, write, compile } = setup(t);
  await compile();
  assert.throws(() => watchTestLessons(vault, project, []));
  assert.throws(() => watchTestLessons(vault, project, ["../" + id]));
  write(id, assertion + "/* another assertion */");
  assert.throws(() => watchTestLessons(vault, project, [id]));
  write(id, assertion);
  const check = watchTestLessons(vault, project, [id]);
  const pending = learnFromTest(vault, { root: project, test: id, code: ["ship.js#fee"],
    topic: "Shipping", solution: "fee(2) returns 12" });
  assert.equal(check().withheld, 1);
  vault.rejectProposal(pending.proposal.id);
  assert.equal(check().withheld, 1);
  assert.equal(vault.getPage(pending.proposal.targetSlug), null);
  write(id, assertion.replace("(2), 12", "(3), 18"));
  assert.equal(watchTestLessons(vault, project, [id])().verified, 1);
  const [page] = vault.listPages().filter(p => p.tags.includes("kolv-lesson"));
  write(id, assertion.replace("(2), 12", "(3), 19"));
  assert.equal(watchTestLessons(vault, project, [id])().withheld, 1);
  write(id, assertion.replace("(2), 12", "(3), 18"));
  const edited = vault.savePage(page.slug, page.rawMarkdown + "\nLocal annotation\n");
  assert.equal(watchTestLessons(vault, project, [id])().withheld, 1);
  assert.equal(vault.getPage(page.slug)?.rawMarkdown, edited.rawMarkdown);
});

test("watch handles repeated returns to the same revision and rejects redirected exports", async t => {
  const { vault, project, write, compile, answer } = setup(t);
  const check = watchTestLessons(vault, project, [id]);
  for (let i = 0; i < 5; i++) {
    write("base.js", i % 2 ? base.replace("config.RATE", "config.RATE + 0") : base);
    await compile();
    assert.equal(check().verified, 1);
    assert.equal(answer(), "fee(2) returns 12");
  }
  assert.equal(watchTestLessons(vault, project, [id])().verified, 1);
  write("ship.js", entry + "module.exports = other;\n// module.exports = fee;\n");
  assert.equal(answer(), undefined);
  assert.equal(check().withheld, 1);
});

test("pytest watch pins one direct assertion", async t => {
  if (spawnSync("python3", ["-m", "pytest", "--version"]).status !== 0) return t.skip("pytest unavailable");
  const { vault, project, write, compile, answer } = setup(t);
  write("ledger.py", "def points():\n    return 10\n");
  write("test_ledger.py", "from ledger import points\ndef test_points():\n    assert points() == 10\n");
  const check = watchTestLessons(vault, project, ["test_ledger.py::test_points"]);
  await compile();
  assert.equal(check().verified, 1);
  assert.equal(answer("points()"), "points() returns 10");
  write("ledger.py", "def points():\n    return 11\n");
  await compile();
  assert.equal(check().failed, 1);
  assert.equal(answer("points()"), undefined);
});
