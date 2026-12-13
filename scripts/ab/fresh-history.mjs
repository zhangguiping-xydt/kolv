// A mapping generated after model installation. The only copy of each link
// is in Git history. Use a real compiled project and the installed CPU model.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { randomBytes, randomInt, createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import {
  KolvVault,
  indexSourceSemantics,
  learnProjectHistory,
  relatedProjectFiles,
  forgetProjectHistory,
  buildContextPackAsync,
} from "../../packages/core/dist/index.js";
const root = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-blind-"));
const repo = path.join(root, "project");
process.env.KOLV_HISTORY_HOME = path.join(root, "history");
fs.mkdirSync(repo);
const vault = new KolvVault(path.join(root, "vault"));
const home = process.env.KOLV_MODEL_HOME || path.join(os.homedir(), ".kolv/minilm");
const cache = path.join(home, "indexes", createHash("sha256").update(vault.rootDir).digest("hex") + ".bin");
const token = () =>
  "x" +
  randomBytes(12)
    .toString("hex")
    .replace(/\d/g, (c) => String.fromCharCode(103 + Number(c)));
const git = (...args) =>
  execFileSync(
    "git",
    [
      "-c",
      "user.email=example@example.invalid",
      "-c",
      "user.name=Sample",
      "-c",
      "commit.gpgsign=false",
      "-c",
      "core.hooksPath=" + path.join(root, "no-hooks"),
      ...args,
    ],
    {
      cwd: repo,
      env: {
        PATH: process.env.PATH,
        SYSTEMROOT: process.env.SYSTEMROOT,
        GIT_CONFIG_GLOBAL: os.devNull,
        GIT_CONFIG_NOSYSTEM: "1",
      },
      stdio: "pipe",
    },
  );
const tasks = Array.from({ length: 64 }, () => ({
  file: token() + ".py",
  symbol: token(),
  code: token(),
  negative: token(),
}));
const stats = () => ({ asked: 0, answered: 0, hit: 0 });
const result = { without: stats(), withHistory: stats(), historyOnly: stats(), unseenHistoryHints: 0 };
try {
  git("init", "-q");
  for (const item of tasks)
    fs.writeFileSync(path.join(repo, item.file), "def " + item.symbol + "(): return 0\n");
  git("add", ".");
  git("commit", "-m", "initial");
  const order = [...tasks];
  for (let i = order.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  for (const item of order) {
    fs.writeFileSync(path.join(repo, item.file), "def " + item.symbol + "(): return 1\n");
    git("add", item.file);
    git("commit", "-m", item.code);
  }
  vault.init({ schema: "codebase", autoGitCommit: false });
  await vault.compile([{ kind: "codebase", value: repo }], {
    runtime: { provider: "local-heuristic" },
    autoMergeClean: true,
  });
  const index = await indexSourceSemantics(vault);
  assert.equal(index.declarations, 64);
  result.model = index.model;
  result.learned = learnProjectHistory(vault, repo);
  assert.equal(result.learned.files, 64);
  for (const [i, { file, code, negative }] of tasks.entries()) {
    const task = "复核 " + code + " 的业务规则";
    const check = (stats, files) => {
      stats.asked++;
      stats.answered += +(files.length > 0);
      stats.hit += +files.includes(file);
    };
    for (const useHistory of [i % 2 === 0, i % 2 !== 0]) {
      const pack = await buildContextPackAsync(vault, {
        task,
        mode: "brief",
        useHistory,
        retrieval: "semantic",
      });
      assert.equal(pack.retrieval, "semantic");
      const files = tasks.filter((t) => pack.content.includes(t.file)).map((t) => t.file);
      assert(files.length <= 3);
      check(useHistory ? result.withHistory : result.without, files);
    }
    check(result.historyOnly, relatedProjectFiles(vault, task));
    result.unseenHistoryHints += +(relatedProjectFiles(vault, "复核 " + negative + " 的业务规则").length > 0);
  }
  assert.equal(result.withHistory.hit, 64);
  assert.equal(result.unseenHistoryHints, 0);
  forgetProjectHistory(vault, repo);
  assert.deepEqual(relatedProjectFiles(vault, tasks[0].code), []);
  console.log(JSON.stringify(result, null, 2));
} finally {
  vault.close();
  fs.rmSync(cache, { force: true });
  fs.rmSync(root, { recursive: true, force: true });
}
