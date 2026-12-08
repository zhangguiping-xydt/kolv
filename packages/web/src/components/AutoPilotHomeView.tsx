import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Loader2,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import {
  api,
  toRuntimePayload,
  type DiscoveredAgentSession,
  type MemoryHealthReport,
  type PageListItem,
  type ReviewProposal,
  type RuntimeConfig,
} from "../api";
import { localizeCategory, useI18n } from "../i18n";

interface AutoStep {
  id: string;
  label: string;
  status: "pending" | "running" | "done" | "skipped";
  detail?: string;
}

export function AutoPilotHomeView({
  vaultId,
  vaultLabel,
  pages,
  proposals,
  runtime,
  onOpenPage,
  onOpenAllMemories,
  onOpenConflicts,
  onRefreshState,
  onNotify,
}: {
  vaultId: string;
  vaultLabel: string;
  pages: PageListItem[];
  proposals: ReviewProposal[];
  runtime: RuntimeConfig;
  onOpenPage: (slug: string) => void;
  onOpenAllMemories: () => void;
  onOpenConflicts: () => void;
  onRefreshState: () => Promise<void>;
  onNotify: (msg: string, tone?: "success" | "error" | "info") => void;
}) {
  const { locale } = useI18n();
  const isZh = locale === "zh";

  const [health, setHealth] = useState<MemoryHealthReport | null>(null);
  const [sessions, setSessions] = useState<DiscoveredAgentSession[]>([]);
  const [running, setRunning] = useState(false);
  const [steps, setSteps] = useState<AutoStep[]>([]);
  const [completedOnce, setCompletedOnce] = useState(false);
  const [lastSummary, setLastSummary] = useState<{
    savedPct: number;
    packTokens: number;
    syncedFiles: string[];
    copiedToClipboard: boolean;
    learnedSlugs: string[];
  } | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const [copiedPack, setCopiedPack] = useState(false);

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

  const loadStatus = useCallback(async () => {
    try {
      const [h, sess] = await Promise.all([
        api.getMemoryHealth(vaultId),
        api.listAgentSessions().catch(() => ({ sessions: [] })),
      ]);
      setHealth(h);
      setSessions(sess.sessions);
    } catch {
      // ignore initial status fetch error
    }
  }, [vaultId]);

  useEffect(() => {
    setSteps([]);
    setCompletedOnce(false);
    setLastSummary(null);
    setShowDetails(false);
    void loadStatus();
  }, [loadStatus]);

  const updateStep = (id: string, patch: Partial<AutoStep>) => {
    setSteps((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  /**
   * Single Zero-Decision Auto-Pilot Button:
   * 1. Auto-harvests lessons from local Codex/Claude chats + linked Git repo (scrubbing secrets)
   * 2. Auto-resolves pending outdated memories to latest evidence
   * 3. Compiles compact context & syncs automatically to linked repo (CLAUDE.md + Cursor + AGENTS.md) AND copies to clipboard
   */
  const runAutoPilot = async () => {
    if (running) return;
    setRunning(true);
    setCompletedOnce(false);
    setLastSummary(null);

    const linkedRepo = health?.linkedRepos[0] ?? "";
    const initialSteps: AutoStep[] = [
      {
        id: "harvest",
        label: isZh
          ? `深度分析全部 ${sessions.length} 条本机 AI 对话${runtime.provider !== "local-heuristic" ? `（${runtime.provider} · ${runtime.model || "默认模型"}）` : ""}`
          : `Deep-analyze all ${sessions.length} local AI sessions`,
        status: "running",
      },
      {
        id: "resolve",
        label: isZh
          ? "核对新旧记忆，自动更新过时内容"
          : "Reconcile outdated or conflicting memories",
        status: "pending",
      },
      {
        id: "sync",
        label: isZh
          ? "压缩上下文并同步给你的 AI 编程工具"
          : "Compress & sync memory to your AI tools",
        status: "pending",
      },
    ];
    setSteps(initialSteps);

    const learnedSlugs: string[] = [];
    const syncedFiles: string[] = [];
    let savedPct = 0;
    let packTokens = 0;
    let copiedToClipboard = false;

    try {
      // Step 1: Auto-Harvest
      const harvestNotes: string[] = [];
      if (linkedRepo) {
        try {
          const g = await api.distillGit(vaultId, {
            repoDir: linkedRepo,
            maxCommits: 30,
            autoMergeClean: true,
            runtime: toRuntimePayload(runtime, locale),
          });
          if (g.selectedLessons > 0) {
            harvestNotes.push(isZh ? `Git 提炼 ${g.selectedLessons} 条` : `${g.selectedLessons} Git lessons`);
            if (g.mergedSlug) learnedSlugs.push(g.mergedSlug);
          }
        } catch {
          // non-fatal
        }
      }
      if (sessions.length > 0) {
        try {
          const s = await api.distillSessions(vaultId, {
            sessionPaths: sessions.map((x) => x.path),
            autoMergeClean: true,
            runtime: toRuntimePayload(runtime, locale),
          });
          if (s.extractedSignals > 0) {
            const engineTag =
              s.providerUsed && s.providerUsed !== "local-heuristic"
                ? `${s.providerUsed}${s.modelUsed ? `/${s.modelUsed}` : ""}`
                : isZh
                  ? "本地模式"
                  : "local";
            harvestNotes.push(
              isZh
                ? `${engineTag} 扫描 ${s.scannedSessions} 条对话，提炼 ${s.extractedSignals} 组问题与解法`
                : `${engineTag}: ${s.extractedSignals} paired lessons from ${s.scannedSessions} chats`
            );
            if (s.mergedSlug) learnedSlugs.push(s.mergedSlug);
          }
          if (s.llmWarning) {
            onNotify(
              isZh ? `大模型调用异常，已回退本地成对提取：${s.llmWarning}` : `LLM fallback: ${s.llmWarning}`,
              "info"
            );
          }
        } catch {
          // non-fatal
        }
      }
      updateStep("harvest", {
        status: "done",
        detail:
          harvestNotes.length > 0
            ? harvestNotes.join(" · ")
            : isZh
              ? "已是最新，无需重复整理"
              : "Already up to date",
      });

      // Step 2: Auto-resolve pending conflicts using latest evidence (Git snapshot preserves rollback!)
      updateStep("resolve", { status: "running" });
      if (pendingProposals.length > 0) {
        try {
          const acc = await api.acceptAllProposals(vaultId, false);
          updateStep("resolve", {
            status: "done",
            detail: isZh
              ? `已自动更新 ${acc.acceptedCount} 处冲突记忆（Git 已备份可撤销）`
              : `Updated ${acc.acceptedCount} conflicting memory item(s)`,
          });
        } catch {
          updateStep("resolve", {
            status: "done",
            detail: isZh ? "保留待人工确认项" : "Kept for manual review",
          });
        }
      } else {
        updateStep("resolve", {
          status: "done",
          detail: isZh ? "全部记忆一致，无冲突" : "All memories consistent",
        });
      }

      // Step 3: Build compact pack & sync automatically
      updateStep("sync", { status: "running" });
      const harnesses: Array<"claude" | "cursor" | "agents"> = ["claude", "cursor", "agents"];
      let latestContent = "";

      if (linkedRepo) {
        for (const h of harnesses) {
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
          latestContent = pack.content;
          try {
            await api.syncHarness(vaultId, {
              targetDir: linkedRepo,
              harness: h,
              content: pack.content,
            });
            syncedFiles.push(
              h === "cursor" ? ".cursor/rules/kolv-memory.mdc" : h === "agents" ? "AGENTS.md" : "CLAUDE.md"
            );
          } catch {
            // ignore write error for individual harness
          }
        }
      } else {
        const pack = await api.buildContextPack(vaultId, {
          task: isZh
            ? "核心知识、关键结论与避坑规则"
            : "core knowledge, key conclusions & gotchas",
          maxTokens: 3000,
          language: locale,
          format: "markdown",
        });
        savedPct = pack.compressionPercent;
        packTokens = pack.packTokens;
        latestContent = pack.content;
      }

      if (latestContent) {
        try {
          await navigator.clipboard.writeText(latestContent);
          copiedToClipboard = true;
        } catch {
          // clipboard permission might be unavailable in headless browser
        }
      }

      updateStep("sync", {
        status: "done",
        detail:
          syncedFiles.length > 0
            ? isZh
              ? `已写入 ${syncedFiles.join("、")}（省去 ${savedPct}% 冗余上下文）`
              : `Synced ${syncedFiles.join(", ")} (saved ${savedPct}% context)`
            : isZh
              ? `已打包精简记忆（省去 ${savedPct}% 冗余）${copiedToClipboard ? "并复制到剪贴板" : ""}`
              : `Compiled compact memory (saved ${savedPct}%)${copiedToClipboard ? " & copied" : ""}`,
      });

      await onRefreshState();
      await loadStatus();
      setCompletedOnce(true);
      setLastSummary({ savedPct, packTokens, syncedFiles, copiedToClipboard, learnedSlugs });
      onNotify(
        isZh ? "全部搞定！你的 AI 记忆已整理并同步完毕。" : "All set! Your AI memory is updated and synced.",
        "success"
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setRunning(false);
    }
  };

  const handleCopyOnly = async () => {
    try {
      const pack = await api.buildContextPack(vaultId, {
        task: isZh ? "核心知识与避坑规则" : "core knowledge & gotchas",
        maxTokens: 3000,
        language: locale,
        format: "markdown",
      });
      await navigator.clipboard.writeText(pack.content);
      setCopiedPack(true);
      window.setTimeout(() => setCopiedPack(false), 1800);
      onNotify(
        isZh ? `已复制精简记忆（省去 ${pack.compressionPercent}% 冗余），直接粘贴给任意 AI 即可` : `Copied compact memory`,
        "success"
      );
      void loadStatus();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  // Top 3 most valuable takeaways to surface proactively (zero user searching!)
  const topTakeaways = useMemo(() => {
    const rank = (p: PageListItem) => {
      const hay = `${p.category} ${p.title} ${p.slug}`.toLowerCase();
      if (/gotcha|踩坑|规则|rule|adr|决策/.test(hay)) return 3;
      if (/architecture|架构|总览|overview|范式/.test(hay)) return 2;
      return 1;
    };
    return [...pages]
      .sort((a, b) => rank(b) - rank(a) || b.backlinkCount - a.backlinkCount)
      .slice(0, 3);
  }, [pages]);

  // Plain-human automatic diagnosis (tells user what's ready without asking them to figure it out)
  const detectedItems: string[] = [];
  if (codexCount > 0) detectedItems.push(isZh ? `${codexCount} 条 Codex 记录` : `${codexCount} Codex chats`);
  if (claudeCount > 0) detectedItems.push(isZh ? `${claudeCount} 条 Claude 记录` : `${claudeCount} Claude chats`);
  if (pendingProposals.length > 0) {
    detectedItems.push(isZh ? `${pendingProposals.length} 处新旧冲突` : `${pendingProposals.length} conflict(s)`);
  }

  const headline = completedOnce
    ? isZh
      ? "全部搞定，你的 AI 记忆已是最新"
      : "All set — your AI memory is up to date"
    : detectedItems.length > 0
      ? isZh
        ? `我已自动扫描本机，发现 ${detectedItems.join("、")}`
        : `Ready to sync: found ${detectedItems.join(", ")}`
      : isZh
        ? `「${vaultLabel}」已就绪，共记住 ${pages.length} 篇核心内容`
        : `${vaultLabel} is ready with ${pages.length} memories`;

  const subtitle = completedOnce
    ? isZh
      ? lastSummary?.syncedFiles.length
        ? `已直接同步给本机 AI 编程工具（${lastSummary.syncedFiles.join(" / ")}），省去 ${lastSummary.savedPct}% 重复阅读。下次打开直接生效。`
        : `已压缩为 ${lastSummary?.packTokens ?? 0} tokens 精简大脑（省去 ${lastSummary?.savedPct ?? 0}% 冗余），随时可复制给任意 AI 使用。`
      : lastSummary?.syncedFiles.length
        ? `Synced to ${lastSummary.syncedFiles.join(", ")} (saved ${lastSummary.savedPct}% context). Ready for your next session.`
        : `Compiled into ${lastSummary?.packTokens ?? 0} tokens (saved ${lastSummary?.savedPct ?? 0}%). Ready to paste anywhere.`
    : isZh
      ? "不用你挑配置、也不用手动整理。点一下下面按钮，我自动提炼避坑经验、更新冲突，并同步给你的 AI 工具。"
      : "No setup, no forms, no manual organizing. Click once and Kolv distills lessons, fixes conflicts, and syncs to your AI tools.";

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-[#0b0d12] px-6 py-10">
      <div className="mx-auto w-full max-w-2xl space-y-8">
        {/* THE ONE-BUTTON AUTO-PILOT CARD */}
        <section className="rounded-3xl border border-white/10 bg-gradient-to-b from-indigo-500/[0.08] via-white/[0.025] to-white/[0.015] p-8 text-center shadow-2xl">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500/15 ring-1 ring-indigo-400/30">
            {completedOnce ? (
              <CheckCircle2 className="h-6 w-6 text-emerald-400" />
            ) : (
              <Sparkles className="h-6 w-6 text-indigo-300" />
            )}
          </div>

          <h1 className="text-xl font-semibold tracking-tight text-white">
            {headline}
          </h1>
          <p className="mx-auto mt-2.5 max-w-lg text-sm leading-relaxed text-zinc-400">
            {subtitle}
          </p>

          {/* SINGLE PRIMARY CTA */}
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <button
              onClick={() => void runAutoPilot()}
              disabled={running}
              className={`inline-flex items-center gap-2 rounded-2xl px-7 py-3.5 text-sm font-semibold text-white shadow-xl transition disabled:opacity-50 ${
                completedOnce
                  ? "bg-emerald-600 shadow-emerald-500/20 hover:bg-emerald-500"
                  : "bg-indigo-600 shadow-indigo-500/25 hover:bg-indigo-500"
              }`}
            >
              {running ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : completedOnce ? (
                <RefreshCw className="h-4 w-4" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              {running
                ? isZh
                  ? "正在自动处理中..."
                  : "Working on it..."
                : completedOnce
                  ? isZh
                    ? "再次自动整理并同步"
                    : "Run Auto-Pilot Again"
                  : isZh
                    ? "一键帮我全部搞定"
                    : "Handle Everything for Me"}
            </button>

            {completedOnce && lastSummary?.learnedSlugs[0] && (
              <button
                onClick={() => onOpenPage(lastSummary.learnedSlugs[0])}
                className="inline-flex items-center gap-1.5 rounded-2xl border border-indigo-400/35 bg-indigo-500/15 px-5 py-3.5 text-sm font-medium text-indigo-200 transition hover:bg-indigo-500/25"
              >
                <BookOpen className="h-4 w-4" />
                {isZh ? "查看刚生成的避坑手册 →" : "Read Generated Playbook →"}
              </button>
            )}

            {completedOnce && (
              <button
                onClick={() => void handleCopyOnly()}
                className="inline-flex items-center gap-1.5 rounded-2xl border border-white/12 bg-white/[0.04] px-5 py-3.5 text-sm font-medium text-zinc-200 transition hover:bg-white/[0.08]"
              >
                {copiedPack ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                {copiedPack ? (isZh ? "已复制" : "Copied") : isZh ? "复制精简记忆" : "Copy Memory"}
              </button>
            )}
          </div>

          {/* Live 3-Step Auto-Pilot Progress (only shown during / right after run) */}
          {steps.length > 0 && (
            <div className="mt-6 space-y-2 rounded-2xl border border-white/8 bg-zinc-950/70 p-4 text-left">
              {steps.map((st) => (
                <div key={st.id} className="flex items-start justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2.5">
                    {st.status === "running" ? (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin text-indigo-400" />
                    ) : st.status === "done" ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                    ) : (
                      <span className="h-4 w-4 shrink-0 rounded-full border border-white/15" />
                    )}
                    <span className={st.status === "done" ? "text-zinc-200" : "text-zinc-400"}>
                      {st.label}
                    </span>
                  </div>
                  {st.detail && (
                    <span className="shrink-0 text-[11px] text-emerald-400/90">{st.detail}</span>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Optional expandable details — completely hidden unless user wants to peek */}
          {(pendingProposals.length > 0 || (health && health.totalRecalls > 0)) && (
            <div className="mt-5">
              <button
                onClick={() => setShowDetails((v) => !v)}
                className="inline-flex items-center gap-1 text-xs text-zinc-500 transition hover:text-zinc-300"
              >
                {isZh ? "查看细节" : "See details"}
                {showDetails ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              </button>
              {showDetails && (
                <div className="mt-3 flex flex-wrap items-center justify-center gap-4 text-xs text-zinc-400">
                  <span>
                    {isZh
                      ? `知识压缩率 ${health ? Math.round(health.compressionRatio * 100) : 0}%`
                      : `Compression ${health ? Math.round(health.compressionRatio * 100) : 0}%`}
                  </span>
                  <span>·</span>
                  <span>
                    {isZh ? `AI 已调用 ${health?.totalRecalls ?? 0} 次` : `${health?.totalRecalls ?? 0} AI recalls`}
                  </span>
                  {pendingProposals.length > 0 && (
                    <>
                      <span>·</span>
                      <button
                        onClick={onOpenConflicts}
                        className="text-amber-300 hover:underline"
                      >
                        {isZh ? `手动查看 ${pendingProposals.length} 处冲突` : `Inspect ${pendingProposals.length} conflict(s)`}
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </section>

        {/* PROACTIVE TAKEAWAYS: Ready-made conclusions served to the user */}
        {topTakeaways.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-xs font-semibold tracking-wide text-zinc-400">
                {isZh ? "当前已经替你记住的核心重点" : "Key Things Kolv Remembers for You"}
              </h2>
              <button
                onClick={onOpenAllMemories}
                className="inline-flex items-center gap-1 text-xs text-zinc-500 transition hover:text-zinc-200"
              >
                {isZh ? `全部 ${pages.length} 篇` : `All ${pages.length}`}
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            <div className="space-y-2.5">
              {topTakeaways.map((p) => (
                <button
                  key={p.slug}
                  onClick={() => onOpenPage(p.slug)}
                  className="group flex w-full items-start justify-between gap-4 rounded-2xl border border-white/8 bg-white/[0.02] p-4 text-left transition hover:border-indigo-500/40 hover:bg-white/[0.04]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <BookOpen className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
                      <span className="truncate text-sm font-medium text-zinc-100 group-hover:text-white">
                        {p.title}
                      </span>
                      <span className="shrink-0 rounded-md bg-white/[0.05] px-1.5 py-0.5 text-[10px] text-zinc-400">
                        {localizeCategory(p.category, locale)}
                      </span>
                    </div>
                    {p.summary && (
                      <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-zinc-500">
                        {p.summary}
                      </p>
                    )}
                  </div>
                  <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-zinc-600 transition group-hover:translate-x-0.5 group-hover:text-indigo-400" />
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
