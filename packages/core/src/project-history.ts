import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFile, spawnSync } from "node:child_process";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { DatabaseSync } from "node:sqlite";
import { snapshot } from "./lesson-code.js";
import { redactSecrets } from "./memory-distiller.js";
import { parseDeclaration, tracePageCalls } from "./source-calls.js";
import { isLocationSource, LOCATION_TAG, MAX_FILE_PATHS, MAX_SOURCE_LOCATIONS } from "./source-locations.js";
import type { WikiPage } from "./types.js";
import type { KolvVault } from "./vault.js";

export type Change = { parent: string; subject: string; files: string[] };
type Item = { terms: string[]; files: string[] };
type History = { version: 1; salt: string; items: Item[] };

const gitArgs = (root: string, args: string[]) =>
  ["--no-pager", "--no-replace-objects", "-c", "core.fsmonitor=false", "-C", root, ...args];
const gitOptions = () => ({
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
  timeout: 20000,
  maxBuffer: 32 * 1024 * 1024,
});

export function localGit(root: string, args: string[], input?: string) {
  const result = spawnSync("git", gitArgs(root, args), { ...gitOptions(), input });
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
  return parseChanges(localGit(root, logArgs(limit, "HEAD")).toString());
}

function logArgs(limit: number, revision: string) {
  return [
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
    revision,
    "--",
  ];
}

function parseChanges(log: string) {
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
export function rankHistory(
  history: History, eligible: Set<string>, task: string, acceptFile?: (file: string) => boolean,
) {
  const { items, salt } = history;
  const query = new Set(features(task).map((t) => digest(salt, "term", t)));
  if (query.size < 2) return [];
  const frequency = new Map<string, number>();
  for (const item of items)
    for (const term of item.terms) frequency.set(term, (frequency.get(term) ?? 0) + 1);
  const similar = items
    .map(({ terms, files }, i) => {
      const overlap = terms.filter((t) => query.has(t));
      // IDF can give one incidental word a large score in a big history.
      // Require two distinct features, even for a very short task.
      if (overlap.length < 2) return { files, i, score: 0 };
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
  // Check live paths in rank order so a stale path never consumes a slot.
  const result: string[] = [];
  for (const [key] of [...votes].sort((a, b) => b[1] - a[1])) {
    const file = allowed.get(key);
    if (file && (!acceptFile || acceptFile(file))) result.push(file);
    if (result.length === 3) break;
  }
  return result;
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
  const body = selected[0].body;
  for (const line of body.split("\n", MAX_SOURCE_LOCATIONS + 8)) {
    const d = parseDeclaration(line);
    if (d) files.add(d.file);
  }
  // File-only records follow any call edges. Keep the declaration parser
  // separate so a path never grants a source preview or a call graph edge.
  let remaining = MAX_FILE_PATHS;
  for (const [, file] of body.matchAll(/^- File: \x60([^\x60\r\n]{1,360})\x60$/gm)) {
    if (remaining-- === 0) break;
    if (isLocationSource(file) && !path.isAbsolute(file) && path.posix.normalize(file) === file)
      files.add(file);
  }
  return { root: roots[0], files, page: selected[0] };
}
export function learnProjectHistory(
  vault: KolvVault, project: string, limit = 500, options: { autoRefresh?: boolean } = {},
) {
  vault.refreshIfStale();
  const snapshot = accepted(vault, vault.listPages());
  if (!snapshot || snapshot.root !== path.resolve(project) || !snapshot.files.size)
    throw new Error("Expected one accepted codebase matching this Git root");
  if (!Number.isInteger(limit) || limit < 1 || limit > 2000) throw new RangeError("Expected 1..2000 commits");
  const identity = options.autoRefresh ? repositoryIdentity(snapshot.root) : undefined;
  const head = identity && parseHead(localGit(snapshot.root, headArgs).toString());
  const changes = head
    ? parseChanges(localGit(snapshot.root, logArgs(limit, head)).toString())
    : readChanges(snapshot.root, limit);
  const history = makeHistory(changes, snapshot.files);
  const target = cachePath(vault, snapshot.root);
  fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
  if (identity && head) {
    enableRefresh(target, identity, limit, head, snapshot.files, history);
  } else {
    writeOnce(target, history);
    fs.rmSync(target + ".auto", { force: true });
  }
  return { changes: history.items.length, files: new Set(history.items.flatMap((item) => item.files)).size };
}

function writeOnce(target: string, history: History) {
  const tmp = target + "." + randomUUID();
  try {
    fs.writeFileSync(tmp, JSON.stringify(history), { flag: "wx", mode: 0o600 });
    fs.renameSync(tmp, target);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

export function forgetProjectHistory(vault: KolvVault, project: string) {
  const target = cachePath(vault, path.resolve(project));
  if (fs.existsSync(target + ".auto")) {
    try {
      // An in-flight writer can only update an existing grant. Clear it
      // before unlinking, even if removing the file itself later fails.
      withStore(target, false, db => db.exec("DELETE FROM history"));
    } catch {
      // A damaged store can still be removed. Propagate unlink failures.
    }
    fs.rmSync(target + ".auto", { force: true });
  }
  fs.rmSync(target, { force: true });
}

// Only an explicit opt-in creates this private file. Never infer permission
// from a compiled wiki, a checked-in setting or an old one-shot JSON cache.
type Snapshot = NonNullable<ReturnType<typeof accepted>>;
type Grant = { revision: string; identity: string; depth: number; scope: string; stamp: string };
const headArgs = ["rev-parse", "--show-prefix", "--verify", "HEAD^{commit}"];
function parseHead(output: string) {
  const id = /^\r?\n([a-f0-9]{40}|[a-f0-9]{64})\s*$/.exec(output)?.[1];
  if (!id) throw new Error("Expected a Git project root with a commit");
  return id;
}

function hash(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
function repositoryIdentity(root: string) {
  const marker = path.join(root, ".git");
  const stat = fs.lstatSync(marker);
  if (!stat.isDirectory() && !stat.isFile()) throw new Error("Expected a Git project root");
  // A worktree gitdir pointer may change without the project path changing.
  const pointer = stat.isFile() && stat.size <= 4096 ? fs.readFileSync(marker, "utf8") : "";
  return hash([fs.realpathSync(root), stat.dev, stat.ino, pointer]);
}
const scopeOf = (files: Set<string>) => hash([...files].sort());
const stampOf = (head: string, scope: string, depth: number) => hash(["history-v1", head, scope, depth]);

function withStore<T>(target: string, readOnly: boolean, run: (db: DatabaseSync) => T) {
  const file = target + ".auto";
  if (!fs.lstatSync(file).isFile()) throw new Error("Expected a private history store");
  const db = new DatabaseSync(file, { readOnly });
  try {
    return run(db);
  } finally {
    db.close();
  }
}

function enableRefresh(target: string, identity: string, depth: number, head: string, files: Set<string>, data: History) {
  const scope = scopeOf(files);
  const temp = target + "." + randomUUID();
  const payload = JSON.stringify(data);
  try {
    fs.writeFileSync(temp + ".auto", "", { mode: 0o600, flag: "wx" });
    withStore(temp, false, db => {
      db.exec(`CREATE TABLE history (id INTEGER PRIMARY KEY, revision TEXT, identity TEXT,
        depth INTEGER, scope TEXT, stamp TEXT, payload TEXT, checksum TEXT)`);
      db.prepare("INSERT INTO history VALUES(1,?,?,?,?,?,?,?)")
        .run(randomUUID(), identity, depth, scope, stampOf(head, scope, depth), payload, hash(payload));
    });
    fs.rmSync(target, { force: true });
    fs.renameSync(temp + ".auto", target + ".auto");
  } finally {
    fs.rmSync(temp + ".auto", { force: true });
  }
}

function historyData(target: string, snapshot: Snapshot): History | undefined {
  if (fs.existsSync(target + ".auto")) {
    return withStore(target, true, db => {
      const row = db.prepare("SELECT payload,checksum FROM history WHERE id=1 AND identity=? AND scope=? AND stamp<>'' AND length(payload)<=6000000")
        .get(repositoryIdentity(snapshot.root), scopeOf(snapshot.files));
      if (typeof row?.payload === "string" && row.checksum === hash(row.payload)) return JSON.parse(row.payload);
    });
  }
  const stat = fs.lstatSync(target);
  if (stat.isFile() && stat.size <= 6_000_000) return JSON.parse(fs.readFileSync(target, "utf8"));
}

const gitAsync = promisify(execFile);
async function rebuild(target: string, snapshot: Snapshot) {
  const { root, files } = snapshot;
  const grant = withStore(target, true, db => db.prepare(
    "SELECT revision,identity,depth,scope,stamp FROM history WHERE id=1"
  ).get() as Grant | undefined);
  if (!grant || !Number.isInteger(grant.depth) || grant.depth < 1 || grant.depth > 2000) return;
  const run = async (args: string[]) => (await gitAsync("git", gitArgs(root, args), gitOptions())).stdout;
  try {
    if (grant.identity !== repositoryIdentity(root)) return;
    const head = parseHead(await run(headArgs));
    const scope = scopeOf(files);
    const stamp = stampOf(head, scope, grant.depth);
    if (stamp === grant.stamp && historyData(target, snapshot)) return;
    // Pin the object read to the checked revision. Do not publish after a
    // concurrent checkout, replacement, refresh, or revocation.
    if (!withStore(target, true, db => db.prepare(
      "SELECT 1 FROM history WHERE id=1 AND revision=?"
    ).get(grant.revision))) return;
    const data = makeHistory(parseChanges(await run(logArgs(grant.depth, head))), files);
    if (grant.identity !== repositoryIdentity(root) || head !== parseHead(await run(headArgs)))
      throw new Error("Project changed during history refresh");
    // The vault may have closed while Git was running. Recheck the exact
    // accepted revision on disk without reopening the vault or its index.
    if (fs.readFileSync(snapshot.page.path, "utf8") !== snapshot.page.rawMarkdown) return;
    const payload = JSON.stringify(data);
    withStore(target, false, db => db.prepare(
      "UPDATE history SET revision=?, scope=?, stamp=?, payload=?, checksum=? WHERE id=1 AND revision=?"
    ).run(randomUUID(), scope, stamp, payload, hash(payload), grant.revision));
  } catch {
    // Keep the previous payload private but unavailable until a successful retry.
    withStore(target, false, db => db.prepare(
      "UPDATE history SET stamp='' WHERE id=1 AND revision=?"
    ).run(grant.revision));
  }
}

// Serialize refreshes per vault/project. Capture the approved allowlist before
// yielding: synchronous approval callers may close their vault immediately.
const refreshing = new Map<string, Promise<void>>();
export async function refreshProjectHistory(vault: KolvVault, roots: string[]) {
  try {
    if (!roots.some(root => fs.existsSync(cachePath(vault, root) + ".auto"))) return;
    vault.refreshIfStale();
    const snapshot = accepted(vault, vault.listPages());
    if (!snapshot || !roots.includes(snapshot.root)) return;
    const target = cachePath(vault, snapshot.root);
    const job = (refreshing.get(target) ?? Promise.resolve()).then(() => rebuild(target, snapshot)).catch(() => {});
    refreshing.set(target, job);
    await job;
    if (refreshing.get(target) === job) refreshing.delete(target);
  } catch {
    // Optional local history must not fail compilation or acceptance.
  }
}

export function coChangeFiles(
  history: History, eligible: Set<string>, seed: string, acceptFile?: (file: string) => boolean,
) {
  const key = digest(history.salt, "file", seed);
  const weights = new Map<string, number>();
  for (const { files } of history.items) {
    if (!files.includes(key)) continue;
    for (const other of files)
      if (other !== key) weights.set(other, (weights.get(other) ?? 0) + 1 / (files.length - 1));
  }
  const ranked = [...eligible]
    .map((file) => ({ file, weight: weights.get(digest(history.salt, "file", file)) ?? 0 }))
    .filter((row) => row.weight > 0)
    .sort((a, b) => b.weight - a.weight);
  const result: string[] = [];
  for (const { file } of ranked) {
    if (!acceptFile || acceptFile(file)) result.push(file);
    if (result.length === 3) break;
  }
  return result;
}

export function historyHints(
  vault: KolvVault, pages: WikiPage[], task: string, seed?: string, acceptFile?: (file: string) => boolean,
) {
  try {
    const snapshot = accepted(vault, pages);
    if (!snapshot) return [];
    const target = cachePath(vault, snapshot.root);
    const data = historyData(target, snapshot);
    if (!data) return [];
    if (
      data.version !== 1 ||
      typeof data.salt !== "string" ||
      !Array.isArray(data.items) ||
      data.items.length > 2000
    )
      return [];
    const isLive = (file: string) => {
      if (acceptFile && !acceptFile(file)) return false;
      const target = path.resolve(snapshot.root, file);
      try {
        return (
          fs.lstatSync(target).isFile() &&
          fs.realpathSync(target) === path.resolve(fs.realpathSync(snapshot.root), file)
        );
      } catch {
        return false;
      }
    };
    return seed
      ? coChangeFiles(data, snapshot.files, seed, isLive)
      : rankHistory(data, snapshot.files, task, isLive);
  } catch {
    return [];
  }
}

// Annotate only files already selected for the brief. A text occurrence
// explains where a phrase appears, not which declaration should be edited.
export function locateHistoryPhrase(vault: KolvVault, pages: WikiPage[], task: string, files: string[]) {
  const query = redactSecrets(task.slice(0, 512));
  const literals = [...query.matchAll(/["“`]([^"”`\r\n]{4,80})["”`]/gu)]
    .map(m => m[1]).filter(text => !text.includes("[REDACTED") && /\p{L}/u.test(text));
  if (!literals.length && !/\p{Script=Han}{4}/u.test(query)) return;
  const source = accepted(vault, pages);
  if (!source) return;

  function matchLength(text: string) {
    let longest = 0;
    if (literals.length) {
      for (const literal of literals) if (text.includes(literal)) longest = Math.max(longest, literal.length);
      return longest;
    }
    for (const [word] of text.matchAll(/\p{Script=Han}{4,}/gu)) {
      const chars = [...word];
      for (let i = 0; i + 4 <= chars.length; i++) {
        let length = 4;
        let phrase = chars.slice(i, i + length).join("");
        if (!query.includes(phrase)) continue;
        while (length < 32 && i + length < chars.length && query.includes(phrase + chars[i + length])) {
          phrase += chars[i + length++];
        }
        if (length > longest && features(phrase).length >= 3) longest = length;
      }
    }
    return longest;
  }

  let best: { file: string; line: number } | undefined;
  let score = 0;
  for (const file of files.slice(0, 3)) {
    if (!source.files.has(file) || !isLocationSource(file) || path.isAbsolute(file)) continue;
    try {
      const text = snapshot(source.root, file)?.data.subarray(0, 65536).toString("utf8");
      if (!text || text.includes("PRIVATE KEY-----")) continue;
      const lines = text.split(/\r?\n/);
      const safe = redactSecrets(text).split(/\r?\n/);
      // Multiline redactions can move every subsequent line.
      if (safe.length !== lines.length) continue;
      for (let i = 0; i < lines.length; i++) {
        if (safe[i] !== lines[i] || lines[i].length > 512) continue;
        const size = matchLength(lines[i]);
        if (!size || size < score) continue;
        best = size === score ? undefined : { file, line: i + 1 };
        score = size;
      }
    } catch {
      // A concurrent deletion must not break the brief.
      return;
    }
  }
  return best;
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
