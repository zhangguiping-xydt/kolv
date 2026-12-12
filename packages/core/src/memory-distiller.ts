import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { KolvVault } from "./vault.js";
import type { ReviewProposal } from "./types.js";
import { resolveEffectiveRepoRoot } from "./codebase-analyzer.js";
import {
  deriveAdaptiveModuleKey,
  detectRepoDisplayName,
  isNonProductionFile,
} from "./language-profiles.js";
import { serializeCompiledMarkdown, slugify } from "./markdown.js";
import { callLLM, formatFriendlyLlmError, resolveProviderSettings, type LLMRuntimeOptions } from "./llm-client.js";

export interface DiscoveredAgentSession {
  id: string;
  harness: "claude-code" | "codex";
  project: string;
  path: string;
  sizeBytes: number;
  updatedAt: string;
  preview: string;
}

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

export interface GitDistillResult {
  repoDir: string;
  repoName: string;
  scannedCommits: number;
  selectedLessons: number;
  hotspotAreas?: number;
  patternClusters?: number;
  autoMerged: boolean;
  mergedSlug?: string;
  proposal: ReviewProposal | null;
  message: string;
}

export interface SessionDistillResult {
  scannedSessions: number;
  extractedSignals: number;
  providerUsed: string;
  modelUsed?: string;
  llmWarning?: string;
  autoMerged: boolean;
  mergedSlug?: string;
  proposal: ReviewProposal | null;
  message: string;
}

const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, "[REDACTED_PRIVATE_KEY]"],
  [/\b(sk-[A-Za-z0-9_-]{16,}|sk-ant-[A-Za-z0-9_-]{16,})\b/g, "[REDACTED_API_KEY]"],
  [/\b(AIza[0-9A-Za-z_-]{20,})\b/g, "[REDACTED_GOOGLE_KEY]"],
  [/\b(gh[pousr]_[A-Za-z0-9]{20,})\b/g, "[REDACTED_GH_TOKEN]"],
  [/\b(xox[baprs]-[A-Za-z0-9-]{16,})\b/g, "[REDACTED_SLACK_TOKEN]"],
  [/(Bearer\s+)[A-Za-z0-9._~+/=-]{20,}/gi, "$1[REDACTED_TOKEN]"],
  [/(sshpass\s+-p\s+["']?)[^\s"']+/gi, "$1[REDACTED]"],
  [/((?:api[_-]?key|secret|passwd|password|pwd|token)\s*(?:[:=]|is\s+)\s*["'`]?)[^\s"',;，。]{4,}/gi, "$1[REDACTED]"],
  [/((?:登录密码|SSH\s*密码|管理密码|密码|口令|密钥|秘钥|访问令牌|令牌)\s*[：:=\s]+["'`]?)[^\s，,。；;）)》>]{3,}/gi, "$1[REDACTED]"],
  [/((?:登录密码|SSH\s*密码|管理密码|密码|口令|密钥|秘钥|访问令牌|令牌))([A-Za-z0-9!@#$%^&*_./+-]{4,})/gi, "$1[REDACTED]"],
];

const SERVER_CRED_CONTEXT_RE = /(密码|口令|登录名|root|ssh|端口\s*22|防火墙|管理页面|公网访问|password|passwd|credential)/i;
const PUBLIC_IPV4_RE = /\b(?!127\.0\.0\.1\b)(?!0\.0\.0\.0\b)(?!10\.\d+\.\d+\.\d+\b)(?!192\.168\.\d+\.\d+\b)(?:\d{1,3}\.){3}\d{1,3}\b/g;

/**
 * Scrubs API keys, tokens, private keys, and Chinese/English inline passwords & server login IPs
 * before any distilled text is staged, saved, or sent to an LLM.
 */
export function redactSecrets(input: string): string {
  let out = input;
  for (const [re, replacement] of SECRET_PATTERNS) {
    out = out.replace(re, replacement);
  }
  if (SERVER_CRED_CONTEXT_RE.test(out)) {
    out = out.replace(PUBLIC_IPV4_RE, "[REDACTED_IP]");
  }
  return out;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#x20;|&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function smartTruncate(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  const slice = text.slice(0, maxLen);
  // Prefer truncating at the last natural sentence/clause boundary after 55% length
  const minBoundary = Math.floor(maxLen * 0.55);
  const boundaryIdx = Math.max(
    slice.lastIndexOf("。"),
    slice.lastIndexOf("！"),
    slice.lastIndexOf("？"),
    slice.lastIndexOf("；"),
    slice.lastIndexOf(". "),
    slice.lastIndexOf("; ")
  );
  if (boundaryIdx >= minBoundary) {
    return slice.slice(0, boundaryIdx + 1).trim();
  }
  const spaceIdx = slice.lastIndexOf(" ");
  if (spaceIdx >= Math.floor(maxLen * 0.75)) {
    return `${slice.slice(0, spaceIdx).trim()}…`;
  }
  return `${slice.trim()}…`;
}

function cleanSessionSnippet(raw: string, maxLen: number): string {
  let text = redactSecrets(decodeHtmlEntities(raw));
  // Convert fenced code blocks into clean inline code snippets so single-line bullets never break Markdown
  text = text.replace(/```[a-zA-Z0-9_-]*\s*([\s\S]*?)```/g, (_m, inner: string) => {
    const compact = inner.replace(/\s+/g, " ").trim();
    if (!compact) return "";
    return compact.length <= 90 ? ` \`${compact.replace(/`/g, "'")}\` ` : ` \`${compact.slice(0, 86).replace(/`/g, "'")}…\` `;
  });
  // Strip any leftover unmatched triple backticks
  text = text.replace(/```+/g, "");
  // Normalize whitespace
  text = text.replace(/\s+/g, " ").trim();
  return smartTruncate(text, maxLen);
}

const NOISY_USER_PROMPT_RE =
  /^(?:Review the complete committed|Review scope:|You are a |System:|#\s*Role\b|Act as a )/i;
const TRIVIAL_REPLY_RE =
  /^(?:收到|好的|明白|了解|OK)[。！!，,\s]*(?:我(?:继续|这就|马上|先|来)(?:检查|查看|看看|处理|核对).{0,55})?$/i;

interface ParsedCommit {
  sha: string;
  date: string;
  subject: string;
  body: string;
  files: string[];
  prodFiles: string[];
  kind: "fix" | "perf" | "security" | "refactor" | "decision";
}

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

function deriveAreaFromFiles(files: string[]): string {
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

/**
 * Distills recent Git bug fixes, security patches, and architectural refactors (default up to 200 commits)
 * into a structured Bug-Pattern Radar, Fragile Hotspot Map, and Engineering Gotchas page staged in
 * Kolv's Diff Review Inbox.
 */
export async function distillGitHistory(
  vault: KolvVault,
  repoDirInput: string,
  options?: {
    maxCommits?: number;
    autoMergeClean?: boolean;
    runtime?: LLMRuntimeOptions;
  }
): Promise<GitDistillResult> {
  const maxCommits = Math.max(5, Math.min(300, Math.round(options?.maxCommits ?? 200)));
  const isZh = options?.runtime?.language === "zh";
  const report = mineGitHotspots(repoDirInput, { maxCommits });
  const {
    repoDir: resolved,
    repoName,
    scannedCommits,
    commits,
    areaHotspots,
    fileHotspots,
    coChangePairs,
    patternClusters,
  } = report;

  if (commits.length === 0) {
    return {
      repoDir: resolved,
      repoName,
      scannedCommits,
      selectedLessons: 0,
      hotspotAreas: 0,
      patternClusters: 0,
      autoMerged: false,
      proposal: null,
      message: isZh
        ? `已扫描最近 ${scannedCommits} 条提交，未发现显著的修复或踩坑记录。`
        : `Scanned ${scannedCommits} recent commit(s); no substantive fix/security/perf lessons detected.`,
    };
  }

  const slug = slugify(`${repoName}-git-gotchas`);
  const existing = vault.getPage(slug);
  const now = new Date().toISOString();

  // Group top representative commits by module/area (prioritizing fix/security commits)
  const sortedLessons = [...commits].sort((a, b) => {
    const rank = (k: ParsedCommit["kind"]) => (k === "security" ? 0 : k === "fix" ? 1 : k === "perf" ? 2 : 3);
    return rank(a.kind) - rank(b.kind);
  });
  const byArea = new Map<string, ParsedCommit[]>();
  for (const c of sortedLessons.slice(0, 36)) {
    const area = deriveAreaFromFiles(c.prodFiles.length > 0 ? c.prodFiles : c.files);
    const list = byArea.get(area) ?? [];
    if (list.length < 5) {
      list.push(c);
      byArea.set(area, list);
    }
  }

  const kindLabel = (k: ParsedCommit["kind"]) =>
    isZh
      ? k === "security"
        ? "安全红线"
        : k === "fix"
          ? "Bug 踩坑"
          : k === "perf"
            ? "性能优化"
            : "架构演进"
      : k === "security"
        ? "Security Guardrail"
        : k === "fix"
          ? "Bug Fix Lesson"
          : k === "perf"
            ? "Performance"
            : "Architecture";

  let llmNarrative = "";
  const cfg = vault.getConfig();
  const resolvedProvider = resolveProviderSettings(cfg, options?.runtime);
  if (resolvedProvider.provider !== "local-heuristic") {
    try {
      const hotspotDigest = areaHotspots
        .slice(0, 10)
        .map(
          (h) =>
            `- ${h.area}: ${h.fixCount} fixes, ${h.securityCount} security, top files=[${h.topProdFiles
              .slice(0, 3)
              .map((f) => `${f.file}(${f.touches})`)
              .join(", ")}]`
        )
        .join("\n");
      const clusterDigest = patternClusters
        .slice(0, 6)
        .map(
          (cl) =>
            `- ${isZh ? cl.labelZh : cl.labelEn} (${cl.count} commits, areas: ${cl.areas.join(", ")}):\n` +
            cl.commits
              .slice(0, 4)
              .map((c) => `  * [${c.sha}] (${c.date}) ${c.subject} | files: ${c.files.slice(0, 3).join(", ")}`)
              .join("\n")
        )
        .join("\n");
      const coChangeDigest = coChangePairs
        .slice(0, 8)
        .map((p) => `- ${p.fileA} <-> ${p.fileB} (${p.count} co-fixes: ${p.sampleShas.join(", ")})`)
        .join("\n");
      const commitDigest = sortedLessons
        .slice(0, 24)
        .map(
          (c) =>
            `- [${c.sha}] (${c.date}, ${c.kind}) ${c.subject}${c.body ? ` | ${c.body.slice(0, 180)}` : ""} | files: ${(c.prodFiles.length > 0 ? c.prodFiles : c.files).slice(0, 3).join(", ")}`
        )
        .join("\n");
      const reply = await callLLM(
        cfg,
        isZh
          ? "你是资深系统工程师，正在把大样本 Git 修复历史提炼成 AI 编程助手（Codex / Claude Code / Cursor）修改和排查该项目的「可靠性故障雷达」。不要套用固定模板，完全根据这个项目自己的真实领域与历史数据，用简体中文输出两部分（不要输出 H1 标题）：\n1) **本项目高频回归模式与必守不变量**（5-8 条，每条点明根因模式、commit hash、涉及文件/模块及绝不能破坏的契约）；\n2) **跨文件联动与同类边界排查线索（Sibling-Bug Radar）**（3-5 条：结合共现耦合文件与已有修复，指出改 A 文件或查同类入口时必须同步核对哪些边界条件）。要求极度精炼、客观工程语气、杜绝空话。"
          : "You are a staff engineer distilling large-scale Git fix history into a repo-specific Reliability & Regression Radar for AI coding agents (Codex / Claude Code / Cursor). Inductively infer this project's own domain failure modes directly from the data. Output two concise sections (no H1 header):\n1) **Repo-Specific Recurring Regressions & Invariants** (5-8 concrete rules citing commit hashes and exact files/modules);\n2) **Co-Change Coupling & Sibling-Boundary Clues** (3-5 concrete clues pointing out hidden cross-file contracts and sibling entrypoints to verify). Stay maximally concrete and technical.",
        `Repository: ${repoName} (scanned ${scannedCommits} commits, ${commits.length} fix/perf/refactor matches)\n\nTop Fragile Production Hotspots:\n${hotspotDigest}\n\nCo-Change Coupled Files (fixed together >=2 times):\n${coChangeDigest || "(none)"}\n\nData-Driven Recurring Commit Topics:\n${clusterDigest || "(none)"}\n\nRepresentative Recent Fix Commits:\n${commitDigest}`,
        options?.runtime
      );
      if (reply?.trim()) llmNarrative = redactSecrets(reply.trim());
    } catch {
      // Fall back cleanly to deterministic heuristic distillation
    }
  }

  const citationCommits = sortedLessons.filter((c) => c.prodFiles.length > 0).slice(0, 8);
  const citations = (citationCommits.length > 0 ? citationCommits : sortedLessons.slice(0, 8)).map((c, idx) => ({
    id: String(idx + 1),
    source: c.prodFiles[0] ?? c.files[0] ?? `${repoName} (${c.sha})`,
    location: `${c.sha} · ${c.date}`,
    excerpt: c.subject,
  }));

  const existingPages = vault.listPages();
  const repoPrefix = slugify(repoName);
  const archLink = existingPages.find((p) => p.slug === `${repoPrefix}-architecture` || p.slug.endsWith("-architecture"));
  const relatedAreaLinks = new Set<string>();
  if (archLink) relatedAreaLinks.add(`[[${archLink.slug}|${archLink.title}]]`);
  for (const h of areaHotspots.slice(0, 8)) {
    const areaSlug = slugify(`${repoPrefix}-${h.area}`);
    const deepSlug = slugify(`${repoPrefix}-deep-${h.area}`);
    const match = existingPages.find(
      (p) => p.slug === deepSlug || p.slug === areaSlug || p.slug.endsWith(`-${slugify(h.area)}`)
    );
    if (match) relatedAreaLinks.add(`[[${match.slug}|${match.title}]]`);
  }

  // Quantitative Hotspot Table
  const hotspotTableLines: string[] = [];
  if (areaHotspots.length > 0) {
    hotspotTableLines.push(
      isZh ? "## 高频出事模块热力榜（Fix / Security Churn）" : "## Fragile Production Hotspots (Fix / Security Churn)",
      "",
      isZh
        ? "| 排名 | 模块 | Bug 修复 | 安全修复 | 高频改动生产文件 |"
        : "| Rank | Module | Bug Fixes | Security | Top Churn Production Files |",
      "|---:|---|---:|---:|---|"
    );
    areaHotspots.slice(0, 10).forEach((h, idx) => {
      const topFilesStr =
        h.topProdFiles
          .slice(0, 3)
          .map((f) => `\`${f.file}\` (${f.touches})`)
          .join(", ") || "—";
      hotspotTableLines.push(`| ${idx + 1} | \`${h.area}\` | ${h.fixCount} | ${h.securityCount} | ${topFilesStr} |`);
    });
    hotspotTableLines.push("");
  }

  // Top individual fragile files
  if (fileHotspots.length > 0) {
    const multiTouch = fileHotspots.filter((f) => f.touches >= 2).slice(0, 10);
    if (multiTouch.length > 0) {
      hotspotTableLines.push(
        isZh ? "### 反复被修的高危生产文件（≥2 次修复）" : "### Repeatedly Patched Production Files (≥2 fixes)",
        "",
        ...multiTouch.map(
          (f) =>
            `- \`${f.file}\` — **${f.touches} ${isZh ? "次修复" : "fixes"}** (\`${f.area}\`, ${f.kinds.join("/")})`
        ),
        ""
      );
    }
  }

  // Co-change coupling section (hidden cross-file contracts)
  if (coChangePairs.length > 0) {
    hotspotTableLines.push(
      isZh
        ? "### 跨文件共现耦合（同次修复同时改动 ≥2 次，隐藏契约）"
        : "### Co-Change Coupled Production Files (Fixed Together ≥2 Times)",
      "",
      ...coChangePairs.slice(0, 8).map(
        (p) =>
          `- \`${p.fileA}\` ↔ \`${p.fileB}\` — **${p.count} ${isZh ? "次联动修复" : "co-fixes"}** (${p.sampleShas
            .map((s) => `\`${s}\``)
            .join(", ")})`
      ),
      ""
    );
  }

  // Recurring Bug-Pattern Clusters section
  const clusterLines: string[] = [];
  const activeClusters = patternClusters.filter((cl) => cl.count >= 2).slice(0, 6);
  if (activeClusters.length > 0) {
    clusterLines.push(
      isZh ? "## 重复出现的根因 Bug 模式聚类" : "## Recurring Root-Cause Bug-Pattern Clusters",
      ""
    );
    for (const cl of activeClusters) {
      clusterLines.push(
        `### ${isZh ? cl.labelZh : cl.labelEn}（${cl.count} ${isZh ? "次" : "hits"} · ${cl.areas
          .slice(0, 4)
          .map((a) => `\`${a}\``)
          .join(", ")}）`
      );
      for (const c of cl.commits.slice(0, 4)) {
        const fHint = c.files.slice(0, 2).map((f) => `\`${f}\``).join(", ");
        clusterLines.push(`- \`${c.sha}\` (${c.date}) — ${c.subject}${fHint ? `（${fHint}）` : ""}`);
      }
      clusterLines.push("");
    }
  }

  const areaSections: string[] = [];
  if (relatedAreaLinks.size > 0) {
    areaSections.push(
      isZh
        ? `> 关联架构与深潜词条：${Array.from(relatedAreaLinks).join(" · ")}`
        : `> Related architecture & deep-dive entries: ${Array.from(relatedAreaLinks).join(" · ")}`,
      ""
    );
  }
  for (const [area, items] of Array.from(byArea.entries()).slice(0, 10)) {
    areaSections.push(`### \`${area}\``);
    for (const c of items.slice(0, 4)) {
      const fileHint = (c.prodFiles.length > 0 ? c.prodFiles : c.files).slice(0, 3).map((f) => `\`${f}\``).join(", ");
      const citeIdx = citationCommits.indexOf(c);
      const citeRef = citeIdx >= 0 && citeIdx < citations.length ? ` [^${citeIdx + 1}]` : "";
      areaSections.push(
        `- **[${kindLabel(c.kind)}]** \`${c.sha}\` (${c.date}) — ${c.subject}${fileHint ? `（涉及 ${fileHint}）` : ""}${citeRef}`
      );
    }
    areaSections.push("");
  }

  const archSlug = slugify(`${repoName}-architecture`);
  const hasArchPage = Boolean(vault.getPage(archSlug));

  const body = [
    isZh
      ? `# ${repoName} — Git 实战故障雷达、热点与避坑规则`
      : `# ${repoName} — Git Bug-Pattern Radar, Hotspots & Guardrails`,
    "",
    isZh
      ? `自动扫描 \`${repoName}\` 最近 **${scannedCommits} 条非合并提交**，提炼出 **${commits.length} 条**真实修复/安全/性能记录、**${areaHotspots.length} 个高频出事模块**与 **${activeClusters.length} 类重复根因模式**${hasArchPage ? `（关联 [[${archSlug}|${repoName} 架构总览]]）` : ""}。通过 MCP 接入 Codex / Claude Code / Cursor 后，Agent 可直奔脆弱边界排查同类 Bug 并避开历史雷区。[^1]`
      : `Automatically mined the last **${scannedCommits} non-merge commits** in \`${repoName}\`, extracting **${commits.length} fix/security/perf lessons**, **${areaHotspots.length} fragile production hotspots**, and **${activeClusters.length} recurring root-cause bug clusters**${hasArchPage ? ` (linked to [[${archSlug}|${repoName} Architecture]])` : ""}. Synced via MCP so Codex / Claude Code / Cursor can target fragile boundaries and avoid regressions. [^1]`,
    "",
    ...(llmNarrative
      ? [
          isZh ? "## 实战故障雷达与必守不变量" : "## Battle-Ready Bug Radar & Core Invariants",
          "",
          llmNarrative,
          "",
        ]
      : []),
    ...hotspotTableLines,
    ...clusterLines,
    isZh ? "## 按模块归类的典型历史修复" : "## Representative Module-Scoped Fix History",
    "",
    ...areaSections,
    isZh ? "## 原文溯源引用" : "## Sources & Citations",
    "",
    ...citations.map(
      (c) => `- [^${c.id}] ${c.source} | ${c.location} | "${c.excerpt.replace(/"/g, "'")}"`
    ),
  ].join("\n");

  const meta = {
    slug,
    title: isZh ? `${repoName} Git 故障雷达与避坑规则` : `${repoName} Git Bug Radar & Guardrails`,
    category: isZh ? "踩坑记录" : "Gotchas",
    tags: ["gotchas", "bug-patterns", "hotspots", "git-distilled", "agent-rules", slugify(repoName)],
    summary: isZh
      ? `从 ${repoName} 最近 ${scannedCommits} 条提交挖掘出 ${commits.length} 条修复教训、${areaHotspots.length} 个高危模块热力榜与 ${activeClusters.length} 类重复 Bug 模式。`
      : `Mined ${commits.length} fix lessons, ${areaHotspots.length} fragile hotspots, and ${activeClusters.length} recurring bug-pattern clusters from ${scannedCommits} commits of ${repoName}.`,
    updatedAt: now,
    sources: Array.from(new Set([...(existing?.sources ?? []), resolved])),
  };

  const proposal = vault.stageProposal({
    targetSlug: slug,
    title: meta.title,
    action: existing ? "update" : "create",
    reason: isZh
      ? `从 ${repoName} 最近 ${scannedCommits} 条提交中挖掘出 ${areaHotspots.length} 个高频出事模块、${activeClusters.length} 类重复根因模式与 ${commits.length} 条修复教训。`
      : `Mined ${areaHotspots.length} hotspot modules, ${activeClusters.length} recurring bug-pattern clusters, and ${commits.length} fix lessons from ${scannedCommits} commits of ${repoName}.`,
    proposedBy: isZh ? "Kolv 故障雷达" : "Kolv Bug Radar",
    newContent: serializeCompiledMarkdown(meta, body),
    citations,
    sources: [resolved],
  });

  if (options?.autoMergeClean && proposal.contradictions.length === 0) {
    const accepted = vault.acceptProposal(proposal.id);
    return {
      repoDir: resolved,
      repoName,
      scannedCommits,
      selectedLessons: commits.length,
      hotspotAreas: areaHotspots.length,
      patternClusters: activeClusters.length,
      autoMerged: true,
      mergedSlug: accepted.page.slug,
      proposal: accepted.proposal,
      message: isZh
        ? `已从 ${repoName} 最近 ${scannedCommits} 条提交挖掘 ${areaHotspots.length} 个热力模块与 ${activeClusters.length} 类重复 Bug 模式并直接入库。`
        : `Mined ${areaHotspots.length} hotspots & ${activeClusters.length} recurring bug patterns from ${scannedCommits} commits of ${repoName}.`,
    };
  }

  return {
    repoDir: resolved,
    repoName,
    scannedCommits,
    selectedLessons: commits.length,
    hotspotAreas: areaHotspots.length,
    patternClusters: activeClusters.length,
    autoMerged: false,
    proposal,
    message: isZh
      ? `已从 ${repoName} 最近 ${scannedCommits} 条提交挖掘 ${areaHotspots.length} 个热力模块与 ${activeClusters.length} 类重复 Bug 模式，等待审核入库。`
      : `Mined ${areaHotspots.length} hotspots & ${activeClusters.length} recurring bug patterns from ${scannedCommits} commits of ${repoName} for review.`,
  };
}

function decodeClaudeProjectName(dirName: string): string {
  const cleaned = dirName.replace(/^-+/, "");
  const parts = cleaned.split("-").filter(Boolean);
  if (parts.length <= 2) return cleaned || "claude-project";
  return parts.slice(-2).join("/");
}

function walkJsonlFiles(rootDir: string, maxDepth = 4, out: string[] = [], depth = 0): string[] {
  if (depth > maxDepth || !fs.existsSync(rootDir)) return out;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(rootDir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const full = path.join(rootDir, entry.name);
    if (entry.isDirectory()) {
      walkJsonlFiles(full, maxDepth, out, depth + 1);
    } else if (entry.isFile() && entry.name.endsWith(".jsonl")) {
      out.push(full);
    }
  }
  return out;
}

function extractSessionPreview(filePath: string, harness: "claude-code" | "codex"): { project?: string; preview: string } {
  try {
    const fd = fs.openSync(filePath, "r");
    try {
      const buf = Buffer.alloc(16 * 1024);
      const bytesRead = fs.readSync(fd, buf, 0, buf.length, 0);
      const head = buf.subarray(0, bytesRead).toString("utf8");
      const lines = head.split("\n").filter(Boolean);
      let project: string | undefined;
      let preview = "";

      for (const line of lines) {
        try {
          const obj = JSON.parse(line) as Record<string, unknown>;
          if (harness === "codex" && obj.type === "session_meta" && obj.payload && typeof obj.payload === "object") {
            const cwd = (obj.payload as Record<string, unknown>).cwd;
            if (typeof cwd === "string" && cwd.trim()) {
              project = path.basename(cwd.trim());
            }
          }
          if (!preview) {
            const text = extractUserTextFromRecord(obj, harness);
            if (text && text.length >= 6) {
              preview = redactSecrets(text.replace(/\s+/g, " ").trim()).slice(0, 90);
            }
          }
        } catch {
          // ignore partial trailing line
        }
      }
      return { project, preview: preview || path.basename(filePath) };
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return { preview: path.basename(filePath) };
  }
}

interface SessionTurn {
  role: "user" | "assistant";
  text: string;
}

function extractTurnFromRecord(obj: Record<string, unknown>, harness: "claude-code" | "codex"): SessionTurn | null {
  if (harness === "claude-code") {
    if (obj.isMeta === true) return null;
    if (obj.type !== "user" && obj.type !== "assistant") return null;
    const role: "user" | "assistant" = obj.type === "user" ? "user" : "assistant";
    const msg = obj.message as Record<string, unknown> | undefined;
    if (!msg) return null;
    let text = "";
    if (typeof msg.content === "string") {
      text = msg.content.trim();
    } else if (Array.isArray(msg.content)) {
      text = msg.content
        .filter(
          (b): b is { type: string; text: string } =>
            Boolean(b && typeof b === "object" && (b as { type?: string }).type === "text" && typeof (b as { text?: string }).text === "string")
        )
        .map((b) => b.text)
        .join("\n")
        .trim();
    }
    if (!text) return null;
    if (
      role === "user" &&
      (text.startsWith("<command-name>") ||
        text.startsWith("<command-message>") ||
        text.startsWith("<local-command") ||
        text.startsWith("<skill>") ||
        text.startsWith("<send_user_message") ||
        text.startsWith("This session is being continued") ||
        text.startsWith("#!/"))
    ) {
      return null;
    }
    return { role, text };
  }

  // Codex CLI format
  if (obj.type !== "response_item" || !obj.payload || typeof obj.payload !== "object") return null;
  const payload = obj.payload as Record<string, unknown>;
  if (payload.type !== "message") return null;
  if (payload.role !== "user" && payload.role !== "assistant") return null;
  const role: "user" | "assistant" = payload.role === "user" ? "user" : "assistant";
  if (!Array.isArray(payload.content)) return null;

  const allowedBlockTypes = role === "user" ? new Set(["input_text", "text"]) : new Set(["output_text", "text"]);
  const text = payload.content
    .filter(
      (b): b is { type: string; text: string } =>
        Boolean(
          b &&
            typeof b === "object" &&
            typeof (b as { text?: string }).text === "string" &&
            allowedBlockTypes.has(String((b as { type?: string }).type || ""))
        )
    )
    .map((b) => b.text)
    .join("\n")
    .trim();

  if (!text) return null;
  if (
    role === "user" &&
    (text.startsWith("<environment_context>") ||
      text.startsWith("# AGENTS.md") ||
      text.startsWith("<INSTRUCTIONS>") ||
      text.startsWith("<turn_aborted>") ||
      text.startsWith("<skill>") ||
      text.startsWith("<command-message>") ||
      text.startsWith("<send_user_message") ||
      text.startsWith("This session is being continued") ||
      text.startsWith("#!/"))
  ) {
    return null;
  }
  return { role, text };
}

function extractUserTextFromRecord(obj: Record<string, unknown>, harness: "claude-code" | "codex"): string | null {
  const turn = extractTurnFromRecord(obj, harness);
  return turn?.role === "user" ? turn.text : null;
}

/**
 * Discovers local Claude Code & Codex CLI session files (metadata-only, newest first).
 */
export function discoverAgentSessions(limit = 16): DiscoveredAgentSession[] {
  const home = os.homedir();
  const candidates: Array<{ harness: "claude-code" | "codex"; filePath: string; fallbackProject: string }> = [];

  const claudeRoot = path.join(home, ".claude", "projects");
  for (const fp of walkJsonlFiles(claudeRoot, 3)) {
    const relDir = path.basename(path.dirname(fp));
    const baseName = path.basename(fp);
    if (
      relDir === "subagents" ||
      baseName.startsWith("agent-") ||
      relDir.includes("-var-folders-") ||
      relDir.includes("-tmp-")
    ) {
      continue; // skip internal subagent logs & ephemeral temp test workspaces
    }
    candidates.push({
      harness: "claude-code",
      filePath: fp,
      fallbackProject: decodeClaudeProjectName(relDir),
    });
  }

  const codexRoot = path.join(home, ".codex", "sessions");
  for (const fp of walkJsonlFiles(codexRoot, 4)) {
    candidates.push({
      harness: "codex",
      filePath: fp,
      fallbackProject: "codex-session",
    });
  }

  const withStats: Array<DiscoveredAgentSession & { mtimeMs: number }> = [];
  for (const item of candidates) {
    try {
      const stat = fs.statSync(item.filePath);
      if (stat.size < 200) continue;
      const info = extractSessionPreview(item.filePath, item.harness);
      withStats.push({
        id: `${item.harness}:${path.basename(item.filePath, ".jsonl")}`,
        harness: item.harness,
        project: info.project || item.fallbackProject,
        path: item.filePath,
        sizeBytes: stat.size,
        updatedAt: stat.mtime.toISOString(),
        preview: info.preview,
        mtimeMs: stat.mtimeMs,
      });
    } catch {
      // ignore unreadable files
    }
  }

  return withStats
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
    .slice(0, Math.max(1, limit))
    .map(({ mtimeMs: _m, ...rest }) => rest);
}

const RULE_SIGNAL_RE =
  /(不要|别再|不要用|必须|一定要|记住|以后都|注意|坑|报错|失败|原因|解决|修复|改成|不要改|原则|规范|怎么回事|为什么|代理|端口|超时|权限|配置|安装|部署|never\b|always\b|must\b|don't\b|do not\b|remember\b|root cause|gotcha|workaround|fix(ed)?\b|avoid\b|prefer\b|error\b|failed\b|refused\b|timeout\b|bug\b)/i;

interface PairedSessionEpisode {
  harness: string;
  project: string;
  file: string;
  userPrompt: string;
  resolution: string;
  priority: number;
}

/**
 * Distills paired [user problem / correction -> assistant root cause & fix] lessons from local
 * Claude Code & Codex session logs, scrubbing all secrets and synthesizing structured rules via LLM when available.
 */
export async function distillAgentSessions(
  vault: KolvVault,
  sessionPaths: string[],
  options?: { autoMergeClean?: boolean; runtime?: LLMRuntimeOptions }
): Promise<SessionDistillResult> {
  const isZh = options?.runtime?.language === "zh";
  const home = os.homedir();
  const allowedRoots = [
    path.resolve(path.join(home, ".claude", "projects")),
    path.resolve(path.join(home, ".codex", "sessions")),
  ];

  const validPaths = sessionPaths
    .map((p) => path.resolve(p))
    .filter((resolved) => {
      if (!resolved.endsWith(".jsonl") || !fs.existsSync(resolved)) return false;
      return allowedRoots.some((root) => resolved.startsWith(root + path.sep));
    })
    .slice(0, 30);

  if (validPaths.length === 0) {
    return {
      scannedSessions: 0,
      extractedSignals: 0,
      providerUsed: "local-heuristic",
      autoMerged: false,
      proposal: null,
      message: isZh
        ? "未找到可用的本地 Claude Code / Codex 对话记录。"
        : "No valid local Claude Code / Codex session files selected.",
    };
  }

  const episodes: PairedSessionEpisode[] = [];

  for (const fp of validPaths) {
    const harness: "claude-code" | "codex" = fp.includes(`${path.sep}.claude${path.sep}`) ? "claude-code" : "codex";
    const info = extractSessionPreview(fp, harness);
    const project =
      info.project || (harness === "claude-code" ? decodeClaudeProjectName(path.basename(path.dirname(fp))) : "codex");

    try {
      const stat = fs.statSync(fp);
      // Read safely up to 12 MB per session file so end-of-session fixes are never truncated
      const raw =
        stat.size > 12 * 1024 * 1024
          ? fs.readFileSync(fp, "utf8").slice(-12 * 1024 * 1024)
          : fs.readFileSync(fp, "utf8");
      const lines = raw.split("\n").filter(Boolean);
      const turns: SessionTurn[] = [];
      for (const line of lines) {
        try {
          const obj = JSON.parse(line) as Record<string, unknown>;
          const turn = extractTurnFromRecord(obj, harness);
          if (turn) turns.push(turn);
        } catch {
          // ignore malformed line
        }
      }

      let addedForSession = 0;
      for (let i = 0; i < turns.length; i++) {
        if (turns[i].role !== "user") continue;
        const cleanUser = cleanSessionSnippet(turns[i].text, 240);
        if (cleanUser.length < 8 || NOISY_USER_PROMPT_RE.test(cleanUser)) continue;

        // Collect the substantive assistant reply following this user turn (before the next user turn)
        let bestReply = "";
        for (let j = i + 1; j < turns.length; j++) {
          if (turns[j].role === "user") break;
          const cleanAsst = cleanSessionSnippet(turns[j].text, 400);
          if (cleanAsst.length >= 25 && !TRIVIAL_REPLY_RE.test(cleanAsst)) {
            bestReply = cleanAsst; // prefer the final conclusive reply before next user turn
          }
        }

        const matchedSignal = RULE_SIGNAL_RE.test(cleanUser);
        if (matchedSignal && bestReply) {
          episodes.push({
            harness,
            project,
            file: path.basename(fp),
            userPrompt: cleanUser,
            resolution: bestReply,
            priority: 3,
          });
          addedForSession++;
          if (addedForSession >= 3) break;
        }
      }

      // If no regex signal matched in this session, still capture its primary Q&A pair if substantive
      if (addedForSession === 0 && turns.length >= 2) {
        const firstUser = turns.find((t) => {
          if (t.role !== "user") return false;
          const c = cleanSessionSnippet(t.text, 220);
          return c.length >= 10 && !NOISY_USER_PROMPT_RE.test(c);
        });
        const lastAsst = [...turns].reverse().find((t) => {
          if (t.role !== "assistant") return false;
          const c = cleanSessionSnippet(t.text, 360);
          return c.length >= 35 && !TRIVIAL_REPLY_RE.test(c);
        });
        if (firstUser && lastAsst) {
          episodes.push({
            harness,
            project,
            file: path.basename(fp),
            userPrompt: cleanSessionSnippet(firstUser.text, 220),
            resolution: cleanSessionSnippet(lastAsst.text, 360),
            priority: 1,
          });
        }
      }
    } catch {
      // ignore read failure
    }
  }

  if (episodes.length === 0) {
    return {
      scannedSessions: validPaths.length,
      extractedSignals: 0,
      providerUsed: "local-heuristic",
      autoMerged: false,
      proposal: null,
      message: isZh
        ? `已深度扫描 ${validPaths.length} 个本地对话，暂未发现可提炼的有效问答记录。`
        : `Scanned ${validPaths.length} session(s); no substantive problem/solution pairs found.`,
    };
  }

  // Deduplicate and rank highest-signal episodes first
  const uniqueEpisodes = Array.from(
    new Map(
      episodes
        .sort((a, b) => b.priority - a.priority)
        .map((ep) => [ep.userPrompt.slice(0, 55).toLowerCase(), ep])
    ).values()
  ).slice(0, 24);

  let llmSynthesis = "";
  let providerUsed = "local-heuristic";
  let modelUsed: string | undefined;
  let llmWarning: string | undefined;

  const cfg = vault.getConfig();
  const resolvedProvider = resolveProviderSettings(cfg, options?.runtime);
  if (resolvedProvider.provider !== "local-heuristic") {
    try {
      const promptBody = uniqueEpisodes
        .map(
          (ep, i) =>
            `### 片段 ${i + 1} [${ep.harness} · 项目: ${ep.project}]\n- 用户提问/纠正：${ep.userPrompt}\n- AI 排查结论/解法：${ep.resolution}`
        )
        .join("\n\n");

      const reply = await callLLM(
        cfg,
        isZh
          ? [
              "你是一位顶级 Staff Engineer 与 AI Agent 记忆编译器。",
              "请深度分析下面从用户本机所有 Claude Code / Codex 历史会话中提取的「问题/纠正 + AI 解法」成对记录，提炼出一份极其干货、可直接喂给后续 AI 编程助手的《实战避坑与永久工作规范》。",
              "严格按以下 3 个二级标题组织（不要输出 H1 标题）：",
              "## 1. 用户明确偏好与行为红线（DO / DON'T）",
              "## 2. 高频报错与根因速查（症状 → 根因 → 验证解法）",
              "## 3. 工程架构与工具链经验沉淀",
              "要求：合并重复项、去除寒暄废话、保留具体端口/命令/报错信息/文件路径、严禁编造记录里不存在的细节、保持脱敏。",
            ].join("\n")
          : [
              "You are a Staff Engineer and AI Agent Memory Compiler.",
              "Synthesize the following paired [User Problem/Correction -> Assistant Resolution] episodes from local Claude Code & Codex sessions into a high-signal playbook for future coding agents.",
              "Structure under exactly 3 H2 sections (no H1 header):",
              "## 1. User Preferences & Guardrails (DO / DON'T)",
              "## 2. Troubleshooting & Root-Cause Playbook (Symptom -> Cause -> Fix)",
              "## 3. Reusable Engineering & Workflow Takeaways",
              "Deduplicate, keep exact commands/ports/error messages, never invent facts, keep secrets redacted.",
            ].join("\n"),
        promptBody,
        options?.runtime
      );
      if (reply?.trim()) {
        llmSynthesis = redactSecrets(reply.trim());
        providerUsed = resolvedProvider.provider;
        modelUsed = resolvedProvider.model;
      }
    } catch (err) {
      llmWarning = formatFriendlyLlmError(
        resolvedProvider.provider,
        err instanceof Error ? err.message : String(err),
        isZh,
        resolvedProvider.apiKey
      );
    }
  }

  const slug = "agent-session-learned-rules";
  const existing = vault.getPage(slug);
  const now = new Date().toISOString();

  const citations = uniqueEpisodes.slice(0, 6).map((ep, idx) => ({
    id: String(idx + 1),
    source: `${ep.harness} (${ep.project})`,
    location: ep.file,
    excerpt: `${smartTruncate(ep.userPrompt, 70)} → ${smartTruncate(ep.resolution, 80)}`,
  }));

  const pairedDigestLines = uniqueEpisodes.slice(0, 12).map((ep, idx) => {
    const ref = idx < 6 ? ` [^${idx + 1}]` : "";
    return [
      `- **[${ep.harness} · \`${ep.project}\`]** ${isZh ? "问题/要求" : "Issue"}：${ep.userPrompt}${ref}`,
      `  - **${isZh ? "排查结论与解法" : "Resolution"}**：${ep.resolution}`,
    ].join("\n");
  });

  const engineBadge =
    providerUsed !== "local-heuristic"
      ? `${providerUsed}${modelUsed ? ` (${modelUsed})` : ""}`
      : isZh
        ? "本地快速提炼模式"
        : "local-heuristic";

  const body = [
    isZh
      ? "# 个人 AI 避坑手册与工作规范（全量会话提炼）"
      : "# Personal AI Gotchas & Playbook (Full Session Synthesis)",
    "",
    isZh
      ? `由 **${engineBadge}** 深度扫描本机全部 **${validPaths.length} 个编程 Agent 会话**（Claude Code / Codex），成对提取 **${uniqueEpisodes.length} 组**「问题/纠正 → 根因与解法」（所有敏感密钥已在本地脱敏）。[^1]`
      : `Synthesized by **${engineBadge}** across **${validPaths.length} local coding agent sessions** (Claude Code / Codex), pairing **${uniqueEpisodes.length} problem-and-resolution episodes** (all secrets locally redacted). [^1]`,
    ...(llmWarning
      ? [
          "",
          isZh
            ? `> ⚠️ 大模型调用失败（${llmWarning}），当前展示本地成对提取结果。`
            : `> ⚠️ LLM synthesis failed (${llmWarning}); showing local paired extraction.`,
        ]
      : []),
    "",
    ...(llmSynthesis
      ? [llmSynthesis, ""]
      : []),
    isZh ? "## 原始问答与解法摘录（已脱敏）" : "## Paired Problem & Resolution Excerpts (Redacted)",
    "",
    ...pairedDigestLines,
    "",
    isZh ? "## 原文溯源引用" : "## Sources & Citations",
    "",
    ...citations.map(
      (c) => `- [^${c.id}] ${c.source} | ${c.location} | "${c.excerpt.replace(/"/g, "'")}"`
    ),
  ].join("\n");

  const meta = {
    slug,
    title: isZh ? "个人 AI 避坑手册与工作规范" : "Personal AI Gotchas & Playbook",
    category: isZh ? "踩坑记录" : "Gotchas",
    tags: ["agent-rules", "gotchas", "session-memory", "claude-code", "codex"],
    summary: isZh
      ? `由 ${engineBadge} 扫描 ${validPaths.length} 个本地会话，深度提炼的 ${uniqueEpisodes.length} 组实战排障解法与个人工作规范。`
      : `Deep-distilled ${uniqueEpisodes.length} troubleshooting & workflow lessons from ${validPaths.length} local sessions via ${engineBadge}.`,
    updatedAt: now,
    sources: Array.from(new Set(validPaths.map((p) => path.basename(p)))),
  };

  const proposal = vault.stageProposal({
    targetSlug: slug,
    title: meta.title,
    action: existing ? "update" : "create",
    reason: isZh
      ? `由 ${engineBadge} 扫描全部 ${validPaths.length} 个本地 AI 对话，成对提炼出 ${uniqueEpisodes.length} 组实战避坑经验。`
      : `Distilled ${uniqueEpisodes.length} paired lessons from ${validPaths.length} local AI sessions via ${engineBadge}.`,
    proposedBy: isZh ? `Kolv 深度蒸馏 (${engineBadge})` : `Kolv Deep Distiller (${engineBadge})`,
    newContent: serializeCompiledMarkdown(meta, body),
    citations,
    sources: validPaths.map((p) => path.basename(p)),
  });

  if (options?.autoMergeClean && proposal.contradictions.length === 0) {
    const accepted = vault.acceptProposal(proposal.id);
    return {
      scannedSessions: validPaths.length,
      extractedSignals: uniqueEpisodes.length,
      providerUsed,
      modelUsed,
      llmWarning,
      autoMerged: true,
      mergedSlug: accepted.page.slug,
      proposal: accepted.proposal,
      message: isZh
        ? `已用 ${engineBadge} 深度扫描全部 ${validPaths.length} 条本地对话，提炼出 ${uniqueEpisodes.length} 组问题与解法并存入记忆库。`
        : `Deep-scanned ${validPaths.length} sessions via ${engineBadge} and saved ${uniqueEpisodes.length} paired lessons.`,
    };
  }

  return {
    scannedSessions: validPaths.length,
    extractedSignals: uniqueEpisodes.length,
    providerUsed,
    modelUsed,
    llmWarning,
    autoMerged: false,
    proposal,
    message: isZh
      ? `已用 ${engineBadge} 扫描 ${validPaths.length} 条对话提炼 ${uniqueEpisodes.length} 组经验，等待确认。`
      : `Extracted ${uniqueEpisodes.length} paired lessons from ${validPaths.length} sessions via ${engineBadge}.`,
  };
}
