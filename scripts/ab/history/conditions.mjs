// Use only with local, trusted, isolated fixtures from the paired function replay.
// Private JSON, Markdown and test output stay under PRIVATE_TMP.
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { KolvVault, learnFromTest, recallKnowledge } from "../../../packages/core/dist/index.js";

const tmp = process.env.PRIVATE_TMP;
const root = path.join(tmp, "repeat-project");
const load = (file) => JSON.parse(fs.readFileSync(path.join(tmp, file), "utf8"));
// For discovery, deliberately break the equality between topic and
// function. The question contains neither the new topic nor a supplied scope.
const discover = process.argv.includes("--discover");
const fixtures = (file) =>
  load(file).map((row) => (discover ? { ...row, name: row.topic, topic: "Regression " + row.id } : row));
const initial = fixtures("repeat-fixtures.json");
const next = fixtures("transfer/repeat-fixtures.json");
const vault = new KolvVault(path.join(tmp, "checked-vault"));
const call = ({ solution }) => solution.slice(0, solution.lastIndexOf(" returns "));
const correct = (report, c) =>
  report.lessons.length === 1 &&
  report.lessons[0].solution === c.solution &&
  report.lessons[0].code?.[0] === c.code;
const recall = (c, details = false) =>
  recallKnowledge(vault, c.topic, "mcp", { when: { call: call(c) }, details });
const outputs = [];
try {
  vault.init({ schema: "codebase", autoGitCommit: false });
  const result = await vault.compile([{ kind: "codebase", value: root }], {
    autoMergeClean: true,
    runtime: { provider: "local-heuristic" },
  });
  for (const p of result.heldForReview) vault.acceptProposal(p.id);
  function approve(c) {
    const { proposal } = learnFromTest(vault, {
      root,
      code: [c.code],
      test: c.test,
      topic: c.topic,
      solution: c.solution,
    });
    assert.equal(recall(c).lessons.length, 0);
    vault.acceptProposal(proposal.id);
  }
  initial.forEach(approve);
  vault.close();
  vault.init();
  for (let i = 0; i < initial.length; i++) {
    const c = initial[i],
      other = next[i];
    assert.ok(
      /^[ABC]-R\d{3}$/.test(c.id) && c.id === other.id && c.code === other.code && call(c) !== call(other),
    );
    const brief = recall(c),
      full = recall(c, true);
    const changed = recall(other, true);
    const missing = recallKnowledge(vault, c.topic);
    const row = {
      id: c.id,
      exact: correct(brief, c),
      literal: correct(recallKnowledge(vault, call(c)), c),
      noArgs: !!missing.conditionMismatch && !missing.lessons.length,
      changed: !!changed.conditionMismatch && !changed.lessons.length,
      detailed: correct(full, c) && !!full.lessons[0].verification && !brief.lessons[0]?.verification,
      briefBytes: Buffer.byteLength(JSON.stringify(brief)),
      detailBytes: Buffer.byteLength(JSON.stringify(full)),
    };
    const ask = (item) => recallKnowledge(vault, "What is the return value of " + call(item) + "?");
    if (discover) {
      const absent = recallKnowledge(vault, c.name);
      const different = ask(other);
      const hint = (result) =>
        result.sourceHint?.file + "#" + result.sourceHint?.symbol === c.code && result.sourceHint.line === 1;
      Object.assign(row, {
        raw: correct(ask(c), c),
        withheldMissing: !absent.lessons.length,
        withheldChanged: !different.lessons.length,
        locatedMissing: hint(absent),
        locatedChanged: hint(different),
      });
    }
    const file = path.join(root, c.code.split("#")[0]);
    const source = fs.readFileSync(file);
    try {
      fs.writeFileSync(file, source.toString().replace(/\n    /, "\n    return None\n    "));
      const stale = recall(c);
      row.stale = stale.stale.length === 1 && !stale.lessons.length;
      if (discover) {
        const result = ask(c);
        row.rawStale = !result.lessons.length && !result.sourceHint;
      }
    } finally {
      fs.writeFileSync(file, source);
    }
    // Use separate tests for the second input. Keep both verifications intact.
    const [test, node] = other.test.split("::");
    const copied = "test_new_" + test;
    fs.copyFileSync(path.join(tmp, "transfer", "repeat-project", test), path.join(root, copied));
    approve({ ...other, test: copied + "::" + node });
    row.both = correct(recall(c), c) && correct(recall(other), other);
    if (discover) row.rawBoth = correct(ask(c), c) && correct(ask(other), other);
    outputs.push(row);
  }
  fs.writeFileSync(
    path.join(process.env.RESULTS, "conditions.json"),
    JSON.stringify(outputs, null, 2) + "\n",
    { mode: 0o600, flag: "wx" },
  );
} finally {
  vault.close();
}
