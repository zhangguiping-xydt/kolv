/** Compare a reviewed wiki binding with a reviewed file binding. Uses only
 * committed sources. Test execution, if desired, is a separate command. */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import * as current from "../../packages/core/dist/index.js";
const cases = JSON.parse(fs.readFileSync(new URL("./memory/reuse.json", import.meta.url), "utf8"));
const [, , parent, old] = process.argv;
const previous = old && (await import(pathToFileURL(path.resolve(old))));
const rows = [];
for (const c of cases) {
  const git = (...args) =>
    execFileSync("git", ["-C", path.resolve(parent, c.repo), ...args], {
      maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, GIT_NO_LAZY_FETCH: "1", GIT_OPTIONAL_LOCKS: "0" },
    });
  const base = git("rev-parse", c.fix + "^")
    .toString()
    .trim();
  assert.notDeepEqual(git("show", base + ":" + c.file), git("show", c.fix + ":" + c.file));
  for (const [version, api] of [
    ["previous", previous],
    ["candidate", current],
  ]) {
    if (!api) continue;
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-reuse-"));
    const root = path.join(tmp, "project");
    const checkout = (rev) => {
      fs.rmSync(root, { recursive: true, force: true });
      fs.mkdirSync(root);
      execFileSync("tar", ["-x", "-C", root], { input: git("archive", rev) });
    };
    const vault = new api.KolvVault(path.join(tmp, "wiki"));
    const init = () => vault.init({ autoGitCommit: false, schema: "codebase" });
    const compile = async () => {
      const r = await vault.compile([{ kind: "codebase", value: root }], {
        autoMergeClean: true,
        runtime: { provider: "local-heuristic" },
      });
      for (const p of r.heldForReview) vault.acceptProposal(p.id);
      const page = vault
        .listPages()
        .find((p) => p.tags.includes("kolv-source-locations") && p.body.includes("\x60" + c.file + ":"));
      assert.ok(page, "Missing accepted declaration in " + c.repo);
      return page.slug;
    };
    try {
      init();
      checkout(base);
      let evidence = await compile();
      function proposal(fixed) {
        return api.proposeLesson(vault, {
          topic: c.topic,
          solution: fixed ? c.after : c.before,
          verification: c.test + (fixed ? " passed" : " failed"),
          ...(api === current ? { code: [c.file], aliases: [c.alias] } : { evidence: [evidence] }),
          agentName: "review-fixture",
        });
      }
      function check(step, expected) {
        const result = { version, repo: c.repo, step, expected };
        for (const [key, task] of [
          ["topic", c.topic],
          ["alias", c.question],
        ]) {
          const r = api.recallKnowledge(vault, task);
          const pack = api.buildContextPack(vault, { task, mode: "brief", language: "zh" }).content;
          const label =
            r.lessons.length > 1
              ? "multiple"
              : r.lessons[0]?.solution === c.before
                ? "before"
                : r.lessons[0]?.solution === c.after
                  ? "after"
                  : r.stale.length
                    ? "stale"
                    : "none";
          result[key] = {
            label,
            includesBefore: pack.includes(c.before),
            includesAfter: pack.includes(c.after),
            warned: pack.includes("暂停") || pack.includes("重新核实"),
          };
          if (api === current) {
            assert.equal(label, expected, c.repo + " " + key + " " + step);
            assert.equal(pack.includes(c.before), expected === "before", pack);
            assert.equal(pack.includes(c.after), expected === "after", pack);
            if (expected === "stale") assert.ok(result[key].warned, pack);
          }
        }
        rows.push(result);
      }
      const p = proposal(false);
      check("pending", "none");
      vault.acceptProposal(p.id);
      vault.close();
      init();
      check("restart", "before");
      checkout(c.fix);
      check("changed-before-refresh", "stale");
      evidence = await compile();
      check("changed-after-refresh", "stale");
      const next = proposal(true);
      check("awaiting-reconfirmation", "stale");
      vault.acceptProposal(next.id);
      check("reconfirmed", "after");
      // Negative controls after the real change. A whole-file hash will
      // conservatively withhold even if the only difference is a comment.
      const unrelated = path.join(root, "kolv_unrelated_control.py");
      assert.ok(!fs.existsSync(unrelated));
      fs.writeFileSync(unrelated, "def other_control():\n    return 0\n");
      check("unrelated-file", "after");
      fs.unlinkSync(unrelated);
      fs.appendFileSync(path.join(root, c.file), "\n# Kolv comment-only control\n");
      check("comment-only", "stale");
      fs.writeFileSync(path.join(root, c.file), git("show", c.fix + ":" + c.file));
      check("restored", "after");
    } finally {
      vault.close();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
}
console.log(JSON.stringify(rows, null, 2));
