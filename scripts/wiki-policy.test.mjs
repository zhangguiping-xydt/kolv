import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { renderMap } from "./wiki.mjs";
import { decide, planSync, sourceId } from "./wiki-policy.mjs";

const cli = "packages/cli", core = "packages/core";
const main = cli + "/src/main.ts", server = cli + "/src/server.ts";
const index = core + "/src/index.ts", vault = core + "/src/vault.ts";
const a = "scripts/a.mjs", b = "scripts/b.mjs", c = "scripts/c.mjs";
const files = [main, server, index, vault, a, b, c];
const tracked = new Set(files);
function sample() {
  return {
    modules: [
      { key: cli, entrypoints: [main, server], filePaths: [main, server], dependsOn: [core] },
      { key: core, entrypoints: [index, vault], filePaths: [index, vault], dependsOn: [] },
      { key: "scripts", entrypoints: [a, b], entrypointKind: "ranked", filePaths: [a, b, c], dependsOn: [] },
    ],
    moduleEdges: [{ from: cli, to: core, files: [main, server] }],
    readingPath: [index, main].map((relPath, i) => ({ moduleKey: i ? cli : core, relPath })),
    manifests: ["package.json"],
  };
}
const reviewed = renderMap(sample(), tracked);
function check(data, previous, version = 1, options = {}) {
  return decide({
    reviewed, modules: data.modules, page: renderMap(data, tracked), previous,
    source: String(version).padStart(64, "0"), ...options,
  });
}

test("permutations of reading, entry and evidence lists never trigger a review", () => {
  const data = sample();
  assert.equal(check(data).kind, "unchanged");
  data.modules.forEach((m) => m.entrypoints.reverse());
  data.readingPath.reverse();
  data.moduleEdges[0].files.reverse();
  assert.equal(check(data).kind, "order");
  assert.equal(check(data, undefined, 2, { refresh: true }).changed, false);
});

test("source snapshots ignore edits outside the index and include manifests and paths", () => {
  const data = sample();
  const blobs = new Map(files.map((f) => [f, "original"]));
  const original = sourceId(data, blobs);
  blobs.set("README.md", "docs");
  data.modules.reverse();
  assert.equal(sourceId(data, blobs), original);
  blobs.set("package.json", "changed");
  assert.notEqual(sourceId(data, blobs), original);
  blobs.delete("package.json");
  blobs.set(main, "changed");
  assert.notEqual(sourceId(data, blobs), original);
});

test("a ranking fallback needs two distinct observations and emits once despite later reordering", () => {
  const data = sample();
  data.modules[2].entrypoints = [a, c];
  const first = check(data);
  assert.equal(first.kind, "recommendation");
  assert.equal(first.changed, false);
  const rerun = check(data, first.state);
  assert.equal(rerun.observations, 1);
  assert.equal(rerun.changed, false);
  data.readingPath.reverse();
  const second = check(data, rerun.state, 2);
  assert.equal(second.observations, 2);
  assert.equal(second.changed, true);
  data.modules[2].entrypoints.reverse();
  const repeat = check(data, second.state, 3);
  assert.equal(repeat.duplicate, true);
  assert.equal(repeat.changed, false);
  assert.equal(check(data, repeat.state, 4, { refresh: true }).changed, true);
  const accepted = check(data, repeat.state, 4, { reviewed: renderMap(data, tracked) });
  assert.deepEqual(accepted.state, {});
});

test("a different recommendation or a reversion starts a fresh observation window", () => {
  const data = sample();
  data.readingPath[0].relPath = vault;
  const first = check(data);
  assert.equal(first.kind, "recommendation");
  const other = sample();
  other.modules[2].entrypoints = [c, b];
  const next = check(other, first.state, 2);
  assert.equal(next.changed, false);
  assert.equal(check(data, next.state, 3).changed, false);
  const reset = check(sample(), next.state, 3);
  assert.deepEqual(reset.state, {});
  assert.equal(check(other, reset.state, 4).changed, false);
});

test("edges, evidence, named entries, removed links and unfamiliar edits bypass the wait", () => {
  const withoutEdge = sample();
  withoutEdge.modules[0].dependsOn = [];
  withoutEdge.moduleEdges = [];
  const removed = check(withoutEdge);
  assert.equal(removed.changed, true);
  assert.equal(removed.removed, 1);
  const added = check(sample(), removed.state, 2, { reviewed: renderMap(withoutEdge, tracked) });
  assert.equal(added.changed, true);
  assert.equal(added.added, 1);
  const data = sample();
  data.moduleEdges[0].files.pop();
  const evidence = check(data);
  assert.equal(evidence.changed, true);
  data.readingPath.reverse();
  assert.equal(check(data, evidence.state, 2).changed, false);
  data.moduleEdges[0].files = [server];
  assert.equal(check(data, evidence.state, 3).changed, true);
  const entry = sample();
  entry.modules[0].entrypoints.pop();
  assert.equal(check(entry).changed, true);
  const stale = sample();
  stale.modules[2].filePaths = [a, c];
  stale.modules[2].entrypoints = [a, c];
  assert.equal(check(stale).stale, 1);
  assert.equal(check(stale).changed, true);
  assert.equal(check(sample(), undefined, 1, { reviewed: reviewed + "Unexpected format" }).changed, true);
});

test("runner state is compact, recoverable and separate from the exact upload digest", (t) => {
  const temp = mkdtempSync(join(tmpdir(), "kolv-wiki-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const env = { RUNNER_TEMP: temp, GITHUB_OUTPUT: join(temp, "out"), GITHUB_STEP_SUMMARY: join(temp, "summary") };
  const cache = join(temp, "kolv-wiki-state.json");
  writeFileSync(cache, "{interrupted");
  const page = renderMap(sample(), tracked);
  const blobs = new Map(files.map((file) => [file, "fixture"]));
  const run = () => planSync(page, sample(), blobs, env);
  assert.equal(run().changed, true);
  const digest = createHash("sha256").update(page).digest("hex");
  assert.equal(readFileSync(join(temp, "code-map.md"), "utf8"), page);
  assert.match(readFileSync(env.GITHUB_OUTPUT, "utf8"), new RegExp("digest=" + digest));
  assert.match(readFileSync(cache, "utf8"), /^\{"key":"[0-9a-f]{64}","source":"[0-9a-f]{64}","notified":true\}$/);
  assert.equal(run().changed, false);
  assert.match(readFileSync(env.GITHUB_STEP_SUMMARY, "utf8"), /Already reported/);
});
