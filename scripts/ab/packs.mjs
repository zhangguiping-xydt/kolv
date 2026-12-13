/** Build each source snapshot before calling either client. No label or solution is passed to Kolv. */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const lab = path.resolve(process.env.KOLV_BENCH);
const locationsOnly = process.argv.includes("--locations");
const old = process.argv.slice(2).find((arg) => arg !== "--locations");
const api = old
  ? pathToFileURL(path.resolve(old))
  : new URL("../../packages/core/dist/index.js", import.meta.url);
const { KolvVault, buildContextPack } = await import(api);
const out = path.join(lab, "evidence");
const controls = JSON.parse(
  fs.readFileSync(path.join(out, "controls.json"), "utf8"),
);
const dest = path.join(out, old ? "prior" : "packs");
fs.mkdirSync(dest, { recursive: true });
for (const [id, { repo, task }] of Object.entries(controls)) {
  const project = locationsOnly
    ? path.join(lab, "releases", repo)
    : path.join(lab, "tasks", id, repo);
  const root = path.join(lab, old ? "prior-vaults" : "vaults", id);
  if (fs.existsSync(root))
    throw new Error("Use a fresh workspace for an independent build");
  const start = performance.now();
  const vault = new KolvVault(root);
  try {
    vault.init({ schema: "codebase", autoGitCommit: false });
    const result = await vault.compile(
      [{ kind: "codebase", value: project, title: repo }],
      {
        autoMergeClean: true,
        runtime: { provider: "local-heuristic" },
      },
    );
    if (!result.autoMerged.length)
      throw new Error("Missing clean compilation for " + id);
    const ready = performance.now();
    const pack = buildContextPack(vault, {
      task,
      language: "zh",
      ...(old && !locationsOnly ? { maxTokens: 3000 } : { mode: "brief" }),
    });
    const done = performance.now();
    const data = {
      initCompileMs: ready - start,
      packMs: done - ready,
      estimated: pack.packTokens,
      mode: pack.mode ?? "prior",
      locations: pack.includedPages.map((p) => p.slug),
      content: pack.content.replaceAll(project, "."),
    };
    if (locationsOnly) {
      // Check target presence only after generating the unassisted hint.
      const { source, line, symbol } = controls[id];
      const target = "- `" + source + ":" + line + "` · `" + symbol + "`";
      data.indexed = vault
        .listPages()
        .some(
          (p) =>
            p.tags.includes("kolv-source-locations") &&
            p.body.split("\n").some((row) => row.startsWith(target)),
        );
    }
    fs.writeFileSync(
      path.join(dest, id + ".json"),
      JSON.stringify(data, null, 2) + "\n",
    );
  } finally {
    vault.close();
  }
}
