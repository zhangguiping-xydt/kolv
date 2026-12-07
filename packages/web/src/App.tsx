import { Component, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Command,
  FileUp,
  Languages,
  MessageSquare,
  Network,
  Plus,
  Search,
  Settings2,
  Sparkles,
} from "lucide-react";
import { api, toRuntimePayload, type RuntimeConfig, type VaultListItem, type VaultState, type WikiPage } from "./api";
import { useI18n } from "./i18n";
import { GraphView } from "./components/GraphView";
import { WikiView } from "./components/WikiView";
import { ReviewInboxView } from "./components/ReviewInboxView";
import { ChatHomeView } from "./components/ChatHomeView";
import { ConnectAiView } from "./components/ConnectAiView";
import { McpModal, SettingsModal } from "./components/Modals";
import { OnboardingModal } from "./components/OnboardingModal";
import { CommandPalette } from "./components/CommandPalette";

type TabId = "chat" | "memory" | "connect" | "inbox";
type ToastTone = "success" | "error" | "info";

class ViewErrorBoundary extends Component<
  { children: ReactNode; retryLabel: string; fallbackTitle: string },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
          <AlertTriangle className="h-8 w-8 text-rose-400" />
          <div className="text-sm font-semibold text-zinc-200">{this.props.fallbackTitle}</div>
          <div className="max-w-lg rounded-lg border border-rose-500/25 bg-rose-500/10 px-3 py-2 font-mono text-xs text-rose-300">
            {this.state.error.message || String(this.state.error)}
          </div>
          <button
            onClick={() => this.setState({ error: null })}
            className="rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-4 py-1.5 text-xs font-medium text-indigo-300 hover:bg-indigo-500/25"
          >
            {this.props.retryLabel}
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

const DEFAULT_RUNTIME: RuntimeConfig = {
  provider: "local-heuristic",
  model: "gpt-4o-mini",
  apiKey: "",
  baseUrl: "",
  embeddingProvider: "local-hybrid",
  embeddingModel: "local-hybrid-384d",
};

const VALID_EMBED_PROVIDERS = new Set(["local-hybrid", "openai", "gemini", "ollama"]);

function loadSavedRuntime(): RuntimeConfig {
  let sessionKey = "";
  try {
    sessionKey = window.sessionStorage.getItem("kolv_session_apikey_v1") ?? "";
  } catch {
    // ignore storage errors
  }
  try {
    const raw = window.localStorage.getItem("kolv_runtime_v1");
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const obj = parsed as Record<string, unknown>;
        return {
          provider: typeof obj.provider === "string" && obj.provider ? obj.provider : DEFAULT_RUNTIME.provider,
          model: typeof obj.model === "string" ? obj.model : DEFAULT_RUNTIME.model,
          // Never restore plaintext API key from localStorage; keep tab-scoped sessionStorage across F5 reloads
          apiKey: sessionKey,
          baseUrl: typeof obj.baseUrl === "string" ? obj.baseUrl : DEFAULT_RUNTIME.baseUrl,
          embeddingProvider:
            typeof obj.embeddingProvider === "string" && VALID_EMBED_PROVIDERS.has(obj.embeddingProvider)
              ? (obj.embeddingProvider as RuntimeConfig["embeddingProvider"])
              : DEFAULT_RUNTIME.embeddingProvider,
          embeddingModel:
            typeof obj.embeddingModel === "string" && obj.embeddingModel
              ? obj.embeddingModel
              : DEFAULT_RUNTIME.embeddingModel,
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_RUNTIME;
}

export function App() {
  const { locale, toggleLocale, t } = useI18n();
  const [vaults, setVaults] = useState<VaultListItem[]>([]);
  const [vaultId, setVaultId] = useState<string>("");
  const [state, setState] = useState<VaultState | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabId>("chat");
  const [memoryViewMode, setMemoryViewMode] = useState<"docs" | "graph">("docs");
  const [activePage, setActivePage] = useState<WikiPage | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [showMcp, setShowMcp] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [showCmdK, setShowCmdK] = useState(false);
  const [globalDragging, setGlobalDragging] = useState(false);
  const [toast, setToast] = useState<{ text: string; tone: ToastTone } | null>(null);
  const [runtime, setRuntimeState] = useState<RuntimeConfig>(loadSavedRuntime);

  const activeVaultIdRef = useRef<string>("");
  const activePageSlugRef = useRef<string | null>(null);
  const stateReqSeqRef = useRef(0);
  const pageReqSeqRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    activeVaultIdRef.current = vaultId;
  }, [vaultId]);

  useEffect(() => {
    activePageSlugRef.current = activePage?.slug ?? null;
  }, [activePage]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Show opt-in Onboarding Wizard once on first-ever visit (never auto-scans; user can skip immediately)
  useEffect(() => {
    if (!vaultId) return;
    try {
      if (!window.localStorage.getItem("kolv_onboarding_seen_v1")) {
        setShowOnboarding(true);
      }
    } catch {
      // ignore storage errors
    }
  }, [vaultId]);

  const dismissOnboarding = () => {
    setShowOnboarding(false);
    try {
      window.localStorage.setItem("kolv_onboarding_seen_v1", "1");
    } catch {
      // ignore storage errors
    }
  };

  const setRuntime = (next: RuntimeConfig) => {
    setRuntimeState(next);
    try {
      // Never write apiKey into persistent localStorage; keep it in tab-scoped sessionStorage so Cmd+R doesn't wipe it
      const { apiKey, ...persistable } = next;
      window.localStorage.setItem("kolv_runtime_v1", JSON.stringify(persistable));
      if (apiKey.trim()) {
        window.sessionStorage.setItem("kolv_session_apikey_v1", apiKey);
      } else {
        window.sessionStorage.removeItem("kolv_session_apikey_v1");
      }
    } catch {
      // ignore storage errors
    }
  };

  const notify = useCallback((text: string, tone: ToastTone = "success") => {
    setToast({ text, tone });
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), tone === "error" ? 4200 : 2800);
  }, []);

  const localeRef = useRef(locale);
  useEffect(() => {
    localeRef.current = locale;
  }, [locale]);

  const refreshState = useCallback(
    async (targetVaultId: string, options?: { refreshActivePage?: boolean; lang?: "zh" | "en" }) => {
      const seq = ++stateReqSeqRef.current;
      const activeLang = options?.lang ?? localeRef.current;
      const [vList, st] = await Promise.all([
        api.listVaults(activeLang),
        api.getState(targetVaultId, activeLang),
      ]);
      // Guard against stale cross-vault or out-of-order responses
      if (seq !== stateReqSeqRef.current || (activeVaultIdRef.current && activeVaultIdRef.current !== targetVaultId)) {
        return null;
      }
      setVaults(vList.vaults);
      setState(st);

      if (options?.refreshActivePage) {
        const curSlug = activePageSlugRef.current;
        if (curSlug) {
          if (st.pages.some((p) => p.slug === curSlug)) {
            const pSeq = ++pageReqSeqRef.current;
            try {
              const { page } = await api.getPage(targetVaultId, curSlug);
              if (pSeq === pageReqSeqRef.current && activeVaultIdRef.current === targetVaultId) {
                setActivePage(page);
              }
            } catch {
              // ignore if deleted concurrently
            }
          } else {
            setActivePage(null);
          }
        }
      }
      return st;
    },
    []
  );

  const boot = useCallback(async () => {
    setBootError(null);
    const seq = ++stateReqSeqRef.current;
    const activeLang = localeRef.current;
    try {
      const res = await api.listVaults(activeLang);
      if (seq !== stateReqSeqRef.current) return;
      setVaults(res.vaults);
      setVaultId(res.defaultVaultId);
      activeVaultIdRef.current = res.defaultVaultId;
      const st = await api.getState(res.defaultVaultId, activeLang);
      if (seq !== stateReqSeqRef.current) return;
      setState(st);
      if (st.pages[0]) {
        const pSeq = ++pageReqSeqRef.current;
        const { page } = await api.getPage(res.defaultVaultId, st.pages[0].slug);
        if (pSeq === pageReqSeqRef.current && activeVaultIdRef.current === res.defaultVaultId) {
          setActivePage(page);
        }
      } else {
        setActivePage(null);
      }
    } catch (err) {
      if (seq === stateReqSeqRef.current) {
        setBootError(err instanceof Error ? err.message : String(err));
      }
    }
  }, []);

  useEffect(() => {
    void boot();
  }, [boot]);

  // Re-sync built-in demo vault language immediately when the user toggles 中文 / EN
  const prevLocaleRef = useRef(locale);
  useEffect(() => {
    if (prevLocaleRef.current === locale) return;
    prevLocaleRef.current = locale;
    const targetVault = activeVaultIdRef.current;
    if (targetVault) {
      void refreshState(targetVault, { refreshActivePage: true, lang: locale });
    }
  }, [locale, refreshState]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShowMcp(false);
        setShowSettings(false);
        setShowCmdK((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const openPage = useCallback(
    async (slug: string, explicitVaultId?: string) => {
      const targetVault = explicitVaultId ?? activeVaultIdRef.current;
      if (!targetVault) return;
      const seq = ++pageReqSeqRef.current;
      try {
        const { page } = await api.getPage(targetVault, slug);
        if (seq !== pageReqSeqRef.current || activeVaultIdRef.current !== targetVault) return;
        setActivePage(page);
        setActiveTab("memory");
        setMemoryViewMode("docs");
      } catch {
        if (seq === pageReqSeqRef.current && activeVaultIdRef.current === targetVault) {
          notify(t("toastNotCompiled", { slug }), "error");
        }
      }
    },
    [notify, t]
  );

  const handleGlobalFileDrop = async (file: File) => {
    const targetVault = activeVaultIdRef.current;
    if (!targetVault) return;
    if (file.size === 0) {
      notify(t("fileEmpty", { name: file.name }), "error");
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      notify(t("fileTooLarge", { name: file.name }), "error");
      return;
    }
    notify(t("toastCompiling"), "info");
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result || "");
      const base64 = dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl;
      if (!base64) {
        notify(t("fileEmpty", { name: file.name }), "error");
        return;
      }
      try {
        const res = await api.compileStream(
          targetVault,
          [{ kind: "file-base64", value: base64, filename: file.name, title: file.name.replace(/\.[^.]+$/, "") }],
          toRuntimePayload(runtime, locale),
          () => {},
          true
        );
        if (activeVaultIdRef.current !== targetVault) return;
        await refreshState(targetVault, { refreshActivePage: true });
        const merged = res.result.autoMerged ?? [];
        const held = res.result.heldForReview?.length ?? 0;
        notify(t("toastAutoMerged", { merged: merged.length, held }), "success");
        if (held > 0) setActiveTab("inbox");
        else if (merged[0]) void openPage(merged[0].slug, targetVault);
      } catch (err) {
        notify(err instanceof Error ? err.message : String(err), "error");
      }
    };
    reader.onerror = () => {
      notify(t("fileReadError", { name: file.name }), "error");
    };
    reader.onabort = () => {
      notify(t("fileReadError", { name: file.name }), "error");
    };
    reader.readAsDataURL(file);
  };

  const handleQuickCompileUrl = async (url: string) => {
    const targetVault = activeVaultIdRef.current;
    if (!targetVault) return;
    notify(t("toastCompiling"), "info");
    try {
      const res = await api.compileStream(
        targetVault,
        [{ kind: "url", value: url }],
        toRuntimePayload(runtime, locale),
        () => {},
        true
      );
      if (activeVaultIdRef.current !== targetVault) return;
      await refreshState(targetVault, { refreshActivePage: true });
      const merged = res.result.autoMerged ?? [];
      const held = res.result.heldForReview?.length ?? 0;
      notify(t("toastAutoMerged", { merged: merged.length, held }), "success");
      if (held > 0) setActiveTab("inbox");
      else if (merged[0]) void openPage(merged[0].slug, targetVault);
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const switchVault = async (id: string) => {
    const prevVaultId = activeVaultIdRef.current;
    setVaultId(id);
    activeVaultIdRef.current = id;
    try {
      const st = await refreshState(id);
      if (!st || activeVaultIdRef.current !== id) return;
      if (st.pages[0]) {
        const pSeq = ++pageReqSeqRef.current;
        const { page } = await api.getPage(id, st.pages[0].slug);
        if (pSeq === pageReqSeqRef.current && activeVaultIdRef.current === id) {
          setActivePage(page);
        }
      } else {
        setActivePage(null);
      }
    } catch (err) {
      if (activeVaultIdRef.current === id) {
        setVaultId(prevVaultId);
        activeVaultIdRef.current = prevVaultId;
      }
      notify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleSavePage = async (slug: string, rawMarkdown: string) => {
    const targetVault = activeVaultIdRef.current;
    if (!targetVault) return;
    try {
      const res = await api.savePage(targetVault, slug, rawMarkdown);
      if (activeVaultIdRef.current === targetVault) {
        setActivePage(res.page);
      }
      await refreshState(targetVault);
      notify(t("toastSaved", { slug }), "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), "error");
      throw err;
    }
  };

  const handleAcceptProposal = async (id: string, options?: { force?: boolean }) => {
    const targetVault = activeVaultIdRef.current;
    if (!targetVault) return;
    const res = await api.acceptProposal(targetVault, id, options);
    await refreshState(targetVault);
    if (activeVaultIdRef.current === targetVault) {
      setActivePage(res.page);
    }
    notify(t("toastAccepted", { slug: res.page.slug }), "success");
  };

  const handleRejectProposal = async (id: string) => {
    const targetVault = activeVaultIdRef.current;
    if (!targetVault) return;
    await api.rejectProposal(targetVault, id);
    await refreshState(targetVault);
    notify(t("toastRejected"), "info");
  };

  const handleAcceptAllProposals = async (onlySafe: boolean) => {
    const targetVault = activeVaultIdRef.current;
    if (!targetVault) return;
    const res = await api.acceptAllProposals(targetVault, onlySafe);
    await refreshState(targetVault, { refreshActivePage: true });
    const failedCount = res.failed?.length ?? 0;
    if (failedCount > 0) {
      notify(t("toastAcceptedPartial", { n: res.acceptedCount, failed: failedCount }), "error");
    } else {
      notify(t("toastAcceptedBatch", { n: res.acceptedCount }), "success");
    }
  };

  const handleOpenLocalVault = async (dir: string, schema: "personal" | "codebase") => {
    const res = await api.openVault(dir, schema);
    await switchVault(res.id);
    notify(t("toastOpened", { label: res.label }), "success");
  };

  const formatVaultLabel = (v: VaultListItem) => {
    if (v.kind === "demo-research") return t("demoResearchLabel");
    if (v.kind === "demo-codebase") return t("demoCodebaseLabel");
    return v.label;
  };

  const filteredPages = (state?.pages ?? []).filter((p) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      p.title.toLowerCase().includes(q) ||
      p.category.toLowerCase().includes(q) ||
      p.tags.some((tag) => tag.toLowerCase().includes(q))
    );
  });

  const pendingCount = state?.graph.stats.pendingProposals ?? 0;
  const contradictionCount = state?.graph.stats.contradictionCount ?? 0;
  const isZh = locale === "zh";

  const activeVaultLabel =
    vaultId === "demo-research"
      ? t("demoResearchLabel")
      : vaultId === "demo-codebase"
        ? t("demoCodebaseLabel")
        : state?.config.vaultName ?? t("loading");

  return (
    <div
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setGlobalDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setGlobalDragging(false);
      }}
      onDrop={(e) => {
        if (e.dataTransfer.files?.length) {
          e.preventDefault();
          setGlobalDragging(false);
          void handleGlobalFileDrop(e.dataTransfer.files[0]);
        }
      }}
      className="relative flex h-screen w-screen overflow-hidden bg-[#0b0d12] text-zinc-100"
    >
      {/* Clean, Calm Left Sidebar */}
      <aside className="flex w-60 shrink-0 flex-col border-r border-white/6 bg-[#0d1016]">
        {/* Brand Header */}
        <div className="flex items-center gap-2.5 px-4 py-4">
          <img
            src="/favicon.svg"
            alt="Kolv"
            className="h-7 w-7 rounded-lg shadow-md shadow-indigo-500/20"
          />
          <div className="min-w-0">
            <div className="text-sm font-semibold tracking-tight text-white">Kolv</div>
            <div className="text-[11px] text-zinc-500">{isZh ? "本地 AI 记忆助手" : "Local AI Memory"}</div>
          </div>
        </div>

        {/* Vault Switcher */}
        <div className="px-3 pb-3">
          <select
            value={vaultId}
            onChange={(e) => void switchVault(e.target.value)}
            aria-label={t("activeVault")}
            className="w-full rounded-xl border border-white/10 bg-zinc-900/90 px-3 py-2 text-xs font-medium text-zinc-200 focus:border-indigo-500/50 focus:outline-none"
          >
            {vaults.map((v) => (
              <option key={v.id} value={v.id}>
                {formatVaultLabel(v)}
              </option>
            ))}
          </select>
        </div>

        {/* 3 Calm Primary Navigation Tabs */}
        <nav className="space-y-1 px-2.5 pb-3">
          {[
            { id: "chat" as const, label: isZh ? "对话" : "Chat", icon: MessageSquare },
            { id: "memory" as const, label: isZh ? "记忆文档" : "Memory", icon: BookOpen },
            {
              id: "connect" as const,
              label: isZh ? "连接 AI" : "Connect AI",
              icon: Sparkles,
              badge: pendingCount,
              alert: contradictionCount > 0,
            },
          ].map(({ id, label, icon: Icon, badge, alert }) => {
            const active = activeTab === id || (id === "connect" && activeTab === "inbox");
            return (
              <button
                key={id}
                onClick={() => setActiveTab(id)}
                className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-xs font-medium transition ${
                  active
                    ? "bg-white/10 text-white"
                    : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className={`h-4 w-4 ${active ? "text-indigo-400" : "text-zinc-500"}`} />
                  {label}
                </span>
                {typeof badge === "number" && badge > 0 && (
                  <span
                    className={`flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                      alert ? "bg-amber-500/20 text-amber-300" : "bg-indigo-500/20 text-indigo-300"
                    }`}
                  >
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Clean Memory Page List */}
        <div className="flex flex-1 flex-col overflow-hidden border-t border-white/6 px-2.5 pt-3 pb-2">
          <div className="relative mb-2">
            <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-zinc-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isZh ? "筛选记忆..." : "Filter memories..."}
              className="w-full rounded-xl border border-white/8 bg-zinc-950/70 py-1.5 pr-2.5 pl-8 text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-indigo-500/50 focus:outline-none"
            />
          </div>

          <div className="flex-1 overflow-y-auto space-y-0.5">
            {filteredPages.map((p) => {
              const isSelected = activeTab === "memory" && memoryViewMode === "docs" && activePage?.slug === p.slug;
              return (
                <button
                  key={p.slug}
                  onClick={() => void openPage(p.slug)}
                  className={`flex w-full items-center rounded-lg px-2.5 py-2 text-left text-xs transition ${
                    isSelected
                      ? "bg-indigo-500/15 font-medium text-indigo-200"
                      : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200"
                  }`}
                >
                  <span className="truncate">{p.title}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Single Clean Footer Action */}
        <div className="border-t border-white/6 p-3">
          <button
            disabled={!vaultId}
            onClick={() => setShowOnboarding(true)}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] py-2 text-xs font-medium text-zinc-200 transition hover:border-indigo-500/40 hover:bg-indigo-500/15 hover:text-white disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5 text-indigo-400" />
            {isZh ? "添加项目或资料" : "Add Folder or Repo"}
          </button>
        </div>
      </aside>

      {/* Main Content Workspace */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Ultra-Clean Top Header */}
        <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-white/6 bg-[#0b0d12]/85 px-5 backdrop-blur-md">
          <div className="flex min-w-0 items-center gap-3 text-xs">
            {activeTab === "inbox" ? (
              <button
                onClick={() => setActiveTab("connect")}
                className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-zinc-300 transition hover:bg-white/8 hover:text-white"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                {isZh ? "返回" : "Back"}
              </button>
            ) : (
              <span className="truncate text-sm font-medium text-zinc-200">{activeVaultLabel}</span>
            )}

            {/* Clean Docs / Graph Toggle when in Memory tab */}
            {activeTab === "memory" && (
              <div className="flex items-center gap-0.5 rounded-lg border border-white/8 bg-zinc-950 p-0.5 text-[11px]">
                <button
                  onClick={() => setMemoryViewMode("docs")}
                  className={`flex items-center gap-1 rounded-md px-2.5 py-1 transition ${
                    memoryViewMode === "docs"
                      ? "bg-white/12 font-medium text-white"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <BookOpen className="h-3 w-3" />
                  {isZh ? "阅读" : "Read"}
                </button>
                <button
                  onClick={() => setMemoryViewMode("graph")}
                  className={`flex items-center gap-1 rounded-md px-2.5 py-1 transition ${
                    memoryViewMode === "graph"
                      ? "bg-white/12 font-medium text-white"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <Network className="h-3 w-3" />
                  {isZh ? "关系图谱" : "Graph"}
                </button>
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2 text-[11px] text-zinc-400">
            {pendingCount > 0 && activeTab !== "inbox" && (
              <button
                onClick={() => setActiveTab("inbox")}
                className="flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-200 transition hover:bg-amber-500/20"
              >
                <AlertTriangle className="h-3 w-3 text-amber-400" />
                {isZh ? `${pendingCount} 处冲突待确认` : `${pendingCount} conflict(s)`}
              </button>
            )}

            <button
              onClick={() => {
                setShowMcp(false);
                setShowSettings(false);
                setShowCmdK(true);
              }}
              className="flex shrink-0 items-center gap-1.5 rounded-lg border border-white/8 bg-white/[0.03] px-2.5 py-1 text-[11px] text-zinc-400 transition hover:border-white/15 hover:text-zinc-200"
            >
              <Search className="h-3 w-3" />
              <kbd className="flex items-center gap-0.5 font-mono text-[10px] text-zinc-500">
                <Command className="h-2.5 w-2.5" />K
              </kbd>
            </button>

            <button
              onClick={toggleLocale}
              title="Switch Language / 切换语言"
              className="flex shrink-0 items-center gap-1 rounded-lg border border-white/8 bg-white/[0.03] px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition hover:bg-white/[0.08] hover:text-white"
            >
              <Languages className="h-3.5 w-3.5 text-zinc-400" />
              <span>{locale === "zh" ? "中文" : "EN"}</span>
            </button>

            <button
              onClick={() => setShowSettings(true)}
              title={t("systemSettings")}
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/8 bg-white/[0.03] text-zinc-400 transition hover:bg-white/[0.08] hover:text-white"
            >
              <Settings2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>

        {/* Active View Body */}
        <main className="relative flex-1 overflow-hidden">
          {!state ? (
            bootError ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
                <AlertTriangle className="h-8 w-8 text-rose-400" />
                <div className="text-sm font-semibold text-zinc-200">{t("bootError")}</div>
                <div className="max-w-md font-mono text-xs text-rose-300/90">{bootError}</div>
                <button
                  onClick={() => void boot()}
                  className="rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-4 py-1.5 text-xs font-medium text-indigo-300 hover:bg-indigo-500/25"
                >
                  {t("retryBtn")}
                </button>
              </div>
            ) : (
              <div className="flex h-full items-center justify-center text-xs text-zinc-500">{t("booting")}</div>
            )
          ) : (
            <ViewErrorBoundary
              key={`${vaultId}:${activeTab}:${memoryViewMode}`}
              fallbackTitle={t("bootError")}
              retryLabel={t("retryBtn")}
            >
              {activeTab === "chat" ? (
                <ChatHomeView
                  key={vaultId}
                  vaultId={vaultId}
                  vaultLabel={activeVaultLabel}
                  pages={state.pages}
                  pendingConflicts={pendingCount}
                  runtime={runtime}
                  onOpenPage={(slug) => void openPage(slug)}
                  onOpenConflicts={() => setActiveTab("inbox")}
                  onOpenConnectAi={() => setActiveTab("connect")}
                  onRefreshState={async () => {
                    await refreshState(vaultId, { refreshActivePage: true });
                  }}
                  onNotify={notify}
                />
              ) : activeTab === "memory" ? (
                memoryViewMode === "graph" ? (
                  <GraphView
                    key={vaultId}
                    graph={state.graph}
                    onSelectPage={(slug) => void openPage(slug)}
                    onOpenInbox={() => setActiveTab("inbox")}
                  />
                ) : (
                  <WikiView
                    page={activePage}
                    onNavigate={(slug) => void openPage(slug)}
                    onSave={handleSavePage}
                  />
                )
              ) : activeTab === "connect" ? (
                <ConnectAiView
                  key={vaultId}
                  vaultId={vaultId}
                  proposals={state.proposals}
                  runtime={runtime}
                  onOpenPage={(slug) => void openPage(slug)}
                  onOpenConflicts={() => setActiveTab("inbox")}
                  onAcceptProposal={(id) => handleAcceptProposal(id)}
                  onRejectProposal={(id) => handleRejectProposal(id)}
                  onRefreshState={async () => {
                    await refreshState(vaultId, { refreshActivePage: true });
                  }}
                  onNotify={notify}
                />
              ) : (
                <ReviewInboxView
                  key={vaultId}
                  proposals={state.proposals}
                  onAccept={handleAcceptProposal}
                  onReject={handleRejectProposal}
                  onAcceptAll={handleAcceptAllProposals}
                  onOpenPage={(slug) => void openPage(slug)}
                />
              )}
            </ViewErrorBoundary>
          )}

          {toast && (
            <div
              className={`pointer-events-none absolute right-5 bottom-5 rounded-xl border bg-zinc-950/95 px-4 py-2.5 text-xs font-medium shadow-2xl backdrop-blur-md ${
                toast.tone === "error"
                  ? "border-rose-500/40 text-rose-300"
                  : toast.tone === "info"
                    ? "border-indigo-500/35 text-indigo-300"
                    : "border-emerald-500/35 text-emerald-300"
              }`}
            >
              {toast.tone === "error" ? "✕ " : toast.tone === "info" ? "ℹ " : "✓ "}
              {toast.text}
            </div>
          )}
        </main>
      </div>

      {showCmdK && (
        <CommandPalette
          pages={state?.pages ?? []}
          onOpenPage={(slug) => void openPage(slug)}
          onNavigateTab={(tab) => {
            if (tab === "graph") {
              setActiveTab("memory");
              setMemoryViewMode("graph");
            } else if (tab === "wiki") {
              setActiveTab("memory");
              setMemoryViewMode("docs");
            } else if (tab === "inbox") {
              setActiveTab("inbox");
            } else {
              setActiveTab("chat");
            }
          }}
          onCompileUrl={(url) => void handleQuickCompileUrl(url)}
          onOpenMcp={() => {
            if (vaultId) setShowMcp(true);
          }}
          onOpenSettings={() => setShowSettings(true)}
          onToggleLocale={toggleLocale}
          onClose={() => setShowCmdK(false)}
        />
      )}

      {globalDragging && (
        <div
          onDragLeave={(e) => {
            if (e.currentTarget === e.target) setGlobalDragging(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-indigo-950/75 p-6 backdrop-blur-md"
        >
          <div className="pointer-events-none flex flex-col items-center rounded-3xl border-2 border-dashed border-indigo-400 bg-zinc-950/90 px-12 py-10 text-center shadow-2xl">
            <FileUp className="mb-3 h-12 w-12 text-indigo-400" />
            <div className="text-lg font-bold text-white">{t("dropOverlayTitle")}</div>
            <p className="mt-2 max-w-md text-xs text-zinc-300">{t("dropOverlaySub")}</p>
          </div>
        </div>
      )}

      {showMcp && vaultId && <McpModal vaultId={vaultId} onClose={() => setShowMcp(false)} />}
      {showOnboarding && vaultId && (
        <OnboardingModal
          activeVaultId={vaultId}
          runtime={runtime}
          onFinished={async ({ targetVaultId, count }) => {
            dismissOnboarding();
            await switchVault(targetVaultId);
            setActiveTab("chat");
            notify(t("onboardingToastDone", { n: count }), "success");
          }}
          onClose={dismissOnboarding}
        />
      )}
      {showSettings && (
        <SettingsModal
          vaultId={vaultId}
          runtime={runtime}
          onChange={setRuntime}
          onOpenLocalVault={handleOpenLocalVault}
          onSaved={() => notify(t("toastSettingsSaved"), "success")}
          onClose={() => setShowSettings(false)}
        />
      )}
    </div>
  );
}
