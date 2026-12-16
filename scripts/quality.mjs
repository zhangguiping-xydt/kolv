// Only the task text and the mutated source tree are available to retrieval.
import fs from "node:fs";
import path from "node:path";
import { KolvVault, buildContextPack } from "../packages/core/dist/index.js";

const root = process.argv[2];
const cases = JSON.parse(fs.readFileSync(path.join(root, "controls.json"), "utf8"));
const results = [];
for (const [id, { repo, task, source, line, symbol }] of Object.entries(cases)) {
  const input = [{ kind: "codebase", value: path.join(root, "tasks", id, repo), title: repo }];
  const options = { autoMergeClean: true, runtime: { provider: "local-heuristic" } };
  const vault = new KolvVault(path.join(root, "vaults", id));
  try {
    const start = performance.now();
    vault.init({ schema: "codebase", autoGitCommit: false });
    const compiled = await vault.compile(input, options);
    if (!compiled.autoMerged.length || compiled.failedSources.length) throw Error(id + " failed to compile");
    const ready = performance.now();
    const pack = buildContextPack(vault, { task, mode: "brief", language: "zh" });
    const done = performance.now();
    const repeated = await vault.compile(input, options);
    const end = performance.now();
    if (!repeated.skippedSources || repeated.proposals.length) throw Error(id + " regenerated unchanged pages");
    const rows = [...pack.content.matchAll(/^- `([^`\n]+):(\d+)` · `([^`\n]+)`/gm)];
    const rank = 1 + rows.findIndex(([, f, n, s]) => f === source && +n === line && s === symbol);
    results.push({ id, rank, estimated: pack.packTokens, build: ready-start, lookup: done-ready, repeat: end-done });
  } finally {
    vault.close();
  }
}
const median = key => {
  const sorted = results.map(r => r[key]).sort((a, b) => a - b);
  return Math.round((sorted[49] + sorted[50]) * 50) / 100;
};
const summary = {
  top1: results.filter(r => r.rank === 1).length,
  top3: results.filter(r => r.rank && r.rank <= 3).length,
  misses: results.filter(r => !r.rank).map(r => r.id),
  meanEstimatedHintTokens: results.reduce((sum, r) => sum + r.estimated, 0) / results.length,
  medianMs: { build: median("build"), lookup: median("lookup"), repeat: median("repeat") },
};
console.log(JSON.stringify(summary));
if (process.env.GITHUB_STEP_SUMMARY)
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, "### Localization regression (100 cases)\n\n    " + JSON.stringify(summary) + "\n");
if (results.length !== 100 || summary.top1 < 85 || summary.top3 < 99 || summary.meanEstimatedHintTokens > 55)
  throw Error("Localization accuracy or hint budget regressed");
