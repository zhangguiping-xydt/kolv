import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  FolderOpen,
  GitCommitHorizontal,
  Loader2,
  Plug,
  Sparkles,
  Terminal,
  Zap,
} from "lucide-react";
import {
  api,
  toRuntimePayload,
  type DiscoveredAgentSession,
  type MemoryHealthReport,
  type ReviewProposal,
  type RuntimeConfig,
} from "../api";
import { useI18n } from "../i18n";

function formatCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export function ConnectAiView({
  vaultId,
  proposals,
  runtime,
  onOpenPage,
  onOpenConflicts,
  onAcceptProposal,
  onRejectProposal,
  onRefreshState,
  onNotify,
}: {
  vaultId: string;
  proposals: ReviewProposal[];
  runtime: RuntimeConfig;
  onOpenPage: (slug: string) => void;
  onOpenConflicts: () => void;
  onAcceptProposal: (id: string) => Promise<void>;
  onRejectProposal: (id: string) => Promise<void>;
  onRefreshState: () => Promise<void>;
  onNotify: (msg: string, tone?: "success" | "error" | "info") => void;
}) {
  const { locale } = useI18n();
  const isZh = locale === "zh";

  const [health, setHealth] = useState<MemoryHealthReport | null>(null);
  const [sessions, setSessions] = useState<DiscoveredAgentSession[]>([]);
  const [harness, setHarnessState] = useState<"claude" | "cursor" | "agents">(() => {
    try {
      const saved = window.sessionStorage.getItem("kolv_selected_harness");
      if (saved === "claude" || saved === "cursor" || saved === "agents") return saved;
    } catch {
      // ignore
    }
    return "claude";
  });
  const setHarness = (next: "claude" | "cursor" | "agents") => {
    setHarnessState(next);
    try {
      window.sessionStorage.setItem("kolv_selected_harness", next);
    } catch {
      // ignore
    }
  };
  const [targetRepo, setTargetRepo] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [syncSuccess, setSyncSuccess] = useState<{ file: string; savedPct: number; packTokens: number } | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  // Auto-Learn 1-click toggles
  const [learnGit, setLearnGit] = useState(true);
  const [learnSessions, setLearnSessions] = useState(true);
  const [learning, setLearning] = useState(false);
  const [learnSummary, setLearnSummary] = useState<{ lines: string[]; slugs: string[] } | null>(null);

  // Collapsible advanced MCP details (hidden by default for simplicity!)
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [mcpSnippet, setMcpSnippet] = useState<{ claudeCodeCmd: string; jsonConfig: string } | null>(null);
  const [copiedMcp, setCopiedMcp] = useState(false);
  const [pickingFolder, setPickingFolder] = useState(false);

  const pendingProposals = proposals.filter((p) => p.status === "pending");

  const loadData = useCallback(async () => {
    try {
      const [h, sess] = await Promise.all([
        api.getMemoryHealth(vaultId),
        api.listAgentSessions().catch(() => ({ sessions: [] })),
      ]);
      setHealth(h);
      setSessions(sess.sessions);
      if (h.linkedRepos[0]) {
        setTargetRepo((prev) => prev || h.linkedRepos[0]);
      }
    } catch {
      // ignore initial load hiccup
    }
  }, [vaultId]);

  useEffect(() => {
    setSyncSuccess(null);
    setLearnSummary(null);
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!showAdvanced || mcpSnippet) return;
    api
      .getMcpConfig(vaultId)
      .then((res) => setMcpSnippet({ claudeCodeCmd: res.claudeCodeCmd, jsonConfig: res.jsonConfig }))
      .catch(() => {});
  }, [showAdvanced, mcpSnippet, vaultId]);

  const pickTargetFolder = async () => {
    if (pickingFolder) return;
    setPickingFolder(true);
    try {
      const res = await api.pickFolder();
      if (res.path) setTargetRepo(res.path);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setPickingFolder(false);
    }
  };

  const handleOneClickSync = async () => {
    if (syncing) return;
    let dir = targetRepo.trim();
    if (!dir) {
      // Let user pick folder natively in 1 step!
      setPickingFolder(true);
      try {
        const picked = await api.pickFolder();
        if (!picked.path) return;
        dir = picked.path;
        setTargetRepo(dir);
      } finally {
        setPickingFolder(false);
      }
    }

    setSyncing(true);
    setSyncSuccess(null);
    try {
      const pack = await api.buildContextPack(vaultId, {
        task: isZh ? "项目核心架构、关键约束与历史避坑规则" : "core architecture, key constraints & engineering gotchas",
        maxTokens: 3000,
        language: locale,
        format: harness,
      });
      const res = await api.syncHarness(vaultId, {
        targetDir: dir,
        harness,
        content: pack.content,
      });
      setSyncSuccess({
        file: res.targetFile,
        savedPct: pack.compressionPercent,
        packTokens: pack.packTokens,
      });
      onNotify(
        isZh ? `已同步到 ${res.targetFile}，下次打开 AI 自动生效` : `Synced to ${res.targetFile}`,
        "success"
      );
      void loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setSyncing(false);
    }
  };

  const handleCopyForAnyAi = async () => {
    setSyncing(true);
    try {
      const pack = await api.buildContextPack(vaultId, {
        task: isZh ? "项目核心架构与避坑经验" : "core architecture & gotchas",
        maxTokens: 3000,
        language: locale,
        format: "markdown",
      });
      await navigator.clipboard.writeText(pack.content);
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 1800);
      onNotify(
        isZh
          ? `已复制精简记忆（仅 ${pack.packTokens} tokens，省去 ${pack.compressionPercent}% 冗余），可直接粘贴给任意 AI`
          : `Copied compact memory (${pack.packTokens} tokens, saved ${pack.compressionPercent}%)`,
        "success"
      );
      void loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setSyncing(false);
    }
  };

  const handleOneClickLearn = async () => {
    if (learning) return;
    const canGit = learnGit && Boolean(targetRepo.trim());
    const canSessions = learnSessions && sessions.length > 0;
    if (!canGit && !canSessions) {
      onNotify(
        isZh ? "请先选择一个本地代码项目，或勾选本机 AI 对话记录" : "Pick a local repo or enable local AI sessions first",
        "info"
      );
      return;
    }

    setLearning(true);
    setLearnSummary(null);
    const lines: string[] = [];
    const slugs: string[] = [];

    try {
      if (canGit) {
        try {
          const res = await api.distillGit(vaultId, {
            repoDir: targetRepo.trim(),
            maxCommits: 30,
            autoMergeClean: true,
            runtime: toRuntimePayload(runtime, locale),
          });
          lines.push(res.message);
          if (res.mergedSlug) slugs.push(res.mergedSlug);
        } catch (err) {
          lines.push(err instanceof Error ? err.message : String(err));
        }
      }

      if (canSessions) {
        try {
          const res = await api.distillSessions(vaultId, {
            sessionPaths: sessions.slice(0, 3).map((s) => s.path),
            autoMergeClean: true,
            runtime: toRuntimePayload(runtime, locale),
          });
          lines.push(res.message);
          if (res.mergedSlug) slugs.push(res.mergedSlug);
        } catch (err) {
          lines.push(err instanceof Error ? err.message : String(err));
        }
      }

      await onRefreshState();
      await loadData();
      setLearnSummary({ lines, slugs });
      onNotify(isZh ? "自动学习完成，已更新记忆库" : "Auto-learn complete!", "success");
    } finally {
      setLearning(false);
    }
  };

  const harnessLabel =
    harness === "claude" ? "Claude Code" : harness === "cursor" ? "Cursor" : "Codex / AGENTS.md";

  const repoDisplayName = targetRepo
    ? targetRepo.split(/[\\/]/).filter(Boolean).pop() || targetRepo
    : null;

  return (
    <div className="h-full overflow-y-auto bg-[#0b0d12] px-6 py-8">
      <div className="mx-auto max-w-3xl space-y-6">
        {/* Clean Header */}
        <div>
          <h1 className="text-lg font-semibold text-white">
            {isZh ? "连接你的 AI 工具" : "Connect Your AI Tools"}
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            {isZh
              ? "把这里的记忆一键同步给 Claude Code、Cursor 或 Codex，让 AI 每次干活都记得你的项目和避坑经验。"
              : "Sync your local memory to Claude Code, Cursor, or Codex in one click so your AI never starts from scratch."}
          </p>
        </div>

        {/* Simple Human-Readable Status Bar */}
        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-2xl border border-white/8 bg-white/[0.025] px-4 py-3.5">
            <div className="text-xs text-zinc-500">{isZh ? "已沉淀记忆" : "Saved Memories"}</div>
            <div className="mt-1 text-lg font-semibold text-white">
              {health ? `${health.totalPages}` : "—"}
              <span className="ml-1 text-xs font-normal text-zinc-500">{isZh ? "篇" : "pages"}</span>
            </div>
          </div>
          <div className="rounded-2xl border border-white/8 bg-white/[0.025] px-4 py-3.5">
            <div className="text-xs text-zinc-500">{isZh ? "精简压缩" : "Context Saved"}</div>
            <div className="mt-1 text-lg font-semibold text-emerald-400">
              {health ? `${Math.round(health.compressionRatio * 100)}%` : "—"}
            </div>
          </div>
          <div className="rounded-2xl border border-white/8 bg-white/[0.025] px-4 py-3.5">
            <div className="text-xs text-zinc-500">{isZh ? "AI 已调用" : "AI Recalls"}</div>
            <div className="mt-1 text-lg font-semibold text-white">
              {health ? health.totalRecalls : "—"}
              <span className="ml-1 text-xs font-normal text-zinc-500">{isZh ? "次" : "times"}</span>
            </div>
          </div>
        </div>

        {/* Card 1: 1-Click Sync to Coding AI */}
        <section className="rounded-2xl border border-white/10 bg-white/[0.025] p-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Zap className="h-4 w-4 text-indigo-400" />
            {isZh ? "1. 一键同步记忆给 AI 工具" : "1. Sync Memory to Your AI"}
          </div>
          <p className="mt-1 text-xs text-zinc-400">
            {isZh
              ? "选择你常用的工具，点一下按钮自动生成并写入规则文件，不需要手工复制配置。"
              : "Pick your tool and click once — Kolv writes the compact memory file automatically."}
          </p>

          {/* Tool Selector */}
          <div className="mt-4 grid grid-cols-3 gap-2">
            {(
              [
                { id: "claude", name: "Claude Code", sub: "CLAUDE.md" },
                { id: "cursor", name: "Cursor", sub: ".cursor/rules" },
                { id: "agents", name: isZh ? "Codex / 其他" : "Codex / Other", sub: "AGENTS.md" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                onClick={() => setHarness(opt.id)}
                className={`rounded-xl border px-3.5 py-3 text-left transition ${
                  harness === opt.id
                    ? "border-indigo-500/60 bg-indigo-500/12 text-white"
                    : "border-white/8 bg-zinc-950/60 text-zinc-400 hover:border-white/15 hover:text-zinc-200"
                }`}
              >
                <div className="text-xs font-semibold">{opt.name}</div>
                <div className="mt-0.5 font-mono text-[10px] text-zinc-500">{opt.sub}</div>
              </button>
            ))}
          </div>

          {/* Target Project Row (clean pill, zero raw input noise) */}
          <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-white/8 bg-zinc-950/60 px-3.5 py-2.5 text-xs">
            <div className="flex min-w-0 items-center gap-2 text-zinc-300">
              <FolderOpen className="h-4 w-4 shrink-0 text-indigo-400" />
              <span className="truncate">
                {repoDisplayName
                  ? isZh
                    ? `目标项目：${repoDisplayName}`
                    : `Target folder: ${repoDisplayName}`
                  : isZh
                    ? "尚未选择目标项目（点击同步时可现选）"
                    : "No folder selected yet (you can pick on click)"}
              </span>
            </div>
            <button
              onClick={() => void pickTargetFolder()}
              disabled={pickingFolder}
              className="shrink-0 text-xs font-medium text-indigo-400 hover:text-indigo-300"
            >
              {pickingFolder ? (isZh ? "打开中..." : "Opening...") : isZh ? "选择目录" : "Choose"}
            </button>
          </div>

          {/* Primary Action Row */}
          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <button
              onClick={() => void handleOneClickSync()}
              disabled={syncing}
              className="flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-semibold text-white shadow-lg shadow-indigo-500/20 transition hover:bg-indigo-500 disabled:opacity-50"
            >
              {syncing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {syncing
                ? isZh
                  ? "正在同步..."
                  : "Syncing..."
                : isZh
                  ? `一键同步到 ${harnessLabel}`
                  : `Sync to ${harnessLabel}`}
            </button>

            <button
              onClick={() => void handleCopyForAnyAi()}
              disabled={syncing}
              className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-2.5 text-xs font-medium text-zinc-300 transition hover:bg-white/[0.08] hover:text-white"
            >
              {copiedPrompt ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedPrompt
                ? isZh
                  ? "已复制"
                  : "Copied"
                : isZh
                  ? "复制记忆给任意 AI"
                  : "Copy for any AI"}
            </button>
          </div>

          {syncSuccess && (
            <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              <span>
                {isZh
                  ? `已写入 ${syncSuccess.file}（仅 ${formatCompact(syncSuccess.packTokens)} tokens，省去 ${syncSuccess.savedPct}% 冗余上下文）。下次打开 ${harnessLabel} 自动生效。`
                  : `Written to ${syncSuccess.file} (${formatCompact(syncSuccess.packTokens)} tokens, saved ${syncSuccess.savedPct}%). Active automatically next session.`}
              </span>
            </div>
          )}

          {/* Collapsible Advanced MCP Config (Zero clutter by default) */}
          <div className="mt-4 border-t border-white/8 pt-3">
            <button
              onClick={() => setShowAdvanced((v) => !v)}
              className="flex items-center gap-1.5 text-[11px] text-zinc-500 transition hover:text-zinc-300"
            >
              <Plug className="h-3.5 w-3.5" />
              {isZh ? "高级：查看实时 MCP 连接命令" : "Advanced: Live MCP server command"}
              {showAdvanced ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>

            {showAdvanced && mcpSnippet && (
              <div className="mt-3 space-y-2 rounded-xl border border-white/8 bg-zinc-950 p-3">
                {harness === "claude" ? (
                  <div className="flex items-center justify-between gap-2">
                    <code className="truncate font-mono text-[11px] text-emerald-300">
                      {mcpSnippet.claudeCodeCmd}
                    </code>
                    <button
                      onClick={async () => {
                        await navigator.clipboard.writeText(mcpSnippet.claudeCodeCmd);
                        setCopiedMcp(true);
                        window.setTimeout(() => setCopiedMcp(false), 1600);
                      }}
                      className="shrink-0 rounded-md border border-white/10 px-2 py-1 text-[10px] text-zinc-300 hover:bg-white/8"
                    >
                      {copiedMcp ? (isZh ? "已复制" : "Copied") : isZh ? "复制命令" : "Copy"}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
                      <span>
                        {harness === "cursor"
                          ? isZh
                            ? "Cursor MCP 配置（.cursor/mcp.json）"
                            : "Cursor MCP Config (.cursor/mcp.json)"
                          : isZh
                            ? "通用 MCP JSON 配置"
                            : "Generic MCP JSON Config"}
                      </span>
                      <button
                        onClick={async () => {
                          await navigator.clipboard.writeText(mcpSnippet.jsonConfig);
                          setCopiedMcp(true);
                          window.setTimeout(() => setCopiedMcp(false), 1600);
                        }}
                        className="shrink-0 rounded-md border border-white/10 px-2 py-1 text-[10px] text-zinc-300 hover:bg-white/8"
                      >
                        {copiedMcp ? (isZh ? "已复制" : "Copied") : isZh ? "复制配置" : "Copy JSON"}
                      </button>
                    </div>
                    <pre className="overflow-x-auto font-mono text-[11px] text-indigo-300">
                      {mcpSnippet.jsonConfig}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Card 2: 1-Click Auto-Learn from Recent Work */}
        <section className="rounded-2xl border border-white/10 bg-white/[0.025] p-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Sparkles className="h-4 w-4 text-emerald-400" />
            {isZh ? "2. 一键自动学习（免手动写文档）" : "2. One-Click Auto-Learn"}
          </div>
          <p className="mt-1 text-xs text-zinc-400">
            {isZh
              ? "自动从你最近的 Git 修复记录与本机 Claude / Codex 对话中提炼避坑经验，无冲突直接入库。"
              : "Automatically extracts bug fixes and rules from your recent Git commits and local AI chats—no manual organizing."}
          </p>

          <div className="mt-4 space-y-2">
            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/8 bg-zinc-950/60 px-3.5 py-3 text-xs">
              <span className="flex items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={learnGit}
                  onChange={(e) => setLearnGit(e.target.checked)}
                  className="accent-emerald-500"
                />
                <GitCommitHorizontal className="h-4 w-4 text-emerald-400" />
                <span className="text-zinc-200">
                  {isZh ? "从最近 Git 修复提交提炼踩坑经验" : "Learn from recent Git bug fixes"}
                </span>
              </span>
              <span className="truncate font-mono text-[11px] text-zinc-500">
                {repoDisplayName ?? (isZh ? "未选项目" : "No repo")}
              </span>
            </label>

            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/8 bg-zinc-950/60 px-3.5 py-3 text-xs">
              <span className="flex items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={learnSessions}
                  onChange={(e) => setLearnSessions(e.target.checked)}
                  className="accent-indigo-500"
                />
                <Terminal className="h-4 w-4 text-indigo-400" />
                <span className="text-zinc-200">
                  {isZh ? "从本机 Claude / Codex 近期对话提炼偏好与规则" : "Learn rules from local Claude / Codex chats"}
                </span>
              </span>
              <span className="shrink-0 text-[11px] text-zinc-500">
                {sessions.length > 0
                  ? isZh
                    ? `发现 ${sessions.length} 条记录 · 自动脱敏`
                    : `${sessions.length} found · scrubbed`
                  : isZh
                    ? "未检测到"
                    : "None found"}
              </span>
            </label>
          </div>

          <div className="mt-4">
            <button
              onClick={() => void handleOneClickLearn()}
              disabled={learning}
              className="flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
            >
              {learning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {learning ? (isZh ? "正在自动学习..." : "Learning...") : isZh ? "一键自动学习" : "Auto-Learn Now"}
            </button>
          </div>

          {learnSummary && (
            <div className="mt-4 space-y-2 rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3.5 text-xs text-emerald-100">
              {learnSummary.lines.map((line, i) => (
                <div key={i} className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  <span>{line}</span>
                </div>
              ))}
              {learnSummary.slugs.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {learnSummary.slugs.map((slug) => (
                    <button
                      key={slug}
                      onClick={() => onOpenPage(slug)}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/30 bg-zinc-950/70 px-2.5 py-1 text-xs text-emerald-200 hover:bg-emerald-500/20"
                    >
                      <BookOpen className="h-3 w-3" />
                      {isZh ? "查看新学到的记忆 →" : "Open learned memory →"}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Card 3: Inline Conflict Resolution (ONLY rendered when there are pending items!) */}
        {pendingProposals.length > 0 && (
          <section className="rounded-2xl border border-amber-500/25 bg-amber-500/[0.05] p-6">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-amber-200">
                <AlertTriangle className="h-4 w-4 text-amber-400" />
                {isZh
                  ? `需要你确认的冲突 (${pendingProposals.length})`
                  : `Conflicts to Confirm (${pendingProposals.length})`}
              </div>
              <button
                onClick={onOpenConflicts}
                className="text-xs text-amber-300/90 hover:text-amber-200 hover:underline"
              >
                {isZh ? "查看完整对比 →" : "Full diff view →"}
              </button>
            </div>

            <div className="mt-3.5 space-y-3">
              {pendingProposals.slice(0, 3).map((p) => {
                const c = p.contradictions[0];
                return (
                  <div key={p.id} className="rounded-xl border border-white/10 bg-zinc-950/80 p-4 text-xs">
                    <div className="font-semibold text-white">{p.title}</div>
                    <p className="mt-1 text-zinc-400">{p.reason}</p>
                    {c && (
                      <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div className="rounded-lg border border-white/8 bg-white/[0.02] p-2.5">
                          <div className="text-[10px] text-zinc-500">{isZh ? "旧记录" : "Previous"}</div>
                          <div className="mt-1 text-zinc-300">{c.existingClaim}</div>
                        </div>
                        <div className="rounded-lg border border-amber-500/25 bg-amber-500/[0.06] p-2.5">
                          <div className="text-[10px] text-amber-400">{isZh ? "新资料" : "New evidence"}</div>
                          <div className="mt-1 text-amber-100">{c.newClaim}</div>
                        </div>
                      </div>
                    )}
                    <div className="mt-3 flex items-center gap-2">
                      <button
                        onClick={() => void onAcceptProposal(p.id)}
                        className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
                      >
                        {isZh ? "采用新版本" : "Use New Version"}
                      </button>
                      <button
                        onClick={() => void onRejectProposal(p.id)}
                        className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-zinc-400 hover:bg-white/8 hover:text-zinc-200"
                      >
                        {isZh ? "保留旧版本" : "Keep Existing"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
