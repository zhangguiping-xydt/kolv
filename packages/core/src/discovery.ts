import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { resolveEffectiveRepoRoot } from "./codebase-analyzer.js";

export interface DiscoveredSource {
  id: string;
  kind: "obsidian" | "git-repo" | "docs-folder";
  name: string;
  path: string;
  approxFiles: number;
  suggestedSchema: "personal" | "codebase";
  sourceHint: string;
  lastModifiedMs: number;
}

export interface LocalDiscoveryResult {
  candidates: DiscoveredSource[];
  scannedRoots: string[];
  privacyNote: string;
}

const SKIP_DIRS = new Set([
  ".git",
  ".kolv",
  ".wiki",
  ".ssh",
  ".aws",
  ".gnupg",
  ".npm",
  ".cache",
  "node_modules",
  "dist",
  "build",
  ".next",
  "target",
  "vendor",
  "__pycache__",
  ".venv",
  "venv",
  "worktrees",
]);

const CODE_OR_DOC_EXTS = new Set([
  ".md",
  ".mdx",
  ".txt",
  ".pdf",
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".py",
  ".go",
  ".rs",
  ".java",
  ".kt",
  ".swift",
  ".c",
  ".cpp",
  ".h",
]);

const DOC_ONLY_EXTS = new Set([".md", ".mdx", ".txt", ".pdf"]);

/**
 * Fast, bounded metadata-only file counter (NEVER reads any file content).
 * Caps traversal at `maxCount` files and depth 4 so discovery finishes in milliseconds.
 */
function countRelevantFilesFast(dir: string, maxCount = 500, maxDepth = 4, docsOnly = false): number {
  const allowed = docsOnly ? DOC_ONLY_EXTS : CODE_OR_DOC_EXTS;
  let count = 0;
  const walk = (cur: string, depth: number) => {
    if (depth > maxDepth || count >= maxCount) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (count >= maxCount) return;
      if (entry.name.startsWith(".") || SKIP_DIRS.has(entry.name) || entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        walk(path.join(cur, entry.name), depth + 1);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (allowed.has(ext)) count++;
      }
    }
  };
  walk(dir, 0);
  return count;
}

function safeRealpath(p: string): string {
  try {
    return typeof fs.realpathSync.native === "function" ? fs.realpathSync.native(p) : fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

function dedupKey(p: string): string {
  const canon = safeRealpath(p);
  return process.platform === "darwin" || process.platform === "win32" ? canon.toLowerCase() : canon;
}

function readObsidianRegisteredVaults(homeDir: string): Array<{ path: string; ts: number }> {
  const candidates =
    process.platform === "darwin"
      ? [path.join(homeDir, "Library", "Application Support", "obsidian", "obsidian.json")]
      : process.platform === "win32"
        ? [path.join(process.env.APPDATA || path.join(homeDir, "AppData", "Roaming"), "obsidian", "obsidian.json")]
        : [path.join(homeDir, ".config", "obsidian", "obsidian.json")];

  for (const cfgPath of candidates) {
    if (!fs.existsSync(cfgPath)) continue;
    try {
      const raw = fs.readFileSync(cfgPath, "utf8");
      const parsed = JSON.parse(raw) as {
        vaults?: Record<string, { path?: string; ts?: number }>;
      };
      if (!parsed?.vaults || typeof parsed.vaults !== "object") continue;
      const out: Array<{ path: string; ts: number }> = [];
      for (const entry of Object.values(parsed.vaults)) {
        if (typeof entry?.path === "string" && entry.path.trim()) {
          out.push({ path: entry.path.trim(), ts: Number(entry.ts) || 0 });
        }
      }
      return out;
    } catch {
      // ignore malformed or unreadable Obsidian config
    }
  }
  return [];
}

function isGitRepoDir(dir: string): boolean {
  try {
    return fs.existsSync(path.join(dir, ".git"));
  } catch {
    return false;
  }
}

function dirMtimeMs(dir: string): number {
  try {
    const gitHead = path.join(dir, ".git", "HEAD");
    if (fs.existsSync(gitHead)) return fs.statSync(gitHead).mtimeMs;
    return fs.statSync(dir).mtimeMs;
  } catch {
    return 0;
  }
}

/**
 * Safely discovers high-signal local knowledge sources (registered Obsidian vaults +
 * active/common developer Git repositories) without reading ANY document contents or
 * probing TCC-protected OS folders (Desktop/Documents/Downloads).
 */
export function discoverLocalSources(options?: {
  cwd?: string;
  homeDir?: string;
  extraRoots?: string[];
  maxGitRepos?: number;
  includeUserFolders?: boolean;
}): LocalDiscoveryResult {
  const homeDir = path.resolve(options?.homeDir ?? os.homedir());
  const maxGitRepos = Math.max(1, Math.min(20, options?.maxGitRepos ?? 8));
  const seen = new Set<string>();
  const candidates: DiscoveredSource[] = [];
  const scannedRoots: string[] = [];

  const addCandidate = (item: Omit<DiscoveredSource, "id">) => {
    const canon = safeRealpath(item.path);
    const key = dedupKey(canon);
    if (seen.has(key)) return;
    seen.add(key);
    const id = `src-${createHash("sha256").update(key).digest("hex").slice(0, 10)}`;
    candidates.push({ ...item, id, path: canon });
  };

  // 1. Registered Obsidian vaults (highest signal for personal Markdown knowledge)
  const obsidianVaults = readObsidianRegisteredVaults(homeDir).sort((a, b) => b.ts - a.ts);
  for (const ov of obsidianVaults.slice(0, 6)) {
    try {
      if (!fs.existsSync(ov.path) || !fs.statSync(ov.path).isDirectory()) continue;
      const approxFiles = countRelevantFilesFast(ov.path, 500, 4);
      if (approxFiles === 0) continue;
      addCandidate({
        kind: "obsidian",
        name: path.basename(ov.path),
        path: ov.path,
        approxFiles,
        suggestedSchema: "personal",
        sourceHint: "Obsidian Vault",
        lastModifiedMs: ov.ts || dirMtimeMs(ov.path),
      });
    } catch {
      // skip inaccessible vault
    }
  }

  // 2. Current working directory (if it's a Git repo or wraps a single Git repo)
  if (options?.cwd) {
    try {
      const cwdResolved = path.resolve(options.cwd);
      const effective = resolveEffectiveRepoRoot(cwdResolved);
      if (fs.existsSync(effective) && fs.statSync(effective).isDirectory() && isGitRepoDir(effective)) {
        const approxFiles = countRelevantFilesFast(effective, 500, 4);
        if (approxFiles > 0) {
          addCandidate({
            kind: "git-repo",
            name: path.basename(effective),
            path: effective,
            approxFiles,
            suggestedSchema: "codebase",
            sourceHint: "Current Workspace",
            lastModifiedMs: dirMtimeMs(effective),
          });
        }
      }
    } catch {
      // ignore
    }
  }

  // 3. Common non-TCC developer roots (1-level shallow scan for Git repos only)
  const devRootNames = ["Projects", "projects", "Code", "code", "workspace", "Workspace", "dev", "src", "github", "repos"];
  const rawRoots = [
    ...devRootNames.map((n) => path.join(homeDir, n)),
    ...(options?.extraRoots ?? []).map((r) => path.resolve(r)),
  ];
  const seenRoots = new Set<string>();
  const rootsToScan: string[] = [];
  for (const r of rawRoots) {
    if (!fs.existsSync(r)) continue;
    const key = dedupKey(r);
    if (seenRoots.has(key)) continue;
    seenRoots.add(key);
    rootsToScan.push(safeRealpath(r));
  }

  const foundRepos: Array<{ dir: string; mtime: number; rootLabel: string }> = [];
  for (const root of rootsToScan) {
    try {
      if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) continue;
      scannedRoots.push(root);
      const entries = fs.readdirSync(root, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory() || entry.isSymbolicLink() || entry.name.startsWith(".") || SKIP_DIRS.has(entry.name)) {
          continue;
        }
        const child = path.join(root, entry.name);
        if (isGitRepoDir(child)) {
          foundRepos.push({
            dir: child,
            mtime: dirMtimeMs(child),
            rootLabel: `~/${path.relative(homeDir, root)}`,
          });
        }
      }
    } catch {
      // skip unreadable root
    }
  }

  foundRepos.sort((a, b) => b.mtime - a.mtime);
  let addedRepos = 0;
  for (const repo of foundRepos) {
    if (addedRepos >= maxGitRepos) break;
    if (seen.has(dedupKey(repo.dir))) continue;
    const approxFiles = countRelevantFilesFast(repo.dir, 500, 4);
    if (approxFiles === 0) continue;
    addCandidate({
      kind: "git-repo",
      name: path.basename(repo.dir),
      path: repo.dir,
      approxFiles,
      suggestedSchema: "codebase",
      sourceHint: repo.rootLabel,
      lastModifiedMs: repo.mtime,
    });
    addedRepos++;
  }

  // 4. Safe non-TCC dedicated note / research / paper folders in $HOME
  const safeDocRootNames = [
    "Notes",
    "notes",
    "Docs",
    "docs",
    "Knowledge",
    "knowledge",
    "Papers",
    "papers",
    "Books",
    "books",
    "Wiki",
    "wiki",
    "Research",
    "research",
    "Logseq",
    "logseq",
  ];
  for (const name of safeDocRootNames) {
    const dir = path.join(homeDir, name);
    try {
      if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) continue;
      if (isGitRepoDir(dir)) continue;
      const realDir = safeRealpath(dir);
      if (seen.has(dedupKey(realDir))) continue;
      const docCount = countRelevantFilesFast(realDir, 500, 3, true);
      if (docCount === 0) continue;
      const actualName = path.basename(realDir);
      scannedRoots.push(realDir);
      addCandidate({
        kind: "docs-folder",
        name: actualName,
        path: realDir,
        approxFiles: docCount,
        suggestedSchema: "personal",
        sourceHint: `~/${actualName}`,
        lastModifiedMs: dirMtimeMs(realDir),
      });
    } catch {
      // skip inaccessible
    }
  }

  // 5. Explicit user opt-in: scan ~/Documents, ~/Desktop, ~/Downloads for folders containing .md/.pdf/.txt
  if (options?.includeUserFolders) {
    const userRoots = ["Documents", "Desktop", "Downloads"];
    const foundDocDirs: Array<{ dir: string; name: string; count: number; mtime: number; hint: string }> = [];

    for (const rootName of userRoots) {
      const rootDir = path.join(homeDir, rootName);
      try {
        if (!fs.existsSync(rootDir) || !fs.statSync(rootDir).isDirectory()) continue;
        scannedRoots.push(rootDir);

        // Count direct top-level .md/.pdf/.txt files in ~/Documents (or Desktop/Downloads)
        const entries = fs.readdirSync(rootDir, { withFileTypes: true });
        let directDocs = 0;
        for (const entry of entries) {
          if (entry.name.startsWith(".") || SKIP_DIRS.has(entry.name) || entry.isSymbolicLink()) continue;
          const full = path.join(rootDir, entry.name);
          if (entry.isFile()) {
            if (DOC_ONLY_EXTS.has(path.extname(entry.name).toLowerCase())) directDocs++;
          } else if (entry.isDirectory()) {
            if (isGitRepoDir(full)) {
              const codeCount = countRelevantFilesFast(full, 500, 3, false);
              if (codeCount > 0) {
                addCandidate({
                  kind: "git-repo",
                  name: entry.name,
                  path: full,
                  approxFiles: codeCount,
                  suggestedSchema: "codebase",
                  sourceHint: `~/${rootName}`,
                  lastModifiedMs: dirMtimeMs(full),
                });
              }
            } else {
              const subDocCount = countRelevantFilesFast(full, 500, 3, true);
              if (subDocCount > 0) {
                foundDocDirs.push({
                  dir: full,
                  name: entry.name,
                  count: subDocCount,
                  mtime: dirMtimeMs(full),
                  hint: `~/${rootName}`,
                });
              }
            }
          }
        }

        if (directDocs > 0) {
          foundDocDirs.push({
            dir: rootDir,
            name: `${rootName} (top-level docs)`,
            count: directDocs,
            mtime: dirMtimeMs(rootDir),
            hint: `~/${rootName}`,
          });
        }
      } catch {
        // user declined OS permission or folder unreadable — gracefully skip
      }
    }

    foundDocDirs.sort((a, b) => b.mtime - a.mtime);
    for (const fd of foundDocDirs.slice(0, 12)) {
      addCandidate({
        kind: "docs-folder",
        name: fd.name,
        path: fd.dir,
        approxFiles: fd.count,
        suggestedSchema: "personal",
        sourceHint: fd.hint,
        lastModifiedMs: fd.mtime,
      });
    }
  }

  return {
    candidates,
    scannedRoots,
    privacyNote:
      "Metadata-only local discovery. No file contents are read until you explicitly select a folder and click Compile.",
  };
}
