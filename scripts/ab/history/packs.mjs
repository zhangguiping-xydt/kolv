import fs from "node:fs";
import path from "node:path";
import { KolvVault, buildContextPackAsync } from "../../../packages/core/dist/index.js";
const lab = path.resolve(process.env.KOLV_BENCH);
const issues = JSON.parse(fs.readFileSync(new URL("./issues.json", import.meta.url)));
const dest = path.join(lab, "evidence", "packs");
fs.mkdirSync(dest, { recursive: true });
for (const [key, { task }] of Object.entries(issues)) {
  const root = path.join(lab, "vaults", key);
  const vault = new KolvVault(root);
  try {
    vault.init();
    const t = performance.now();
    const { content, retrieval } = await buildContextPackAsync(vault, {
      task,
      language: "zh",
      mode: "brief",
      retrieval: "semantic",
    });
    const pack = {
      ...JSON.parse(fs.readFileSync(root + ".json")),
      content,
      retrieval,
      packMs: performance.now() - t,
    };
    fs.writeFileSync(path.join(dest, key + ".json"), JSON.stringify(pack, null, 2) + "\n");
    console.log(key, retrieval, content);
  } finally {
    vault.close();
  }
}
