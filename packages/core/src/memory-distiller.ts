import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { KolvVault } from "./vault.js";
import type { ReviewProposal } from "./types.js";
import { resolveEffectiveRepoRoot } from "./codebase-analyzer.js";
import { serializeMarkdown, slugify } from "./markdown.js";
import { callLLM, resolveProviderSettings, type LLMRuntimeOptions } from "./llm.js";

export interface DiscoveredAgentSession {
  id: string;
  harness: "claude-code" | "codex";
  project: string;
  path: string;
  sizeBytes: number;
  updatedAt: string;
  preview: string;
}

export interface GitDistillResult {
  repoDir: string;
  repoName: string;
  scannedCommits: number;
  selectedLessons: number;
  autoMerged: boolean;
  mergedSlug?: string;
  proposal: ReviewProposal | null;
  message: string;
}

export interface SessionDistillResult {
  scannedSessions: number;
  extractedSignals: number;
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
  [/((?:api[_-]?key|secret|password|token)\s*[:=]\s*["']?)[^\s"',;]{12,}/gi, "$1[REDACTED]"],
];

/**
 * Scrubs API keys, tokens, and private keys before any distilled text is staged or sent to an LLM.
 */
export function redactSecrets(input: string): string {
  let out = input;
  for (const [re, replacement] of SECRET_PATTERNS) {
    out = out.replace(re, replacement);
  }
  return out;
}

interface ParsedCommit {
  sha: string;
  date: string;
  subject: string;
  body: string;
  files: string[];
  kind: "fix" | "perf" | "security" | "refactor" | "decision";
}

function classifyCommit(subject: string, body: string): ParsedCommit["kind"] | null {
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
    const parts = f.split("/").filter(Boolean);
    const area =
      parts[0] === "packages" && parts[1]
        ? `packages/${parts[1]}`
        : parts[0] === "src" && parts[1]
          ? `src/${parts[1]}`
          : parts[0] || "root";
    counts.set(area, (counts.get(area) ?? 0) + 1);
  }
  return Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "core";
}

/**
 * Distills recent Git bug fixes, security patches, and architectural refactors into a structured
 * Engineering Gotchas & Lessons proposal staged in Kolv's Diff Review Inbox.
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
  const resolved = resolveEffectiveRepoRoot(path.resolve(repoDirInput));
  if (!fs.existsSync(path.join(resolved, ".git"))) {
    throw new Error(`Not a Git repository: ${resolved}`);
  }
  const repoName = path.basename(resolved);
  const maxCommits = Math.max(5, Math.min(80, Math.round(options?.maxCommits ?? 30)));
  const isZh = options?.runtime?.language === "zh";

  const sep = "\x1e";
  const fieldSep = "\x1f";
  const rawLog = execFileSync(
    "git",
    [
      "-C",
      resolved,
      "log",
      "-n",
      String(maxCommits),
      "--no-merges",
      `--pretty=format:${sep}%h${fieldSep}%ad${fieldSep}%s${fieldSep}%b${fieldSep}`,
      "--date=short",
      "--name-only",
    ],
    {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 8_000,
      maxBuffer: 4 * 1024 * 1024,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    }
  );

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
      commits.push({ sha, date, subject, body, files, kind });
    }
  }

  if (commits.length === 0) {
    return {
      repoDir: resolved,
      repoName,
      scannedCommits: chunks.length,
      selectedLessons: 0,
      autoMerged: false,
      proposal: null,
      message: isZh
        ? `已扫描最近 ${chunks.length} 条提交，未发现显著的修复或踩坑记录。`
        : `Scanned ${chunks.length} recent commit(s); no substantive fix/security/perf lessons detected.`,
    };
  }

  const slug = slugify(`${repoName}-git-gotchas`);
  const existing = vault.getPage(slug);
  const now = new Date().toISOString();

  // Group commits by module/area
  const byArea = new Map<string, ParsedCommit[]>();
  for (const c of commits.slice(0, 18)) {
    const area = deriveAreaFromFiles(c.files);
    const list = byArea.get(area) ?? [];
    list.push(c);
    byArea.set(area, list);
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
      const digest = commits
        .slice(0, 15)
        .map(
          (c) =>
            `- [${c.sha}] (${c.date}, ${c.kind}) ${c.subject}${c.body ? ` | ${c.body.slice(0, 220)}` : ""} | files: ${c.files.slice(0, 4).join(", ")}`
        )
        .join("\n");
      const reply = await callLLM(
        cfg,
        isZh
          ? "你是资深架构师，正在把 Git 历史中的修复与重构提交蒸馏成 AI Coding Agent（Claude Code / Cursor）必须遵守的工程避坑规则。请用简体中文输出 4-7 条极简、可执行的硬性约束（每条带对应 commit hash），不要输出 H1 标题。"
          : "You are a staff engineer distilling Git bug fixes and refactors into concrete, enforceable guardrails for AI coding agents (Claude Code / Cursor). Output 4-7 crisp, actionable rules citing commit hashes. No H1 header.",
        `Repository: ${repoName}\nRecent fix/security/perf commits:\n${digest}`,
        options?.runtime
      );
      if (reply?.trim()) llmNarrative = redactSecrets(reply.trim());
    } catch {
      // Fall back cleanly to deterministic heuristic distillation
    }
  }

  const citations = commits.slice(0, 6).map((c, idx) => ({
    id: String(idx + 1),
    source: `${repoName} (${c.sha})`,
    location: `${c.date} · ${c.files[0] ?? "git-log"}`,
    excerpt: c.subject,
  }));

  const areaSections: string[] = [];
  for (const [area, items] of byArea.entries()) {
    areaSections.push(`### \`${area}\``);
    for (const c of items.slice(0, 5)) {
      const fileHint = c.files.slice(0, 3).map((f) => `\`${f}\``).join(", ");
      const citeIdx = commits.indexOf(c);
      const citeRef = citeIdx >= 0 && citeIdx < 6 ? ` [^${citeIdx + 1}]` : "";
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
      ? `# ${repoName} — Git 实战踩坑与 Agent 避雷规则`
      : `# ${repoName} — Distilled Git Gotchas & Agent Guardrails`,
    "",
    isZh
      ? `自动从 \`${repoName}\` 最近 **${chunks.length} 条 Git 提交**中蒸馏出 **${commits.length} 条**高价值修复、安全与架构教训${hasArchPage ? `（关联 [[${archSlug}|${repoName} 架构总览]]）` : ""}。通过 MCP 同步给 Claude Code / Cursor 后，Agent 在修改以下模块前会自动规避历史同类错误。[^1]`
      : `Automatically distilled **${commits.length} high-signal bug fixes, security guardrails, and architectural lessons** from the last **${chunks.length} Git commits** in \`${repoName}\`${hasArchPage ? ` (linked to [[${archSlug}|${repoName} Architecture]])` : ""}. Synced via MCP so coding agents avoid repeating past regressions. [^1]`,
    "",
    ...(llmNarrative
      ? [
          isZh ? "## 核心 Agent 执行守则" : "## Core Agent Guardrails",
          "",
          llmNarrative,
          "",
        ]
      : []),
    isZh ? "## 按模块归类的历史踩坑记录" : "## Module-Scoped Fix & Regression History",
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
    title: isZh ? `${repoName} Git 踩坑与避雷规则` : `${repoName} Git Gotchas & Guardrails`,
    category: isZh ? "踩坑记录" : "Gotchas",
    tags: ["gotchas", "git-distilled", "agent-rules", slugify(repoName)],
    summary: isZh
      ? `从 ${repoName} 最近 ${chunks.length} 条 Git 提交蒸馏出的 ${commits.length} 条安全、稳定性与架构避坑规则。`
      : `Distilled ${commits.length} bug-fix, security, and stability guardrails from the last ${chunks.length} commits of ${repoName}.`,
    updatedAt: now,
    sources: Array.from(new Set([...(existing?.sources ?? []), resolved])),
  };

  const proposal = vault.stageProposal({
    targetSlug: slug,
    title: meta.title,
    action: existing ? "update" : "create",
    reason: isZh
      ? `从 ${repoName} 最近 ${chunks.length} 条 Git 提交中自动提炼出 ${commits.length} 条避坑经验。`
      : `Auto-distilled ${commits.length} engineering lessons from the last ${chunks.length} commits of ${repoName}.`,
    proposedBy: isZh ? "Kolv 自动学习" : "Kolv Auto-Learn",
    newContent: serializeMarkdown(meta, body),
    citations,
    sources: [resolved],
  });

  if (options?.autoMergeClean && proposal.contradictions.length === 0) {
    const accepted = vault.acceptProposal(proposal.id);
    return {
      repoDir: resolved,
      repoName,
      scannedCommits: chunks.length,
      selectedLessons: commits.length,
      autoMerged: true,
      mergedSlug: accepted.page.slug,
      proposal: accepted.proposal,
      message: isZh
        ? `已从 ${repoName} 自动吸收 ${commits.length} 条实战避坑经验并存入记忆库。`
        : `Learned ${commits.length} lessons from ${repoName} and saved directly to your memory.`,
    };
  }

  return {
    repoDir: resolved,
    repoName,
    scannedCommits: chunks.length,
    selectedLessons: commits.length,
    autoMerged: false,
    proposal,
    message: isZh
      ? `已从 ${repoName} 提炼 ${commits.length} 条避坑经验，等待你确认。`
      : `Distilled ${commits.length} lessons from ${repoName} for your confirmation.`,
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

function extractUserTextFromRecord(obj: Record<string, unknown>, harness: "claude-code" | "codex"): string | null {
  if (harness === "claude-code") {
    if (obj.type !== "user" || obj.isMeta === true) return null;
    const msg = obj.message as Record<string, unknown> | undefined;
    if (!msg) return null;
    if (typeof msg.content === "string") return msg.content;
    if (Array.isArray(msg.content)) {
      const texts = msg.content
        .filter((b): b is { type: string; text: string } => Boolean(b && typeof b === "object" && (b as { type?: string }).type === "text" && typeof (b as { text?: string }).text === "string"))
        .map((b) => b.text);
      return texts.join("\n").trim() || null;
    }
    return null;
  }

  // Codex CLI format
  if (obj.type !== "response_item" || !obj.payload || typeof obj.payload !== "object") return null;
  const payload = obj.payload as Record<string, unknown>;
  if (payload.type !== "message" || payload.role !== "user") return null;
  if (Array.isArray(payload.content)) {
    const texts = payload.content
      .filter(
        (b): b is { type: string; text: string } =>
          Boolean(
            b &&
              typeof b === "object" &&
              typeof (b as { text?: string }).text === "string" &&
              ((b as { type?: string }).type === "input_text" || (b as { type?: string }).type === "text")
          )
      )
      .map((b) => b.text);
    const joined = texts.join("\n").trim();
    // Skip Codex boilerplate environment tags
    if (!joined || joined.startsWith("<environment_context>") || joined.startsWith("# AGENTS.md")) return null;
    return joined;
  }
  return null;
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
    if (relDir.includes("-var-folders-") || relDir.includes("-tmp-")) continue; // skip ephemeral temp test workspaces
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
  /(不要|别再|不要用|必须|一定要|记住|以后都|注意|坑|报错|原因|解决|改成|不要改|原则|规范|never\b|always\b|must\b|don't\b|do not\b|remember\b|root cause|gotcha|workaround|fix(ed)?\s+by|avoid\b|prefer\b)/i;

/**
 * Distills explicit user corrections, rules, and debugging lessons from user-selected local
 * Claude Code / Codex session logs, scrubbing all secrets and staging a Review Inbox proposal.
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
    .slice(0, 6);

  if (validPaths.length === 0) {
    return {
      scannedSessions: 0,
      extractedSignals: 0,
      autoMerged: false,
      proposal: null,
      message: isZh
        ? "未找到可用的本地 Claude Code / Codex 对话记录。"
        : "No valid local Claude Code / Codex session files selected.",
    };
  }

  const signals: Array<{ harness: string; project: string; file: string; text: string }> = [];

  for (const fp of validPaths) {
    const harness: "claude-code" | "codex" = fp.includes(`${path.sep}.claude${path.sep}`) ? "claude-code" : "codex";
    const info = extractSessionPreview(fp, harness);
    const project =
      info.project || (harness === "claude-code" ? decodeClaudeProjectName(path.basename(path.dirname(fp))) : "codex");

    try {
      const raw = fs.readFileSync(fp, "utf8").slice(0, 2 * 1024 * 1024);
      const lines = raw.split("\n").filter(Boolean);
      for (const line of lines) {
        if (signals.length >= 40) break;
        try {
          const obj = JSON.parse(line) as Record<string, unknown>;
          const userText = extractUserTextFromRecord(obj, harness);
          if (!userText) continue;
          const clean = redactSecrets(userText.replace(/\s+/g, " ").trim());
          if (clean.length < 12 || clean.length > 900) continue;
          if (RULE_SIGNAL_RE.test(clean)) {
            signals.push({
              harness,
              project,
              file: path.basename(fp),
              text: clean.slice(0, 280),
            });
          }
        } catch {
          // ignore invalid JSONL line
        }
      }
    } catch {
      // ignore read failure
    }
  }

  if (signals.length === 0) {
    return {
      scannedSessions: validPaths.length,
      extractedSignals: 0,
      autoMerged: false,
      proposal: null,
      message: isZh
        ? `已扫描 ${validPaths.length} 个本地对话，暂未发现明显的偏好或避坑规则。`
        : `Scanned ${validPaths.length} session(s); no explicit user rule corrections or gotcha signals found.`,
    };
  }

  // Deduplicate similar signals
  const uniqueSignals = Array.from(
    new Map(signals.map((s) => [s.text.slice(0, 60).toLowerCase(), s])).values()
  ).slice(0, 14);

  let llmRules = "";
  const cfg = vault.getConfig();
  const resolvedProvider = resolveProviderSettings(cfg, options?.runtime);
  if (resolvedProvider.provider !== "local-heuristic") {
    try {
      const promptBody = uniqueSignals
        .map((s, i) => `${i + 1}. [${s.harness} · ${s.project}] ${s.text}`)
        .join("\n");
      const reply = await callLLM(
        cfg,
        isZh
          ? "你是 AI Agent 记忆编译器。请把下面用户在 Claude Code / Codex 会话中的纠正与踩坑原话，提炼成 4-8 条清晰、通用的团队/个人 Agent 永久规则（每条说明「禁止/必须做什么」与原因）。不要输出 H1 标题，严格保密脱敏。"
          : "You are an AI Agent Memory Compiler. Distill the following user corrections and debugging instructions from Claude Code / Codex sessions into 4-8 clean, reusable permanent rules for future coding agents. No H1 header.",
        promptBody,
        options?.runtime
      );
      if (reply?.trim()) llmRules = redactSecrets(reply.trim());
    } catch {
      // fall back to heuristic bullets
    }
  }

  const slug = "agent-session-learned-rules";
  const existing = vault.getPage(slug);
  const now = new Date().toISOString();

  const citations = uniqueSignals.slice(0, 5).map((s, idx) => ({
    id: String(idx + 1),
    source: `${s.harness} (${s.project})`,
    location: s.file,
    excerpt: s.text.slice(0, 140),
  }));

  const body = [
    isZh
      ? "# Agent 会话蒸馏规则与偏好记忆"
      : "# Distilled Agent Session Rules & Preferences",
    "",
    isZh
      ? `从本地 **${validPaths.length} 个编程 Agent 会话**（Claude Code / Codex）自动提炼出 **${uniqueSignals.length} 条**用户纠正、工程约束与踩坑经验（所有敏感密钥已在本地脱敏）。审批入库后，所有接入 Kolv MCP 的 Agent 都会自动继承这些规则。[^1]`
      : `Distilled **${uniqueSignals.length} user corrections, constraints, and debugging lessons** from **${validPaths.length} local coding agent session(s)** (all secrets locally redacted). Once accepted, every MCP-connected agent inherits these rules automatically. [^1]`,
    "",
    ...(llmRules
      ? [
          isZh ? "## 提炼后的永久执行规范" : "## Synthesized Permanent Rules",
          "",
          llmRules,
          "",
        ]
      : []),
    isZh ? "## 原始纠正与踩坑信号（脱敏摘录）" : "## Raw Correction & Gotcha Signals (Redacted)",
    "",
    ...uniqueSignals.map(
      (s, idx) =>
        `- **[${s.harness} · \`${s.project}\`]** ${s.text}${idx < 5 ? ` [^${idx + 1}]` : ""}`
    ),
    "",
    isZh ? "## 原文溯源引用" : "## Sources & Citations",
    "",
    ...citations.map(
      (c) => `- [^${c.id}] ${c.source} | ${c.location} | "${c.excerpt.replace(/"/g, "'")}"`
    ),
  ].join("\n");

  const meta = {
    slug,
    title: isZh ? "Agent 会话蒸馏规则与偏好记忆" : "Distilled Agent Session Rules & Preferences",
    category: isZh ? "踩坑记录" : "Gotchas",
    tags: ["agent-rules", "gotchas", "session-memory", "claude-code", "codex"],
    summary: isZh
      ? `从 ${validPaths.length} 个本地 Claude Code / Codex 会话中自动提取的 ${uniqueSignals.length} 条永久规则与防踩坑记忆。`
      : `Extracted ${uniqueSignals.length} permanent agent rules and gotchas from ${validPaths.length} local Claude Code / Codex sessions.`,
    updatedAt: now,
    sources: Array.from(new Set([...(existing?.sources ?? []), ...validPaths.map((p) => path.basename(p))])),
  };

  const proposal = vault.stageProposal({
    targetSlug: slug,
    title: meta.title,
    action: existing ? "update" : "create",
    reason: isZh
      ? `从 ${validPaths.length} 个本地 AI 对话自动提炼出 ${uniqueSignals.length} 条你的偏好与避坑规则（密钥已脱敏）。`
      : `Distilled ${uniqueSignals.length} rules & gotchas from ${validPaths.length} local agent sessions (secrets redacted).`,
    proposedBy: isZh ? "Kolv 自动学习" : "Kolv Auto-Learn",
    newContent: serializeMarkdown(meta, body),
    citations,
    sources: validPaths.map((p) => path.basename(p)),
  });

  if (options?.autoMergeClean && proposal.contradictions.length === 0) {
    const accepted = vault.acceptProposal(proposal.id);
    return {
      scannedSessions: validPaths.length,
      extractedSignals: uniqueSignals.length,
      autoMerged: true,
      mergedSlug: accepted.page.slug,
      proposal: accepted.proposal,
      message: isZh
        ? `已从 ${validPaths.length} 个本地 AI 对话自动吸收 ${uniqueSignals.length} 条规则并存入记忆库。`
        : `Learned ${uniqueSignals.length} rules from ${validPaths.length} local sessions and saved directly to your memory.`,
    };
  }

  return {
    scannedSessions: validPaths.length,
    extractedSignals: uniqueSignals.length,
    autoMerged: false,
    proposal,
    message: isZh
      ? `已从 ${validPaths.length} 个对话提炼 ${uniqueSignals.length} 条规则，等待你确认。`
      : `Extracted ${uniqueSignals.length} memory rules from ${validPaths.length} sessions for confirmation.`,
  };
}
