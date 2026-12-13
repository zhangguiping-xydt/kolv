import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { KolvVault, buildContextPack, recallKnowledge, proposeLesson } from "./index.js";
import { extractStatements } from "./living-knowledge.js";

function setup(t: TestContext) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-knowledge-"));
  const vault = new KolvVault(path.join(dir, "wiki-root"));
  vault.init({ autoGitCommit: false });
  t.after(() => {
    vault.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const compile = (title: string, value: string) =>
    vault.compile([{ kind: "text", title, value }], {
      autoMergeClean: true,
      runtime: { provider: "local-heuristic" },
    });
  const read = (q: string) => recallKnowledge(vault, q);
  return { dir, vault, compile, read };
}

test("combine multiple accepted sources, retain plan and old values without turning them into facts", async (t) => {
  const { vault, compile, read } = setup(t);
  await compile("runbook", "Current Orders database: MySQL");
  await compile("observations", "Orders database currently uses MySQL.");
  await compile("roadmap", "Planned Orders database: PostgreSQL");
  let topic = read("What is the Orders database?").topics[0];
  assert.equal(topic.current, "MySQL");
  assert.equal(topic.sources, 2);
  assert.deepEqual(topic.planned, ["PostgreSQL"]);
  assert.equal(topic.evidence.length, 3);
  const pack = buildContextPack(vault, { task: "Orders database", mode: "brief" });
  assert.match(pack.content, /Current Orders database = MySQL/);
  assert.match(pack.content, /Planned only Orders database = PostgreSQL/);
  assert.deepEqual(pack.includedPages.map((p) => p.slug).sort(), ["observations", "roadmap", "runbook"]);
  assert.match(pack.content, /2 agreeing sources/);
  const change = await compile("runbook", "Current Orders database: PostgreSQL");
  assert.equal(change.heldForReview.length, 1);
  assert.equal(read("Orders database").topics[0].status, "review");
  for (const mode of ["brief", "full"] as const) {
    const pending = buildContextPack(vault, { task: "Orders database", mode });
    assert.doesNotMatch(pending.content, /MySQL|PostgreSQL/);
    assert.match(pending.content, /under review/);
  }
  vault.acceptProposal(change.heldForReview[0].id);
  assert.equal(read("Orders database").topics[0].status, "conflict");
  assert.doesNotMatch((await vault.ask("Orders database")).answer, /MySQL|PostgreSQL/);
  const update = await compile("observations", "Orders database has migrated to PostgreSQL.");
  vault.acceptProposal(update.heldForReview[0].id);
  const result = read("Orders database");
  topic = result.topics[0];
  assert.equal(topic.current, "PostgreSQL");
  assert.equal(topic.sources, 2);
  assert.deepEqual(topic.planned, []);
  assert.deepEqual(topic.fulfilled, ["PostgreSQL"]);
  assert.equal(result.past.filter((e) => e.value === "MySQL").length, 2);
  assert.doesNotMatch(buildContextPack(vault, { task: "Orders database", mode: "full" }).content, /MySQL/);
});

test("only the changed topic pauses and recalled lessons follow the full evidence revision", async (t) => {
  const { vault, compile, read } = setup(t);
  await compile("handbook", "Current Billing cache: Redis\nCurrent Billing region: West");
  const lesson = proposeLesson(vault, {
    topic: "Slow invoices",
    solution: "try another shard",
    verification: "replayed 8 checks",
    evidence: ["handbook"],
  });
  vault.acceptProposal(lesson.id);
  const p = await compile("handbook", "Current Billing cache: Valkey\nCurrent Billing region: West");
  assert.equal(read("Billing cache").topics[0].status, "review");
  assert.equal(read("Billing region").topics[0].current, "West");
  assert.equal(read("Slow invoices").stale.length, 1);
  assert.deepEqual(read("Prebilling cachetest").topics, []);
  vault.rejectProposal(p.proposals[0].id);
  assert.equal(read("Slow invoices").lessons.length, 1);
  const revision = await vault.compile([
    {
      kind: "text",
      title: "handbook",
      value:
        "Current Billing cache: Redis\nCurrent Billing region: West\nPlease consult the new invoice procedure.",
    },
  ]);
  assert.equal(read("Slow invoices").stale.length, 1);
  vault.rejectProposal(revision.proposals[0].id);
  assert.equal(read("Slow invoices").lessons.length, 1);
});

test("reviewed agent pages merge with imported sources and retirement works in either order", async (t) => {
  const { vault, compile, read } = setup(t);
  const note = vault.proposeFromAgent({
    slug: "kitchen",
    title: "Routine",
    body: "当前 早餐：燕麦",
    reason: "personal",
  });
  vault.acceptProposal(note.id);
  const removal = vault.proposeFromAgent({
    slug: "kitchen",
    title: "Routine",
    body: "请重新核实",
    reason: "updated",
  });
  assert.equal(read("早餐").topics[0].status, "review");
  vault.rejectProposal(removal.id);
  await compile("journal", "已停用 午餐：沙拉");
  await compile("ideas", "计划 午餐：沙拉");
  assert.equal(read("午餐").topics[0].status, "retired");
  const p = await compile("diary", "当前 午餐：沙拉");
  assert.equal(p.heldForReview.length, 1);
  vault.acceptProposal(p.proposals[0].id);
  assert.equal(read("午餐").topics[0].status, "conflict");
});

test("local watch recompile supersedes an older compiler proposal and leaves agent proposals alone", async (t) => {
  const { vault, compile, read } = setup(t);
  await compile("traffic", "当前 流量阈值：10");
  const a = await compile("traffic", "当前 流量阈值：20");
  const sibling = vault.proposeFromAgent({
    slug: "traffic",
    title: "draft",
    body: "agent note",
    reason: "extra",
  });
  const b = await compile("traffic", "当前 流量阈值：30");
  assert.throws(() => vault.acceptProposal(a.proposals[0].id, undefined, { force: true }), /Stale/);
  assert.deepEqual(
    new Set(vault.listProposals("pending").map((p) => p.id)),
    new Set([sibling.id, b.proposals[0].id]),
  );
  vault.rejectProposal(b.proposals[0].id);
  // The separate agent edit still proposes removing the current threshold.
  assert.equal(read("流量阈值").topics[0].status, "review");
  vault.rejectProposal(sibling.id);
  assert.equal(read("流量阈值").topics[0].current, "10");
  const retirement = await compile("traffic", "已停用 流量阈值：10");
  vault.acceptProposal(retirement.heldForReview[0].id);
  assert.equal(read("流量阈值").topics[0].status, "retired");
  assert.equal(read("流量阈值").topics[0].current, undefined);
});

test("a reviewed lesson survives restart, goes stale on evidence edits and requires a new approval", async (t) => {
  const { vault, read, compile } = setup(t);
  await compile("guide", "The cache must be cleared after a checksum mismatch.");
  const lesson = {
    topic: "Invalid checksum",
    solution: "reset_local_cache",
    verification: "retry passed",
    agentName: "A",
    evidence: ["guide"],
  };
  const first = proposeLesson(vault, lesson);
  assert.equal(read(lesson.topic).lessons.length, 0);
  assert.throws(() => proposeLesson(vault, { ...lesson, evidence: ["not-approved"] }));
  const reader = new KolvVault(vault.rootDir);
  reader.init();
  t.after(() => reader.close());
  vault.acceptProposal(first.id);
  assert.equal(recallKnowledge(reader, lesson.topic).lessons[0].agent, "A");
  for (const mode of ["brief", "full"] as const)
    assert.match(buildContextPack(reader, { task: lesson.topic, mode }).content, /reset_local_cache/);
  const second = proposeLesson(vault, lesson);
  vault.savePage("guide", "# New guide\n\nCache clearing is no longer supported.");
  assert.throws(() => vault.acceptProposal(second.id, undefined, { force: true }), /Stale/);
  const stale = recallKnowledge(reader, lesson.topic);
  assert.equal(stale.lessons.length, 0);
  assert.equal(stale.stale.length, 1);
  assert.ok(!reader.search("reset_local_cache").some((h) => h.slug === first.targetSlug));
  for (const mode of ["brief", "full"] as const) {
    const p = buildContextPack(reader, { task: lesson.topic, mode });
    assert.match(p.content, /Evidence changed/);
    assert.doesNotMatch(p.content, /reset_local_cache/);
  }
  assert.doesNotMatch((await reader.ask(lesson.topic)).answer, /reset_local_cache/);
  const replacement = proposeLesson(vault, { ...lesson, solution: "refresh checksum" });
  vault.acceptProposal(replacement.id);
  assert.equal(read(lesson.topic).lessons[0].solution, "refresh checksum");
  fs.unlinkSync(vault.getPage("guide")!.path);
  assert.equal(read(lesson.topic).stale.length, 1);
});

test("deleted local sources, fenced examples, secrets and inactive topics are withheld", async (t) => {
  const { dir, vault, read } = setup(t);
  const source = path.join(dir, "policy.md");
  fs.writeFileSync(source, "# Policy\n\n计划 数据库：PostgreSQL\n当前 数据库：MySQL");
  await vault.compile([{ kind: "path", value: source }], { autoMergeClean: true });
  const answer = read("数据库");
  assert.equal(answer.topics[0].current, "MySQL");
  assert.equal(answer.topics[0].evidence.find((e) => e.phase === "current")?.line, 4);
  assert.equal(read("无关主题").topics.length, 0);
  fs.unlinkSync(source);
  assert.deepEqual(read("数据库").topics, []);
  assert.deepEqual(
    extractStatements(
      "~~~\nCurrent db: test\n~~~\n> Current db: quote\nCurrent token: abc\nCurrent db: unsure?\n    Current db: example",
    ),
    [],
  );
});

test("a plan never retires the live setting and a proposal cannot poison packs or cues", async (t) => {
  const { vault, compile, read } = setup(t);
  await compile("baseline", "支付网关当前使用稳定通道。");
  await compile("change", "支付网关计划迁移至新通道。");
  const proposal = await compile("other", "当前 支付网关：未确认通道");
  assert.equal(proposal.heldForReview.length, 1);
  assert.doesNotMatch(JSON.stringify(read("支付网关")), /未确认通道/);
  vault.rejectProposal(proposal.heldForReview[0].id);
  const topic = read("支付网关").topics[0];
  assert.equal(topic.current, "稳定通道");
  assert.deepEqual(topic.planned, ["新通道"]);
  assert.equal(topic.status, "current");
  assert.match((await vault.ask("支付网关")).answer, /计划中，未确认生效/);
});

test("batch review rechecks other sources approved after staging", async (t) => {
  const { vault, read } = setup(t);
  const {
    proposals: [a, b],
  } = await vault.compile([
    { kind: "text", title: "ops", value: "Current ingress: Alpha" },
    { kind: "text", title: "lab", value: "Current ingress: Beta" },
  ]);
  assert.deepEqual(b.contradictions, []);
  vault.acceptProposal(a.id);
  assert.throws(() => vault.acceptProposal(b.id, undefined, { onlySafe: true }), /disagrees/);
  assert.equal(read("ingress").topics[0].status, "review");
  assert.equal(vault.listProposals("pending")[0].contradictions[0].sourceRef, "ops");
  vault.rejectProposal(b.id);
  assert.equal(read("ingress").topics[0].current, "Alpha");
});

test("source revisions invalidate a lesson even if the short page body did not change", async (t) => {
  const { vault, compile, read } = setup(t);
  const preamble = Array.from({ length: 7 }, (_, i) => "Background paragraph for checksum retries " + i).join(
    "\n",
  );
  await compile("guide", preamble + "\nRetry twice");
  const before = vault.getPage("guide")!;
  const p = proposeLesson(vault, {
    topic: "Retry count",
    solution: "retry twice",
    verification: "checked",
    evidence: ["guide"],
  });
  vault.acceptProposal(p.id);
  await compile("guide", preamble + "\nRetry once");
  assert.equal(vault.getPage("guide")!.body, before.body);
  assert.notEqual(vault.getPage("guide")!.sourceRevision, before.sourceRevision);
  assert.equal(read("Retry count").stale.length, 1);
  await compile("examples", "    Current replica location: anywhere\nCurrent storage: A, but B next week");
  assert.deepEqual(read("replica location").topics, []);
  assert.deepEqual(read("storage").topics, []);
});

test("completed migrations keep scope and do not infer retirement from a previous value", () => {
  const rows = extractStatements(
    [
      "预发消息队列已经从 RabbitMQ 切换到了 Kafka。",
      "We migrated the image store from disk to S3 yesterday.",
      "The new meeting place is Hall B.",
      "如果预发消息队列已经从 RabbitMQ 切换到了 Kafka。",
      "The new meeting place is not Hall A.",
      "The new meeting place is Hall A next week.",
      "We moved the image store to S3 but rolled back.",
    ].join("\n"),
  );
  assert.deepEqual(
    rows.map((r) => [r.topic, r.value, r.phase]),
    [
      ["预发消息队列", "Kafka", "current"],
      ["image store", "S3", "current"],
      ["meeting place", "Hall B", "current"],
    ],
  );
});
