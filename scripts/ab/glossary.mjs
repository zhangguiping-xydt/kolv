/** Real translation pairs, simulated lessons. No private session data. */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { pathToFileURL } from "node:url";
import * as current from "../../packages/core/dist/index.js";

const [, , repo, old] = process.argv.filter((a) => a !== "--holdout");
const previous = old && (await import(pathToFileURL(path.resolve(old))));
const commit = "3a54aa311e30c0b2b052c75d4bfdb3b1b9af5af7";
const file = "docs/.i18n/glossary.zh-CN.json";
const text = execFileSync("git", ["-C", repo, "show", commit + ":" + file], {
  encoding: "utf8",
  env: { ...process.env, GIT_NO_LAZY_FETCH: "1" },
});
const hash = (s) => createHash("sha256").update(s).digest("hex");
const terms = JSON.parse(text);
const normalized = (s) => s.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
const pairs = terms
  .map(({ source, target }, i) => ({
    source,
    target,
    index: i + 1,
    order: hash(JSON.stringify([source, target])),
  }))
  .filter((t) => normalized(t.source) !== normalized(t.target) && /\p{Script=Han}/u.test(t.target));
const byAlias = Object.groupBy(pairs, (t) => normalized(t.target));
const holdout = process.argv.includes("--holdout");
const sample = pairs
  .slice()
  .sort((a, b) => a.order.localeCompare(b.order))
  .slice(holdout ? 100 : 0, holdout ? 200 : 100);
const summary = {},
  rows = [];
for (const [version, api] of [
  ["previous", previous],
  ["candidate", current],
]) {
  if (!api) continue;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-terms-"));
  const v = new api.KolvVault(path.join(tmp, "kb"));
  try {
    v.init({ autoGitCommit: false });
    v.savePage("record", "# Test evidence");
    for (const { source, index } of sample) {
      const proposal = api.proposeLesson(v, {
        topic: source,
        slug: "case-" + index,
        solution: "Fixture " + index,
        verification: "Controlled replay",
        evidence: ["record"],
      });
      v.acceptProposal(proposal.id);
    }
    const input = path.join(tmp, path.basename(file));
    fs.writeFileSync(input, text);
    const result = await v.compile([{ kind: "file", value: input }], {
      runtime: { provider: "local-heuristic" },
    });
    assert.equal(result.heldForReview.length, 1);
    const { page } = v.acceptProposal(result.heldForReview[0].id);
    const extracted = page.body.match(/^- \[L\d+\] .+ = .+$/gm)?.length ?? 0;
    const results = [];
    for (const { source, target, index } of sample) {
      const task = holdout ? "请核对" + target + "的注意事项" : "请核对「" + target + "」";
      const r = api.recallKnowledge(v, task, "api", { details: true });
      const names = new Set(byAlias[normalized(target)].map((t) => normalized(t.source)));
      const matches = r.lessons.map((l) => l.slug);
      const outcome = r.ambiguousAlias
        ? "ambiguous"
        : matches.length === 0
          ? "no_match"
          : names.size > 1
            ? "non_unique_answer"
            : matches.length === 1 && matches[0] === "case-" + index
              ? "correct"
              : "wrong";
      const term = r.lessons[0]?.learnedAliases?.find((t) => t.alias === target);
      if (term) assert.ok(text.split("\n")[term.line - 1].includes(JSON.stringify(term.name)));
      results.push({
        version,
        index,
        source,
        target,
        meanings: names.size,
        outcome,
        matches,
        line: term?.line,
      });
    }
    rows.push(...results);
    summary[version] = {
      extracted,
      queries: results.length,
      cited: results.filter((t) => t.line).length,
      outcomes: Object.fromEntries(
        Object.entries(Object.groupBy(results, (r) => r.outcome)).map(([k, g]) => [k, g.length]),
      ),
    };
  } finally {
    v.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
console.log(
  JSON.stringify(
    {
      commit,
      file,
      holdout,
      sha256: hash(text),
      entries: terms.length,
      translated: pairs.length,
      summary,
      rows,
    },
    null,
    2,
  ),
);
