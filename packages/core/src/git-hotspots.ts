import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { resolveEffectiveRepoRoot } from "./codebase-scan.js";
import { redactSecrets } from "./secrets.js";
import {
  deriveAdaptiveModuleKey,
  detectRepoDisplayName,
  isNonProductionFile,
} from "./language-profiles.js";
import { slugify } from "./markdown.js";

export interface GitAreaHotspot {
  area: string;
  fixCount: number;
  securityCount: number;
  totalChurnCommits: number;
  topProdFiles: Array<{ file: string; touches: number }>;
  sampleShas: string[];
}

export interface GitBugPatternCluster {
  id: string;
  labelEn: string;
  labelZh: string;
  count: number;
  areas: string[];
  commits: Array<{ sha: string; date: string; subject: string; files: string[] }>;
}

export interface GitCoChangePair {
  fileA: string;
  fileB: string;
  count: number;
  sampleShas: string[];
}

export interface GitHotspotReport {
  repoDir: string;
  repoName: string;
  scannedCommits: number;
  matchedLessons: number;
  areaHotspots: GitAreaHotspot[];
  fileHotspots: Array<{ file: string; area: string; touches: number; kinds: string[] }>;
  coChangePairs: GitCoChangePair[];
  patternClusters: GitBugPatternCluster[];
  commits: Array<{
    sha: string;
    date: string;
    subject: string;
    body: string;
    files: string[];
    prodFiles: string[];
    kind: "fix" | "perf" | "security" | "refactor" | "decision";
  }>;
}

type ParsedCommit = GitHotspotReport["commits"][number];

const COMMIT_STOPWORDS = new Set([
  "and",
  "the",
  "for",
  "not",
  "are",
  "but",
  "can",
  "out",
  "off",
  "all",
  "new",
  "old",
  "set",
  "get",
  "has",
  "had",
  "was",
  "were",
  "its",
  "via",
  "non",
  "pre",
  "sub",
  "fix",
  "fixes",
  "fixed",
  "bug",
  "hotfix",
  "feat",
  "chore",
  "refactor",
  "perf",
  "test",
  "tests",
  "testing",
  "docs",
  "doc",
  "add",
  "added",
  "update",
  "updated",
  "remove",
  "removed",
  "delete",
  "use",
  "using",
  "used",
  "make",
  "made",
  "keep",
  "allow",
  "avoid",
  "prevent",
  "ensure",
  "handle",
  "handling",
  "return",
  "check",
  "when",
  "with",
  "from",
  "that",
  "this",
  "into",
  "over",
  "only",
  "more",
  "less",
  "also",
  "after",
  "before",
  "under",
  "during",
  "without",
  "instead",
  "missing",
  "wrong",
  "broken",
  "issue",
  "error",
  "errors",
  "fail",
  "fails",
  "failed",
  "failure",
  "properly",
  "correct",
  "correctly",
  "support",
  "change",
  "revert",
  "merge",
  "pull",
  "request",
]);

function extractDataDrivenTopics(subject: string): { scopes: string[]; terms: string[] } {
  const scopes = new Set<string>();
  const terms = new Set<string>();
  // 1. Conventional commit scopes are high-precision author-provided domain labels: `fix(scheduler,wal): ...`
  const scopeMatch = subject.match(/^[a-z]+\(([^)]+)\)\s*:/i);
  if (scopeMatch?.[1]) {
    for (const part of scopeMatch[1].split(/[,/]+/)) {
      const clean = part.trim().toLowerCase();
      if (clean.length >= 2 && clean.length <= 28 && !COMMIT_STOPWORDS.has(clean)) {
        scopes.add(clean);
      }
    }
  }
  // 2. Domain tokens from subject (skip PR numbers, short words, and generic verbs)
  const stripped = subject.replace(/^[a-z]+(?:\([^)]*\))?\s*:\s*/i, "").replace(/#\d+/g, " ");
  for (const m of stripped.matchAll(/[A-Za-z][A-Za-z0-9_-]{2,24}/g)) {
    const token = m[0].toLowerCase().replace(/^[-_]+|[-_]+$/g, "");
    if (token.length < 3 || COMMIT_STOPWORDS.has(token) || /^\d+$/.test(token)) continue;
    terms.add(token);
  }
  return { scopes: Array.from(scopes), terms: Array.from(terms) };
}

/**
 * Purely data-driven commit clustering: discovers recurring topics/scopes directly from THIS
 * repository's actual fix commits without hardcoded domain assumptions (works equally for
 * Rust databases, Python ML, Go infra, C++ engines, Java services, or TS apps).
 */
function clusterCommitsDataDriven(commits: ParsedCommit[]): GitBugPatternCluster[] {
  // Prefer commits that actually touched production files so docs-only typo/link/changelog commits never crowd out real code patterns
  const eligible = commits.filter(
    (c) => (c.kind === "fix" || c.kind === "security" || c.kind === "perf") && c.prodFiles.length > 0
  );
  if (eligible.length === 0) return [];

  const topicHits = new Map<string, { commits: ParsedCommit[]; isScope: boolean }>();
  for (const c of eligible) {
    const { scopes, terms } = extractDataDrivenTopics(c.subject);
    const seen = new Set<string>();
    for (const s of scopes) {
      seen.add(s);
      const prev = topicHits.get(s) ?? { commits: [], isScope: true };
      prev.isScope = true;
      prev.commits.push(c);
      topicHits.set(s, prev);
    }
    for (const t of terms) {
      if (seen.has(t)) continue;
      seen.add(t);
      const prev = topicHits.get(t) ?? { commits: [], isScope: false };
      prev.commits.push(c);
      topicHits.set(t, prev);
    }
  }

  // Rank recurring topics (>= 2 distinct commits), prioritizing author-declared scopes on ties
  const candidates = Array.from(topicHits.entries())
    .filter(([, info]) => info.commits.length >= 2)
    .sort(
      (a, b) =>
        b[1].commits.length - a[1].commits.length ||
        Number(b[1].isScope) - Number(a[1].isScope) ||
        a[0].localeCompare(b[0])
    );

  const clusters: GitBugPatternCluster[] = [];
  const coveredSets: Array<Set<string>> = [];

  for (const [topic, info] of candidates) {
    const matched = info.commits;
    if (clusters.length >= 8) break;
    const shaSet = new Set(matched.map((c) => c.sha));
    // Skip a candidate if >= 75% of its commits are already represented by a larger cluster
    const isRedundant = coveredSets.some((prev) => {
      let overlap = 0;
      for (const s of shaSet) {
        if (prev.has(s)) overlap++;
      }
      return overlap / shaSet.size >= 0.75;
    });
    if (isRedundant) continue;

    coveredSets.push(shaSet);
    const areaCounts = new Map<string, number>();
    for (const c of matched) {
      const area = deriveAdaptiveModuleKey((c.prodFiles[0] ?? c.files[0]) || "root");
      areaCounts.set(area, (areaCounts.get(area) ?? 0) + 1);
    }
    clusters.push({
      id: slugify(topic),
      labelEn: `Topic: ${topic}`,
      labelZh: `高频主题：${topic}`,
      count: matched.length,
      areas: Array.from(areaCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([a]) => a),
      commits: matched.slice(0, 6).map((c) => ({
        sha: c.sha,
        date: c.date,
        subject: c.subject,
        files: (c.prodFiles.length > 0 ? c.prodFiles : c.files).slice(0, 4),
      })),
    });
  }

  return clusters;
}

function classifyCommit(subject: string, body: string): ParsedCommit["kind"] | null {
  const trimmed = subject.trim();
  // Ignore automated dependency/action bumps and pure typo/doc-link housekeeping commits
  if (
    /^(?:bump\b|(?:chore|build|ci)\(deps(?:-[a-z0-9_-]+)?\)\s*:)/i.test(trimmed) ||
    /^(?:fix|docs?)[:\s].*\b(?:typo|typos|spelling|docs?\s+ref|changelog|broken\s+link|readme\s+link)\b/i.test(trimmed)
  ) {
    return null;
  }
  const hay = `${subject}\n${body}`.toLowerCase();
  if (/\b(sec|security|ssrf|xss|csrf|vuln|auth|leak|redact|inject)\b|安全|越权|漏洞|脱敏/.test(hay)) {
    return "security";
  }
  if (/\b(fix|bug|hotfix|revert|crash|race|deadlock|busy|hang|regression|patch|prevent|guard)\b|修复|踩坑|死锁|卡死|报错|崩溃/.test(hay)) {
    return "fix";
  }
  if (/\b(perf|optimi[zs]|lazy|cache|bundle|latency|memory|speed)\b|性能|优化|懒加载|缓存/.test(hay)) {
    return "perf";
  }
  if (/\b(refactor|arch|migrate|deprecat|adr|breaking|schema)\b|重构|架构|迁移|废弃/.test(hay)) {
    return "refactor";
  }
  return null;
}

export function deriveAreaFromFiles(files: string[]): string {
  if (files.length === 0) return "core";
  const counts = new Map<string, number>();
  for (const f of files) {
    const area = deriveAdaptiveModuleKey(f);
    counts.set(area, (counts.get(area) ?? 0) + 1);
  }
  return Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "core";
}

/**
 * Fast quantitative Git hotspot & recurring bug-pattern miner.
 * Scans up to 300 non-merge commits (optionally scoped to a subsystem path prefix) to surface:
 * - Fragile production areas ranked by fix/security churn
 * - Highest-churn individual production source files
 * - Recurring root-cause bug-pattern clusters with sibling-bug clues
 */
export function mineGitHotspots(
  repoDirInput: string,
  options?: {
    maxCommits?: number;
    pathPrefix?: string;
  }
): GitHotspotReport {
  const resolved = resolveEffectiveRepoRoot(path.resolve(repoDirInput));
  if (!fs.existsSync(path.join(resolved, ".git"))) {
    throw new Error(`Not a Git repository: ${resolved}`);
  }
  const repoName = detectRepoDisplayName(resolved);
  const maxCommits = Math.max(5, Math.min(300, Math.round(options?.maxCommits ?? 200)));
  const cleanPrefix = options?.pathPrefix
    ? options.pathPrefix.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "")
    : "";

  const sep = "\x1e";
  const fieldSep = "\x1f";
  const gitArgs = [
    "-C",
    resolved,
    "log",
    "-n",
    String(maxCommits),
    "--no-merges",
    `--pretty=format:${sep}%h${fieldSep}%ad${fieldSep}%s${fieldSep}%b${fieldSep}`,
    "--date=short",
    "--name-only",
  ];
  if (cleanPrefix) {
    gitArgs.push("--", cleanPrefix);
  }

  let rawLog = "";
  try {
    rawLog = execFileSync("git", gitArgs, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 15_000,
      maxBuffer: 12 * 1024 * 1024,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    });
  } catch (err) {
    const stderr =
      err && typeof err === "object" && "stderr" in err ? String((err as { stderr?: unknown }).stderr ?? "") : "";
    const msg = `${err instanceof Error ? err.message : String(err)} ${stderr}`;
    if (/does not have any commits yet|unknown revision|bad default revision/i.test(msg)) {
      return {
        repoDir: resolved,
        repoName,
        scannedCommits: 0,
        matchedLessons: 0,
        areaHotspots: [],
        fileHotspots: [],
        coChangePairs: [],
        patternClusters: [],
        commits: [],
      };
    }
    throw err;
  }

  const chunks = rawLog.split(sep).filter((c) => c.trim());
  const commits: ParsedCommit[] = [];

  for (const chunk of chunks) {
    const parts = chunk.split(fieldSep);
    if (parts.length < 4) continue;
    const sha = parts[0].trim();
    const date = parts[1].trim();
    const subject = redactSecrets(parts[2].trim());
    const body = redactSecrets(parts[3].trim());
    const files = (parts[4] ?? "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith(".kolv/"));
    if (!sha || !subject) continue;
    const kind = classifyCommit(subject, body);
    if (kind) {
      const prodFiles = files.filter((f) => !isNonProductionFile(f));
      commits.push({ sha, date, subject, body, files, prodFiles, kind });
    }
  }

  // 1. Aggregate production module, file hotspots, and cross-file co-change coupling
  const areaMap = new Map<
    string,
    { fixCount: number; securityCount: number; totalChurnCommits: number; files: Map<string, number>; shas: string[] }
  >();
  const fileMap = new Map<string, { area: string; touches: number; kinds: Set<string> }>();
  const coChangeMap = new Map<string, { fileA: string; fileB: string; count: number; shas: string[] }>();

  for (const c of commits) {
    // Only rank production files in hotspots; fall back to all files only if repo has no prod files in commit
    const targetFiles = c.prodFiles.length > 0 ? c.prodFiles : c.files.filter((f) => !isNonProductionFile(f));
    const touchedAreas = new Set<string>();
    for (const f of targetFiles) {
      const area = deriveAreaFromFiles([f]);
      touchedAreas.add(area);
      const prev = fileMap.get(f) ?? { area, touches: 0, kinds: new Set<string>() };
      prev.touches += 1;
      prev.kinds.add(c.kind);
      fileMap.set(f, prev);
    }
    // Co-change pairs (2..8 prod files in a fix/security/perf commit = hidden cross-file contract)
    if (
      (c.kind === "fix" || c.kind === "security" || c.kind === "perf") &&
      c.prodFiles.length >= 2 &&
      c.prodFiles.length <= 8
    ) {
      const uniqueProd = Array.from(new Set(c.prodFiles)).sort();
      for (let i = 0; i < uniqueProd.length; i++) {
        for (let j = i + 1; j < uniqueProd.length; j++) {
          const key = `${uniqueProd[i]}\0${uniqueProd[j]}`;
          const prev = coChangeMap.get(key) ?? {
            fileA: uniqueProd[i],
            fileB: uniqueProd[j],
            count: 0,
            shas: [],
          };
          prev.count += 1;
          if (prev.shas.length < 5) prev.shas.push(c.sha);
          coChangeMap.set(key, prev);
        }
      }
    }
    for (const area of touchedAreas) {
      const entry = areaMap.get(area) ?? {
        fixCount: 0,
        securityCount: 0,
        totalChurnCommits: 0,
        files: new Map<string, number>(),
        shas: [],
      };
      entry.totalChurnCommits += 1;
      if (c.kind === "fix") entry.fixCount += 1;
      if (c.kind === "security") entry.securityCount += 1;
      if (entry.shas.length < 8) entry.shas.push(c.sha);
      for (const f of c.prodFiles) {
        if (deriveAreaFromFiles([f]) === area) {
          entry.files.set(f, (entry.files.get(f) ?? 0) + 1);
        }
      }
      areaMap.set(area, entry);
    }
  }

  const areaHotspots: GitAreaHotspot[] = Array.from(areaMap.entries())
    .map(([area, info]) => ({
      area,
      fixCount: info.fixCount,
      securityCount: info.securityCount,
      totalChurnCommits: info.totalChurnCommits,
      topProdFiles: Array.from(info.files.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([file, touches]) => ({ file, touches })),
      sampleShas: info.shas,
    }))
    .sort(
      (a, b) =>
        b.fixCount + b.securityCount * 2 - (a.fixCount + a.securityCount * 2) ||
        b.totalChurnCommits - a.totalChurnCommits
    )
    .slice(0, 15);

  const fileHotspots = Array.from(fileMap.entries())
    .map(([file, info]) => ({
      file,
      area: info.area,
      touches: info.touches,
      kinds: Array.from(info.kinds),
    }))
    .sort((a, b) => b.touches - a.touches)
    .slice(0, 20);

  const coChangePairs: GitCoChangePair[] = Array.from(coChangeMap.values())
    .filter((p) => p.count >= 2)
    .sort((a, b) => b.count - a.count)
    .slice(0, 12)
    .map((p) => ({
      fileA: p.fileA,
      fileB: p.fileB,
      count: p.count,
      sampleShas: p.shas,
    }));

  // 2. Data-driven topic/scope clustering (zero hardcoded domain categories)
  const patternClusters = clusterCommitsDataDriven(commits);

  return {
    repoDir: resolved,
    repoName,
    scannedCommits: chunks.length,
    matchedLessons: commits.length,
    areaHotspots,
    fileHotspots,
    coChangePairs,
    patternClusters,
    commits,
  };
}
