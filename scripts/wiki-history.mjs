import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { analyzeCodebaseDeep } from "../packages/core/dist/index.js";
import { renderMap } from "./wiki.mjs";
import { referenceGraph, verifyGraph } from "./wiki-check.mjs";

// The original observation window. Pin both ends so a shallow history never
// silently shrinks the denominator. Only the current analyzer is executed.
const newest = "969f7cf72b707ad913620ec8ce92e8caf6e18326";
const oldest = "728b6f29f0ec03def8cbbb20870f6b848c93e9dc";
const git = (...args) => execFileSync("git", args, { maxBuffer: 16 * 1024 * 1024 });
const revisions = git("rev-list", "--first-parent", "-15", newest).toString().trim().split("\n");
assert.equal(revisions.length, 15, "Full Kolv history is required");
assert.equal(revisions.at(-1), oldest);
const expected = [
  "packages/cli -> packages/core",
  "packages/cli -> packages/mcp",
  "packages/mcp -> packages/core",
];

for (const revision of revisions.reverse()) {
  const root = mkdtempSync(join(tmpdir(), "kolv-history-"));
  try {
    // Only extract the pinned workspace, without touching the checkout,
    // installing old dependencies or running any old package scripts.
    const archive = git("archive", "--format=tar", revision, "package.json", "packages");
    execFileSync("tar", ["-xf", "-", "-C", root], { input: archive });
    const files = git("ls-tree", "-r", "-z", revision, "--", "packages").toString().split("\0");
    const tracked = new Set(files.filter((s) => /^100(?:644|755) /.test(s)).map((s) => s.split("\t")[1]));
    const graph = await referenceGraph(root, tracked);
    assert.deepEqual([...graph.edges.keys()].sort(), expected);
    assert.equal(graph.edges.get(expected[0]).size, 2, "Both CLI files must import Core");
    const analysis = analyzeCodebaseDeep(root, "Kolv");
    const result = verifyGraph(graph, analysis, renderMap(analysis, tracked));
    console.log(revision.slice(0, 7), result);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
