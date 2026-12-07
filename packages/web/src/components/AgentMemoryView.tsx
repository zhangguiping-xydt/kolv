import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BrainCircuit,
  Check,
  Copy,
  FileCode2,
  Flame,
  FolderOpen,
  GitCommitHorizontal,
  Layers,
  Loader2,
  Radar,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Terminal,
  Zap,
} from "lucide-react";
import {
  api,
  toRuntimePayload,
  type ContextPackResult,
  type DiscoveredAgentSession,
  type HarnessFormat,
  type MemoryHealthReport,
  type PageListItem,
  type RuntimeConfig,
} from "../api";
import { localizeCategory, useI18n } from "../i18n";

function formatCompactTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}K`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(2)}K`;
  return String(n);
}

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function AgentMemoryView({
  vaultId,
  pages,
  runtime,
  onOpenPage,
  onOpenInbox,
  onRefreshState,
  onNotify,
}: {
  vaultId: string;
  pages: PageListItem[];
  runtime: RuntimeConfig;
  onOpenPage: (slug: string) => void;
  onOpenInbox: () => void;
  onRefreshState: () => Promise<void>;
  onNotify: (msg: string, tone?: "success" | "error" | "info") => void;
}) {
  const { t, locale } = useI18n();
  const [health, setHealth] = useState<MemoryHealthReport | null>(null);
  const [loadingHealth, setLoadingHealth] = useState(false);
  const [checkingDrift, setCheckingDrift] = useState(false);

  // Context Pack Compiler state
  const [taskInput, setTaskInput] = useState("");
  const [budget, setBudget] = useState<number>(3000);
  const [format, setFormat] = useState<HarnessFormat>("claude");
  const [compilingPack, setCompilingPack] = useState(false);
  const [pack, setPack] = useState<ContextPackResult | null>(null);
  const [copiedPack, setCopiedPack] = useState(false);
  const [syncTargetDir, setSyncTargetDir] = useState("");
  const [syncingHarness, setSyncingHarness] = useState(false);

  // Work Exhaust Distiller state
  const [distillTab, setDistillTab] = useState<"git" | "sessions">("git");
  const [gitRepoDir, setGitRepoDir] = useState("");
  const [gitCommits, setGitCommits] = useState<number>(30);
  const [distillingGit, setDistillingGit] = useState(false);
  const [gitResultMsg, setGitResultMsg] = useState<{ text: string; hasProposal: boolean } | null>(null);

  const [sessions, setSessions] = useState<DiscoveredAgentSession[]>([]);
  const [sessionsScanned, setSessionsScanned] = useState(false);
  const [scanningSessions, setScanningSessions] = useState(false);
  const [selectedSessionPaths, setSelectedSessionPaths] = useState<Set<string>>(new Set());
  const [distillingSessions, setDistillingSessions] = useState(false);
  const [sessionResultMsg, setSessionResultMsg] = useState<{ text: string; hasProposal: boolean } | null>(null);

  const [pickingFor, setPickingFor] = useState<"git" | "sync" | null>(null);

  const loadHealth = useCallback(
    async (checkDrift = false) => {
      if (checkDrift) setCheckingDrift(true);
      else setLoadingHealth(true);
      try {
        const report = await api.getMemoryHealth(vaultId, {
          checkDrift,
          repoDir: gitRepoDir.trim() || undefined,
        });
        setHealth(report);
        if (report.linkedRepos[0]) {
          setGitRepoDir((prev) => prev || report.linkedRepos[0]);
          setSyncTargetDir((prev) => prev || report.linkedRepos[0]);
        }
      } catch (err) {
        onNotify(err instanceof Error ? err.message : String(err), "error");
      } finally {
        setLoadingHealth(false);
        setCheckingDrift(false);
      }
    },
    [vaultId, gitRepoDir, onNotify]
  );

  useEffect(() => {
    void loadHealth(false);
  }, [vaultId]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleBrowseFolder = async (target: "git" | "sync") => {
    if (pickingFor) return;
    setPickingFor(target);
    try {
      const res = await api.pickFolder();
      if (res.path) {
        if (target === "git") setGitRepoDir(res.path);
        else setSyncTargetDir(res.path);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setPickingFor(null);
    }
  };

  const handleCompilePack = async (overrideTask?: string) => {
    const task = (overrideTask ?? taskInput).trim() || (locale === "zh" ? "项目架构与核心避坑规范" : "project architecture & gotchas");
    if (overrideTask !== undefined) setTaskInput(overrideTask);
    setCompilingPack(true);
    try {
      const res = await api.buildContextPack(vaultId, {
        task,
        maxTokens: budget,
        language: locale,
        format,
      });
      setPack(res);
      void loadHealth(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setCompilingPack(false);
    }
  };

  const handleCopyPack = async () => {
    if (!pack) return;
    try {
      await navigator.clipboard.writeText(pack.content);
      setCopiedPack(true);
      window.setTimeout(() => setCopiedPack(false), 1800);
    } catch {
      onNotify(t("clipboardFailed"), "error");
    }
  };

  const handleSyncHarness = async () => {
    if (!pack || !syncTargetDir.trim()) return;
    const harness: "claude" | "cursor" | "agents" =
      format === "cursor" ? "cursor" : format === "agents" ? "agents" : "claude";
    setSyncingHarness(true);
    try {
      const res = await api.syncHarness(vaultId, {
        targetDir: syncTargetDir.trim(),
        harness,
        content: pack.content,
      });
      onNotify(t("memSyncDone", { file: res.targetFile }), "success");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setSyncingHarness(false);
    }
  };

  const handleDistillGit = async () => {
    if (!gitRepoDir.trim() || distillingGit) return;
    setDistillingGit(true);
    setGitResultMsg(null);
    try {
      const res = await api.distillGit(vaultId, {
        repoDir: gitRepoDir.trim(),
        maxCommits: gitCommits,
        runtime: toRuntimePayload(runtime, locale),
      });
      setGitResultMsg({ text: res.message, hasProposal: Boolean(res.proposal) });
      await onRefreshState();
      await loadHealth(false);
      onNotify(res.message, res.proposal ? "success" : "info");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setDistillingGit(false);
    }
  };

  const handleScanSessions = async () => {
    setScanningSessions(true);
    setSessionResultMsg(null);
    try {
      const res = await api.listAgentSessions();
      setSessions(res.sessions);
      setSessionsScanned(true);
      // Pre-select the 2 most recent sessions for convenience (user can adjust before clicking Distill)
      setSelectedSessionPaths(new Set(res.sessions.slice(0, 2).map((s) => s.path)));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setScanningSessions(false);
    }
  };

  const toggleSession = (p: string) => {
    setSelectedSessionPaths((prev) => {
      const next = new Set(prev);
      if (next.has(p)) next.delete(p);
      else if (next.size < 6) next.add(p);
      return next;
    });
  };

  const handleDistillSessions = async () => {
    if (selectedSessionPaths.size === 0 || distillingSessions) return;
    setDistillingSessions(true);
    setSessionResultMsg(null);
    try {
      const res = await api.distillSessions(vaultId, {
        sessionPaths: Array.from(selectedSessionPaths),
        runtime: toRuntimePayload(runtime, locale),
      });
      setSessionResultMsg({ text: res.message, hasProposal: Boolean(res.proposal) });
      await onRefreshState();
      await loadHealth(false);
      onNotify(res.message, res.proposal ? "success" : "info");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setDistillingSessions(false);
    }
  };

  const targetFilename =
    format === "cursor"
      ? ".cursor/rules/kolv-memory.mdc"
      : format === "agents"
        ? "AGENTS.md"
        : "CLAUDE.md";

  const quickTaskSuggestions = pages.slice(0, 3).map((p) =>
    locale === "zh" ? `理解并修改「${p.title}」相关逻辑，避免历史踩坑` : `Work on "${p.title}" without repeating known gotchas`
  );

  const reasonLabel = (r: ContextPackResult["includedPages"][number]["reason"]) => {
    if (r === "gotcha") return t("memReasonGotcha");
    if (r === "neighbor") return t("memReasonNeighbor");
    if (r === "contradiction") return t("memReasonContradiction");
    return t("memReasonSearch");
  };

  return (
    <div className="h-full overflow-y-auto px-6 py-5">
      <div className="mx-auto max-w-6xl space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-400">
                <BrainCircuit className="h-4 w-4" />
              </div>
              <h1 className="text-base font-semibold text-white">{t("memTitle")}</h1>
            </div>
            <p className="mt-1 text-xs text-zinc-400">{t("memSubtitle")}</p>
          </div>
          <button
            onClick={() => void loadHealth(true)}
            disabled={checkingDrift || loadingHealth}
            className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-indigo-500/40 hover:bg-indigo-500/10 disabled:opacity-50"
          >
            {checkingDrift ? <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" /> : <Radar className="h-3.5 w-3.5 text-indigo-400" />}
            {checkingDrift ? t("memCheckingDrift") : t("memCheckDrift")}
          </button>
        </div>

        {/* Real Telemetry KPI Strip */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-xl border border-white/8 bg-zinc-900/50 p-3.5">
            <div className="flex items-center justify-between text-[11px] text-zinc-400">
              <span>{t("memKpiSaved")}</span>
              <Zap className="h-3.5 w-3.5 text-emerald-400" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="font-mono text-xl font-semibold text-white">
                {health ? formatCompactTokens(health.cumulativeTokensSaved) : "—"}
              </span>
              {health && health.estimatedUsdSaved > 0 && (
                <span className="font-mono text-[11px] text-emerald-400">
                  ~${health.estimatedUsdSaved.toFixed(2)}
                </span>
              )}
            </div>
            <div className="mt-1 font-mono text-[10px] text-zinc-500">
              {t("memKpiCompression")}:{" "}
              <span className="text-zinc-300">
                {health ? `${Math.round(health.compressionRatio * 100)}%` : "—"}
              </span>
              {health && ` (${formatCompactTokens(health.compiledWikiTokens)} / ${formatCompactTokens(health.estimatedRawTokens)})`}
            </div>
          </div>

          <div className="rounded-xl border border-white/8 bg-zinc-900/50 p-3.5">
            <div className="flex items-center justify-between text-[11px] text-zinc-400">
              <span>{t("memKpiRecalls")}</span>
              <Activity className="h-3.5 w-3.5 text-indigo-400" />
            </div>
            <div className="mt-1.5 font-mono text-xl font-semibold text-white">
              {health ? health.totalRecalls : "—"}
            </div>
            <div className="mt-1 font-mono text-[10px] text-zinc-500">
              MCP: {health?.mcpRecalls ?? 0} · Pack: {health?.contextPackRuns ?? 0}
            </div>
          </div>

          <div className="rounded-xl border border-white/8 bg-zinc-900/50 p-3.5">
            <div className="flex items-center justify-between text-[11px] text-zinc-400">
              <span>{t("memKpiGuardrails")}</span>
              <ShieldCheck className="h-3.5 w-3.5 text-amber-400" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="font-mono text-xl font-semibold text-white">
                {health ? health.gotchaAndAdrCount : "—"}
              </span>
              <span className="text-[11px] text-zinc-500">
                / {health?.totalPages ?? pages.length}
              </span>
            </div>
            <div className="mt-1 font-mono text-[10px] text-zinc-500">
              {health && health.activeContradictions > 0 ? (
                <button onClick={onOpenInbox} className="text-rose-400 hover:underline">
                  ⚠ {health.activeContradictions} {locale === "zh" ? "处待审冲突" : "conflict(s)"}
                </button>
              ) : (
                <span className="text-emerald-400/90">✓ {locale === "zh" ? "无未解决冲突" : "Zero conflicts"}</span>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-white/8 bg-zinc-900/50 p-3.5">
            <div className="flex items-center justify-between text-[11px] text-zinc-400">
              <span>{t("memKpiDrift")}</span>
              <Radar className="h-3.5 w-3.5 text-cyan-400" />
            </div>
            <div className="mt-1.5 text-sm font-semibold text-white">
              {!health?.driftReport ? (
                health?.linkedRepos.length ? (
                  <button
                    onClick={() => void loadHealth(true)}
                    className="text-xs font-medium text-indigo-400 hover:underline"
                  >
                    {t("memCheckDrift")} →
                  </button>
                ) : (
                  <span className="text-xs text-zinc-500">{t("memDriftNoRepo")}</span>
                )
              ) : health.driftReport.impactedPages.length === 0 ? (
                <span className="text-emerald-400">✓ {t("memDriftClean")}</span>
              ) : (
                <span className="text-amber-300">
                  ⚠ {t("memDriftStale", { n: health.driftReport.impactedPages.length })}
                </span>
              )}
            </div>
            <div className="mt-1 truncate font-mono text-[10px] text-zinc-500">
              {health?.driftReport
                ? `${health.driftReport.changedFiles.length} ${locale === "zh" ? "个变动文件" : "changed files"} (${health.driftReport.baseRef})`
                : health?.linkedRepos[0] || "—"}
            </div>
          </div>
        </div>

        {/* Live Drift Alert Banner if stale pages found */}
        {health?.driftReport && health.driftReport.impactedPages.length > 0 && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/8 p-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-200">
              <AlertTriangle className="h-4 w-4 text-amber-400" />
              {locale === "zh"
                ? `检测到 ${health.driftReport.impactedPages.length} 篇已编译词条滞后于最新 Git 代码改动（对比 ${health.driftReport.baseRef}）：`
                : `${health.driftReport.impactedPages.length} compiled wiki page(s) drifted behind recent Git changes (${health.driftReport.baseRef}):`}
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {health.driftReport.impactedPages.map((ip) => (
                <button
                  key={ip.slug}
                  onClick={() => onOpenPage(ip.slug)}
                  className="rounded-lg border border-amber-400/30 bg-zinc-950/70 px-2.5 py-1 text-xs text-amber-100 hover:border-amber-300"
                >
                  {ip.title} <span className="font-mono text-[10px] text-amber-400/80">[{ip.matchedModules.join(", ")}]</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Main 2-Column Workspace */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left 7 Cols: Context Pack Compiler & Multi-Harness Sync */}
          <section className="flex flex-col rounded-2xl border border-white/10 bg-zinc-900/40 p-5 lg:col-span-7">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Layers className="h-4 w-4 text-indigo-400" />
              {t("memPackTitle")}
            </div>
            <p className="mt-1 text-xs text-zinc-400">{t("memPackDesc")}</p>

            {/* Task Input */}
            <div className="mt-3.5 space-y-2.5">
              <textarea
                rows={2}
                value={taskInput}
                onChange={(e) => setTaskInput(e.target.value)}
                placeholder={t("memTaskPlaceholder")}
                className="w-full resize-none rounded-xl border border-white/10 bg-zinc-950 px-3.5 py-2.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500/60 focus:outline-none"
              />
              {quickTaskSuggestions.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {quickTaskSuggestions.map((s, i) => (
                    <button
                      key={i}
                      onClick={() => void handleCompilePack(s)}
                      className="max-w-full truncate rounded-md border border-white/8 bg-white/[0.03] px-2 py-1 text-[11px] text-zinc-400 transition hover:border-indigo-500/40 hover:text-zinc-200"
                    >
                      ⚡ {s}
                    </button>
                  ))}
                </div>
              )}

              {/* Controls Row */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-zinc-950 p-0.5 text-[11px]">
                    <span className="px-2 text-zinc-500">{t("memBudgetLabel")}</span>
                    {[1500, 3000, 6000].map((b) => (
                      <button
                        key={b}
                        onClick={() => setBudget(b)}
                        className={`rounded-md px-2 py-1 font-mono transition ${
                          budget === b
                            ? "bg-indigo-500/25 text-indigo-200"
                            : "text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        {(b / 1000).toFixed(1)}K
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-zinc-950 p-0.5 text-[11px]">
                    {(
                      [
                        { id: "claude", label: "CLAUDE.md" },
                        { id: "cursor", label: "Cursor .mdc" },
                        { id: "agents", label: "AGENTS.md" },
                        { id: "markdown", label: "Markdown" },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        onClick={() => setFormat(opt.id)}
                        className={`rounded-md px-2 py-1 font-mono transition ${
                          format === opt.id
                            ? "bg-white/12 text-white"
                            : "text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  onClick={() => void handleCompilePack()}
                  disabled={compilingPack}
                  className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-lg shadow-indigo-500/20 transition hover:bg-indigo-500 disabled:opacity-50"
                >
                  {compilingPack ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  {compilingPack ? t("memCompilingPack") : t("memCompilePackBtn")}
                </button>
              </div>
            </div>

            {/* Compiled Context Pack Output */}
            {pack && (
              <div className="mt-4 space-y-3 border-t border-white/8 pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs">
                  <span className="font-mono text-emerald-200">
                    {t("memPackSavedLine", {
                      base: formatCompactTokens(pack.baselineTokens),
                      pack: formatCompactTokens(pack.packTokens),
                      pct: pack.compressionPercent,
                    })}
                  </span>
                  <button
                    onClick={() => void handleCopyPack()}
                    className="flex items-center gap-1 rounded-md border border-emerald-400/30 bg-zinc-950/70 px-2.5 py-1 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/20"
                  >
                    {copiedPack ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    {copiedPack ? t("memCopiedPack") : t("memCopyPack")}
                  </button>
                </div>

                {/* Included Pages Pills */}
                <div>
                  <div className="mb-1.5 text-[11px] font-medium text-zinc-400">
                    {t("memIncludedPages", { n: pack.includedPages.length })}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {pack.includedPages.map((p) => (
                      <button
                        key={p.slug}
                        onClick={() => onOpenPage(p.slug)}
                        className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-200 hover:border-indigo-500/40"
                      >
                        <span className="truncate max-w-[180px]">{p.title}</span>
                        <span
                          className={`rounded px-1 py-0.5 font-mono text-[9px] ${
                            p.reason === "gotcha"
                              ? "bg-amber-500/20 text-amber-300"
                              : p.reason === "neighbor"
                                ? "bg-cyan-500/15 text-cyan-300"
                                : "bg-indigo-500/20 text-indigo-300"
                          }`}
                        >
                          {reasonLabel(p.reason)} · {p.tokens}t
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Preview Box */}
                <pre className="max-h-60 overflow-y-auto rounded-xl border border-white/8 bg-zinc-950 p-3.5 font-mono text-[11px] leading-relaxed text-zinc-300 whitespace-pre-wrap">
                  {pack.content}
                </pre>

                {/* Direct Harness Rule Sync */}
                <div className="rounded-xl border border-white/8 bg-zinc-950/70 p-3">
                  <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-zinc-300">
                    <FileCode2 className="h-3.5 w-3.5 text-indigo-400" />
                    {t("memSyncTargetLabel")}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={syncTargetDir}
                      onChange={(e) => setSyncTargetDir(e.target.value)}
                      placeholder="/Users/you/projects/my-repo"
                      className="min-w-[200px] flex-1 rounded-lg border border-white/10 bg-zinc-900 px-2.5 py-1.5 font-mono text-[11px] text-zinc-200 placeholder:text-zinc-600 focus:border-indigo-500/50 focus:outline-none"
                    />
                    <button
                      onClick={() => void handleBrowseFolder("sync")}
                      disabled={pickingFor !== null}
                      className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[11px] text-zinc-300 hover:bg-white/[0.08]"
                    >
                      <FolderOpen className="h-3.5 w-3.5 text-indigo-400" />
                      {pickingFor === "sync" ? t("browsingFolderBtn") : t("browseFolderBtn")}
                    </button>
                    <button
                      onClick={() => void handleSyncHarness()}
                      disabled={!syncTargetDir.trim() || syncingHarness}
                      className="rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3 py-1.5 font-mono text-[11px] font-medium text-indigo-200 hover:bg-indigo-500/25 disabled:opacity-40"
                    >
                      {syncingHarness ? t("memSyncing") : t("memSyncBtn", { file: targetFilename })}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Right 5 Cols: Auto-Distill Work Exhaust + Live Telemetry */}
          <div className="space-y-5 lg:col-span-5">
            {/* Auto-Distiller Card */}
            <section className="rounded-2xl border border-white/10 bg-zinc-900/40 p-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <GitCommitHorizontal className="h-4 w-4 text-emerald-400" />
                {t("memDistillTitle")}
              </div>
              <p className="mt-1 text-xs text-zinc-400">{t("memDistillDesc")}</p>

              {/* Sub-tabs */}
              <div className="mt-3.5 flex gap-1 rounded-lg border border-white/10 bg-zinc-950 p-1">
                <button
                  onClick={() => setDistillTab("git")}
                  className={`flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium transition ${
                    distillTab === "git"
                      ? "bg-white/10 text-white"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <GitCommitHorizontal className="h-3.5 w-3.5 text-emerald-400" />
                  {t("memDistillGitTab")}
                </button>
                <button
                  onClick={() => setDistillTab("sessions")}
                  className={`flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium transition ${
                    distillTab === "sessions"
                      ? "bg-white/10 text-white"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <Terminal className="h-3.5 w-3.5 text-indigo-400" />
                  {t("memDistillSessionTab")}
                </button>
              </div>

              {distillTab === "git" ? (
                <div className="mt-3.5 space-y-3">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={gitRepoDir}
                      onChange={(e) => setGitRepoDir(e.target.value)}
                      placeholder={t("memGitRepoPlaceholder")}
                      className="min-w-0 flex-1 rounded-lg border border-white/10 bg-zinc-950 px-3 py-1.5 font-mono text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-emerald-500/50 focus:outline-none"
                    />
                    <button
                      onClick={() => void handleBrowseFolder("git")}
                      disabled={pickingFor !== null}
                      className="flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-white/[0.08]"
                    >
                      <FolderOpen className="h-3.5 w-3.5 text-emerald-400" />
                      {pickingFor === "git" ? t("browsingFolderBtn") : t("browseFolderBtn")}
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs text-zinc-400">
                      <span>{t("memGitCommitsLabel")}:</span>
                      {[15, 30, 60].map((c) => (
                        <button
                          key={c}
                          onClick={() => setGitCommits(c)}
                          className={`rounded-md px-2 py-0.5 font-mono text-[11px] ${
                            gitCommits === c
                              ? "bg-emerald-500/20 text-emerald-300"
                              : "bg-white/[0.04] text-zinc-400 hover:text-zinc-200"
                          }`}
                        >
                          {c}
                        </button>
                      ))}
                    </div>
                    <button
                      onClick={() => void handleDistillGit()}
                      disabled={!gitRepoDir.trim() || distillingGit}
                      className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-emerald-500 disabled:opacity-40"
                    >
                      {distillingGit ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                      {distillingGit ? t("memDistilling") : t("memDistillGitBtn")}
                    </button>
                  </div>

                  {gitResultMsg && (
                    <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">
                      <div>{gitResultMsg.text}</div>
                      {gitResultMsg.hasProposal && (
                        <button
                          onClick={onOpenInbox}
                          className="mt-2 inline-flex items-center gap-1 font-medium text-emerald-300 underline-offset-2 hover:underline"
                        >
                          {t("memOpenInboxNow")}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="mt-3.5 space-y-3">
                  <p className="rounded-lg border border-white/8 bg-zinc-950/70 px-3 py-2 text-[11px] leading-relaxed text-zinc-400">
                    🔒 {t("memSessionsPrivacy")}
                  </p>

                  <button
                    onClick={() => void handleScanSessions()}
                    disabled={scanningSessions}
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/15 py-2 text-xs font-medium text-indigo-200 transition hover:bg-indigo-500/25 disabled:opacity-50"
                  >
                    {scanningSessions ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    {scanningSessions ? t("memScanningSessions") : t("memScanSessionsBtn")}
                  </button>

                  {sessionsScanned && sessions.length === 0 && (
                    <div className="text-center text-xs text-zinc-500 py-3">{t("memNoSessions")}</div>
                  )}

                  {sessions.length > 0 && (
                    <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                      {sessions.map((s) => {
                        const checked = selectedSessionPaths.has(s.path);
                        return (
                          <label
                            key={s.id}
                            className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 text-xs transition ${
                              checked
                                ? "border-indigo-500/50 bg-indigo-500/10"
                                : "border-white/8 bg-zinc-950/60 hover:border-white/15"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleSession(s.path)}
                              className="mt-0.5 accent-indigo-500"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate font-medium text-zinc-200">{s.project}</span>
                                <span
                                  className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[9px] ${
                                    s.harness === "claude-code"
                                      ? "bg-amber-500/20 text-amber-300"
                                      : "bg-emerald-500/20 text-emerald-300"
                                  }`}
                                >
                                  {s.harness} · {formatFileSize(s.sizeBytes)}
                                </span>
                              </div>
                              <div className="mt-0.5 truncate text-[11px] text-zinc-500">{s.preview}</div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  )}

                  {sessions.length > 0 && (
                    <button
                      onClick={() => void handleDistillSessions()}
                      disabled={selectedSessionPaths.size === 0 || distillingSessions}
                      className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600 py-2 text-xs font-medium text-white transition hover:bg-indigo-500 disabled:opacity-40"
                    >
                      {distillingSessions ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      {distillingSessions
                        ? t("memDistilling")
                        : t("memDistillSessionsBtn", { n: selectedSessionPaths.size })}
                    </button>
                  )}

                  {sessionResultMsg && (
                    <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3 text-xs text-indigo-200">
                      <div>{sessionResultMsg.text}</div>
                      {sessionResultMsg.hasProposal && (
                        <button
                          onClick={onOpenInbox}
                          className="mt-2 inline-flex items-center gap-1 font-medium text-indigo-300 hover:underline"
                        >
                          {t("memOpenInboxNow")}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Hot Recalled Memories & Telemetry Feed */}
            <section className="rounded-2xl border border-white/10 bg-zinc-900/40 p-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Flame className="h-4 w-4 text-amber-400" />
                {t("memHotTitle")}
              </div>

              {!health || health.hotMemories.length === 0 ? (
                <p className="mt-2.5 text-xs leading-relaxed text-zinc-500">{t("memHotEmpty")}</p>
              ) : (
                <div className="mt-3 space-y-2">
                  {health.hotMemories.slice(0, 6).map((m) => (
                    <button
                      key={m.slug}
                      onClick={() => onOpenPage(m.slug)}
                      className="flex w-full items-center justify-between rounded-xl border border-white/8 bg-zinc-950/60 px-3 py-2 text-left text-xs transition hover:border-indigo-500/40"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-zinc-200">{m.title}</div>
                        <div className="text-[10px] text-zinc-500">{localizeCategory(m.category, locale)}</div>
                      </div>
                      <span className="ml-2 shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] text-amber-300">
                        {t("memRecallsUnit", { n: m.hits })}
                      </span>
                    </button>
                  ))}

                  {health.recentEvents.length > 0 && (
                    <div className="pt-2 border-t border-white/8">
                      <div className="mb-1.5 text-[10px] font-semibold tracking-wider text-zinc-500 uppercase">
                        {t("memRecentFeed")}
                      </div>
                      <div className="space-y-1 max-h-36 overflow-y-auto">
                        {health.recentEvents.slice(0, 6).map((ev, i) => (
                          <div
                            key={`${ev.ts}-${i}`}
                            className="flex items-center justify-between gap-2 rounded-lg bg-zinc-950/50 px-2.5 py-1 font-mono text-[10px] text-zinc-400"
                          >
                            <span className="truncate">
                              <span className="text-indigo-400">{ev.tool}</span>
                              {ev.query ? ` · ${ev.query}` : ""}
                            </span>
                            <span className="shrink-0 text-emerald-400">
                              -{formatCompactTokens(ev.tokensSaved)}t
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
