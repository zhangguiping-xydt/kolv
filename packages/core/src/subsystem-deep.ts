import fs from "node:fs";
import path from "node:path";
import type { KolvVault } from "./vault.js";
import type { Citation, ReviewProposal } from "./types.js";
import { resolveEffectiveRepoRoot } from "./codebase-analyzer.js";
import { mineGitHotspots, redactSecrets, type GitHotspotReport } from "./memory-distiller.js";
import { serializeMarkdown, slugify } from "./markdown.js";
import { callLLM, formatFriendlyLlmError, resolveProviderSettings, type LLMRuntimeOptions } from "./llm.js";

const IGNORED_DIRS = new Set([
  ".git",
  ".kolv",
  ".wiki",
  "node_modules",
  "dist",
  "build",
  ".next",
  ".turbo",
  "target",
  "vendor",
  "__pycache__",
  ".venv",
  "coverage",
  "fixtures",
  "testdata",
  "__mocks__",
]);

const CODE_EXTS = new Set([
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
  ".rb",
  ".php",
  ".c",
  ".cpp",
  ".h",
  ".sql",
]);

const BOUNDARY_SIGNAL_RE =
  /\b(throw\s+new|catch\s*\(|process\.exit|AbortController|abort|timeout|setTimeout|clearTimeout|fallback|default[A-Z]|normalize|validate|sanitize|resolvePath|realpath|lock|mutex|retry|reconnect|cleanup|dispose|TODO|FIXME|HACK|XXX|@ts-ignore|@ts-expect-error)\b/;

export interface SubsystemFileInsight {
  relPath: string;
  lines: number;
  churnTouches: number;
  exports: string[];
  boundaryLines: Array<{ line: number; text: string }>;
  excerpt: string;
}

export interface SubsystemDossier {
  repoDir: string;
  repoName: string;
  subsystem: string;
  totalProdFiles: number;
  totalProdLines: number;
  testFiles: string[];
  hotspots: GitHotspotReport | null;
  topFiles: SubsystemFileInsight[];
}

export interface SubsystemCompileResult {
  repoDir: string;
  repoName: string;
  subsystem: string;
  slug: string;
  title: string;
  analyzedFiles: number;
  subsystemFixes: number;
  providerUsed: string;
  modelUsed?: string;
  llmWarning?: string;
  autoMerged: boolean;
  proposal: ReviewProposal;
  message: string;
}

function isTestFile(relPath: string): boolean {
  const lower = relPath.toLowerCase();
  const base = path.basename(lower);
  return (
    /(^|\/)(__tests__|tests?|e2e)\//.test(lower) ||
    /\.(test|spec)\.[a-z0-9]+$/.test(base) ||
    /_test\.(go|py|rs)$/.test(base)
  );
}

function deriveRepoName(resolved: string): string {
  let repoName = path.basename(resolved);
  if (/^(?:repository|repo|src|worktree|code)$/i.test(repoName)) {
    try {
      const pkgPath = path.join(resolved, "package.json");
      if (fs.existsSync(pkgPath)) {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as { name?: string };
        if (typeof pkg.name === "string" && pkg.name.trim()) {
          repoName = pkg.name.trim().replace(/^@[^/]+\//, "");
        }
      }
    } catch {
      // keep basename
    }
  }
  return repoName;
}

function readHeadUtf8(fullPath: string, maxBytes = 96 * 1024): string {
  const fd = fs.openSync(fullPath, "r");
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) return "";
    const toRead = Math.min(stat.size, maxBytes);
    const buf = Buffer.allocUnsafe(toRead);
    const bytesRead = fs.readSync(fd, buf, 0, toRead, 0);
    return buf.subarray(0, bytesRead).toString("utf8");
  } finally {
    fs.closeSync(fd);
  }
}

function extractTopExports(content: string): string[] {
  const found = new Set<string>();
  const re =
    /^\s*(?:export\s+(?:default\s+)?(?:async\s+)?(?:function|class|const|let|type|interface|enum)\s+([A-Za-z_$][\w$]*)|pub\s+(?:async\s+)?(?:fn|struct|enum|trait)\s+([A-Za-z_][\w]*)|def\s+([A-Za-z_][\w]*)|func\s+(?:\([^)]*\)\s*)?([A-Z][\w]*))/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    const name = m[1] || m[2] || m[3] || m[4];
    if (name && name.length <= 60) found.add(name);
    if (found.size >= 16) break;
  }
  return Array.from(found);
}

function extractBoundaryLines(lines: string[], limit = 10): Array<{ line: number; text: string }> {
  const hits: Array<{ line: number; text: string }> = [];
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("import ")) continue;
    if (BOUNDARY_SIGNAL_RE.test(trimmed)) {
      hits.push({
        line: i + 1,
        text: trimmed.length > 130 ? `${trimmed.slice(0, 127)}...` : trimmed,
      });
      if (hits.length >= limit) break;
    }
  }
  return hits;
}

function buildNumberedExcerpt(lines: string[], maxLines = 42): string {
  // Skip leading import/comment blocks so the excerpt shows real logic, not 35 lines of imports
  let start = 0;
  while (start < Math.min(lines.length, 60)) {
    const t = lines[start].trim();
    if (
      !t ||
      t.startsWith("import ") ||
      t.startsWith("from ") ||
      t.startsWith("//") ||
      t.startsWith("/*") ||
      t.startsWith("*") ||
      t.startsWith("*/") ||
      t.startsWith("use ")
    ) {
      start++;
      continue;
    }
    break;
  }
  const slice = lines.slice(start, start + maxLines);
  return slice
    .map((l, idx) => `L${start + idx + 1}: ${l.length > 140 ? `${l.slice(0, 137)}...` : l}`)
    .join("\n");
}

function walkSubsystemFiles(
  rootDir: string,
  subDir: string,
  maxFiles = 400
): { prodFiles: Array<{ fullPath: string; relPath: string }>; testFiles: string[] } {
  const prodFiles: Array<{ fullPath: string; relPath: string }> = [];
  const testFiles: string[] = [];
  const queue: Array<{ dir: string; depth: number }> = [{ dir: subDir, depth: 0 }];
  let visited = 0;

  while (queue.length > 0 && visited < 4000) {
    const cur = queue.shift()!;
    if (cur.depth > 8) continue;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(cur.dir, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      visited++;
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (entry.name.startsWith(".") || IGNORED_DIRS.has(entry.name)) continue;
        queue.push({ dir: path.join(cur.dir, entry.name), depth: cur.depth + 1 });
        continue;
      }
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!CODE_EXTS.has(ext)) continue;
      const fullPath = path.join(cur.dir, entry.name);
      const relPath = path.relative(rootDir, fullPath).replace(/\\/g, "/");
      if (isTestFile(relPath)) {
        if (testFiles.length < 25) testFiles.push(relPath);
      } else if (prodFiles.length < maxFiles) {
        prodFiles.push({ fullPath, relPath });
      }
    }
  }
  return { prodFiles, testFiles };
}

/**
 * Performs a fast, read-only engineering deep inspection of a specific repository subsystem
 * (e.g. `src/cli`, `src/config`, `src/gateway`), coupling subsystem-scoped Git fix-churn hotspots
 * with line-numbered exports, boundary guards, error paths, and local test entrypoints.
 */
export function inspectSubsystemDeep(
  repoDirInput: string,
  subsystemRelPath: string,
  options?: {
    maxCommits?: number;
    maxFiles?: number;
  }
): SubsystemDossier {
  const repoRoot = fs.realpathSync(resolveEffectiveRepoRoot(path.resolve(repoDirInput)));
  const cleanSub = subsystemRelPath.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  if (!cleanSub || cleanSub.includes("..") || cleanSub.includes("\0")) {
    throw new Error(`Invalid subsystem path: ${subsystemRelPath}`);
  }

  const targetDir = path.resolve(repoRoot, cleanSub);
  if (!fs.existsSync(targetDir)) {
    throw new Error(`Subsystem path not found inside repository: ${cleanSub}`);
  }
  const realTarget = fs.realpathSync(targetDir);
  if (realTarget !== repoRoot && !realTarget.startsWith(repoRoot + path.sep)) {
    throw new Error(`Subsystem path escapes repository root: ${subsystemRelPath}`);
  }

  const repoName = deriveRepoName(repoRoot);
  const stat = fs.statSync(realTarget);
  const isSingleFile = stat.isFile();

  let hotspots: GitHotspotReport | null = null;
  if (fs.existsSync(path.join(repoRoot, ".git"))) {
    try {
      hotspots = mineGitHotspots(repoRoot, {
        maxCommits: Math.max(20, Math.min(250, Math.round(options?.maxCommits ?? 160))),
        pathPrefix: cleanSub,
      });
    } catch {
      hotspots = null;
    }
  }

  const churnByFile = new Map<string, number>();
  if (hotspots) {
    for (const fh of hotspots.fileHotspots) {
      churnByFile.set(fh.file, fh.touches);
    }
  }

  const walked = isSingleFile
    ? { prodFiles: [{ fullPath: realTarget, relPath: cleanSub }], testFiles: [] }
    : walkSubsystemFiles(repoRoot, realTarget);

  let totalProdLines = 0;
  const scored: Array<{ insight: SubsystemFileInsight; score: number }> = [];

  for (const f of walked.prodFiles) {
    let raw = "";
    try {
      raw = readHeadUtf8(f.fullPath, 96 * 1024);
    } catch {
      continue;
    }
    const lines = raw.split(/\r?\n/);
    totalProdLines += lines.length;
    const churnTouches = churnByFile.get(f.relPath) ?? 0;
    const exports = extractTopExports(raw);
    const boundaryLines = extractBoundaryLines(lines, 10);
    const base = path.basename(f.relPath).toLowerCase();
    const isEntry =
      /^(index|main|cli|server|gateway|config|daemon|router|runner|store|service|handler)\./.test(base) ? 1 : 0;
    const isTinyBarrel = lines.length <= 20 && boundaryLines.length === 0 ? -4 : 0;
    const score =
      churnTouches * 10 +
      Math.min(boundaryLines.length, 8) * 2.2 +
      isEntry * 4 +
      Math.min(exports.length, 10) * 0.6 +
      Math.min(lines.length / 80, 4) +
      isTinyBarrel;

    scored.push({
      score,
      insight: {
        relPath: f.relPath,
        lines: lines.length,
        churnTouches,
        exports: exports.slice(0, 12),
        boundaryLines,
        excerpt: buildNumberedExcerpt(lines, 36),
      },
    });
  }

  const topLimit = Math.max(3, Math.min(12, Math.round(options?.maxFiles ?? 8)));
  scored.sort((a, b) => b.score - a.score || b.insight.lines - a.insight.lines);
  const topFiles = scored.slice(0, topLimit).map((s) => s.insight);

  return {
    repoDir: repoRoot,
    repoName,
    subsystem: cleanSub,
    totalProdFiles: walked.prodFiles.length,
    totalProdLines,
    testFiles: walked.testFiles,
    hotspots,
    topFiles,
  };
}

/**
 * Compiles an engineering-grade Subsystem Deep-Dive & Audit Dossier into the Kolv vault
 * (staged in Review Inbox or auto-merged when clean), coupling subsystem fix-churn history
 * with real file:line invariants, fragile boundary conditions, and local E2E test entrypoints.
 */
export async function compileSubsystemDeepPage(
  vault: KolvVault,
  repoDirInput: string,
  subsystemRelPath: string,
  options?: {
    maxCommits?: number;
    autoMergeClean?: boolean;
    runtime?: LLMRuntimeOptions;
  }
): Promise<SubsystemCompileResult> {
  const isZh = options?.runtime?.language === "zh";
  const dossier = inspectSubsystemDeep(repoDirInput, subsystemRelPath, {
    maxCommits: options?.maxCommits ?? 160,
    maxFiles: 6,
  });

  const slug = slugify(`${dossier.repoName}-deep-${dossier.subsystem.replace(/\//g, "-")}`);
  const title = isZh
    ? `${dossier.repoName} 子系统深潜：${dossier.subsystem}`
    : `${dossier.repoName} Subsystem Deep-Dive: ${dossier.subsystem}`;
  const existing = vault.getPage(slug);
  const now = new Date().toISOString();

  const archSlug = slugify(`${dossier.repoName}-architecture`);
  const gotchasSlug = slugify(`${dossier.repoName}-git-gotchas`);
  const hasArch = Boolean(vault.getPage(archSlug));
  const hasGotchas = Boolean(vault.getPage(gotchasSlug));

  const fixCommits = dossier.hotspots?.commits ?? [];
  const activeClusters = (dossier.hotspots?.patternClusters ?? []).filter((c) => c.count >= 1).slice(0, 5);

  const citations: Citation[] = dossier.topFiles.slice(0, 8).map((f, idx) => {
    const firstBoundary = f.boundaryLines[0];
    return {
      id: String(idx + 1),
      source: f.relPath,
      location: firstBoundary ? `L${firstBoundary.line}` : `L1-L${Math.min(f.lines, 40)}`,
      excerpt: firstBoundary?.text || (f.exports.length > 0 ? `exports: ${f.exports.slice(0, 5).join(", ")}` : `${f.lines} LOC`),
    };
  });

  const cfg = vault.getConfig();
  const resolvedProvider = resolveProviderSettings(cfg, options?.runtime);
  let llmBody = "";
  let llmWarning: string | undefined;

  if (resolvedProvider.provider !== "local-heuristic") {
    try {
      const filesDigest = dossier.topFiles
        .map((f, idx) => {
          const boundaries = f.boundaryLines
            .slice(0, 6)
            .map((b) => `    L${b.line}: ${b.text}`)
            .join("\n");
          return [
            `### [${idx + 1}] ${f.relPath} (${f.lines} LOC, recent fix touches: ${f.churnTouches})`,
            `Exports: ${f.exports.join(", ") || "(none)"}`,
            boundaries ? `Critical boundary/error lines:\n${boundaries}` : "",
            `Code head:\n${f.excerpt.slice(0, 950)}`,
          ]
            .filter(Boolean)
            .join("\n");
        })
        .join("\n\n");

      const commitsDigest = fixCommits
        .slice(0, 12)
        .map(
          (c) =>
            `- [${c.sha}] (${c.date}, ${c.kind}) ${c.subject} | files: ${(c.prodFiles.length > 0 ? c.prodFiles : c.files).slice(0, 3).join(", ")}`
        )
        .join("\n");

      const systemPrompt = isZh
        ? [
            "你是资深软件工程师，正在为 AI 编程助手（Codex / Claude Code / Cursor）编写某子系统的「工程维护与可靠性笔记」。",
            "不要写空洞的目录介绍！直接用简体中文输出以下 5 个高密度二级章节（不要输出 H1 标题，也不要输出引用列表）：",
            "## 核心执行链路与关键入口（给出具体 `file:line` 和函数名）",
            "## 关键状态不变量与契约（列出修改本模块绝不能破坏的 4-7 条硬性不变量，引用 `[^1]` 等编号）",
            "## 历史高频回归与脆弱边界（结合子模块真实 Git 修复提交，指出哪些文件和边界最容易回归）",
            "## 同类边界核对清单（指出 3-5 个日常修改时最值得检查的功能边界，如配置优先级、默认值、退出码、路径规范化、状态清理）",
            "## 本机端到端验证入口（给出具体本地测试文件与可复现验证思路）",
          ].join("\n")
        : [
            "You are a staff software engineer writing a practical Subsystem Reliability & Maintenance Guide for AI coding agents (Codex / Claude Code / Cursor).",
            "Zero high-level fluff! Output exactly 5 dense H2 sections (no H1 title, no trailing citations section):",
            "## Core Execution Flow & Entrypoints (cite exact `file:line` and symbols)",
            "## Critical State Invariants & Contracts (4-7 concrete invariants that must never be violated, citing `[^1]` etc.)",
            "## Historical Regressions & Fragile Boundaries (grounded in subsystem Git fix commits)",
            "## Sibling-Behavior Checkpoints (3-5 concrete file:line functional edge cases worth verifying: config precedence, defaults, exit codes, cleanup, or path normalization)",
            "## Local End-to-End Verification Entrypoints (concrete local test files & repro commands)",
          ].join("\n");

      const userPrompt = [
        `Repository: ${dossier.repoName}`,
        `Subsystem: ${dossier.subsystem} (${dossier.totalProdFiles} prod files, ${dossier.totalProdLines.toLocaleString()} LOC)`,
        `Related pages: ${hasArch ? `[[${archSlug}]]` : ""} ${hasGotchas ? `[[${gotchasSlug}]]` : ""}`,
        `Local test files (${dossier.testFiles.length}): ${dossier.testFiles.slice(0, 12).join(", ") || "(none found)"}`,
        "",
        "Recent Subsystem Fix/Security Commits:",
        commitsDigest || "(none in scanned window)",
        "",
        "Top High-Churn & Core Production Files:",
        filesDigest.slice(0, 10_000),
      ].join("\n");

      const reply = await callLLM(cfg, systemPrompt, userPrompt, options?.runtime);
      if (reply?.trim()) {
        llmBody = redactSecrets(reply.trim());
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

  const deterministicSections: string[] = [];
  if (!llmBody) {
    deterministicSections.push(
      isZh ? "## 核心文件与关键边界信号" : "## Core Files & Critical Boundary Signals",
      ""
    );
    for (let i = 0; i < dossier.topFiles.length; i++) {
      const f = dossier.topFiles[i];
      const citeRef = i < citations.length ? ` [^${i + 1}]` : "";
      deterministicSections.push(
        `### \`${f.relPath}\`（${f.lines} LOC · ${isZh ? `近期修复 ${f.churnTouches} 次` : `${f.churnTouches} recent fixes`}）${citeRef}`
      );
      if (f.exports.length > 0) {
        deterministicSections.push(
          `- **${isZh ? "核心导出" : "Exports"}**: ${f.exports.slice(0, 8).map((e) => `\`${e}\``).join(", ")}`
        );
      }
      for (const b of f.boundaryLines.slice(0, 5)) {
        deterministicSections.push(`- \`L${b.line}\`: \`${b.text.replace(/`/g, "'")}\``);
      }
      deterministicSections.push("");
    }
    if (fixCommits.length > 0) {
      deterministicSections.push(
        isZh ? "## 子模块近期修复提交记录" : "## Recent Subsystem Fix Commits",
        "",
        ...fixCommits.slice(0, 12).map((c) => `- \`${c.sha}\` (${c.date}, ${c.kind}) — ${c.subject}`),
        ""
      );
    }
    if (dossier.testFiles.length > 0) {
      deterministicSections.push(
        isZh ? "## 本机关联测试文件" : "## Local Test Files",
        "",
        ...dossier.testFiles.slice(0, 12).map((t) => `- \`${t}\``),
        ""
      );
    }
  }

  const linkBadges = [
    hasArch ? `[[${archSlug}|${dossier.repoName} ${isZh ? "架构总览" : "Architecture"}]]` : "",
    hasGotchas ? `[[${gotchasSlug}|${dossier.repoName} ${isZh ? "故障雷达" : "Bug Radar"}]]` : "",
  ].filter(Boolean);

  const hotspotSummaryTable =
    dossier.topFiles.length > 0
      ? [
          isZh ? "## 高危与核心生产文件一览" : "## High-Churn & Core Production Files",
          "",
          isZh ? "| 文件 | 代码行 | 近期修复次数 | 核心导出 |" : "| File | LOC | Fix Touches | Key Exports |",
          "|---|---:|---:|---|",
          ...dossier.topFiles.map(
            (f, idx) =>
              `| \`${f.relPath}\`${idx < citations.length ? ` [^${idx + 1}]` : ""} | ${f.lines} | ${f.churnTouches} | ${f.exports.slice(0, 4).map((e) => `\`${e}\``).join(", ") || "—"} |`
          ),
          "",
        ]
      : [];

  const clusterNote =
    activeClusters.length > 0
      ? [
          isZh
            ? `> **子模块高频故障类型**：${activeClusters.map((c) => `${c.labelZh}（${c.count}）`).join(" · ")}`
            : `> **Recurring subsystem failure patterns**: ${activeClusters.map((c) => `${c.labelEn} (${c.count})`).join(" · ")}`,
          "",
        ]
      : [];

  const body = [
    `# ${title}`,
    "",
    isZh
      ? `针对 \`${dossier.subsystem}\`（共 **${dossier.totalProdFiles} 个生产文件 / ${dossier.totalProdLines.toLocaleString()} 行代码**，关联近期 **${fixCommits.length} 条修复记录**）的工程级深潜与缺陷审计档案${linkBadges.length > 0 ? `（关联 ${linkBadges.join(" · ")}）` : ""}。[^1]`
      : `Engineering-grade deep-dive and bug-audit dossier for \`${dossier.subsystem}\` (**${dossier.totalProdFiles} production files / ${dossier.totalProdLines.toLocaleString()} LOC**, **${fixCommits.length} recent subsystem fix commits**)${linkBadges.length > 0 ? ` (linked to ${linkBadges.join(" · ")})` : ""}. [^1]`,
    "",
    ...clusterNote,
    ...(llmBody ? [llmBody, ""] : deterministicSections),
    ...hotspotSummaryTable,
    isZh ? "## 原文溯源引用" : "## Sources & Citations",
    "",
    ...citations.map((c) => `- [^${c.id}] ${c.source} | ${c.location} | "${c.excerpt.replace(/"/g, "'")}"`),
  ].join("\n");

  const meta = {
    slug,
    title,
    category: isZh ? "子系统深潜" : "Deep Dive",
    tags: ["deep-dive", "invariants", "bug-patterns", slugify(dossier.repoName), slugify(dossier.subsystem)],
    summary: isZh
      ? `${dossier.subsystem} 工程级深潜档案：${dossier.totalProdFiles} 个生产文件、${fixCommits.length} 条子模块历史修复、关键不变量与潜在风险边界。`
      : `Deep engineering dossier for ${dossier.subsystem}: ${dossier.totalProdFiles} prod files, ${fixCommits.length} recent fix commits, state invariants & audit surfaces.`,
    updatedAt: now,
    sources: Array.from(new Set([...(existing?.sources ?? []), dossier.repoDir])),
  };

  const proposal = vault.stageProposal({
    targetSlug: slug,
    title,
    action: existing ? "update" : "create",
    reason: isZh
      ? `深度编译子系统 \`${dossier.subsystem}\`（分析 ${dossier.topFiles.length} 个核心/高频修复文件与 ${fixCommits.length} 条历史修复）。`
      : `Deep-compiled subsystem \`${dossier.subsystem}\` (${dossier.topFiles.length} core/high-churn files & ${fixCommits.length} subsystem fix commits).`,
    proposedBy: isZh ? "Kolv 子系统深潜编译器" : "Kolv Deep Subsystem Compiler",
    newContent: serializeMarkdown(meta, body),
    citations,
    sources: [dossier.repoDir],
  });

  if (options?.autoMergeClean && proposal.contradictions.length === 0) {
    const accepted = vault.acceptProposal(proposal.id);
    return {
      repoDir: dossier.repoDir,
      repoName: dossier.repoName,
      subsystem: dossier.subsystem,
      slug: accepted.page.slug,
      title,
      analyzedFiles: dossier.topFiles.length,
      subsystemFixes: fixCommits.length,
      providerUsed: llmBody ? resolvedProvider.provider : "local-heuristic",
      modelUsed: llmBody ? resolvedProvider.model : undefined,
      llmWarning,
      autoMerged: true,
      proposal: accepted.proposal,
      message: isZh
        ? `已深度编译子系统 ${dossier.subsystem} 并直接入库（[[${accepted.page.slug}]]）。`
        : `Deep-compiled subsystem ${dossier.subsystem} and saved directly to [[${accepted.page.slug}]].`,
    };
  }

  return {
    repoDir: dossier.repoDir,
    repoName: dossier.repoName,
    subsystem: dossier.subsystem,
    slug,
    title,
    analyzedFiles: dossier.topFiles.length,
    subsystemFixes: fixCommits.length,
    providerUsed: llmBody ? resolvedProvider.provider : "local-heuristic",
    modelUsed: llmBody ? resolvedProvider.model : undefined,
    llmWarning,
    autoMerged: false,
    proposal,
    message: isZh
      ? `已深度编译子系统 ${dossier.subsystem}，已放入 Diff 审核箱等待确认。`
      : `Deep-compiled subsystem ${dossier.subsystem} and staged in Review Inbox.`,
  };
}
