import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { KolvVault, proposeLesson, recallKnowledge, buildContextPack } from "./index.js";

const input = {
  topic: "Invoice redelivery",
  solution: "inspect the unique receipt",
  verification: "duplicate skipped",
  aliases: ["重复入账", "double charge"],
  code: ["ledger.py"],
};
async function setup(t: TestContext) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-billing-"));
  const root = path.join(home, "project");
  fs.mkdirSync(root);
  const file = path.join(root, input.code[0]);
  const body = "def post_receipt():\n    return 123\n";
  fs.writeFileSync(file, body);
  const unrelated = path.join(root, "plan.py");
  fs.writeFileSync(unrelated, "def plan():\n    pass\n");
  const v = new KolvVault(path.join(home, "kb"));
  v.init({ autoGitCommit: false, schema: "codebase" });
  t.after(() => {
    v.close();
    fs.rmSync(home, { recursive: true, force: true });
  });
  const index = (project = root) =>
    v.compile([{ kind: "codebase", value: project }], {
      autoMergeClean: true,
      runtime: { provider: "local-heuristic" },
    });
  await index();
  const read = (query: string) => recallKnowledge(v, query);
  return { v, file, read, body, unrelated, index, home };
}

test("reviewed code-only lessons follow business aliases and live file bytes, even before recompile", async (t) => {
  const { v, read, file, body, unrelated, index } = await setup(t);
  const p = proposeLesson(v, input);
  const task = "这次重复入账怎么查";
  assert.equal(read(task).lessons.length, 0);
  v.acceptProposal(p.id);
  v.close();
  v.init();
  assert.equal(read(task).lessons[0].solution, input.solution);
  assert.deepEqual(read("What about DOUBLE   CHARGE?").lessons[0].code, input.code);
  assert.equal(read("double chargers").lessons.length, 0);
  assert.equal(read("charge").lessons.length, 0);
  assert.match(
    buildContextPack(v, { task, mode: "brief" }).content,
    /inspect the unique receipt.*ledger\.py/,
  );
  fs.writeFileSync(unrelated, "def new_plan():\n    pass\n");
  await index();
  assert.equal(read(task).lessons.length, 1);
  fs.writeFileSync(file, body.replace("123", "124"));
  assert.equal(read(task).lessons.length, 0);
  assert.equal(read(task).stale.length, 1);
  assert.equal(read(input.topic).stale.length, 1);
  assert.ok(!v.search("unique receipt").some((h) => h.slug === p.targetSlug));
  for (const mode of ["brief", "full"] as const) {
    const pack = buildContextPack(v, { task, mode }).content;
    assert.doesNotMatch(pack, /unique receipt/);
    assert.match(pack, /Evidence changed/);
  }
  assert.doesNotMatch((await v.ask(task)).answer, /unique receipt/);
  const next = proposeLesson(v, { ...input, solution: "recheck the journal" });
  v.acceptProposal(next.id);
  assert.equal(read(task).lessons[0].solution, "recheck the journal");
  fs.unlinkSync(file);
  assert.equal(read(task).stale.length, 1);
});

test("force review and removing a code binding cannot bypass changed dependencies", async (t) => {
  const { v, file, body } = await setup(t);
  v.savePage("notes", "# Notes");
  const p = proposeLesson(v, { ...input, evidence: ["notes"] });
  fs.writeFileSync(file, body + "# changed\n");
  assert.throws(() => v.acceptProposal(p.id, undefined, { force: true }), /Stale/);
  assert.throws(
    () => v.acceptProposal(p.id, p.newContent.replace(/^- Code: .+\n/m, ""), { force: true }),
    /Stale/,
  );
  fs.writeFileSync(file, body);
  v.acceptProposal(p.id);
  v.savePage("notes", "# Notes\nrevised");
  assert.equal(recallKnowledge(v, "重复入账").stale.length, 1);
});

test("reject non-indexed, duplicate-root, oversized and redirected sources", async (t) => {
  const { v, file, body, index, home } = await setup(t);
  for (const name of ["./ledger.py", "../ledger.py", "absent.py", file, "a/../ledger.py"])
    assert.throws(() => proposeLesson(v, { ...input, code: [name] }), /indexed/);
  assert.throws(() => proposeLesson(v, { ...input, aliases: ["a\nb"] }));
  const p = proposeLesson(v, input);
  v.acceptProposal(p.id);
  fs.writeFileSync(file, body + " ".repeat(1024 * 1024));
  assert.throws(() => proposeLesson(v, input), /indexed/);
  fs.unlinkSync(file);
  const other = path.join(home, "second");
  fs.mkdirSync(other);
  const another = path.join(other, "ledger.py");
  fs.writeFileSync(another, body);
  if (process.platform !== "win32") {
    fs.symlinkSync(another, file);
    assert.equal(recallKnowledge(v, input.topic).lessons.length, 0);
    fs.unlinkSync(file);
  }
  fs.writeFileSync(file, body);
  await index(other);
  assert.throws(() => proposeLesson(v, input), /indexed/);
  assert.equal(recallKnowledge(v, input.topic).stale.length, 1);
});

test("conflicting nicknames do not silently pick a solution, even if one lesson is stale", async (t) => {
  const { v, read, file } = await setup(t);
  v.acceptProposal(proposeLesson(v, input).id);
  v.acceptProposal(
    proposeLesson(v, { ...input, topic: "Payment replay", code: ["plan.py"], solution: "other advice" }).id,
  );
  for (const stage of [1, 2]) {
    if (stage === 2) fs.unlinkSync(file);
    const r = read("重复入账");
    assert.ok(r.ambiguousAlias);
    assert.equal(r.lessons.length, 0);
    assert.equal(read("Payment replay").lessons[0].solution, "other advice");
    assert.doesNotMatch((await v.ask("重复入账")).answer, /other advice|unique receipt/);
  }
});
