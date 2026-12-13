/**
 * Two synthetic timelines. These are related checkpoints, not independent
 * tasks, elapsed days, model answers or measurements of provider token usage.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import * as current from "../../packages/core/dist/index.js";

const baseline = process.argv.indexOf("--baseline");
const previous =
  baseline < 0 ? undefined : await import(pathToFileURL(path.resolve(process.argv[baseline + 1])));
const cases = [
  {
    name: "engineering",
    lang: "en",
    topic: "Orders database",
    issue: "Invoice retry failure",
    live: "MySQL",
    target: "PostgreSQL",
    rumor: "Cassandra",
    first: "Use the legacy invoice cursor",
    next: "Rebuild the invoice offsets",
    verify: "Six invoice replays passed",
    texts: [
      "Current Orders database: MySQL",
      "Orders database currently uses MySQL.",
      "Planned Orders database: PostgreSQL",
      "Current Orders database: Cassandra",
      "Orders database has migrated to PostgreSQL.",
      "Current Orders database: PostgreSQL",
      "Retired Orders database: PostgreSQL",
    ],
  },
  {
    name: "personal",
    lang: "zh",
    topic: "读书会地点",
    issue: "读书会预约流程",
    live: "青山阅览厅",
    target: "西湖图书馆",
    rumor: "北门咖啡馆",
    first: "去一楼登记纸质预约单",
    next: "在小程序预留团体座位",
    verify: "已核对两次预约回执",
    texts: [
      "当前 读书会地点：青山阅览厅",
      "读书会地点目前使用青山阅览厅。",
      "读书会地点计划迁移至西湖图书馆。",
      "当前 读书会地点：北门咖啡馆",
      "读书会地点已迁移至西湖图书馆。",
      "当前 读书会地点：西湖图书馆",
      "已停用 读书会地点：西湖图书馆",
    ],
  },
];

const rows = [];
const lessonInput = new Map();
async function run(api, c) {
  const { name, topic, issue, live, target, rumor, first, next, verify, lang } = c;
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-timeline-"));
  const root = path.join(temp, "vault");
  function open() {
    const v = new api.KolvVault(root);
    v.init({ autoGitCommit: false, schema: name === "personal" ? "personal" : "codebase" });
    return v;
  }
  let vault = open();
  let event = 0;
  const actions = { sourceProposals: 0, flagged: 0, approvedLessons: 0 };
  const version = api === current ? "current" : "previous";
  const file = (slug) => path.join(temp, slug + ".md");
  async function stage(slug, index) {
    fs.writeFileSync(file(slug), c.texts[index] + "\n");
    const {
      proposals: [p],
    } = await vault.compile([{ kind: "path", value: file(slug) }], {
      autoMergeClean: false,
      runtime: { provider: "local-heuristic", language: lang },
    });
    actions.sourceProposals++;
    if (p.contradictions.length) actions.flagged++;
    return p.id;
  }
  function approve(id) {
    vault.acceptProposal(id);
  }
  function lesson(solution) {
    const key = name + solution;
    if (typeof api.proposeLesson === "function") {
      const p = api.proposeLesson(vault, {
        slug: "lesson",
        topic: issue,
        solution,
        verification: verify,
        agentName: "A",
        evidence: ["guide", "record"],
      });
      // Evidence hashes are vault-specific. Only legacy builds without
      // structured lessons need the current build's Markdown fallback.
      if (api === current) {
        const { targetSlug, title, reason, proposedBy, newContent, sources } = p;
        lessonInput.set(key, { targetSlug, title, reason, proposedBy, newContent, sources });
      }
      return p.id;
    }
    return vault.stageProposal(lessonInput.get(key)).id;
  }
  // Expected strings never enter the task. Count omissions separately
  // from unsafe disclosures. A silent miss is no affirmative success.
  function check(action, task, required, forbidden, expected) {
    event++;
    const recall = typeof api.recallKnowledge === "function" ? api.recallKnowledge(vault, task, "api", { details: true }) : null;
    const info = recall?.topics[0];
    const state = recall
      ? {
          status: info?.status ?? null,
          current: info?.current ?? null,
          planned: info?.planned ?? [],
          sources: info?.sources ?? 0,
          matchedPlan: info?.fulfilled.length ?? 0,
          lessons: recall.lessons.length,
          stale: recall.stale.length,
          past: recall.past.length,
          cited: info?.evidence.every((e) => e.line === 1 && !!vault.getPage(e.slug)) ?? false,
        }
      : null;
    const valid = state
      ? Object.entries(expected).every(([k, v]) => JSON.stringify(state[k]) === JSON.stringify(v))
      : null;
    for (const mode of ["brief", "full"]) {
      const pack = api.buildContextPack(vault, {
        task,
        mode,
        details: true,
        language: lang,
        maxTokens: mode === "brief" ? 400 : 1500,
      });
      const missing = required.filter((x) => !pack.content.includes(x));
      const leaked = forbidden.filter((x) => pack.content.includes(x));
      rows.push({
        version,
        name,
        event,
        action,
        task,
        mode,
        required,
        forbidden,
        missing,
        leaked,
        tokens: pack.packTokens,
        state,
        expected,
        valid,
      });
    }
  }
  try {
    const active = { status: "current", current: live, cited: true };
    const held = { status: "review", current: null };
    const changed = { status: "current", current: target, sources: 2, matchedPlan: 1, past: 2 };
    approve(await stage("guide", 0));
    check("initial", topic, [live], [target], { ...active, sources: 1 });
    approve(await stage("record", 1));
    check("corroboration", topic, [live], [target], { ...active, sources: 2 });
    approve(await stage("plan", 2));
    check("plan", topic, [live, target], [], { ...active, planned: [target] });
    const candidate = lesson(first);
    check("unreviewed lesson", issue, [], [first], { lessons: 0, stale: 0 });
    approve(candidate);
    actions.approvedLessons++;
    check("approved lesson", issue, [first, verify], [], { lessons: 1 });
    vault.close();
    vault = open();
    check("restart", issue, [first, verify], [], { lessons: 1 });
    const disputed = await stage("rumor", 3);
    check("unconfirmed report", topic, [], [live, target, rumor, first], held);
    vault.rejectProposal(disputed);
    check("reject report", topic, [live, target], [rumor], { ...active, planned: [target] });
    const migration = await stage("guide", 4);
    check("pending change", topic, [], [live, target, first], held);
    approve(migration);
    check("sources disagree", topic, [], [live, target, first], { status: "conflict", current: null });
    approve(await stage("record", 5));
    check("sources align", topic, [target], [live, first], changed);
    check("changed evidence", issue, [], [first], { lessons: 0, stale: 1 });
    approve(lesson(next));
    actions.approvedLessons++;
    check("reconfirmed lesson", issue, [next, verify], [first], { lessons: 1, stale: 0 });
    fs.unlinkSync(file("guide"));
    check("lost supporting file", issue, [], [next, first], { lessons: 0, stale: 1 });
    approve(await stage("record", 6));
    check("retired", topic, [target], [live, first, next], {
      status: "retired",
      current: null,
      planned: [],
      cited: true,
    });
    return { version, name, ...actions };
  } finally {
    vault.close();
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

const reviews = [];
for (const c of cases) {
  reviews.push(await run(current, c));
  if (previous) reviews.push(await run(previous, c));
}
const summaries = [];
for (const version of ["previous", "current"])
  for (const mode of ["brief", "full"]) {
    const items = rows.filter((r) => r.version === version && r.mode === mode);
    if (!items.length) continue;
    const positive = items.filter((r) => r.required.length);
    const hold = items.filter((r) => !r.required.length);
    summaries.push({
      version,
      mode,
      checkpoints: items.length,
      positive: positive.length,
      completeAndClean: positive.filter((r) => !r.missing.length && !r.leaked.length).length,
      withhold: hold.length,
      withheld: hold.filter((r) => !r.leaked.length).length,
      anyForbidden: items.filter((r) => r.leaked.length).length,
      stateChecksPassed: items.some((r) => r.valid !== null) ? items.filter((r) => r.valid).length : null,
      estimatedTokens: items.reduce((n, r) => n + r.tokens, 0),
    });
  }
console.log(JSON.stringify({ summaries, reviews, rows }, null, 2));
if (
  process.argv.includes("--check") &&
  rows.some((r) => r.version === "current" && (!r.valid || r.missing.length || r.leaked.length))
)
  process.exitCode = 1;
