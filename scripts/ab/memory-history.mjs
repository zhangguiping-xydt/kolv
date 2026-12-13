/**
 * Optional replay against real Kolv Git objects. A small, explicit adapter
 * counts literal server registrations and reads the Chinese heading. Kolv
 * receives the two observations separately, never the expected verdict.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  KolvVault,
  recallKnowledge,
  buildContextPack,
  proposeLesson,
} from "../../packages/core/dist/index.js";

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trimEnd();
const start = "2ad26dee75854b99541c2f05d55e6250d5beb74a";
const end = "a1608c992a37ca1ead177ddfe106731dd2f68280";
const commits = git("rev-list", "--reverse", "--first-parent", start + "^.." + end).split("\n");
const topic = "MCP 工具数量";
const root = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-real-replay-"));
const vault = new KolvVault(root);
const rows = [];
try {
  vault.init({ autoGitCommit: false, schema: "codebase" });
  for (const sha of commits) {
    const read = (file) => git("show", sha + ":" + file).split("\n");
    const docs = read("README_zh.md");
    const code = read("packages/mcp/src/index.ts");
    const heading = docs.findIndex((l) => /^### 内置 \d+ 个 MCP 工具/.test(l));
    const registrations = code.flatMap((l, i) => (/^\s*server\.registerTool\($/.test(l) ? [i + 1] : []));
    assert.ok(heading >= 0 && registrations.length);
    const counts = {
      implementation: registrations.length,
      documentation: Number(docs[heading].match(/\d+/)[0]),
    };
    const reviews = [];
    for (const [title, n] of Object.entries(counts)) {
      const result = await vault.compile([{ kind: "text", title, value: "当前 " + topic + "：" + n }], {
        autoMergeClean: true,
        runtime: { provider: "local-heuristic", language: "zh" },
      });
      for (const p of result.heldForReview) {
        reviews.push({ title, beforeApproval: recallKnowledge(vault, topic, "api", { details: true }).topics[0]?.status });
        // Human decision simulated: each correctly transcribed source is
        // accepted even if it disagrees with the other one.
        vault.acceptProposal(p.id);
      }
    }
    if (sha === start) {
      const lesson = proposeLesson(vault, {
        topic,
        solution: "按首版清单校验六个工具",
        verification: "文档与注册数相同",
        evidence: Object.keys(counts),
      });
      vault.acceptProposal(lesson.id);
    }
    const {
      topics: [observed],
      lessons,
      stale,
      past,
    } = recallKnowledge(vault, topic, "api", { details: true });
    const agree = counts.implementation === counts.documentation;
    assert.equal(observed.status, agree ? "current" : "conflict");
    assert.equal(observed.current, agree ? String(counts.implementation) : undefined);
    const pack = buildContextPack(vault, { task: topic, mode: "brief", language: "zh" });
    if (!agree) assert.doesNotMatch(pack.content, /数量 = \d/);
    if (counts.implementation !== 6) {
      assert.equal(stale.length, 1);
      assert.doesNotMatch(pack.content, /按首版/);
    }
    rows.push({
      sha,
      counts,
      registrationLines: registrations,
      readmeLine: heading + 1,
      reviews,
      status: observed.status,
      current: observed.current ?? null,
      lessons: lessons.length,
      stale: stale.length,
      past: past.map((e) => e.value),
      pack: pack.content.trim(),
    });
  }
  assert.ok(rows.some((r) => r.status === "conflict"));
  console.log(JSON.stringify(rows, null, 2));
} finally {
  vault.close();
  fs.rmSync(root, { force: true, recursive: true });
}
