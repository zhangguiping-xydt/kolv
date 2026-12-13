/** Replay the pinned repair mutations without executing the target packages.
 * This is a freshness test with known targets, not a localization benchmark. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import * as current from "../../packages/core/dist/index.js";

const lab = path.resolve(process.env.KOLV_BENCH);
const controls = JSON.parse(fs.readFileSync(path.join(lab, "evidence/controls.json"), "utf8"));
const previous = process.argv[2] && (await import(pathToFileURL(path.resolve(process.argv[2]))));
const rows = [];
function mutation(id) {
  const c = controls[id];
  const data = fs.readFileSync(path.join(lab, "tasks", id, c.repo, c.source));
  assert.equal(createHash("sha256").update(data).digest("hex"), c.sha256);
  return data;
}
for (const [repo, ids] of Object.entries(Object.groupBy(Object.keys(controls), (id) => controls[id].repo))) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-freshness-"));
  const root = path.join(tmp, repo);
  fs.cpSync(path.join(lab, "releases", repo), root, { recursive: true });
  try {
    for (const [version, api] of [
      ["file", previous],
      ["function", current],
    ]) {
      if (!api) continue;
      const v = new api.KolvVault(path.join(tmp, version));
      try {
        v.init({ schema: "codebase", autoGitCommit: false });
        const result = await v.compile([{ kind: "codebase", value: root }], {
          autoMergeClean: true,
          runtime: { provider: "local-heuristic" },
        });
        for (const p of result.heldForReview) v.acceptProposal(p.id);
        for (const id of ids) {
          const { source, symbol } = controls[id];
          const target = path.join(root, source);
          const original = fs.readFileSync(target);
          const changed = mutation(id);
          assert.notDeepEqual(original, changed);
          const other = ids.find((k) => controls[k].source === source && controls[k].symbol !== symbol);
          const binding = version === "file" ? source : source + "#" + symbol;
          const row = { repo, id, version, binding, other };
          rows.push(row);
          const topic = "Regression " + id;
          if (!v.lessonCodeRevision()(binding)) {
            row.unsupported = true;
            continue;
          }
          const p = api.proposeLesson(v, {
            topic,
            solution: "Fixture " + id,
            verification: "Pinned mutation " + id,
            code: [binding],
          });
          v.acceptProposal(p.id);
          const inspect = () => {
            const r = api.recallKnowledge(v, topic, "api", { details: true });
            return r.lessons.some((l) => l.slug === p.targetSlug)
              ? "active"
              : r.stale.some((l) => l.slug === p.targetSlug)
                ? "stale"
                : "missing";
          };
          row.initial = inspect();
          try {
            fs.appendFileSync(target, "\n# comment-only control\n");
            row.comment = inspect();
            if (other) {
              fs.writeFileSync(target, mutation(other));
              row.otherSymbol = inspect();
            }
            fs.writeFileSync(target, changed);
            row.target = inspect();
          } finally {
            fs.writeFileSync(target, original);
          }
          row.restored = inspect();
        }
      } finally {
        v.close();
      }
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
const summary = {};
for (const [name, group] of Object.entries(Object.groupBy(rows, (r) => r.version))) {
  summary[name] = {
    tasks: group.length,
    repositories: new Set(group.map((r) => r.repo)).size,
    supported: group.filter((r) => r.initial === "active").length,
    commentKept: group.filter((r) => r.comment === "active").length,
    otherAvailable: group.filter((r) => r.other).length,
    otherKept: group.filter((r) => r.otherSymbol === "active").length,
    targetWithheld: group.filter((r) => r.target === "stale").length,
    restored: group.filter((r) => r.restored === "active").length,
  };
}
console.log(JSON.stringify({ summary, rows }, null, 2));
const f = summary.function;
assert.equal(f.tasks, 100);
for (const key of ["supported", "commentKept", "targetWithheld", "restored"])
  assert.equal(f[key], f.tasks, key);
assert.equal(f.otherKept, f.otherAvailable);
