import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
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
  Radar,
  Search,
  ShieldCheck,
  Sparkles,
  Terminal,
  Zap,
} from "lucide-react";
import {
  api,
  toRuntimePayload,
  type AskResponse,
  type DiscoveredAgentSession,
  type MemoryHealthReport,
  type PageListItem,
  type ReviewProposal,
  type RuntimeConfig,
} from "../api";
import { localizeCategory, useI18n } from "../i18n";
import { MarkdownContent } from "./MarkdownContent";

type HarnessId = "claude" | "cursor" | "agents";

function formatCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export function MemoryHubView({
  vaultId,
  vaultLabel,
  pages,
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
  vaultLabel: string;
  pages: PageListItem[];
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
  const [checkingDrift, setCheckingDrift] = useState(false);

  // Multi-tool 1-click sync (sync Claude + Cursor + Codex together!)
  const [selectedHarnesses, setSelectedHarnesses] = useState<Set<HarnessId>>(() => {
    try {
      const saved = window.sessionStorage.getItem("kolv_sync_harnesses");
      if (saved) {
        const arr = JSON.parse(saved) as HarnessId[];
        if (Array.isArray(arr) && arr.length > 0) return new Set(arr);
      }
    } catch {
      // ignore
    }
    return new Set<HarnessId>(["claude", "cursor", "agents"]);
  });

  const [targetRepo, setTargetRepo] = useState("");
  const [pickingFolder, setPickingFolder] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState<{ files: string[]; savedPct: number; packTokens: number } | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  // 1-Click Auto-Harvest (Git + Claude/Codex sessions)
  const [harvestGit, setHarvestGit] = useState(true);
  const [harvestSessions, setHarvestSessions] = useState(true);
  const [harvesting, setHarvesting] = useState(false);
  const [harvestSummary, setHarvestSummary] = useState<{ lines: string[]; slugs: string[] } | null>(null);

  // Lightweight "Test what AI retrieves" probe (NOT a ChatGPT clone!)
  const [probeQuery, setProbeQuery] = useState("");
  const [probing, setProbing] = useState(false);
  const [probeResult, setProbeResult] = useState<AskResponse | null>(null);

  // Collapsible live MCP snippet
  const [showMcp, setShowMcp] = useState(false);
  const [mcpData, setMcpData] = useState<{ claudeCodeCmd: string; jsonConfig: string } | null>(null);
  const [copiedMcp, setCopiedMcp] = useState<"cli" | "json" | null>(null);

  const pendingProposals = useMemo(
    () => proposals.filter((p) => p.status === "pending"),
    [proposals]
  );

  const claudeCount = useMemo(
    () => sessions.filter((s) => s.harness === "claude-code").length,
    [sessions]
  );
  const codexCount = useMemo(
    () => sessions.filter((s) => s.harness === "codex").length,
    [sessions]
  );

  const loadData = useCallback(
    async (checkDrift = false) => {
      if (checkDrift) setCheckingDrift(true);
      try {
        const [h, sess] = await Promise.all([
          api.getMemoryHealth(vaultId, {
            checkDrift,
            repoDir: targetRepo.trim() || undefined,
          }),
          api.listAgentSessions().catch(() => ({ sessions: [] })),
        ]);
        setHealth(h);
        setSessions(sess.sessions);
        if (h.linkedRepos[0]) {
          setTargetRepo((prev) => prev || h.linkedRepos[0]);
        }
      } catch (err) {
        if (checkDrift) onNotify(err instanceof Error ? err.message : String(err), "error");
      } finally {
        if (checkDrift) setCheckingDrift(false);
      }
    },
    [vaultId, targetRepo, onNotify]
  );

  useEffect(() => {
    setSyncResult(null);
    setHarvestSummary(null);
    setProbeResult(null);
    setProbeQuery("");
    void loadData(false);
  }, [vaultId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!showMcp || mcpData) return;
    api
      .getMcpConfig(vaultId)
      .then((res) => setMcpData({ claudeCodeCmd: res.claudeCodeCmd, jsonConfig: res.jsonConfig }))
      .catch(() => {});
  }, [showMcp, mcpData, vaultId]);

  const toggleHarness = (id: HarnessId) => {
    setSelectedHarnesses((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        if (next.size > 1) next.delete(id);
      } else {
        next.add(id);
      }
      try {
        window.sessionStorage.setItem("kolv_sync_harnesses", JSON.stringify(Array.from(next)));
      } catch {
        // ignore
      }
      return next;
    });
  };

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

  const handleSyncAllSelected = async () => {
    if (syncing || selectedHarnesses.size === 0) return;
    let dir = targetRepo.trim();
    if (!dir) {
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
    setSyncResult(null);
    try {
      const writtenFiles: string[] = [];
      let savedPct = 0;
      let packTokens = 0;

      for (const h of Array.from(selectedHarnesses)) {
        const pack = await api.buildContextPack(vaultId, {
          task: isZh
            ? "项目核心架构、关键约束与历史避坑规则"
            : "core architecture, key constraints & engineering gotchas",
          maxTokens: 3000,
          language: locale,
          format: h,
        });
        savedPct = pack.compressionPercent;
        packTokens = pack.packTokens;
        const res = await api.syncHarness(vaultId, {
          targetDir: dir,
          harness: h,
          content: pack.content,
        });
        const shortName =
          h === "cursor" ? ".cursor/rules/kolv-memory.mdc" : h === "agents" ? "AGENTS.md" : "CLAUDE.md";
        writtenFiles.push(shortName);
        void res;
      }

      setSyncResult({ files: writtenFiles, savedPct, packTokens });
      onNotify(
        isZh
          ? `已同步 ${writtenFiles.join("、")}，下次打开 AI 工具自动生效`
          : `Synced ${writtenFiles.join(", ")} — active automatically`,
        "success"
      );
      void loadData(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setSyncing(false);
    }
  };

  const handleCopyCompact = async () => {
    if (syncing) return;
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
          ? `已复制精简记忆（仅 ${pack.packTokens} tokens，省去 ${pack.compressionPercent}% 冗余）`
          : `Copied compact memory (${pack.packTokens} tokens, saved ${pack.compressionPercent}%)`,
        "success"
      );
      void loadData(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setSyncing(false);
    }
  };

  const handleAutoHarvest = async () => {
    if (harvesting) return;
    const canGit = harvestGit && Boolean(targetRepo.trim());
    const canSessions = harvestSessions && sessions.length > 0;
    if (!canGit && !canSessions) {
      onNotify(
        isZh ? "请先选择一个本地代码项目，或勾选本机 AI 对话记录" : "Choose a local Git repo or enable local AI sessions first",
        "info"
      );
      return;
    }

    setHarvesting(true);
    setHarvestSummary(null);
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
      await loadData(false);
      setHarvestSummary({ lines, slugs });
      onNotify(isZh ? "已自动吸收新经验并写入记忆库" : "Harvested new memories into your vault", "success");
    } finally {
      setHarvesting(false);
    }
  };

  const handleRunProbe = async () => {
    const q = probeQuery.trim();
    if (!q || probing) return;
    setProbing(true);
    try {
      const res = await api.ask(vaultId, q, toRuntimePayload(runtime, locale));
      setProbeResult(res);
      void loadData(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setProbing(false);
    }
  };

  const repoDisplayName = targetRepo
    ? targetRepo.split(/[\\/]/).filter(Boolean).pop() || targetRepo
    : null;

  // Prioritize Gotchas / ADRs / Architecture for the "What AI Remembers" preview list
  const keyMemories = useMemo(() => {
    const score = (p: PageListItem) => {
      const hay = `${p.category} ${p.title} ${p.slug}`.toLowerCase();
      if (/gotcha|踩坑|规则|rule|adr|决策/.test(hay)) return 3;
      if (/architecture|架构|总览|overview/.test(hay)) return 2;
      return 1;
    };
    return [...pages].sort((a, b) => score(b) - score(a) || b.backlinkCount - a.backlinkCount).slice(0, 6);
  }, [pages]);

  return (
    <div className="h-full overflow-y-auto bg-[#0b0d12] px-6 py-7">
      <div className="mx-auto max-w-4xl space-y-5">
        {/* Hero: Clear Identity — Shared Memory Layer Across All Your AI Tools */}
        <section className="rounded-2xl border border-white/10 bg-gradient-to-b from-indigo-500/[0.07] to-white/[0.02] p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/25 bg-indigo-500/10 px-2.5 py-0.5 text-[11px] font-medium text-indigo-300">
                <Sparkles className="h-3 w-3" />
                {isZh ? "跨工具共享 AI 记忆层" : "Shared Memory Layer Across AI Tools"}
              </div>
              <h1 className="mt-2.5 text-xl font-semibold tracking-tight text-white">
                {vaultLabel}
              </h1>
              <p className="mt-1 text-xs text-zinc-400">
                {isZh
                  ? "不再做孤立的聊天框：把你在 Codex、Claude Code、Git 和本地文档里沉淀的经验编译成同一份大脑，调教一次，全部 AI 工具同步生效。"
                  : "Not another chat box: compile lessons from Codex, Claude Code, Git, and local docs into one shared brain that syncs to every AI tool."}
              </p>
            </div>

            <div className="flex items-center gap-4 rounded-xl border border-white/8 bg-zinc-950/70 px-4 py-2.5 text-xs">
              <div>
                <div className="text-[10px] text-zinc-500">{isZh ? "已沉淀" : "Memories"}</div>
                <div className="font-semibold text-white">
                  {health?.totalPages ?? pages.length} <span className="text-[10px] font-normal text-zinc-500">{isZh ? "篇" : ""}</span>
                </div>
              </div>
              <div className="h-6 w-px bg-white/8" />
              <div>
                <div className="text-[10px] text-zinc-500">{isZh ? "上下文省去" : "Saved"}</div>
                <div className="font-semibold text-emerald-400">
                  {health ? `${Math.round(health.compressionRatio * 100)}%` : "—"}
                </div>
              </div>
              <div className="h-6 w-px bg-white/8" />
              <div>
                <div className="text-[10px] text-zinc-500">{isZh ? "AI 调用" : "Recalls"}</div>
                <div className="font-semibold text-white">{health?.totalRecalls ?? 0}</div>
              </div>
            </div>
          </div>

          {/* 3 AI Tools Sync Row */}
          <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {(
              [
                {
                  id: "claude" as const,
                  name: "Claude Code",
                  file: "CLAUDE.md",
                  detected: claudeCount > 0 ? (isZh ? `本机 ${claudeCount} 条记录` : `${claudeCount} local chats`) : null,
                },
                {
                  id: "cursor" as const,
                  name: "Cursor",
                  file: ".cursor/rules/kolv-memory.mdc",
                  detected: null,
                },
                {
                  id: "agents" as const,
                  name: isZh ? "Codex / 其他 Agent" : "Codex / Other Agents",
                  file: "AGENTS.md",
                  detected: codexCount > 0 ? (isZh ? `本机 ${codexCount} 条记录` : `${codexCount} local chats`) : null,
                },
              ] as const
            ).map((tool) => {
              const checked = selectedHarnesses.has(tool.id);
              return (
                <button
                  key={tool.id}
                  onClick={() => toggleHarness(tool.id)}
                  className={`flex items-start justify-between gap-2 rounded-xl border p-3.5 text-left transition ${
                    checked
                      ? "border-indigo-500/50 bg-indigo-500/10 text-white"
                      : "border-white/8 bg-zinc-950/60 text-zinc-400 hover:border-white/15 hover:text-zinc-200"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold">{tool.name}</div>
                    <div className="mt-0.5 truncate font-mono text-[10px] text-zinc-500">{tool.file}</div>
                    {tool.detected && (
                      <div className="mt-1.5 inline-block rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                        {tool.detected}
                      </div>
                    )}
                  </div>
                  <div
                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                      checked
                        ? "border-indigo-400 bg-indigo-500 text-white"
                        : "border-white/20 bg-transparent"
                    }`}
                  >
                    {checked && <Check className="h-3 w-3" />}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Target Project + 1-Click Sync All Bar */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <FolderOpen className="h-4 w-4 text-indigo-400" />
              <span>
                {repoDisplayName
                  ? isZh
                    ? `同步目标：${repoDisplayName}`
                    : `Target: ${repoDisplayName}`
                  : isZh
                    ? "尚未绑定本地项目目录"
                    : "No target repo selected yet"}
              </span>
              <button
                onClick={() => void pickTargetFolder()}
                disabled={pickingFolder}
                className="font-medium text-indigo-400 hover:text-indigo-300"
              >
                {pickingFolder ? (isZh ? "打开中..." : "Opening...") : isZh ? "选择目录" : "Choose"}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => void handleCopyCompact()}
                disabled={syncing}
                className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2 text-xs font-medium text-zinc-300 transition hover:bg-white/[0.08] hover:text-white"
              >
                {copiedPrompt ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedPrompt ? (isZh ? "已复制" : "Copied") : isZh ? "复制精简记忆" : "Copy Pack"}
              </button>

              <button
                onClick={() => void handleSyncAllSelected()}
                disabled={syncing}
                className="flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-indigo-500/20 transition hover:bg-indigo-500 disabled:opacity-50"
              >
                {syncing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
                {syncing
                  ? isZh
                    ? "正在同步..."
                    : "Syncing..."
                  : isZh
                    ? `一键同步所选 (${selectedHarnesses.size} 个工具)`
                    : `Sync Selected (${selectedHarnesses.size})`}
              </button>
            </div>
          </div>

          {syncResult && (
            <div className="mt-3.5 flex items-center gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              <span>
                {isZh
                  ? `已同步至 ${syncResult.files.join("、")}（仅 ${formatCompact(syncResult.packTokens)} tokens，省去 ${syncResult.savedPct}% 冗余上下文）。`
                  : `Synced to ${syncResult.files.join(", ")} (${formatCompact(syncResult.packTokens)} tokens, saved ${syncResult.savedPct}%).`}
              </span>
            </div>
          )}

          {/* Collapsible Live MCP Bridge (for power users) */}
          <div className="mt-3.5 border-t border-white/8 pt-3">
            <button
              onClick={() => setShowMcp((v) => !v)}
              className="flex items-center gap-1.5 text-[11px] text-zinc-500 transition hover:text-zinc-300"
            >
              <Plug className="h-3.5 w-3.5" />
              {isZh ? "高级：配置实时 MCP 连接（让 Agent 主动查记忆与回写）" : "Advanced: Live MCP bridge (read & write-back)"}
              {showMcp ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>

            {showMcp && mcpData && (
              <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="rounded-xl border border-white/8 bg-zinc-950 p-3">
                  <div className="mb-1.5 flex items-center justify-between text-[11px] text-zinc-400">
                    <span>Claude Code CLI</span>
                    <button
                      onClick={async () => {
                        await navigator.clipboard.writeText(mcpData.claudeCodeCmd);
                        setCopiedMcp("cli");
                        window.setTimeout(() => setCopiedMcp(null), 1600);
                      }}
                      className="text-indigo-400 hover:text-indigo-300"
                    >
                      {copiedMcp === "cli" ? (isZh ? "已复制" : "Copied") : isZh ? "复制" : "Copy"}
                    </button>
                  </div>
                  <code className="block truncate font-mono text-[10px] text-emerald-300">
                    {mcpData.claudeCodeCmd}
                  </code>
                </div>
                <div className="rounded-xl border border-white/8 bg-zinc-950 p-3">
                  <div className="mb-1.5 flex items-center justify-between text-[11px] text-zinc-400">
                    <span>Cursor / Codex (.mcp.json)</span>
                    <button
                      onClick={async () => {
                        await navigator.clipboard.writeText(mcpData.jsonConfig);
                        setCopiedMcp("json");
                        window.setTimeout(() => setCopiedMcp(null), 1600);
                      }}
                      className="text-indigo-400 hover:text-indigo-300"
                    >
                      {copiedMcp === "json" ? (isZh ? "已复制" : "Copied") : isZh ? "复制" : "Copy"}
                    </button>
                  </div>
                  <pre className="max-h-20 overflow-auto font-mono text-[10px] text-indigo-300">
                    {mcpData.jsonConfig}
                  </pre>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Health & Truth Guard: Conflicts or Clean Status */}
        {pendingProposals.length > 0 ? (
          <section className="rounded-2xl border border-amber-500/30 bg-amber-500/[0.05] p-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-amber-200">
                <AlertTriangle className="h-4 w-4 text-amber-400" />
                {isZh
                  ? `记忆体检：发现 ${pendingProposals.length} 处新旧冲突，防止 AI 拿过时信息干活`
                  : `Memory Guard: ${pendingProposals.length} conflict(s) detected`}
              </div>
              <button
                onClick={onOpenConflicts}
                className="text-xs font-medium text-amber-300 hover:underline"
              >
                {isZh ? "查看完整对比 →" : "Full diff →"}
              </button>
            </div>

            <div className="mt-3.5 space-y-3">
              {pendingProposals.slice(0, 2).map((p) => {
                const c = p.contradictions[0];
                return (
                  <div key={p.id} className="rounded-xl border border-white/10 bg-zinc-950/85 p-4 text-xs">
                    <div className="font-semibold text-white">{p.title}</div>
                    <p className="mt-1 text-zinc-400">{p.reason}</p>
                    {c && (
                      <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div className="rounded-lg border border-white/8 bg-white/[0.02] p-2.5">
                          <div className="text-[10px] text-zinc-500">{isZh ? "旧记忆" : "Previous"}</div>
                          <div className="mt-1 text-zinc-300">{c.existingClaim}</div>
                        </div>
                        <div className="rounded-lg border border-amber-500/25 bg-amber-500/[0.06] p-2.5">
                          <div className="text-[10px] text-amber-400">{isZh ? "新证据" : "New evidence"}</div>
                          <div className="mt-1 text-amber-100">{c.newClaim}</div>
                        </div>
                      </div>
                    )}
                    <div className="mt-3 flex items-center gap-2">
                      <button
                        onClick={() => void onAcceptProposal(p.id)}
                        className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
                      >
                        {isZh ? "更新为新记忆" : "Use New Version"}
                      </button>
                      <button
                        onClick={() => void onRejectProposal(p.id)}
                        className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-zinc-400 hover:bg-white/8 hover:text-zinc-200"
                      >
                        {isZh ? "保留旧记忆" : "Keep Existing"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/8 bg-white/[0.02] px-4 py-3 text-xs">
            <span className="flex items-center gap-2 text-zinc-300">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              {health?.driftReport && health.driftReport.impactedPages.length > 0
                ? isZh
                  ? `检测到 ${health.driftReport.impactedPages.length} 篇记忆滞后于最新 Git 改动`
                  : `${health.driftReport.impactedPages.length} page(s) drifted behind Git changes`
                : isZh
                  ? "记忆库健康：当前无内容冲突"
                  : "Memory healthy: zero active conflicts"}
            </span>
            <button
              onClick={() => void loadData(true)}
              disabled={checkingDrift}
              className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] text-zinc-300 transition hover:border-indigo-500/40 hover:text-white disabled:opacity-50"
            >
              {checkingDrift ? <Loader2 className="h-3 w-3 animate-spin" /> : <Radar className="h-3 w-3 text-cyan-400" />}
              {checkingDrift ? (isZh ? "检测中..." : "Checking...") : isZh ? "检查代码是否过期" : "Check Git Drift"}
            </button>
          </div>
        )}

        {/* Bottom 2-Column Row: Auto-Harvest (Left) + What AI Remembers & Retrieval Test (Right) */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Left: Auto-Harvest from Codex / Claude / Git */}
          <section className="flex flex-col justify-between rounded-2xl border border-white/10 bg-white/[0.025] p-5">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Sparkles className="h-4 w-4 text-emerald-400" />
                {isZh ? "自动收割记忆（免手动整理）" : "Auto-Harvest Work Memory"}
              </div>
              <p className="mt-1 text-xs text-zinc-400">
                {isZh
                  ? "把你在 Codex、Claude Code 和 Git 里踩过的坑自动提炼成共享规则，本地自动脱敏密钥。"
                  : "Distill bug fixes and preferences from your Codex/Claude chats & Git commits automatically."}
              </p>

              <div className="mt-4 space-y-2">
                <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-white/8 bg-zinc-950/60 px-3 py-2.5 text-xs">
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={harvestGit}
                      onChange={(e) => setHarvestGit(e.target.checked)}
                      className="accent-emerald-500"
                    />
                    <GitCommitHorizontal className="h-4 w-4 text-emerald-400" />
                    <span className="text-zinc-200">{isZh ? "Git 最近修复记录" : "Recent Git fixes"}</span>
                  </span>
                  <span className="truncate font-mono text-[10px] text-zinc-500">
                    {repoDisplayName ?? (isZh ? "需先选目录" : "Pick repo")}
                  </span>
                </label>

                <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-white/8 bg-zinc-950/60 px-3 py-2.5 text-xs">
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={harvestSessions}
                      onChange={(e) => setHarvestSessions(e.target.checked)}
                      className="accent-indigo-500"
                    />
                    <Terminal className="h-4 w-4 text-indigo-400" />
                    <span className="text-zinc-200">{isZh ? "本机 Codex / Claude 对话" : "Local Codex / Claude chats"}</span>
                  </span>
                  <span className="shrink-0 text-[10px] text-zinc-500">
                    {sessions.length > 0
                      ? isZh
                        ? `${sessions.length} 条记录`
                        : `${sessions.length} found`
                      : isZh
                        ? "未发现"
                        : "None"}
                  </span>
                </label>
              </div>
            </div>

            <div className="mt-4 space-y-3">
              <button
                onClick={() => void handleAutoHarvest()}
                disabled={harvesting}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
              >
                {harvesting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                {harvesting ? (isZh ? "正在收割记忆..." : "Harvesting...") : isZh ? "一键自动收割" : "Auto-Harvest Now"}
              </button>

              {harvestSummary && (
                <div className="space-y-1.5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3 text-xs text-emerald-100">
                  {harvestSummary.lines.map((l, i) => (
                    <div key={i}>✓ {l}</div>
                  ))}
                  {harvestSummary.slugs.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {harvestSummary.slugs.map((slug) => (
                        <button
                          key={slug}
                          onClick={() => onOpenPage(slug)}
                          className="inline-flex items-center gap-1 rounded-md border border-emerald-400/30 bg-zinc-950/70 px-2 py-0.5 text-[11px] text-emerald-200 hover:bg-emerald-500/20"
                        >
                          <BookOpen className="h-3 w-3" />
                          {isZh ? "查看新记忆" : "View memory"}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* Right: What AI Currently Remembers + Instant Memory Recall Test */}
          <section className="flex flex-col justify-between rounded-2xl border border-white/10 bg-white/[0.025] p-5">
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                  <BookOpen className="h-4 w-4 text-indigo-400" />
                  {isZh ? "AI 当前记住的核心内容" : "Core Memories Active for AI"}
                </div>
                <span className="text-[11px] text-zinc-500">{pages.length} {isZh ? "篇" : "pages"}</span>
              </div>

              <div className="mt-3 space-y-1.5">
                {keyMemories.map((p) => (
                  <button
                    key={p.slug}
                    onClick={() => onOpenPage(p.slug)}
                    className="group flex w-full items-center justify-between gap-2 rounded-xl border border-white/6 bg-zinc-950/60 px-3 py-2 text-left text-xs transition hover:border-indigo-500/40"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium text-zinc-200 group-hover:text-white">
                        {p.title}
                      </div>
                      <div className="truncate text-[10px] text-zinc-500">
                        {localizeCategory(p.category, locale)}
                      </div>
                    </div>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-zinc-600 transition group-hover:text-indigo-400" />
                  </button>
                ))}
              </div>
            </div>

            {/* Honest Lightweight Retrieval Probe (NOT a ChatGPT clone) */}
            <div className="mt-4 border-t border-white/8 pt-3.5">
              <div className="mb-1.5 text-[11px] font-medium text-zinc-400">
                {isZh ? "验证 AI 查记忆效果（输入任务关键词测试召回）" : "Test AI Memory Recall"}
              </div>
              <div className="flex gap-1.5">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-zinc-500" />
                  <input
                    type="text"
                    value={probeQuery}
                    onChange={(e) => setProbeQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void handleRunProbe();
                    }}
                    placeholder={isZh ? "例如：CLIProxyAPI / SQLite / 架构..." : "e.g. SQLite / architecture..."}
                    className="w-full rounded-xl border border-white/10 bg-zinc-950 py-1.5 pr-3 pl-8 text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-indigo-500/50 focus:outline-none"
                  />
                </div>
                <button
                  onClick={() => void handleRunProbe()}
                  disabled={probing || !probeQuery.trim()}
                  className="rounded-xl border border-white/10 bg-white/[0.05] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.1] disabled:opacity-40"
                >
                  {probing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : isZh ? "测试" : "Test"}
                </button>
              </div>

              {probeResult && (
                <div className="mt-2.5 max-h-44 overflow-y-auto rounded-xl border border-white/8 bg-zinc-950/90 p-3 text-xs text-zinc-300">
                  <MarkdownContent markdown={probeResult.answer} onNavigate={onOpenPage} />
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
