// Compile unmodified project trees without access to evaluation labels.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
const lab = path.resolve(process.env.KOLV_BENCH);
const api = process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2]))
  : new URL("../../packages/core/dist/index.js", import.meta.url);
const { KolvVault, indexSourceSemantics } = await import(api);
const plan = JSON.parse(fs.readFileSync(path.join(lab, "projects.json")));
for (const [id, repo] of Object.entries(plan)) {
  const root = path.join(lab, process.argv[2] ? "prior-vaults" : "vaults", id);
  const receipt = root + ".json";
  if (fs.existsSync(receipt)) continue;
  const vault = new KolvVault(root);
  try {
    const start = performance.now();
    vault.init({ schema: "codebase", autoGitCommit: false });
    const result = await vault.compile(
      [{ kind: "codebase", value: path.join(lab, "releases", id), title: repo }],
      { autoMergeClean: true, runtime: { provider: "local-heuristic" } },
    );
    if (!result.autoMerged.length) throw new Error("No clean snapshot for " + id);
    const compiled = performance.now();
    const data = process.argv[2] ? {} : await indexSourceSemantics(vault);
    Object.assign(data, { compileMs: compiled - start, indexMs: performance.now() - compiled });
    fs.writeFileSync(receipt, JSON.stringify(data));
    console.log(id, data);
  } finally {
    vault.close();
  }
}
