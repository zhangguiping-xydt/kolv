import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { redactSecrets } from "./memory-distiller.js";
import { parseDeclaration, tracePageCalls } from "./source-calls.js";
import { isLocationSource, LOCATION_TAG } from "./source-locations.js";
import type { WikiPage } from "./types.js";
import type { KolvVault } from "./vault.js";

export type Change = { parent: string; subject: string; files: string[] };
type Item = { terms: string[]; files: string[] };
type History = { version: 1; salt: string; items: Item[] };

export function localGit(root: string, args: string[], input?: string) {
  const result = spawnSync(
    "git",
    ["--no-pager", "--no-replace-objects", "-c", "core.fsmonitor=false", "-C", root, ...args],
    {
      env: {
        PATH: process.env.PATH,
        SYSTEMROOT: process.env.SYSTEMROOT,
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: os.devNull,
        GIT_NO_LAZY_FETCH: "1",
        GIT_ALLOW_PROTOCOL: "",
        GIT_OPTIONAL_LOCKS: "0",
        GIT_TERMINAL_PROMPT: "0",
      },
      input,
      timeout: 20000,
      maxBuffer: 32 * 1024 * 1024,
    },
  );
  if (result.status !== 0 || result.error) throw new Error("Cannot read bounded local Git history.");
  return result.stdout;
}

// Read only the first-parent sequence. Keep titles and unencoded paths in
// memory, never in an index, diagnostic or model request.
export function readChanges(root: string, limit = 500): Change[] {
  if (!Number.isInteger(limit) || limit < 1 || limit > 2000) throw new RangeError("Expected 1..2000 commits");
  if (
    !fs.existsSync(path.join(root, ".git")) ||
    localGit(root, ["rev-parse", "--show-prefix"]).toString().trim()
  )
    throw new Error("Expected a Git project root");
  const log = localGit(root, [
    "log",
    "--first-parent",
    "--no-merges",
    "--no-renames",
    "--no-ext-diff",
    "--no-textconv",
    "--name-only",
    "-z",
    "--format=%x00KOLV%x00%P%x00%s",
    "-n",
    String(limit),
    "HEAD",
    "--",
  ]).toString();
  const changes: Change[] = [];
  for (const block of log.split("\0KOLV\0").slice(1).reverse()) {
    const [parent, subject, ...paths] = block.split("\0");
    if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(parent) || !subject) continue;
    const files = paths.map((p) => p.replace(/^\n/, "")).filter(isLocationSource);
    if (!files.length || files.length > 12) continue;
    changes.push({ parent, subject: redactSecrets(subject.slice(0, 512)), files });
  }
  return changes;
}

const filler = new Set(
  "the and for with from into when are fix fixes fixed feat chore refactor update add support remove change improve test docs 修复 优化 增加 新增 支持 调整 更新 完善 修改 删除 问题 功能 相关 处理".split(
    " ",
  ),
);
function features(text: string) {
  const bag = new Set<string>();
  const clean = text
    .slice(0, 512)
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase();
  for (const [token] of clean.matchAll(/[a-z][a-z\d]{2,39}|[\p{Script=Han}]{2,}/gu)) {
    if (/^[a-z]/.test(token)) {
      if (!filler.has(token)) bag.add(token);
    } else
      for (let i = 1; i < token.length; i++) {
        const pair = token.slice(i - 1, i + 1);
        if (!filler.has(pair)) bag.add(pair);
      }
  }
  return [...bag].slice(0, 64);
}
function digest(salt: string, kind: string, value: string) {
  return createHmac("sha256", salt).update(kind).update("\0").update(value).digest("hex").slice(0, 32);
}

export function makeHistory(
  changes: Change[],
  eligible: Set<string>,
  salt = randomBytes(24).toString("hex"),
): History {
  const items: Item[] = [];
  for (const change of changes) {
    const files = change.files.filter((f) => eligible.has(f)).map((f) => digest(salt, "file", f));
    if (!files.length) continue;
    const terms = features(change.subject).map((t) => digest(salt, "term", t));
    if (terms.length) items.push({ terms, files });
  }
  return { version: 1, salt, items };
}

// Vote for files touched by the most similar prior changes. A file name is
// returned only through the current allowlist, never from the stored payload.
export function rankHistory(history: History, eligible: Set<string>, task: string) {
  const { items, salt } = history;
  const query = new Set(features(task).map((t) => digest(salt, "term", t)));
  if (!query.size) return [];
  const frequency = new Map<string, number>();
  for (const item of items)
    for (const term of item.terms) frequency.set(term, (frequency.get(term) ?? 0) + 1);
  const similar = items
    .map(({ terms, files }, i) => {
      const overlap = terms.filter((t) => query.has(t));
      const score = overlap.reduce((n, t) => n + Math.log(1 + (items.length + 1) / frequency.get(t)!), 0);
      return { files, i, score: score / Math.sqrt(query.size * terms.length) };
    })
    .filter((row) => row.score >= 0.25)
    .sort((a, b) => b.score - a.score || b.i - a.i)
    .slice(0, 8);
  const votes = new Map<string, number>();
  for (const { files, score } of similar)
    for (const file of files) votes.set(file, (votes.get(file) ?? 0) + score ** 2 / Math.sqrt(files.length));
  if (!votes.size) return [];
  const allowed = new Map([...eligible].map((file) => [digest(salt, "file", file), file]));
  return [...votes]
    .filter(([key]) => allowed.has(key))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([key]) => allowed.get(key)!);
}

function cachePath(vault: KolvVault, root: string) {
  const dir = process.env.KOLV_HISTORY_HOME || path.join(os.homedir(), ".kolv", "history");
  if (!path.isAbsolute(dir)) throw new Error("Expected an absolute history directory");
  const key = createHash("sha256")
    .update(JSON.stringify([vault.rootDir, root]))
    .digest("hex");
  return path.join(dir, key + ".json");
}

function accepted(vault: KolvVault, pages: WikiPage[]) {
  const origins = new Set(vault.getCompiledSourceRoots());
  const selected = pages.filter((p) => p.tags.includes(LOCATION_TAG));
  if (selected.length !== 1) return;
  const roots = selected[0].sources.filter((root) => origins.has(root));
  if (roots.length !== 1) return;
  const files = new Set<string>();
  for (const line of selected[0].body.split("\n", 2056)) {
    const d = parseDeclaration(line);
    if (d) files.add(d.file);
  }
  return { root: roots[0], files };
}
export function learnProjectHistory(vault: KolvVault, project: string, limit = 500) {
  vault.refreshIfStale();
  const snapshot = accepted(vault, vault.listPages());
  if (!snapshot || snapshot.root !== path.resolve(project) || !snapshot.files.size)
    throw new Error("Expected one accepted codebase matching this Git root");
  const changes = readChanges(snapshot.root, limit);
  const history = makeHistory(changes, snapshot.files);
  const target = cachePath(vault, snapshot.root);
  fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
  const tmp = target + "." + randomUUID();
  try {
    fs.writeFileSync(tmp, JSON.stringify(history), { flag: "wx", mode: 0o600 });
    fs.renameSync(tmp, target);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
  return { changes: history.items.length, files: new Set(history.items.flatMap((item) => item.files)).size };
}

export function forgetProjectHistory(vault: KolvVault, project: string) {
  fs.rmSync(cachePath(vault, path.resolve(project)), { force: true });
}

export function coChangeFiles(history: History, eligible: Set<string>, seed: string) {
  const key = digest(history.salt, "file", seed);
  const weights = new Map<string, number>();
  for (const { files } of history.items) {
    if (!files.includes(key)) continue;
    for (const other of files)
      if (other !== key) weights.set(other, (weights.get(other) ?? 0) + 1 / (files.length - 1));
  }
  return [...eligible]
    .map((file) => ({ file, weight: weights.get(digest(history.salt, "file", file)) ?? 0 }))
    .filter((row) => row.weight > 0)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 3)
    .map((row) => row.file);
}

export function historyHints(vault: KolvVault, pages: WikiPage[], task: string, seed?: string) {
  try {
    const snapshot = accepted(vault, pages);
    if (!snapshot) return [];
    const target = cachePath(vault, snapshot.root);
    const stat = fs.lstatSync(target);
    if (!stat.isFile() || stat.size > 6_000_000) return [];
    const data = JSON.parse(fs.readFileSync(target, "utf8")) as History;
    if (
      data.version !== 1 ||
      typeof data.salt !== "string" ||
      !Array.isArray(data.items) ||
      data.items.length > 2000
    )
      return [];
    const ranked = seed ? coChangeFiles(data, snapshot.files, seed) : rankHistory(data, snapshot.files, task);
    return ranked.filter((file) => {
      const target = path.resolve(snapshot.root, file);
      try {
        return (
          fs.lstatSync(target).isFile() &&
          fs.realpathSync(target) === path.resolve(fs.realpathSync(snapshot.root), file)
        );
      } catch {
        return false;
      }
    });
  } catch {
    return [];
  }
}

export function traceSourceCalls(vault: KolvVault, location: string, depth = 2, useHistory = false) {
  if (!Number.isInteger(depth) || depth < 1 || depth > 3) throw new RangeError("Expected depth 1..3");
  vault.refreshIfStale();
  const pages = vault.listPages();
  const found = pages
    .filter((p) => p.tags.includes(LOCATION_TAG))
    .flatMap((p) => tracePageCalls(p, location, depth) ?? []);
  if (found.length !== 1) throw new Error("Missing or ambiguous location in accepted snapshots");
  if (!useHistory) return found[0];
  return { ...found[0], coChanges: historyHints(vault, pages, "", location.split(":")[0]) };
}

export function relatedProjectFiles(vault: KolvVault, task: string) {
  vault.refreshIfStale();
  return historyHints(vault, vault.listPages(), task);
}
