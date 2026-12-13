/** Run only on trusted public snapshots. Executes the pinned pytest cases
 * inside disposable exports. Neither the Git originals nor user vaults change. */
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
const symbols = {
  "repo-to-skill": "_score_interface",
  loreloop: "_resume_harvest",
  "starry-diagram": "validate_semantic",
};
const rows = [];
for (const c of cases) {
  const project = path.resolve(parent, c.repo);
  const git = (...args) =>
    execFileSync("git", ["-C", project, ...args], {
      maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, GIT_NO_LAZY_FETCH: "1", GIT_OPTIONAL_LOCKS: "0" },
    });
  const base = git("rev-parse", c.fix + "^")
    .toString()
    .trim();
  const testfile = c.test.split("::")[0];
  const symbol = symbols[c.repo];
  // These terms simulate internal vocabulary. They are not found in the three upstream projects.
  const definition = c.alias + "（" + symbol + "）";
  const topic = c.test
    .split("::")
    .at(-1)
    .replace(/^test_/, "")
    .replaceAll("_", " ");
  for (const [version, api] of [
    ["previous", previous],
    ["candidate", current],
  ]) {
    if (!api) continue;
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-learn-"));
    const root = path.join(tmp, "project");
    const checkout = (rev) => {
      fs.rmSync(root, { recursive: true, force: true });
      fs.mkdirSync(root);
      execFileSync("tar", ["-x", "-C", root], { input: git("archive", rev) });
      fs.writeFileSync(path.join(root, testfile), git("show", c.fix + ":" + testfile));
    };
    const vault = new api.KolvVault(path.join(tmp, "kb"));
    const init = () => vault.init({ autoGitCommit: false, schema: "codebase" });
    const compile = async (inputs) => {
      const result = await vault.compile(inputs, { runtime: { provider: "local-heuristic" } });
      for (const p of result.heldForReview) vault.acceptProposal(p.id);
    };
    const row = { repo: c.repo, version, test: c.test, fix: c.fix, symbol, definition, checks: [] };
    const inspect = (step, expected) => {
      const status = { step };
      for (const [key, task] of [
        ["canonical", topic],
        ["alias", c.question],
      ]) {
        const r = api.recallKnowledge(vault, task, "api", { details: true });
        const pack = api.buildContextPack(vault, { task, mode: "brief" }).content;
        const state = r.lessons.length ? "active" : r.stale.length ? "stale" : "absent";
        status[key] = state;
        assert.equal(
          state,
          key === "alias" && api === previous ? "absent" : expected,
          c.repo + " " + step + " " + key,
        );
        assert.equal(pack.includes("Regression expectation:"), state === "active", pack);
        if (state === "active" && key === "alias") assert.equal(r.lessons[0].learnedAliases[0].line, 3);
      }
      row.checks.push(status);
    };
    try {
      checkout(base);
      init();
      await compile([
        { kind: "codebase", value: root },
        { kind: "text", title: "glossary", value: "# Terms\n\n" + definition },
      ]);
      process.env.PYTHONPATH = root + path.delimiter + path.join(root, "src");
      process.env.PYTEST_DISABLE_PLUGIN_AUTOLOAD = "1";
      const capture = () => api.learnFromTest(vault, { root, test: c.test, code: [c.file + "#" + symbol] });
      if (api === current) {
        assert.throws(capture, /Regression test did not pass/);
        row.failedPending = vault.listProposals("pending").length;
        assert.equal(row.failedPending, 0);
      }
      checkout(c.fix);
      await compile([{ kind: "codebase", value: root }]);
      let proposal;
      if (api === current) {
        const result = capture();
        assert.equal(result.staged, true);
        proposal = result.proposal;
        row.passedPending = vault.listProposals("pending").length;
        assert.equal(row.passedPending, 1);
        assert.equal(proposal.title, topic);
        assert.match(proposal.newContent, /pytest .* passed/);
        assert.ok(!proposal.newContent.includes(c.alias));
        const repeat = capture();
        assert.equal(repeat.proposal.id, proposal.id);
        row.duplicateStaged = repeat.staged;
        assert.equal(row.duplicateStaged, false);
      } else {
        // Same text supplied by hand to isolate the old file-level policy.
        proposal = api.proposeLesson(vault, {
          topic,
          solution: "Regression expectation: " + topic,
          verification: "pytest " + c.test + " passed",
          code: [c.file],
        });
      }
      inspect("pending", "absent");
      vault.acceptProposal(proposal.id);
      vault.close();
      init();
      inspect("reopened", "active");
      const file = path.join(root, c.file);
      const source = fs.readFileSync(file, "utf8");
      fs.appendFileSync(file, "\n# Comment only\n");
      inspect("comment", api === current ? "active" : "stale");
      fs.writeFileSync(file, source + "\ndef kolv_other_control():\n    return 42\n");
      inspect("new_function", api === current ? "active" : "stale");
      fs.writeFileSync(file, source.replace("def " + symbol + "(", "def kolv_replaced("));
      inspect("renamed", "stale");
      checkout(base);
      inspect("parent_before_recompile", "stale");
      checkout(c.fix);
      inspect("restored", "active");
      rows.push(row);
    } finally {
      vault.close();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
}
console.log(JSON.stringify(rows, null, 2));
