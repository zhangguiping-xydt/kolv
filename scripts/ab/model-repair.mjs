// Optional ablation on the 100 compiled fault-injection snapshots.
import fs from "node:fs";
import path from "node:path";
import { KolvVault, buildContextPackAsync, indexSourceSemantics } from "../../packages/core/dist/index.js";
const lab = path.resolve(process.env.KOLV_BENCH);
const policy = process.argv.includes("--auto") ? "auto" : "semantic";
const out = path.join(lab, "evidence", policy);
fs.mkdirSync(out, { recursive: true });
const tasks = JSON.parse(fs.readFileSync(path.join(lab, "evidence/controls.json")));
for (const [key, { task }] of Object.entries(tasks)) {
  const vault = new KolvVault(path.join(lab, "vaults", key));
  const dest = path.join(out, key + ".json");
  try {
    vault.init();
    const setup = process.argv.includes("--reuse") ? {} : await indexSourceSemantics(vault);
    const { content, retrieval } = await buildContextPackAsync(vault, {
      task,
      language: "zh",
      mode: "brief",
      retrieval: policy,
    });
    fs.writeFileSync(dest, JSON.stringify({ content, retrieval, ...setup }, null, 2) + "\n");
    console.log(key, retrieval);
  } finally {
    vault.close();
  }
}
