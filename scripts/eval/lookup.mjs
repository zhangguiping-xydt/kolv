// Local source-only evaluation. Never install, import or run a benchmark target.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { KolvVault, buildContextPack } from "../../packages/core/dist/index.js";

const lines = file => fs.readFileSync(new URL(file + ".txt", import.meta.url), "utf8").trim().split(/\r?\n/);
const [root, suite] = process.argv.slice(2);
const single = ["stdlib", "d3", "transfer"].includes(suite);
assert(root && (!suite || single || suite === "archive"),
  "lookup.mjs <source directory> [stdlib|d3|transfer|archive]");
function archived() {
  const data = fs.readFileSync(path.join(root, "controls.json"));
  assert.equal(createHash("sha256").update(data).digest("hex"),
    "fb8dd2aff54db72bca38a2449d30be2f1c70081fb80e9cca3ecadb9512c8be01");
  return Object.values(JSON.parse(data)).map(c => ["archive", c.repo, c.source, c.line, c.symbol, c.task]);
}
const cases = suite === "archive" ? archived() : (suite ? [suite] : ["original", "review"])
  .flatMap(set => lines(set).map(row => [set, ...row.split("|")]));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-lookup-"));
const summary = {};
try {
  for (const project of new Set(cases.map(row => row[1]))) {
    const dir = path.resolve(root, single ? "." : project);
    const vault = new KolvVault(path.join(tmp, project));
    try {
      vault.init({ schema: "codebase", autoGitCommit: false });
      await vault.compile([{kind: "codebase", title: project, value: dir}],
        { autoMergeClean: true, runtime: { provider: "local-heuristic" } });
      const index = vault.listPages().find(p => p.tags.includes("kolv-source-locations"));
      const pack = task => buildContextPack(vault, {task, mode: "brief"});
      for (const [set, name, file, line, symbol, zh, en] of cases) {
        if (name !== project) continue;
        const source = fs.readFileSync(path.join(dir, file), "utf8").split("\n");
        assert(source[+line - 1]?.includes(symbol.split(".").at(-1)), "Check version of " + file);
        const expected = file + ":" + line;
        for (const [lang, task] of Object.entries(en ? {zh, en} : {zh})) {
          const hits = [...pack(task).content.matchAll(/^- `([^`]+)` · `([^`]+)`/gm)].slice(0, 3);
          const rank = hits.findIndex(m => m[1] === expected && m[2] === symbol) + 1;
          const s = summary[set + "-" + lang] ??= { total: 0, indexed: 0, first: 0, top3: 0, wrong: 0, empty: 0 };
          s.total++;
          if (index?.body.includes("`" + expected + "` · `" + symbol + "`")) s.indexed++;
          if (rank === 1) s.first++;
          if (rank) s.top3++;
          else if (hits.length) s.wrong++;
          else s.empty++;
          console.log(set, lang, symbol, rank, hits.map(x => x[2]).join(","));
        }
      }
      for (const task of lines("unrelated")) {
        const s = summary.unrelated ??= { total: 0, returned: 0 };
        s.total++;
        if (pack(task).includedPages.length) {
          s.returned++;
          console.log("unexpected", project, task);
        }
      }
    } finally {
      vault.close();
    }
  }
} finally {
  fs.rmSync(tmp, {recursive: true, force: true});
}
console.log(JSON.stringify(summary));
