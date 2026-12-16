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
  const read = (query: string) => recallKnowledge(v, query, "api", { details: true });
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

test("function evidence survives relocation, formatting and sibling edits, but fails closed on a changed target", async (t) => {
  const { v, file, read, index } = await setup(t);
  const source = '@audit("a")\ndef post_receipt(amount=1):\n    return f"#ref {amount} paid"\n';
  fs.writeFileSync(file, source);
  const scoped = { ...input, code: ["ledger.py#post_receipt"] };
  const p = proposeLesson(v, scoped);
  const moved =
    "def other():\n    return 42\n\n" +
    source.replace("    return", "    # verify\n    return") +
    "\n# trailing\n";
  fs.writeFileSync(file, moved);
  v.acceptProposal(p.id);
  await index();
  v.close();
  v.init();
  assert.deepEqual(read("重复入账").lessons[0].code, scoped.code);
  for (const changed of [
    moved.replace('audit("a")', 'audit("b")'),
    moved.replace("amount=1", "amount=2"),
    moved.replace(" paid", " unpaid"),
    moved.replace("#ref", "#new"),
    moved.replace("post_receipt", "renamed"),
    moved.replace("amount=1):", "amount=1:"),
    moved + source,
    "def other():\n    return 42\n",
  ]) {
    fs.writeFileSync(file, changed);
    assert.equal(read(input.topic).stale.length, 1, changed);
    assert.doesNotMatch(buildContextPack(v, { task: "重复入账", mode: "brief" }).content, /unique receipt/);
  }
  fs.writeFileSync(file, source);
  assert.equal(read(input.topic).lessons.length, 1);
  const q = proposeLesson(v, scoped);
  fs.writeFileSync(file, source.replace("amount=1", "amount=2"));
  assert.throws(() => v.acceptProposal(q.id, undefined, { force: true }), /Stale/);
  for (const binding of [
    "ledger.py#",
    "ledger.py#other",
    "ledger.py#missing",
    "ledger.py#post_receipt\n- Alias: forged",
  ])
    assert.throws(() => proposeLesson(v, { ...input, code: [binding] }), /indexed/);
});

test("functions, methods and arrows keep language and literal boundaries", async (t) => {
  const { v, file, read, index } = await setup(t);
  for (const [name, symbol, source, comment] of [
    [
      "bill.ts",
      "Bill.charge",
      "export class Bill {\n  charge(x: number) { return x + 123; }\n  other(){return 2;}\n}",
      "// ok",
    ],
    ["refund.js", "refund", 'export const refund = x => "https://example.org/123" + x;', "// ok"],
    ["ledger.py", "Ledger.post", "class Ledger:\n    def post(self):\n        return 123\n", "# ok"],
    ["work.go", "Bill", "package app\nfunc Bill() int { return 123 }\n", "// ok"],
    ["app.rs", "pay", "pub fn pay() -> usize { 123 }", "// ok"],
    ["render.tsx", "render", "export function render() { return <p>123</p> }", "// ok"],
  ]) {
    const target = path.join(path.dirname(file), name);
    fs.writeFileSync(target, source);
    await index();
    const binding = name + "#" + symbol;
    const p = proposeLesson(v, { ...input, code: [binding] });
    v.acceptProposal(p.id);
    fs.writeFileSync(target, comment + "\n" + source);
    assert.deepEqual(read(input.topic).lessons[0]?.code, [binding]);
    fs.writeFileSync(target, source.replace("123", "124"));
    assert.equal(read(input.topic).stale.length, 1, binding);
  }
});

test("accepted glossary definitions work retroactively and withdraw independently of a lesson", async (t) => {
  const { v, read } = await setup(t);
  const p = proposeLesson(v, { ...input, code: ["ledger.py#post_receipt"], aliases: [] });
  v.acceptProposal(p.id);
  const compile = (value: string) =>
    v.compile([{ kind: "text", title: "dictionary", value }], { runtime: { provider: "local-heuristic" } });
  const definitions =
    "# Terms\n\n- Invoice redelivery（重复入账）\n- post_receipt 又称 票据二投\nInvoice redelivery also known as double charge";
  const first = await compile(definitions);
  const next = first.heldForReview[0];
  assert.match(next.newContent, /Business terms and source lines/);
  assert.equal(read("重复入账").lessons.length, 0);
  v.acceptProposal(next.id);
  assert.equal(read("重复入账").lessons[0].learnedAliases?.[0].line, 3);
  assert.equal(read("票据二投").lessons[0].learnedAliases?.[0].name, "post_receipt");
  assert.equal(read("DOUBLE CHARGE!").lessons[0].solution, input.solution);
  assert.equal(read("double charges").lessons.length, 0);
  assert.match(buildContextPack(v, { task: "重复入账", mode: "brief" }).content, /\[\[dictionary\]\] L3/);
  assert.ok((await v.ask("票据二投")).citations.some((c) => c.location === "wiki/dictionary.md"));
  v.savePage("legacy", "# Legacy\nCancel payment（重复入账）");
  assert.ok(read("重复入账").ambiguousAlias);
  assert.equal(read("重复入账").lessons.length, 0);
  v.savePage("legacy", "# Legacy");
  const update = await compile("Invoice redelivery（重复收款）");
  assert.equal(read("重复入账").lessons.length, 0);
  assert.equal(read("重复收款").lessons.length, 0);
  assert.equal(read(input.topic).lessons.length, 1);
  v.acceptProposal(update.heldForReview[0].id);
  assert.equal(read("重复入账").lessons.length, 0);
  assert.equal(read("重复收款").lessons.length, 1);
  assert.equal(read("票据二投").lessons.length, 0);
});

test("suppressed, indented, conditional and quoted terminology cannot train aliases", async (t) => {
  const { v, read } = await setup(t);
  v.acceptProposal(proposeLesson(v, { ...input, aliases: [] }).id);
  const bad = [
    "~~~md",
    "Invoice redelivery（重复入账）",
    "~~~",
    "> Invoice redelivery（重复入账）",
    "    Invoice redelivery（重复入账）",
    "Invoice redelivery 可能又称 重复入账",
    "Invoice redelivery（重复入账）？",
    "Invoice redelivery aka secret token",
    "Invoice redelivery (example)",
    "Invoice redelivery aka if available",
  ].join("\n");
  await v.compile([{ kind: "text", title: "examples", value: bad }], {
    autoMergeClean: true,
    runtime: { provider: "local-heuristic" },
  });
  v.savePage("negative", bad);
  assert.equal(read("重复入账").lessons.length, 0);
  assert.equal(read(input.topic).lessons[0].aliases, undefined);
});

test("Python overload stubs support one implementation and a bare yield outside the target", async (t) => {
  const { v, file, index, read } = await setup(t);
  const source =
    "def stream():\n    yield\n\n@typing.overload\ndef post_receipt(x: str) -> str: ...\n\ndef post_receipt(x):\n    return x\n";
  fs.writeFileSync(file, source);
  await index();
  v.acceptProposal(proposeLesson(v, { ...input, code: ["ledger.py#post_receipt"] }).id);
  fs.writeFileSync(file, source.replace("yield", "yield 1"));
  assert.equal(read(input.topic).lessons.length, 1);
  for (const next of [
    source.replace("x: str", "x: int"),
    source.slice(0, source.indexOf("\n\ndef post_receipt")),
    source + "\ndef post_receipt(x): return x\n",
  ]) {
    fs.writeFileSync(file, next);
    assert.equal(read(input.topic).stale.length, 1);
  }
});

test("a named JSON glossary honors the complete phrase, including when only a shorter alias has a lesson", async (t) => {
  const { v, read } = await setup(t);
  const proposal = proposeLesson(v, { ...input, aliases: [] });
  v.acceptProposal(proposal.id);
  const rows = [
    { source: input.topic, target: "重复入账" },
    { source: "Manual recovery", target: "线下重复入账" },
  ];
  const compile = (title: string, data: unknown) =>
    v.compile([{ kind: "text", title, value: JSON.stringify(data, null, 2) }], {
      autoMergeClean: true,
      runtime: { provider: "local-heuristic" },
    });
  await compile("routes.json", rows);
  assert.equal(read("重复入账").lessons.length, 0);
  await compile("glossary.json", [...rows, { from: "other", to: "something" }]);
  assert.equal(read("重复入账").lessons.length, 0);
  await compile("glossary.zh-CN.json", rows);
  assert.equal(read("重复入账").lessons[0]?.learnedAliases?.[0].line, 3);
  assert.equal(read("如何防止线下重复入账？").lessons.length, 0);
  const other = proposeLesson(v, {
    ...input,
    topic: "Manual recovery",
    aliases: [],
    solution: "inspect the form",
  });
  v.acceptProposal(other.id);
  assert.equal(read("如何防止线下重复入账？").lessons[0].solution, "inspect the form");
  assert.ok(read("线下重复入账和重复入账是什么关系？").ambiguousAlias);
});

test("default recall includes source and solution, and avoids reading accepted history", async (t) => {
  const { v } = await setup(t);
  const p = proposeLesson(v, { ...input, code: ["ledger.py#post_receipt"] });
  v.acceptProposal(p.id);
  const list = t.mock.method(v, "listProposals");
  const brief = recallKnowledge(v, input.topic);
  assert.deepEqual(brief.lessons, [{ solution: input.solution, code: ["ledger.py#post_receipt"] }]);
  assert.ok(!("past" in brief));
  assert.ok(list.mock.calls.every((c) => c.arguments[0] !== "accepted"));
  const full = recallKnowledge(v, input.topic, "api", { details: true });
  assert.equal(full.lessons[0].verification, input.verification);
  assert.equal(full.lessons[0].slug, p.targetSlug);
  assert.deepEqual(full.past, []);
  for (const mode of ["brief", "full"] as const) {
    const run = (details?: boolean) => buildContextPack(v, { task: input.topic, mode, details }).content;
    assert.doesNotMatch(run(), /duplicate skipped/);
    assert.match(run(true), /duplicate skipped/);
  }
});

test("same function and alias can resolve different verified business conditions", async (t) => {
  const { v, file } = await setup(t);
  const when = { region: "EU", plan: "annual" };
  const first = proposeLesson(v, { ...input, when });
  const other = proposeLesson(v, { ...input, when: { ...when, region: "US" }, solution: "separate journal" });
  assert.notEqual(first.targetSlug, other.targetSlug);
  assert.throws(
    () => v.acceptProposal(first.id, first.newContent.replace(/^- When: .+\n/m, ""), { force: true }),
    /malformed/,
  );
  assert.throws(() => v.acceptProposal(first.id, first.newContent.replace('"EU"', '"UK"')), /malformed/);
  v.acceptProposal(first.id);
  v.acceptProposal(other.id);
  assert.throws(() => proposeLesson(v, { ...input, slug: first.targetSlug }), /separate lesson slug/);
  v.close();
  v.init();
  for (const task of [input.topic, "double charge", "这次重复入账怎么查"]) {
    for (const facts of [undefined, { region: "EU" }, { ...when, region: "eu" }, { ...when, extra: "x" }]) {
      const report = recallKnowledge(v, task, "mcp", { when: facts, details: true });
      assert.ok(report.conditionMismatch);
      assert.deepEqual(report.requiredKeys, ["plan", "region"]);
      assert.doesNotMatch(JSON.stringify(report), /unique receipt|separate journal|annual/);
      assert.doesNotMatch(
        buildContextPack(v, { task, when: facts, mode: "full" }).content,
        /unique receipt|separate journal/,
      );
    }
    assert.equal(
      recallKnowledge(v, task, "api", { when: { plan: "annual", region: "EU" } }).lessons[0].solution,
      input.solution,
    );
    const report = recallKnowledge(v, task, "mcp", { when: { region: "US", plan: "annual" }, details: true });
    assert.equal(report.lessons.length, 1);
    assert.equal(report.lessons[0].solution, "separate journal");
    assert.match(buildContextPack(v, { task, when, mode: "brief" }).content, /unique receipt/);
  }
  assert.doesNotMatch((await v.ask("重复入账")).answer, /unique receipt|separate journal/);
  assert.doesNotMatch((await v.ask("journal")).answer, /unique receipt|separate journal/);
  assert.ok(!v.search("separate journal").some((row) => row.slug === other.targetSlug));
  fs.appendFileSync(file, "\n# change");
  const stale = recallKnowledge(v, input.topic, "api", { when });
  assert.equal(stale.lessons.length, 0);
  assert.deepEqual(
    stale.stale.map((l) => l.slug),
    [first.targetSlug],
  );
});

test("a literal return value requires the verified arguments, including legacy lessons", async (t) => {
  const { v } = await setup(t);
  const call = 'post_receipt("A)")';
  const lesson = { ...input, topic: "post_receipt", solution: call + " returns 42" };
  const p = proposeLesson(v, lesson);
  v.acceptProposal(p.id);
  // A previous release stored the literal solution without a When row.
  v.savePage(p.targetSlug, p.newContent.replace(/^- When: .+\n/m, ""));
  for (const query of [
    "post_receipt",
    "post_receipt(3)",
    'post_receipt("a)")',
    call + " or post_receipt(3)",
    "post_receipt(",
  ]) {
    const r = recallKnowledge(v, query);
    assert.equal(r.lessons.length, 0);
    assert.equal(r.conditionMismatch, true);
    assert.doesNotMatch(buildContextPack(v, { task: query, mode: "brief" }).content, /returns 42/);
  }
  assert.equal(recallKnowledge(v, "What is " + call + "?").lessons[0].solution, lesson.solution);
  assert.equal(recallKnowledge(v, "post_receipt", "api", { when: { call } }).lessons.length, 1);
  assert.equal(recallKnowledge(v, "post_receipt(3)", "api", { when: { call } }).lessons.length, 0);
  assert.throws(() => proposeLesson(v, { ...lesson, when: { call: "post_receipt(5)" } }), /differs/);
});

test("nearby project codes and shared evidence never select a sibling", async (t) => {
  const { v } = await setup(t);
  v.savePage("notes", "# Source\nCurrent Regression C-R001: test");
  const make = (tag: string) =>
    proposeLesson(v, {
      topic: "Regression " + tag + "-R001",
      solution: "journal-" + tag,
      verification: "checked",
      evidence: ["notes"],
    });
  v.acceptProposal(make("B").id);
  const c = make("C");
  for (const task of [
    "Regression C-R001",
    "Regression",
    "R001",
    "Regression B-R0012",
    "Regression B-R001-X",
  ]) {
    assert.equal(recallKnowledge(v, task).lessons.length, 0, task);
    assert.doesNotMatch((await v.ask(task)).answer, /journal-B/);
    assert.doesNotMatch(buildContextPack(v, { task, mode: "full" }).content, /journal-B/);
  }
  v.acceptProposal(c.id);
  assert.deepEqual(recallKnowledge(v, "Check Regression C-R001.").lessons, [
    { solution: "journal-C", evidence: ["notes"] },
  ]);
  assert.equal(recallKnowledge(v, "Regression C-R001 and Regression B-R001").lessons.length, 0);
});

test("invalid conditions never turn a scoped query into a general recommendation", async (t) => {
  const { v } = await setup(t);
  v.acceptProposal(proposeLesson(v, input).id);
  assert.equal(recallKnowledge(v, input.topic, "api", { when: { region: "EU" } }).lessons.length, 0);
  for (const raw of [
    {},
    null,
    [],
    { kind: 1 },
    { kind: " " },
    { kind: "a\nb" },
    { password: "fake" },
    { kind: "x".repeat(241) },
    JSON.parse('{"__proto__":"value"}'),
  ]) {
    const when = raw as Record<string, string>;
    assert.throws(() => proposeLesson(v, { ...input, when }), /conditions/);
    assert.throws(() => recallKnowledge(v, input.topic, "api", { when }), /conditions/);
  }
});

test("a verified binding navigates to a moved definition without exposing scoped advice", async (t) => {
  const { v, file, body, read } = await setup(t);
  const p = proposeLesson(v, {
    ...input,
    code: ["ledger.py#post_receipt"],
    when: { region: "EU", plan: "annual" },
  });
  assert.equal(read("post_receipt").sourceHint, undefined);
  v.acceptProposal(p.id);
  fs.writeFileSync(file, "\n# note\n" + body);
  for (const task of [
    "post_receipt",
    "ledger.py#post_receipt",
    "怎么排查重复入账",
    "post_receipt region=US",
  ]) {
    const r = read(task);
    assert.deepEqual(r.sourceHint, { file: "ledger.py", symbol: "post_receipt", line: 3 });
    assert.deepEqual(r.requiredKeys, ["plan", "region"]);
    assert.deepEqual(r.lessons, []);
    assert.doesNotMatch(JSON.stringify(r), /unique receipt|duplicate skipped|annual|EU|return 123/);
  }
  const pack = buildContextPack(v, { task: "post_receipt", mode: "brief" }).content;
  assert.match(pack, /ledger\.py:3 post_receipt/);
  assert.equal(pack.match(/ledger\.py:/g)?.length, 1);
  assert.match((await v.ask("post_receipt")).answer, /ledger\.py:3/);
  fs.writeFileSync(file, body.replace("123", "124"));
  assert.equal(read("post_receipt").sourceHint, undefined);
  assert.equal(read("post_receipt region=EU plan=annual").stale.length, 1);
});

test("only explicit facts can select a scoped lesson by code without its human topic", async (t) => {
  const { v, read } = await setup(t);
  const opts = { ...input, code: ["ledger.py#post_receipt"], when: { region: "EU", plan: "annual" } };
  v.acceptProposal(proposeLesson(v, opts).id);
  for (const task of [
    "ledger.py#post_receipt plan=annual region=EU",
    "post_receipt region=EU plan=annual",
    "重复入账 plan=annual region=EU",
    "怎么检查 post_receipt？\n条件：plan=annual region=EU",
    "Check Invoice redelivery\nwhen: region=EU plan=annual",
  ])
    assert.equal(read(task).lessons[0]?.solution, input.solution, task);
  for (const task of [
    "post_receipt region=EU plan=annual region=EU",
    "post_receipt region=EU plan=annual tier=x",
    "post_receipt region=EU plan=annual or plan=monthly",
    "post_receipt region=EU plan=Annual",
    "not post_receipt region=EU plan=annual",
    "不是 post_receipt\n条件：region=EU plan=annual",
    "post_receipt region=EU plan=annual.",
    "post_receipt region=EU plan=annual secret=something",
    "other.py#post_receipt region=EU plan=annual",
    "Xpost_receipt region=EU plan=annual",
    "post_receipt_old region=EU plan=annual",
    "other.post_receipt region=EU plan=annual",
    "post_receipt(2) region=EU plan=annual",
    "post_receipt region=EU plan=annual\nwhen: region=EU plan=annual",
  ])
    assert.deepEqual(read(task).lessons, [], task);
  assert.equal(
    recallKnowledge(v, "post_receipt region=EU", "api", { when: { plan: "annual" } }).lessons.length,
    1,
  );
  assert.equal(recallKnowledge(v, "post_receipt region=US", "api", { when: opts.when }).lessons.length, 0);
});

test("literal questions select the exact call, ignoring names in arguments and rejecting alternatives", async (t) => {
  const { v, read } = await setup(t);
  const call = 'post_receipt("Payment replay region=EU")';
  const code = ["ledger.py#post_receipt"];
  v.acceptProposal(proposeLesson(v, { ...input, code, solution: call + " returns 2" }).id);
  v.acceptProposal(
    proposeLesson(v, { ...input, topic: "Payment replay", code: ["plan.py"], aliases: [] }).id,
  );
  assert.equal(read("What is " + call + "?").lessons[0]?.solution, call + " returns 2");
  for (const task of [
    "not " + call,
    call + " or a refund",
    call + " and post_receipt(3)",
    call + " region=EU",
  ])
    assert.deepEqual(read(task).lessons, [], task);
  assert.ok(read("post_receipt(1)").sourceHint);
  assert.equal(read('post_receipt("Payment replay")').lessons.length, 0);
});

test("an ambiguous index or conflicting subjects cannot pick a lesson by a short reference", async (t) => {
  const { v, unrelated, index, read } = await setup(t);
  const lesson = { ...input, code: ["ledger.py#post_receipt"], when: { plan: "annual" } };
  v.acceptProposal(proposeLesson(v, lesson).id);
  fs.writeFileSync(unrelated, "class Planner:\n    def post_receipt(self):\n        pass\n");
  await index();
  assert.ok(read("post_receipt").ambiguousAlias);
  assert.equal(read("post_receipt").sourceHint, undefined);
  assert.equal(read("post_receipt plan=annual").lessons.length, 0);
  assert.equal(read("ledger.py#post_receipt plan=annual").lessons.length, 1);
  v.acceptProposal(
    proposeLesson(v, {
      ...lesson,
      topic: "Another plan",
      aliases: [],
      code: ["plan.py#Planner.post_receipt"],
    }).id,
  );
  assert.equal(read("Planner.post_receipt plan=annual").lessons[0]?.topic, "Another plan");
  for (const query of [
    "Planner.post_receipt and ledger.py#post_receipt",
    "Invoice redelivery and Planner.post_receipt",
  ]) {
    assert.ok(read(query).ambiguousAlias);
    assert.equal(read(query).sourceHint, undefined);
  }
  fs.unlinkSync(unrelated);
  assert.equal(read("Planner.post_receipt plan=annual").stale.length, 1);
  assert.equal(read("post_receipt plan=annual").lessons.length, 0);
});

test("an unscoped lesson needs a matching topic and hints require agreement across scopes", async (t) => {
  const { v, read } = await setup(t);
  v.acceptProposal(proposeLesson(v, { ...input, code: ["ledger.py#post_receipt"] }).id);
  assert.equal(read("post_receipt").lessons.length, 0);
  assert.ok(read("post_receipt").sourceHint);
  assert.equal(read("Invoice redelivery").lessons.length, 1);
  v.acceptProposal(proposeLesson(v, { ...input, code: ["plan.py#plan"], when: { plan: "annual" } }).id);
  assert.equal(read(input.topic).sourceHint, undefined);
  assert.equal(read("plan").sourceHint, undefined);
  assert.equal(read("plan.py#plan plan=annual").lessons.length, 1);
  assert.equal(read("Invoice redelivery ledger.py#post_receipt\nwhen: plan=annual").lessons.length, 0);
});

test("regression evidence follows live imports through aliases and cycles without binding siblings", async (t) => {
  const { v, file, index } = await setup(t);
  const write = (name: string, body: string) => fs.writeFileSync(path.join(path.dirname(file), name), body);
  const entry = "from plan import plan as compute\ndef post_receipt():\n    return compute()\n";
  const rule = "def points():\n    return 10\n";
  write("ledger.py", entry);
  write("plan.py", "from rate import points\ndef plan():\n    return points()\n");
  write("rate.py", rule);
  write("second.py", "def plan():\n    return 20\n");
  write("test_points.py", "def test_points(): pass\n");
  await index();
  const check = (test = "test_points.py::test_points") =>
    v.lessonCodeRevision().regression(["ledger.py#post_receipt"], test);
  const first = check()!;
  assert.deepEqual(
    first.calls.map((c) => c.to),
    ["plan.py#plan", "rate.py#points"],
  );
  write("rate.py", "def sibling(): return 7\n" + rule);
  assert.deepEqual(check(), first);
  write("rate.py", rule.replace("10", "20"));
  assert.notEqual(check()!.calls[1].digest, first.calls[1].digest);
  write("rate.py", "from ledger import post_receipt\ndef points(): return post_receipt()\n");
  assert.deepEqual(
    check()!.calls.map((c) => c.to),
    ["plan.py#plan", "rate.py#points", "ledger.py#post_receipt"],
  );
  write("ledger.py", entry.replace("from plan", "from second"));
  assert.deepEqual(
    check()!.calls.map((c) => c.to),
    ["second.py#plan"],
  );
  write("ledger.py", entry.replace("post_receipt()", "post_receipt(compute)"));
  assert.deepEqual(check()!.calls, []);
  assert.equal(check("../test_points.py::test_points"), undefined);
  assert.equal(check("ledger.py::test_points"), undefined);
  fs.unlinkSync(path.join(path.dirname(file), "test_points.py"));
  assert.equal(check(), undefined);
});

test("value evidence follows aliases, JSON and same-file helpers without tracking unrelated declarations", async (t) => {
  const { v, file, index } = await setup(t);
  const root = path.dirname(file);
  const write = (name: string, text: string) => fs.writeFileSync(path.join(root, name), text);
  const source = "from rates import A as rate\ndef post_receipt():\n    return rate\n";
  write("ledger.py", source);
  write("rates.py", "A = 10\nB = 20\n");
  write("test_order.py", "def test_order(): pass\n");
  const js = 'import { A as rate } from "./rates";\nexport function award() { return rate; }\n';
  write("ledger.ts", js);
  write("rates.ts", "export const A = 10, B = 20;\n");
  write("points.js", 'function total() { return require("./settings.json").rate; }\n');
  write("settings.json", '{"rate":10}');
  write("order.test.js", "require('node:test')('order', () => {});");
  await index();
  const check = (key: string) => v.lessonCodeRevision().regression(
    [key], key.startsWith("ledger.py") ? "test_order.py::test_order" : "order.test.js",
  );
  for (const [name, body, symbol] of [["ledger.py", source, "post_receipt"], ["ledger.ts", js, "award"]]) {
    const key = name + "#" + symbol;
    const original = check(key);
    assert.ok(original?.values);
    write(name, body + "\n");
    assert.deepEqual(check(key), original);
    write(name, body.replace("A as rate", "B as rate"));
    assert.notDeepEqual(check(key), original);
  }
  const key = "points.js#total";
  const first = check(key);
  assert.ok(first?.values);
  write("settings.json", '{"rate":20}');
  assert.notDeepEqual(check(key), first);
  if (process.platform !== "win32") {
    fs.unlinkSync(path.join(root, "settings.json"));
    fs.symlinkSync(file, path.join(root, "settings.json"));
    assert.equal(check(key), undefined);
  }
});
