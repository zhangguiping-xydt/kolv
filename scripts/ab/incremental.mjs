// CPU-only benchmark. Inputs are the unmodified releases from semantic.py prepare.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import * as api from "../../packages/core/dist/index.js";
import { snapshot } from "../../packages/core/dist/semantic-source.js";

const prior = process.argv[2] ? await import(pathToFileURL(path.resolve(process.argv[2]))) : null;
const lab = path.resolve(process.env.KOLV_BENCH);
const read = (name) => JSON.parse(fs.readFileSync(path.join(lab, name), "utf8"));
const questions = Object.values(read("evidence/controls.json"));
const cli = fileURLToPath(new URL("../../packages/cli/dist/index.js", import.meta.url));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-time-"));
const now = () => performance.now();
const elapsed = (start) => +(now() - start).toFixed(2);
const records = [];
const indexFiles = [];
const home = process.env.KOLV_MODEL_HOME || path.join(os.homedir(), ".kolv/minilm");
function lookup(vault, task) {
  return api.buildContextPackAsync(vault, { task, retrieval: "semantic", mode: "brief" });
}

async function run(repo, variant, lib) {
  const src = path.join(temp, variant, "src", repo);
  fs.cpSync(path.join(lab, "releases", repo), src, { recursive: true });
  const dir = path.join(temp, variant, "vault", repo);
  indexFiles.push(path.join(home, "indexes", createHash("sha256").update(dir).digest("hex") + ".bin"));
  const vault = new lib.KolvVault(dir);
  const record = { repo, variant };
  try {
    vault.init({ schema: "codebase", autoGitCommit: false });
    const compile = async (key) => {
      const start = now();
      await vault.compile([{ kind: "codebase", value: src, title: repo }], {
        autoMergeClean: true,
        runtime: { provider: "local-heuristic" },
      });
      const compileMs = elapsed(start);
      const indexStart = now();
      const stats = await lib.indexSourceSemantics(vault);
      record[key] = { compileMs, indexMs: elapsed(indexStart), ...stats };
      const page = vault.listPages().find((p) => p.tags.includes("kolv-source-locations"));
      assert(page);
      return page;
    };
    const page = await compile("initial");
    const before = snapshot([page]);
    record.calls = page.body.split("\n").filter((line) => line.trimStart().startsWith("call ")).length;
    await compile("unchanged");
    const entry = before.rows.find((e) => e.file.endsWith(".py") || e.file.endsWith(".js"));
    const file = path.join(src, entry.file);
    assert(fs.lstatSync(file).isFile() && fs.realpathSync(file) === file);
    const original = fs.readFileSync(file, "utf8");
    const add = entry.file.endsWith(".py")
      ? "def check_sentinel(): return True\n"
      : "function checkSentinel() { return true; }\n";
    fs.writeFileSync(file, add + original);
    const edited = await compile("insert");
    assert.match(edited.body, /check_sentinel|checkSentinel/);
    if (lib === api) {
      const fresh = lib.analyzeCodebaseDeep(src, repo);
      const facts = edited.body.split("\n").filter((s) => s.startsWith("- \x60") || s.startsWith("  call "));
      assert.deepEqual(facts, [...fresh.sourceLocations, ...fresh.sourceCalls]);
      record.staticMatchesClean = true;
    }
    fs.writeFileSync(file, original);
    const restored = await compile("remove");
    assert.equal(restored.body, page.body);
    if (lib === api) {
      const tasks = questions.filter((q) => q.repo === repo).map((q) => q.task);
      const start = now();
      const cold = spawnSync(
        process.execPath,
        [cli, "pack", tasks[0], "--vault", dir, "--retrieval", "semantic"],
        { encoding: "utf8", timeout: 30000 },
      );
      record.oneShotMs = elapsed(start);
      assert.equal(cold.status, 0);
      assert.match(cold.stderr, /retrieval=semantic/);
      record.residentMs = [];
      for (const task of tasks) {
        const t = now();
        const result = await lookup(vault, task);
        record.residentMs.push(elapsed(t));
        assert.equal(result.retrieval, "semantic");
        if (task === tasks[0]) assert.equal(result.content, cold.stdout);
      }
    }
    records.push(record);
  } finally {
    vault.close();
  }
}
const t = now();
const release = await api.warmSourceEncoder();
const warmUpMs = elapsed(t);
const priorEncoder = prior
  ? await import(new URL("./semantic-source.js", pathToFileURL(path.resolve(process.argv[2]))))
  : null;
const first = now();
if (priorEncoder) await priorEncoder.encodeLocal(["warm up"]);
const priorWarmUpMs = priorEncoder ? elapsed(first) : undefined;
try {
  for (const [i, repo] of Object.keys(read("projects.json")).entries()) {
    const variants = [
      ["incremental", api],
      ["previous", prior],
    ];
    for (const [variant, lib] of i % 2 ? variants.reverse() : variants)
      if (lib) await run(repo, variant, lib);
    console.error("completed", repo);
  }
  console.log(JSON.stringify({ node: process.version, warmUpMs, priorWarmUpMs, records }, null, 2));
} finally {
  release();
  for (const file of indexFiles) fs.rmSync(file, { force: true });
  fs.rmSync(temp, { recursive: true, force: true });
}
