// Measure abstentions on the same ten unrelated requests across all packages.
import fs from "node:fs";
import path from "node:path";
import { KolvVault, buildContextPackAsync } from "../../packages/core/dist/index.js";
const lab = path.resolve(process.env.KOLV_BENCH);
const projects = JSON.parse(fs.readFileSync(path.join(lab, "projects.json")));
const questions = fs.readFileSync(new URL("./semantic/negative.txt", import.meta.url), "utf8").trim().split("\n");
const records = [];
const policies = ["lexical", "auto", "semantic"];
if (process.env.KOLV_BENCH_RERANK === "1") policies.push("rerank");
for (const repo of Object.keys(projects)) {
  const vault = new KolvVault(path.join(lab, "vaults", repo));
  try {
    vault.init();
    for (const task of questions) {
      for (const policy of policies) {
        const { content, retrieval } = await buildContextPackAsync(vault, {
          task, mode: "brief", language: "zh", retrieval: policy,
        });
        if (policy !== "auto" && policy !== retrieval) throw new Error("Unexpected fallback " + policy);
        records.push({ repo, task, policy, retrieval, content, answered: /^- `/m.test(content) });
      }
    }
  } finally { vault.close(); }
  console.log(repo);
}
const totals = Object.fromEntries(policies.map(p => [p, records.filter(r => r.policy === p && r.answered).length]));
fs.writeFileSync(path.join(lab, "evidence/negatives.json"), JSON.stringify({ totals, records }, null, 2) + "\n");
console.log(totals);
