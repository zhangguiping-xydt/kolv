// Score exact, separately labelled defaults. The input is a frozen Git extract,
// not a list of model-generated tests. Negative controls are synthetic.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { pathToFileURL } from "node:url";
import * as candidate from "../../packages/core/dist/index.js";
const [, , input, baseline] = process.argv;
const data = readFileSync(input);
const sha256 = createHash("sha256").update(data).digest("hex");
assert.ok(
  [
    "b99a5ec1fd8d3584d2fb2bfb4f5977c3300e88dd065f5f34e25fa48e9605d384",
    "1856b6ac0cfeb91a4f8563c34bfc105288927ca9afe6323630ca842265e3ee7e",
  ].includes(sha256),
);
const samples = JSON.parse(data);
async function assess(api, sample, kind) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "kolv-doc-"));
  const vault = new api.KolvVault(dir);
  try {
    const { key, text, lang, value } = sample;
    const source =
      kind === "literal"
        ? text
        : kind === "quoted"
          ? "> " + text
          : (lang === "zh" ? "如果条件成立，" : "If enabled, ") + text;
    vault.init({ autoGitCommit: false });
    await vault.compile([{ kind: "text", title: "excerpt", value: source }], {
      autoMergeClean: true,
      runtime: { provider: "local-heuristic", language: lang },
    });
    const topic = api.recallKnowledge(vault, key).topics.find((t) => t.topic === key);
    const pack = api.buildContextPack(vault, { task: key, language: lang, mode: "brief" });
    const actual = topic?.defaultValue ?? null;
    const promoted = topic?.current !== undefined;
    const exact =
      actual === value &&
      !promoted &&
      topic?.evidence.some((e) => e.phase === "default" && e.line === 1 && e.slug === "excerpt");
    const found = !!topic;
    const verdict =
      kind !== "literal"
        ? found
          ? "falsePositive"
          : "withheld"
        : !found
          ? "miss"
          : exact
            ? "exact"
            : "wrong";
    const cited = !!exact && pack.content.includes(key + " = " + value + " [[excerpt]] L1");
    return { verdict, actual, promoted, cited };
  } finally {
    vault.close();
    rmSync(dir, { force: true, recursive: true });
  }
}

const summary = [],
  results = [];
for (const [version, api] of [
  ["previous", baseline ? await import(pathToFileURL(path.resolve(baseline))) : null],
  ["candidate", candidate],
]) {
  if (!api) continue;
  for (const kind of ["literal", "quoted", "conditional"]) {
    const count = {
      version,
      kind,
      total: samples.length,
      exact: 0,
      miss: 0,
      wrong: 0,
      promoted: 0,
      cited: 0,
      withheld: 0,
      falsePositive: 0,
    };
    for (const sample of samples) {
      const { text, ...reference } = sample;
      const outcome = await assess(api, sample, kind);
      count[outcome.verdict]++;
      if (outcome.promoted) count.promoted++;
      if (outcome.cited) count.cited++;
      results.push({ version, kind, ...reference, ...outcome });
    }
    summary.push(count);
  }
}
console.log(JSON.stringify({ sha256, summary, results }, null, 2));
