// Run each profile on the same accepted pages. Labels are scored separately.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { KolvVault, buildContextPackAsync, buildContextPack } from "../../packages/core/dist/index.js";

const lab = path.resolve(process.env.KOLV_BENCH);
const prior = process.argv[2] ? await import(pathToFileURL(path.resolve(process.argv[2]))) : undefined;
const read = (file) => JSON.parse(fs.readFileSync(path.join(lab, file), "utf8"));
const cases = read("evidence/controls.json");
const dest = path.join(lab, "evidence", "results");
fs.mkdirSync(dest, { recursive: true });
const intents = {};
const qwen = {};
if (fs.existsSync(path.join(lab, "evidence/local-rewrites.jsonl"))) {
  for (const line of fs
    .readFileSync(path.join(lab, "evidence/local-rewrites.jsonl"), "utf8")
    .trim()
    .split("\n")) {
    const rewrite = JSON.parse(line);
    qwen[rewrite.id] = rewrite.response.split("|").at(-1).trim();
  }
}
const folder = path.join(lab, "evidence/intents");
if (fs.existsSync(folder))
  for (const f of fs.readdirSync(folder)) {
    for (const h of read("evidence/intents/" + f).hints) intents[h.id] = h;
  }
const unrelated = fs
  .readFileSync(new URL("./semantic/negative.txt", import.meta.url), "utf8")
  .trim()
  .split("\n");
const model = process.env.KOLV_MODEL_HOME;
if (!model) throw new Error("Set KOLV_MODEL_HOME to the trusted local installation");
async function pack(vault, opts, profile, fn = buildContextPackAsync) {
  const start = performance.now();
  const out = await fn(vault, opts);
  const result = {
    content: out.content,
    ms: performance.now() - start,
    retrieval: out.retrieval ?? "lexical",
  };
  if (["local", "description", "assisted"].includes(profile) && out.retrieval !== "semantic")
    throw new Error(profile + " unexpectedly used " + out.retrieval);
  if (opts.retrieval === "rerank" && out.retrieval !== "rerank") throw new Error("Missing local reranker");
  return result;
}

for (const repo of Object.keys(read("projects.json"))) {
  const vault = new KolvVault(path.join(lab, "vaults", repo));
  const old = prior ? new prior.KolvVault(path.join(lab, "prior-vaults", repo)) : undefined;
  try {
    vault.init();
    old?.init();
    const group = Object.entries(cases).filter(([, c]) => c.repo === repo);
    const results = {};
    for (const [key, { task }] of group) {
      const opts = { task, mode: "brief", language: "zh" };
      const r = (results[key] = {});
      if (old) r.prior = await pack(old, opts, "prior", prior.buildContextPack);
      r.lexical = await pack(vault, opts, "lexical", buildContextPack);
      r.auto = await pack(vault, opts, "auto");
      r.local = await pack(vault, { ...opts, retrieval: "semantic" }, "local");
      const rerank = process.env.KOLV_BENCH_RERANK === "1";
      if (rerank) r.rerank = await pack(vault, { ...opts, retrieval: "rerank" }, "rerank");
      if (qwen[key]) {
        const intent = { description: qwen[key] };
        r.offline = await pack(vault, { ...opts, intent }, "description");
        if (rerank) r.offline_rerank = await pack(vault, { ...opts, intent, retrieval: "rerank" }, "rerank");
      }
      if (intents[key]) {
        const { description, symbols } = intents[key];
        r.description = await pack(vault, { ...opts, intent: { description } }, "description");
        if (rerank)
          r.description_rerank = await pack(
            vault,
            { ...opts, intent: { description }, retrieval: "rerank" },
            "rerank",
          );
        const assisted = { ...opts, intent: { description, symbols } };
        r.assisted = await pack(vault, assisted, "assisted");
        try {
          process.env.KOLV_MODEL_HOME = path.join(lab, "no-model");
          r.identifiers = await pack(vault, assisted, "identifiers");
        } finally {
          process.env.KOLV_MODEL_HOME = model;
        }
      }
    }
    const negatives = [];
    for (const task of unrelated)
      negatives.push(
        await pack(vault, { task, mode: "brief", language: "zh", retrieval: "semantic" }, "local"),
      );
    // Check index completeness only after every query in this package.
    const pages = vault.listPages().filter((p) => p.tags.includes("kolv-source-locations"));
    const indexed = group
      .filter(([, c]) =>
        pages.some((p) => p.body.includes("- `" + c.source + ":" + c.line + "` · `" + c.symbol + "`")),
      )
      .map(([k]) => k);
    fs.writeFileSync(
      path.join(dest, repo + ".json"),
      JSON.stringify({ results, negatives, indexed, timing: read("vaults/" + repo + ".json") }, null, 2) +
        "\n",
    );
    console.log(repo, indexed.length, group.length);
  } finally {
    vault.close();
    old?.close();
  }
}
