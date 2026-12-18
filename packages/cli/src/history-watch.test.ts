import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { KolvVault, relatedProjectFiles } from "@kolv/core";

test("watch picks up a later commit without a second source edit and respects forget-history", { timeout: 30000 }, async t => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kolv-commit-watch-")));
  const project = path.join(dir, "repo");
  fs.mkdirSync(project);
  const old = process.env.KOLV_HISTORY_HOME;
  process.env.KOLV_HISTORY_HOME = path.join(dir, "private");
  const vault = new KolvVault(path.join(dir, "vault"));
  const cli = fileURLToPath(new URL("index.js", import.meta.url));
  const run = (...args: string[]) => execFileSync(process.execPath, [cli, ...args, "--vault", vault.rootDir],
    { cwd: project, encoding: "utf8", stdio: "pipe" });
  const git = (...args: string[]) => execFileSync("git", ["-c", "core.hooksPath=" + path.join(dir, "none"),
    "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", ...args],
    { cwd: project, stdio: "pipe" });
  const stage = (n: number) => {
    fs.writeFileSync(path.join(project, "settings.py"), "LIMIT = " + n);
    git("add", ".");
  };
  t.after(() => {
    if (old === undefined) delete process.env.KOLV_HISTORY_HOME;
    else process.env.KOLV_HISTORY_HOME = old;
    vault.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  git("init", "-q", "--template=");
  stage(1);
  git("commit", "-m", "initial");
  vault.init({ autoGitCommit: false, schema: "codebase" });
  await vault.compile([{ kind: "codebase", value: project }], {
    autoMergeClean: true, runtime: { provider: "local-heuristic" },
  });
  run("learn-history", ".", "--auto-refresh", "--commits", "5");
  stage(2);
  const child = spawn(process.execPath, [cli, "watch", ".", "--vault", vault.rootDir],
    { cwd: project, stdio: ["ignore", "pipe", "inherit"] });
  const exited = once(child, "exit");
  try {
    const lines = createInterface({ input: child.stdout });
    for await (const line of lines) {
      if (line.includes("initial sync")) break;
    }
    assert.equal(child.exitCode, null);
    const task = "invoice rounding";
    assert.deepEqual(relatedProjectFiles(vault, task), []);
    git("commit", "-m", task);
    for (let i = 0; i < 100 && !relatedProjectFiles(vault, task).length; i++)
      await new Promise(resolve => setTimeout(resolve, 50));
    assert.deepEqual(relatedProjectFiles(vault, task), ["settings.py"]);
    // Revocation is keyed by path, even if the vault has since moved.
    vault.close();
    fs.renameSync(vault.rootDir, path.join(dir, "moved"));
    run("forget-history", ".");
    assert.ok(!fs.existsSync(vault.rootDir));
    assert.deepEqual(fs.readdirSync(process.env.KOLV_HISTORY_HOME), []);
    fs.renameSync(path.join(dir, "moved"), vault.rootDir);
    assert.deepEqual(relatedProjectFiles(vault, task), []);
  } finally {
    child.kill();
    await exited;
  }
});
