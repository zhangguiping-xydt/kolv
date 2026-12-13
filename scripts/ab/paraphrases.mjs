/** Human-authored checks. No claim of blind sampling or independent review. */
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import * as candidate from "../../packages/core/dist/index.js";
const bytes = readFileSync(new URL("./memory/paraphrases.json", import.meta.url));
const samples = JSON.parse(bytes);
const baseline = process.argv.slice(2).find((a) => a !== "--check");
const summary = [],
  rows = [];
for (const [version, api] of [
  ["previous", baseline && (await import(pathToFileURL(path.resolve(baseline))))],
  ["candidate", candidate],
]) {
  if (!api) continue;
  for (const [topic, text, expected] of samples) {
    const root = mkdtempSync(path.join(tmpdir(), "kolv-paraphrase-"));
    const v = new api.KolvVault(root);
    try {
      v.init({ autoGitCommit: false });
      await v.compile([{ kind: "text", title: "note", value: text }], {
        autoMergeClean: true,
        runtime: { provider: "local-heuristic" },
      });
      const active = v.knowledge().topics.filter((t) => t.current);
      const report = api.recallKnowledge(v, topic);
      const found = report.topics.filter((t) => t.current);
      const actual = active.map((t) => [t.topic, t.current]);
      const exact =
        active.length === 1 &&
        found.length === 1 &&
        found[0].topic.toLowerCase() === topic.toLowerCase() &&
        found[0].current === expected &&
        found[0].evidence.some((e) => e.line === 1 && e.slug === "note" && e.phase === "current");
      const verdict =
        expected === null
          ? active.length
            ? "falsePositive"
            : "withheld"
          : exact
            ? "exact"
            : active.length
              ? "wrong"
              : "miss";
      rows.push({ version, topic, text, expected, actual, verdict });
    } finally {
      v.close();
      rmSync(root, { recursive: true, force: true });
    }
  }
  summary.push({
    version,
    ...Object.fromEntries(
      ["exact", "miss", "wrong", "withheld", "falsePositive"].map((v) => [
        v,
        rows.filter((r) => r.version === version && r.verdict === v).length,
      ]),
    ),
  });
}
console.log(
  JSON.stringify({ sha256: createHash("sha256").update(bytes).digest("hex"), summary, rows }, null, 2),
);
if (process.argv.includes("--check")) {
  const score = summary.find((s) => s.version === "candidate");
  if (
    score.exact < 12 ||
    score.withheld !== 16 ||
    score.wrong ||
    score.falsePositive ||
    samples.length !== 36
  )
    process.exitCode = 1;
}
