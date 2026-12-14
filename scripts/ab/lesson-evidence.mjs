// Offline evidence for the lesson check and the local contradiction detector.
// It runs the real CLI (learn, recall) on a synthetic project, applies one
// edit at a time and records whether the lesson is still offered.
//
// Usage: pnpm build && node scripts/ab/lesson-evidence.mjs [--json]
// No model, network or API key is involved. Nothing is written outside a
// temporary directory that is removed at the end.
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as api from "../../packages/core/dist/index.js";

const cli = fileURLToPath(new URL("../../packages/cli/dist/index.js", import.meta.url));
const json = process.argv.includes("--json");
const topic = "Standard order points";
const solution = "Award ten loyalty points";

// A call chain three files deep, plus one dependency reached through a runtime
// lookup and one through an imported constant.
const baseline = {
  "points.test.cjs": `require("node:test")("ordinary order", () => {
  require("node:assert/strict").equal(require("./credits")(), 10);
});
`,
  "credits.js": `const rule = require("./rules");
const bonus = require("./bonus");
function awardPoints() { return rule() - bonus.current(); }
module.exports = awardPoints;
`,
  "rules.js": `const base = require("./base");
function standardPoints() { return base(); }
function rounding() { return 0; }
module.exports = standardPoints;
`,
  "base.js": `const config = require("./config");
function basePoints() { return config.BASE; }
module.exports = basePoints;
`,
  "config.js": "module.exports = { BASE: 10 };\n",
  "bonus.js": `const registry = require("./registry");
function current() { return registry.lookup("bonus")(); }
module.exports = { current };
`,
  "registry.js": `const bonuses = { bonus: () => 0 };
function lookup(name) { return bonuses[name]; }
module.exports = { lookup };
`,
  "notes.md": "# Notes\n\nOrders are shipped on weekdays.\n",
};
const change = (name, from, to) => (dir) =>
  fs.writeFileSync(path.join(dir, name), baseline[name].replace(from, to));
const edits = [
  { id: "E1", what: "Callee changes behaviour", detail: "rules.js returns base() + 1", where: "1 call away", edit: change("rules.js", "return base();", "return base() + 1;") },
  { id: "E2", what: "Equivalent rewrite of a transitive callee", detail: "base.js returns BASE + 0", where: "2 calls away", edit: change("base.js", "return config.BASE;", "return config.BASE + 0;") },
  { id: "E3", what: "Comment added inside the transitive callee", detail: "one comment line in base.js", where: "2 calls away", edit: change("base.js", "function basePoints() {", "// Rounded down on purpose.\nfunction basePoints() {") },
  { id: "E4", what: "Whitespace-only reformat of the transitive callee", detail: "function body split over three lines", where: "2 calls away", edit: change("base.js", "function basePoints() { return config.BASE; }", "function basePoints() {\n  return config.BASE;\n}") },
  { id: "E5", what: "Unrelated document changes", detail: "notes.md", where: "not bound", edit: change("notes.md", "weekdays", "weekdays and Saturdays") },
  { id: "E6", what: "A second test is added to the test file", detail: "points.test.cjs", where: "test file", edit: (dir) => fs.appendFileSync(path.join(dir, "points.test.cjs"), 'require("node:test")("shipping", () => {});\n') },
  { id: "E7", what: "Imported constant changes behaviour", detail: "config.js BASE 10 to 20", where: "3 files away, not a call", edit: change("config.js", "BASE: 10", "BASE: 20") },
  { id: "E8", what: "Member call changes behaviour", detail: "bonus.js adds 1", where: "1 call away", edit: change("bonus.js", 'registry.lookup("bonus")();', 'registry.lookup("bonus")() + 1;') },
  { id: "E9", what: "Function behind a runtime lookup changes behaviour", detail: "registry.js bonus 0 to 1", where: "behind a registry lookup", edit: change("registry.js", "bonus: () => 0", "bonus: () => 1") },
  {
    id: "E10",
    what: "Callee file is renamed and its import updated",
    detail: "base.js becomes basepoints.js",
    where: "file binding",
    edit: (dir) => {
      fs.renameSync(path.join(dir, "base.js"), path.join(dir, "basepoints.js"));
      fs.writeFileSync(path.join(dir, "rules.js"), baseline["rules.js"].replace('require("./base")', 'require("./basepoints")'));
    },
  },
  {
    id: "E11",
    what: "Callee moves into the entry file",
    detail: "standardPoints leaves rules.js",
    where: "file binding",
    edit: (dir) => {
      fs.writeFileSync(path.join(dir, "rules.js"), "function rounding() { return 0; }\nmodule.exports = { rounding };\n");
      fs.writeFileSync(
        path.join(dir, "credits.js"),
        `const base = require("./base");
const bonus = require("./bonus");
function standardPoints() { return base(); }
function awardPoints() { return standardPoints() - bonus.current(); }
module.exports = awardPoints;
`
      );
    },
  },
  { id: "E12", what: "Callee is renamed", detail: "standardPoints becomes standardReward", where: "symbol binding", edit: change("rules.js", /standardPoints/g, "standardReward") },
  { id: "E13", what: "A sibling function is added next to the callee", detail: "rules.js gains loyalty()", where: "not bound", edit: change("rules.js", "function rounding() { return 0; }", "function rounding() { return 0; }\nfunction loyalty() { return 1; }") },
];

async function lessonEvidence() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-lesson-evidence-"));
  const project = path.join(home, "shop");
  const vaultDir = path.join(home, "vault");
  fs.mkdirSync(project);
  const reset = () => {
    for (const name of fs.readdirSync(project)) fs.rmSync(path.join(project, name), { force: true });
    for (const [name, body] of Object.entries(baseline)) fs.writeFileSync(path.join(project, name), body);
  };
  const cliJson = (...args) =>
    JSON.parse(
      execFileSync(process.execPath, [cli, ...args, "--vault", vaultDir], {
        cwd: project,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      })
    );
  const testPasses = () =>
    spawnSync(process.execPath, ["--test", "points.test.cjs"], { cwd: project, encoding: "utf8" }).status === 0;

  const vault = new api.KolvVault(vaultDir);
  const rows = [];
  let slug;
  let calls;
  try {
    reset();
    vault.init({ autoGitCommit: false, schema: "codebase" });
    await vault.compile([{ kind: "codebase", value: project }], {
      autoMergeClean: true,
      runtime: { provider: "local-heuristic" },
    });
    const learned = cliJson("learn", "points.test.cjs", "--code", "credits.js#awardPoints", "--topic", topic, "--solution", solution);
    vault.acceptProposal(learned.id);
    slug = learned.targetSlug;
    calls = cliJson("recall", topic, "--details").lessons[0].calls;
    rows.push({ id: "E0", what: "No edit", detail: "", where: "", testPasses: testPasses(), reused: cliJson("recall", topic).lessons.length > 0, stale: false });

    for (const { id, what, detail, where, edit } of edits) {
      reset();
      edit(project);
      const recall = cliJson("recall", topic);
      rows.push({
        id,
        what,
        detail,
        where,
        testPasses: testPasses(),
        reused: recall.lessons.some((lesson) => lesson.solution === solution),
        stale: recall.stale.some((entry) => entry.slug === slug),
      });
    }
  } finally {
    vault.close();
    fs.rmSync(home, { recursive: true, force: true });
  }

  for (const row of rows) {
    const behaviourChanged = !row.testPasses;
    if (row.id === "E0") row.verdict = row.reused ? "offered" : "not offered";
    else if (row.id === "E6") row.verdict = row.stale ? "withheld by design" : "offered";
    else if (behaviourChanged && row.reused) row.verdict = "erroneous reuse";
    else if (!behaviourChanged && row.stale) row.verdict = "unnecessary suspension";
    else row.verdict = row.reused ? "offered" : "withheld";
  }
  return { slug, calls, rows };
}

// The local detector compares the first 16 source lines with the first 12
// sentences of a page. Place one contradicting statement on different lines.
function contradictionEvidence() {
  const filler = (count) =>
    Array.from({ length: count }, (_, i) => `Deployment note ${i + 1} covers regional rollout timing.`).join("\n");
  const page = {
    slug: "scheduler",
    title: "Scheduler",
    summary: "",
    sources: [],
    tags: [],
    category: "Concepts",
    body: "## Behaviour\n\nThe scheduler retries failed tasks three times before alerting.\n",
  };
  const flagged = (text) =>
    api.detectLocalContradictions({ id: "s", kind: "note", name: "Change note", origin: "note://change", contentHash: "h", text }, [page]).length > 0;
  const contradiction = "The scheduler no longer retries failed tasks; it alerts at once.";
  const byLine = [1, 5, 10, 15, 16, 17, 20, 30, 60].map((line) => ({
    line,
    flagged: flagged(line === 1 ? contradiction : `${filler(line - 1)}\n${contradiction}`),
  }));
  const probes = [
    { text: "The scheduler retries failed tasks five times before alerting.", contradiction: true, note: "Number changed, no negation word" },
    { text: "The scheduler does not retry completed tasks, only failed ones.", contradiction: false, note: "Consistent, contains a negation word" },
    { text: "The scheduler never drops failed tasks while it retries them.", contradiction: false, note: "Consistent, contains a negation word" },
    { text: "Avoid restarting the scheduler; it retries failed tasks as described.", contradiction: false, note: "Consistent, contains a negation word" },
  ].map((probe) => ({ ...probe, flagged: flagged(probe.text) }));
  return { byLine, probes };
}

const lessons = await lessonEvidence();
const contradictions = contradictionEvidence();
if (json) {
  console.log(JSON.stringify({ lessons, contradictions }, null, 2));
} else {
  console.log(`Lesson "${lessons.slug}" is bound to credits.js#awardPoints.`);
  console.log(`Recorded calls: ${lessons.calls.map((call) => call.to).join(", ") || "none"}\n`);
  console.log("| Edit | Change | Detail | Where | Test | Lesson | Verdict |");
  console.log("|---|---|---|---|---|---|---|");
  for (const row of lessons.rows) {
    console.log(`| ${row.id} | ${row.what} | ${row.detail} | ${row.where} | ${row.testPasses ? "passes" : "FAILS"} | ${row.stale ? "withheld" : row.reused ? "offered" : "absent"} | ${row.verdict} |`);
  }
  const count = (verdict) => lessons.rows.slice(1).filter((row) => row.verdict === verdict).length;
  const agreed = lessons.rows.slice(1).filter((row) => row.verdict === "offered" || row.verdict === "withheld").length;
  console.log(
    `\nEdits: ${lessons.rows.length - 1} · agreed with the test: ${agreed} · erroneous reuse: ${count("erroneous reuse")} · unnecessary suspension: ${count("unnecessary suspension")} · withheld by design: ${count("withheld by design")}`
  );
  console.log("\n| Contradicting statement on line | Flagged |\n|---|---|");
  for (const row of contradictions.byLine) console.log(`| ${row.line} | ${row.flagged ? "yes" : "no"} |`);
  console.log("\n| Probe | Really a contradiction | Flagged |\n|---|---|---|");
  for (const probe of contradictions.probes) console.log(`| ${probe.note} | ${probe.contradiction ? "yes" : "no"} | ${probe.flagged ? "yes" : "no"} |`);
}
