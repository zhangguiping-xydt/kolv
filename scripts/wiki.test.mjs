import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { renderMap, trackedSources } from "./wiki.mjs";
import { referenceGraph, verifyGraph } from "./wiki-check.mjs";
import { analyzeCodebaseDeep } from "../packages/core/dist/index.js";

const entry = "packages/core/src/index.ts";
const main = "packages/cli/src/main.ts";
const tracked = new Set([entry, main]);
function sample() {
  return {
    modules: [
      { key: "packages/cli", entrypoints: [main], dependsOn: ["packages/core"] },
      { key: "packages/core", entrypoints: [entry], dependsOn: [] },
    ],
    readingPath: [{ moduleKey: "packages/core", relPath: entry }],
  };
}

test("only selected paths and resolved module relations reach the public map", () => {
  const data = sample();
  const initial = renderMap(data, tracked);
  assert.ok(initial.includes("](../" + entry + ")"));
  assert.ok(initial.includes('packages_cli["packages/cli"] --> packages_core["packages/core"]'));
  const local = "LOCAL_ONLY";
  Object.assign(data, {
    rootPath: "/home/runner/work/" + local,
    recentCommits: [local],
    sourceLocations: [local],
    readmeExcerpt: local,
    quickStartExcerpt: local,
    updatedAt: new Date().toISOString(),
  });
  data.modules[0].exports = [local];
  data.modules[0].dependsOn.push(local);
  data.modules.push({ key: local, entrypoints: [local], dependsOn: [] });
  data.modules.reverse();
  data.readingPath[0].reason = local;
  assert.equal(renderMap(data, tracked), initial);
  data.modules.find((m) => m.key === "packages/cli").dependsOn = [];
  const changed = renderMap(data, tracked);
  assert.notEqual(changed, initial);
  assert.doesNotMatch(changed, /LOCAL_ONLY|mermaid/);
});

test("reject untracked files, private paths and malformed links without quoting the input", () => {
  for (const file of [
    "/home/runner/work/project/file.ts",
    "C:\\work\\app.ts",
    "packages/core/../notes.ts",
    "packages/core/.kolv/notes.ts",
    "packages/core/src/not-public.md",
    "packages/cli/src/wrong.ts",
    "packages/core/src/not a link).ts",
    "packages/core/src/invalid\nlink.ts",
    "packages/core/src/192.168.10.10.ts",
    "packages/core/src/sk-" + "x".repeat(24) + ".ts",
  ]) {
    const data = sample();
    data.readingPath[0].relPath = file;
    assert.throws(() => renderMap(data, new Set([...tracked, file])), {
      message: "Refusing to publish a non-public source path",
    });
  }
  assert.throws(() => renderMap(sample(), new Set([entry])), /non-public/);
  assert.throws(() => renderMap({ modules: [], readingPath: [] }, tracked), /Incomplete/);
});

test("the Git index excludes untracked files and symbolic links", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "kolv-map-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd, stdio: "pipe" });
  git("init", "-q");
  writeFileSync(join(cwd, "regular.ts"), "export const value = 1");
  writeFileSync(join(cwd, "local.ts"), "private");
  git("add", "regular.ts");
  if (process.platform !== "win32") {
    symlinkSync("local.ts", join(cwd, "link.ts"));
    git("add", "link.ts");
  }
  assert.deepEqual([...trackedSources(cwd)], ["regular.ts"]);
});

test("render a real map with tracked, navigable links and no vault metadata", () => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const tracked = trackedSources(root);
  const page = execFileSync(process.execPath, ["scripts/wiki.mjs"], { cwd: root, encoding: "utf8" });
  const paths = Array.from(page.matchAll(/\]\(\.\.\/([^)]+)\)/g), (m) => m[1]);
  assert.ok(paths.includes(entry));
  for (const path of paths) assert.ok(tracked.has(path));
  assert.doesNotMatch(page, /updatedAt|kolvHash|\.wiki\/|\.kolv\/|\/home\/|https?:\/\//);
});

test("an independent grammar rejects missing, spurious or misattributed package evidence", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "kolv-proof-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const paths = new Set();
  function add(file, text) {
    paths.add(file);
    writeFileSync(join(root, file), text);
  }
  for (const mod of ["cli", "core"]) {
    mkdirSync(join(root, "packages", mod, "src"), { recursive: true });
    add("packages/" + mod + "/package.json", JSON.stringify({ name: "@sample/" + mod }));
  }
  add(entry, "export const value = 1;");
  add(main, [
    "import {", ...Array.from({ length: 90 }, (_, i) => "  item" + i + ","),
    '  value as v, } from "@sample/core";',
    'export * from "@sample/core/api";',
    'const ignored = "require(\'@sample/cli\')";',
  ].join("\n"));
  const other = "packages/cli/src/worker.cjs";
  add(other, 'module.exports = require("@sample/core");');
  add("packages/core/src/setup.test.ts", 'import "@sample/cli";');
  const ref = await referenceGraph(root, paths);
  const analysis = analyzeCodebaseDeep(root, "Workspace");
  const page = renderMap(analysis, paths);
  const check = (input = analysis, output = page) => verifyGraph(ref, input, output);
  assert.deepEqual(check(), { files: 3, edges: 1, sites: 2 });
  function corrupt(change, reason) {
    const copy = structuredClone(analysis);
    change(copy);
    assert.throws(() => check(copy), reason);
  }
  corrupt((data) => data.moduleEdges[0].files.pop(), /Import evidence.*1 missing/);
  corrupt((data) => data.moduleEdges[0].files.push(entry), /Import evidence.*1 extra/);
  corrupt((data) => data.modules.find((m) => m.key === "packages/core").dependsOn.push("packages/cli"), /Forward/);
  corrupt((data) => data.modules.find((m) => m.key === "packages/core").dependedBy.pop(), /Reverse/);
  corrupt((data) => data.modules[0].filePaths.splice(0, 1, "packages/cli/wrong.ts"), /coverage/);
  assert.throws(() => check(analysis, page.replace(" --> ", " ... ")), /Published graph/);
  assert.throws(() => check(analysis, page.replaceAll(other, main)), /Published sources/);
  add(main, 'import { broken from "@sample/core"');
  await assert.rejects(referenceGraph(root, paths), /could not verify/);
});
