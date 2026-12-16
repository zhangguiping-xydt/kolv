// Smoke-test the local release artifacts in a clean consumer, outside the workspace.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-first-"));
try {
  for (const name of ["core", "mcp", "cli"]) {
    execFileSync("pnpm", ["pack", "--pack-destination", root], { cwd: "packages/" + name });
  }
  const packages = fs.readdirSync(root).filter(file => file.endsWith(".tgz")).map(file => path.join(root, file));
  assert.equal(packages.length, 3);
  fs.writeFileSync(path.join(root, "package.json"), '{"private":true}');
  const project = path.join(root, "shop");
  fs.mkdirSync(project);
  execFileSync("git", ["init", "--quiet"], { cwd: project });
  fs.writeFileSync(path.join(project, "orders.js"), "export function normalizeOrder(order) { return order.trim(); }\n");
  const start = performance.now();
  execFileSync("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund", "--prefer-offline", ...packages], { cwd: root });
  const installed = performance.now();
  const cli = (...args) => execFileSync(path.join(root, "node_modules/.bin/kolv"), args, {
    cwd: project, encoding: "utf8",
  });
  cli("attach", ".", "--provider", "local-heuristic");
  const attached = performance.now();
  const hint = cli("pack", "Where is normalizeOrder?", "--mode", "brief", "--retrieval", "lexical", "--vault", ".wiki");
  assert.match(hint, /orders\.js:1.*normalizeOrder/);
  const done = performance.now();
  const ms = { install: installed - start, attach: attached - installed, lookup: done - attached, total: done - start };
  const report = JSON.stringify(ms, (_, n) => typeof n === "number" ? Math.round(n) : n);
  console.log(report);
  if (process.env.GITHUB_STEP_SUMMARY)
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, "### First useful hint in milliseconds\n\n    " + report + "\n");
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
