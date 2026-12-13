// Offline, chronological replay of 88 public release commits. Do not count
// correlated releases as independent user sessions or as observation days.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import * as current from "../../packages/core/dist/index.js";
const [, , repo, baseline] = process.argv;
const versions = readFileSync(new URL("./memory/openclaw.tsv", import.meta.url), "utf8")
  .trim()
  .split("\n");
const history = versions.map((row) => {
  const [tag, sha, date] = row.split("\t");
  const show = (file) =>
    execFileSync("git", ["-C", repo, "show", sha + ":" + file], {
      encoding: "utf8",
      timeout: 10000,
      env: { ...process.env, GIT_NO_LAZY_FETCH: "1" },
    });
  const markdown = show("README.md");
  const engines = JSON.parse(show("package.json")).engines.node;
  if (!/^>=22\.\d+\.\d+/.test(engines)) throw new Error("Unexpected version at " + tag);
  const minimum = engines.split(" ")[0].slice(2).replace(/\.0$/, "");
  // Label from the Node 22 branch of the reviewed runtime declaration.
  // Missing that declaration is explicitly counted instead of imputed.
  const lines = markdown.split(/\r?\n/);
  const labels = lines.flatMap((line, i) => {
    if (!line.startsWith("Runtime:")) return [];
    const match = line.match(/Node (?:≥)?(22(?:\.\d+){0,2})/);
    return match ? [{ line: i + 1, value: match[1] }] : [];
  });
  const documented = labels[0]?.value ?? null;
  const expected = !documented
    ? "noHeading"
    : documented === minimum
      ? "same"
      : minimum.startsWith(documented + ".")
        ? "lessPrecise"
        : "different";
  return { tag, sha, date, markdown, minimum, documented, labels, expected };
});
const topic = "Node.js minimum";
async function replay(api) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "kolv-releases-"));
  const vault = new api.KolvVault(dir);
  try {
    vault.init({ autoGitCommit: false });
    const rows = [];
    for (const { markdown, labels, ...version } of history) {
      const before = rows.at(-1);
      const reviewed = [];
      for (const [title, value] of [
        ["readme", markdown],
        ["engines", "Current " + topic + ": " + version.minimum],
      ]) {
        const result = await vault.compile([{ kind: "text", title, value }], {
          autoMergeClean: true,
          runtime: { provider: "local-heuristic" },
        });
        for (const p of result.heldForReview) {
          reviewed.push(title);
          // This is an isolated replay vault. Accept the two observations
          // independently and test whether the resolver withholds a conflict.
          vault.acceptProposal(p.id);
        }
      }
      const report = api.recallKnowledge(vault, topic);
      const t = report.topics.find((t) => t.topic === topic);
      const pack = api.buildContextPack(vault, { task: topic, mode: "brief" }).content;
      const cited =
        t?.evidence.some(
          (e) => e.slug === "readme" && labels.some((l) => l.line === e.line && e.value === l.value),
        ) ?? false;
      rows.push({
        ...version,
        readmeLine: labels[0]?.line ?? null,
        reviewed,
        cited,
        status: t?.status,
        selected: t?.current ?? null,
        pack: pack.trim(),
        stale: !!before && before.minimum !== version.minimum && t?.current === before.minimum,
        withheld: !t?.current && !pack.includes(topic + " = "),
      });
    }
    return rows;
  } finally {
    vault.close();
    rmSync(dir, { recursive: true, force: true });
  }
}
const summary = [],
  results = {};
for (const [version, api] of [
  ["previous", baseline ? await import(pathToFileURL(path.resolve(baseline))) : null],
  ["candidate", current],
]) {
  if (!api) continue;
  const rows = (results[version] = await replay(api));
  for (const kind of ["same", "different", "lessPrecise", "noHeading"]) {
    const rs = rows.filter((r) => r.expected === kind);
    summary.push({
      version,
      kind,
      n: rs.length,
      cited: rs.filter((r) => r.cited).length,
      withheld: rs.filter((r) => r.withheld).length,
      selectedManifest: rs.filter((r) => r.selected === r.minimum).length,
      stale: rs.filter((r) => r.stale).length,
      reviewCount: rs.reduce((a, r) => a + r.reviewed.length, 0),
    });
  }
}
console.log(JSON.stringify({ summary, results }, null, 2));
