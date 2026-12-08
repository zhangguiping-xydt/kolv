import { useEffect, useState } from "react";
import {
  BookOpen,
  Check,
  FileText,
  FolderGit2,
  FolderPlus,
  FolderSearch,
  Loader2,
  Plus,
  ShieldCheck,
  Sparkles,
  Terminal,
  X,
} from "lucide-react";
import {
  api,
  toRuntimePayload,
  type DiscoveredAgentSession,
  type DiscoveredSource,
  type RuntimeConfig,
} from "../api";
import { localizeSourceHint, useI18n } from "../i18n";

interface CustomSourceItem {
  id: string;
  kind: "obsidian" | "git-repo" | "docs-folder" | "custom" | "ai-sessions";
  name: string;
  path: string;
  approxFiles?: number;
  suggestedSchema: "personal" | "codebase";
  sourceHint: string;
  sessionPaths?: string[];
}

export function OnboardingModal({
  activeVaultId,
  runtime,
  onFinished,
  onClose,
}: {
  activeVaultId: string;
  runtime: RuntimeConfig;
  onFinished: (result: { targetVaultId: string; count: number }) => Promise<void>;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const [loading, setLoading] = useState(true);
  const [scanningUserFolders, setScanningUserFolders] = useState(false);
  const [scannedUserFolders, setScannedUserFolders] = useState(false);
  const [pickingFolder, setPickingFolder] = useState(false);
  const [items, setItems] = useState<CustomSourceItem[]>([]);
  // Opt-in privacy: ALWAYS empty by default — user explicitly checks what to compile
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [customPath, setCustomPath] = useState("");
  const [customSchema, setCustomSchema] = useState<"personal" | "codebase">("codebase");
  const [mode, setMode] = useState<"separate" | "current">("separate");
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number; currentName: string }>({
    done: 0,
    total: 0,
    currentName: "",
  });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !running) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, running]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    Promise.all([
      api.discoverSources(controller.signal),
      api.listAgentSessions(controller.signal).catch(() => ({ sessions: [] as DiscoveredAgentSession[] })),
    ])
      .then(([res, sessRes]) => {
        if (controller.signal.aborted) return;
        const list: CustomSourceItem[] = res.candidates.map((c: DiscoveredSource) => ({ ...c }));
        if (sessRes.sessions.length > 0) {
          const claudeN = sessRes.sessions.filter((s) => s.harness === "claude-code").length;
          const codexN = sessRes.sessions.filter((s) => s.harness === "codex").length;
          const parts: string[] = [];
          if (codexN > 0) parts.push(`Codex (${codexN})`);
          if (claudeN > 0) parts.push(`Claude Code (${claudeN})`);
          list.unshift({
            id: "local-ai-sessions",
            kind: "ai-sessions",
            name: locale === "zh" ? "本机 AI 对话记录（避坑与经验）" : "Local AI Coding Sessions",
            path: parts.join(" · "),
            approxFiles: sessRes.sessions.length,
            suggestedSchema: "personal",
            sourceHint: locale === "zh" ? "本地自动脱敏密钥" : "Locally secret-redacted",
            sessionPaths: sessRes.sessions.map((s) => s.path),
          });
        }
        setItems(list);
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : String(err));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [locale]);

  const handleScanUserFolders = async () => {
    if (scanningUserFolders || running) return;
    setScanningUserFolders(true);
    setError(null);
    try {
      const res = await api.discoverSources(undefined, true);
      setItems((prev) => {
        const preserved = prev.filter((p) => p.kind === "custom" || p.kind === "ai-sessions");
        const seenPaths = new Set(preserved.map((c) => c.path));
        const merged: CustomSourceItem[] = [...preserved];
        for (const c of res.candidates) {
          if (!seenPaths.has(c.path)) {
            seenPaths.add(c.path);
            merged.push({ ...c });
          }
        }
        return merged;
      });
      setScannedUserFolders(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setScanningUserFolders(false);
    }
  };

  const toggleItem = (id: string) => {
    if (running) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const addFolderEntry = (folderPath: string, suggested: "personal" | "codebase") => {
    const normalized = folderPath.trim().replace(/[\\/]+$/, "") || folderPath.trim();
    if (!normalized) return;
    const existing = items.find((it) => it.path === normalized);
    if (existing) {
      setSelectedIds((prev) => new Set(prev).add(existing.id));
      return;
    }
    const base = normalized.split(/[\\/]/).filter(Boolean).pop() || normalized;
    const id = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const nextItem: CustomSourceItem = {
      id,
      kind: "custom",
      name: base,
      path: normalized,
      suggestedSchema: suggested,
      sourceHint: suggested === "codebase" ? "Codebase" : "Docs / Notes",
    };
    setItems((prev) => [nextItem, ...prev]);
    setSelectedIds((prev) => new Set(prev).add(id));
    setError(null);
  };

  const handleAddCustom = () => {
    if (!customPath.trim()) return;
    addFolderEntry(customPath, customSchema);
    setCustomPath("");
  };

  const handleBrowseNativeFolder = async () => {
    if (pickingFolder || running) return;
    setPickingFolder(true);
    setError(null);
    try {
      const res = await api.pickFolder();
      if (res.path && !res.cancelled) {
        addFolderEntry(res.path, res.suggestedSchema ?? customSchema);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPickingFolder(false);
    }
  };

  const selectedItems = items.filter((it) => selectedIds.has(it.id));

  const handleCompileSelected = async () => {
    if (selectedItems.length === 0 || running) return;
    setRunning(true);
    setError(null);
    setProgress({ done: 0, total: selectedItems.length, currentName: selectedItems[0].name });

    let lastVaultId = activeVaultId;
    let compiledCount = 0;

    try {
      for (let i = 0; i < selectedItems.length; i++) {
        const item = selectedItems[i];
        setProgress({ done: i, total: selectedItems.length, currentName: item.name });

        if (item.kind === "ai-sessions" && item.sessionPaths?.length) {
          await api.distillSessions(activeVaultId, {
            sessionPaths: item.sessionPaths,
            autoMergeClean: true,
            runtime: toRuntimePayload(runtime, locale),
          });
          lastVaultId = activeVaultId;
          compiledCount++;
          setProgress({ done: i + 1, total: selectedItems.length, currentName: item.name });
          continue;
        }

        let targetVaultId = activeVaultId;
        if (mode === "separate") {
          const suffix = item.suggestedSchema === "codebase" ? ".wiki" : ".kolv-wiki";
          const sep = item.path.includes("\\") && !item.path.includes("/") ? "\\" : "/";
          const vaultDir = `${item.path.replace(/[\\/]+$/, "")}${sep}${suffix}`;
          const opened = await api.openVault(
            vaultDir,
            item.suggestedSchema,
            locale === "zh"
              ? item.suggestedSchema === "codebase"
                ? `${item.name} 代码百科`
                : `${item.name} 知识库`
              : item.suggestedSchema === "codebase"
                ? `${item.name} Wiki`
                : `${item.name} Brain`
          );
          targetVaultId = opened.id;
        }

        const inputKind = item.suggestedSchema === "codebase" ? "codebase" : "path";
        await api.compile(
          targetVaultId,
          [{ kind: inputKind, title: item.name, value: item.path }],
          toRuntimePayload(runtime, locale)
        );
        lastVaultId = targetVaultId;
        compiledCount++;
        setProgress({ done: i + 1, total: selectedItems.length, currentName: item.name });
      }

      await onFinished({ targetVaultId: lastVaultId, count: compiledCount });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && !running) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <div
        role="dialog"
        aria-modal="true"
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/12 bg-zinc-950 shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between border-b border-white/8 px-6 py-4">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Sparkles className="h-4 w-4 text-indigo-400" />
              {t("onboardingTitle")}
            </div>
            <p className="mt-1 text-xs text-zinc-400">{t("onboardingSubtitle")}</p>
          </div>
          <button
            onClick={onClose}
            disabled={running}
            className="rounded-lg p-1 text-zinc-400 hover:bg-white/5 hover:text-white disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-4 text-xs">
          {/* Privacy Shield Banner */}
          <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/25 bg-emerald-500/8 px-3.5 py-2.5 text-[11px] leading-relaxed text-emerald-300">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <span>{t("onboardingPrivacyBanner")}</span>
          </div>

          {/* Native OS Folder Picker + Custom Folder Quick-Add */}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleBrowseNativeFolder()}
              disabled={running || pickingFolder}
              className="flex shrink-0 items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 font-medium text-emerald-200 transition hover:bg-emerald-500/25 disabled:opacity-40"
            >
              {pickingFolder ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FolderPlus className="h-3.5 w-3.5" />
              )}
              {pickingFolder ? t("browsingFolderBtn") : t("browseFolderBtn")}
            </button>
            <input
              type="text"
              value={customPath}
              onChange={(e) => setCustomPath(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddCustom();
                }
              }}
              disabled={running}
              placeholder={t("onboardingCustomPlaceholder")}
              className="min-w-[180px] flex-1 rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500/60 focus:outline-none"
            />
            <select
              value={customSchema}
              onChange={(e) => setCustomSchema(e.target.value as "personal" | "codebase")}
              disabled={running}
              className="rounded-xl border border-white/10 bg-zinc-900 px-2.5 py-2 text-zinc-200 focus:outline-none"
            >
              <option value="codebase">{t("schemaCodebase")}</option>
              <option value="personal">{t("schemaPersonal")}</option>
            </select>
            <button
              type="button"
              onClick={handleAddCustom}
              disabled={running || !customPath.trim()}
              className="flex items-center gap-1 rounded-xl border border-indigo-500/40 bg-indigo-500/15 px-3 py-2 font-medium text-indigo-300 transition hover:bg-indigo-500/25 disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
              {t("onboardingAddFolderBtn")}
            </button>
          </div>

          {/* Opt-in scan for ~/Documents, ~/Desktop, ~/Downloads doc folders */}
          <div className="flex items-center justify-between gap-2 rounded-xl border border-white/8 bg-white/[0.02] px-3 py-2">
            <span className="flex items-center gap-2 text-[11px] text-zinc-300">
              <FolderSearch className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              {scannedUserFolders ? t("onboardingScanUserFoldersDone") : t("onboardingScanUserFoldersBtn")}
            </span>
            {!scannedUserFolders && (
              <button
                type="button"
                disabled={scanningUserFolders || running}
                onClick={() => void handleScanUserFolders()}
                className="shrink-0 rounded-lg border border-amber-500/35 bg-amber-500/12 px-2.5 py-1 text-[11px] font-medium text-amber-200 transition hover:bg-amber-500/22 disabled:opacity-40"
              >
                {scanningUserFolders ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  t("onboardingAddFolderBtn") === "添加" ? "扫描文档目录" : "Scan Docs"
                )}
              </button>
            )}
          </div>

          {/* Candidate List */}
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-zinc-400">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
              <span>{t("onboardingScanning")}</span>
            </div>
          ) : items.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 bg-white/[0.015] p-6 text-center text-zinc-500">
              {t("onboardingEmpty")}
            </div>
          ) : (
            <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
              {items.map((item) => {
                const checked = selectedIds.has(item.id);
                const isObsidian = item.kind === "obsidian";
                const isDocs = item.kind === "docs-folder";
                const isCustom = item.kind === "custom";
                const isSessions = item.kind === "ai-sessions";
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={running}
                    onClick={() => toggleItem(item.id)}
                    className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left transition ${
                      checked
                        ? "border-indigo-500/60 bg-indigo-500/12"
                        : "border-white/8 bg-white/[0.02] hover:border-white/15 hover:bg-white/[0.04]"
                    }`}
                  >
                    <div
                      className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition ${
                        checked
                          ? "border-indigo-400 bg-indigo-500 text-white"
                          : "border-zinc-600 bg-zinc-900"
                      }`}
                    >
                      {checked && <Check className="h-3 w-3" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="flex items-center gap-1.5 font-semibold text-zinc-100">
                          {isSessions ? (
                            <Terminal className="h-3.5 w-3.5 text-indigo-400" />
                          ) : isObsidian ? (
                            <BookOpen className="h-3.5 w-3.5 text-violet-400" />
                          ) : isDocs ? (
                            <FileText className="h-3.5 w-3.5 text-amber-400" />
                          ) : isCustom ? (
                            <FolderPlus className="h-3.5 w-3.5 text-emerald-400" />
                          ) : (
                            <FolderGit2 className="h-3.5 w-3.5 text-sky-400" />
                          )}
                          {item.name
                            .replace(/^Documents \(top-level docs\)$/, locale === "zh" ? "文稿（根目录文档）" : "Documents (top-level docs)")
                            .replace(/^Desktop \(top-level docs\)$/, locale === "zh" ? "桌面（根目录文档）" : "Desktop (top-level docs)")
                            .replace(/^Downloads \(top-level docs\)$/, locale === "zh" ? "下载（根目录文档）" : "Downloads (top-level docs)")}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                            isSessions
                              ? "bg-indigo-500/15 text-indigo-300"
                              : isObsidian
                                ? "bg-violet-500/15 text-violet-300"
                                : isDocs
                                  ? "bg-amber-500/15 text-amber-300"
                                  : isCustom
                                    ? "bg-emerald-500/15 text-emerald-300"
                                    : "bg-sky-500/15 text-sky-300"
                          }`}
                        >
                          {isSessions
                            ? locale === "zh"
                              ? "AI 对话"
                              : "AI Chats"
                            : isObsidian
                              ? t("onboardingBadgeObsidian")
                              : isDocs
                                ? t("onboardingBadgeDocs")
                                : isCustom
                                  ? t("onboardingBadgeFolder")
                                  : t("onboardingBadgeRepo")}
                        </span>
                        {item.approxFiles !== undefined && (
                          <span className="font-mono text-[10px] text-zinc-500">
                            {item.approxFiles >= 500 ? "500+" : item.approxFiles}{" "}
                            {isSessions
                              ? locale === "zh"
                                ? "条对话"
                                : "sessions"
                              : t("onboardingAddFolderBtn") === "添加"
                                ? "个文件"
                                : "files"}
                          </span>
                        )}
                        <span className="ml-auto font-mono text-[10px] text-zinc-500">
                          {localizeSourceHint(item.sourceHint, locale)}
                        </span>
                      </div>
                      <div className="mt-1 truncate font-mono text-[11px] text-zinc-500">
                        {item.path}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Target Vault Strategy */}
          <div className="rounded-xl border border-white/8 bg-white/[0.02] p-3">
            <div className="mb-2 text-[11px] font-medium text-zinc-300">{t("onboardingModeLabel")}</div>
            <div className="space-y-1.5">
              <label className="flex cursor-pointer items-center gap-2 text-[11px] text-zinc-200">
                <input
                  type="radio"
                  name="kolv-onboard-mode"
                  checked={mode === "separate"}
                  onChange={() => setMode("separate")}
                  disabled={running}
                  className="accent-indigo-500"
                />
                <span>{t("onboardingModeSeparate")}</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-[11px] text-zinc-400">
                <input
                  type="radio"
                  name="kolv-onboard-mode"
                  checked={mode === "current"}
                  onChange={() => setMode("current")}
                  disabled={running}
                  className="accent-indigo-500"
                />
                <span>{t("onboardingModeCurrent")}</span>
              </label>
            </div>
          </div>

          {running && (
            <div className="flex items-center gap-2 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3 py-2 text-[11px] text-indigo-200">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />
              <span>
                {t("onboardingCompilingBtn", { done: progress.done, total: progress.total })} · {progress.currentName}
              </span>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300">
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/8 bg-zinc-950/90 px-6 py-3.5">
          <button
            type="button"
            onClick={onClose}
            disabled={running}
            className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2 text-xs text-zinc-400 transition hover:bg-white/[0.07] hover:text-zinc-200 disabled:opacity-40"
          >
            {activeVaultId.startsWith("demo-") ? t("onboardingSkipBtn") : locale === "zh" ? "关闭" : "Close"}
          </button>

          <button
            type="button"
            onClick={() => void handleCompileSelected()}
            disabled={running || selectedItems.length === 0}
            className="flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-40"
          >
            {running ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {running
              ? t("onboardingCompilingBtn", { done: progress.done, total: progress.total })
              : t("onboardingCompileBtn", { n: selectedItems.length })}
          </button>
        </div>
      </div>
    </div>
  );
}
