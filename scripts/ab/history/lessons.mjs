// Pre-change tests and implementation anchors, manually curated. No fixed tree
// or post-change tests are read here. Conditions describe the relevant feature.
import fs from "node:fs";
import path from "node:path";
import { KolvVault, learnFromTest, recallKnowledge } from "../../../packages/core/dist/index.js";

import { seeds } from "./seeds.mjs";
const lab = path.resolve(process.env.KOLV_BENCH);
const [mode, id] = process.argv.slice(2);
const [topic, feature, test, binding, solution] = seeds[id];
const when = { feature };
const root = path.join(lab, "seed", id);
const vault = new KolvVault(path.join(lab, "lesson-vaults", id));
try {
  if (mode === "prepare") {
    vault.init({ schema: "codebase", autoGitCommit: false });
    const index = await vault.compile([{kind: "codebase", value: root}], {
      autoMergeClean: true, runtime: {provider: "local-heuristic"},
    });
    for (const p of index.heldForReview) vault.acceptProposal(p.id);
    const {proposal} = learnFromTest(vault, { root, topic, when, test, solution, code: [binding] });
    if (recallKnowledge(vault, topic, "api", { when }).lessons.length) throw new Error("Unreviewed");
    vault.acceptProposal(proposal.id);
    console.log(JSON.stringify({verified: true}));
  } else if (mode === "read") {
    vault.init();
    const report = recallKnowledge(vault, topic, "api", {when});
    if (report.lessons.length !== 1 || report.lessons[0].code?.[0] !== binding ||
        report.lessons[0].solution !== solution) throw new Error("Wrong or missing lesson");
    console.log(JSON.stringify(report));
  } else if (mode === "check") {
    vault.init();
    const correct = recallKnowledge(vault, topic, "api", {when, details: true});
    if (!correct.lessons[0]?.verification.includes(test) ||
        recallKnowledge(vault, topic).lessons.length ||
        recallKnowledge(vault, topic, "api", {when: {feature:"different"},details:true}).lessons.length)
      throw new Error("Condition check failed");
    console.log(JSON.stringify(correct));
  } else throw new Error("Expected prepare, read or check");
} finally { vault.close(); }
