import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  Command,
  Cpu,
  FileUp,
  GitBranch,
  GitPullRequest,
  Languages,
  Network,
  Plug,
  Search,
  Settings2,
} from "lucide-react";
import { api, toRuntimePayload, type RuntimeConfig, type VaultListItem, type VaultState, type WikiPage } from "./api";
import { useI18n } from "./i18n";
import { GraphView } from "./components/GraphView";
import { WikiView } from "./components/WikiView";
import { ReviewInboxView } from "./components/ReviewInboxView";
import { CompileAskView } from "./components/CompileAskView";
import { McpModal, SettingsModal } from "./components/Modals";
import { CommandPalette } from "./components/CommandPalette";

type TabId = "graph" | "wiki" | "inbox" | "compile";

const DEFAULT_RUNTIME: RuntimeConfig = {
  provider: "local-heuristic",
  model: "gpt-4o-mini",
  apiKey: "",
  baseUrl: "",
  embeddingProvider: "local-hybrid",
  embeddingModel: "nomic-embed-text",
};

function loadSavedRuntime(): RuntimeConfig {
  try {
    const raw = window.localStorage.getItem("kolv_runtime_v1");
    if (raw) {
      return { ...DEFAULT_RUNTIME, ...(JSON.parse(raw) as Partial<RuntimeConfig>) };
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
  const [activeTab, setActiveTab] = useState<TabId>("graph");
  const [activePage, setActivePage] = useState<WikiPage | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [showMcp, setShowMcp] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showCmdK, setShowCmdK] = useState(false);
  const [globalDragging, setGlobalDragging] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [runtime, setRuntimeState] = useState<RuntimeConfig>(loadSavedRuntime);

  const setRuntime = (next: RuntimeConfig) => {
    setRuntimeState(next);
    try {
      window.localStorage.setItem("kolv_runtime_v1", JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };

  const refreshState = useCallback(async (targetVaultId: string) => {
    const [vList, st] = await Promise.all([api.listVaults(), api.getState(targetVaultId)]);
    setVaults(vList.vaults);
    setState(st);
    return st;
  }, []);

  useEffect(() => {
    void api.listVaults().then(async (res) => {
      setVaults(res.vaults);
      setVaultId(res.defaultVaultId);
      const st = await api.getState(res.defaultVaultId);
      setState(st);
      if (st.pages[0]) {
        const { page } = await api.getPage(res.defaultVaultId, st.pages[0].slug);
        setActivePage(page);
      }
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShowCmdK((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleGlobalFileDrop = async (file: File) => {
    if (!vaultId) return;
    notify(t("toastCompiling"));
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result || "");
      const base64 = dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl;
      try {
        const res = await api.compileStream(
          vaultId,
          [{ kind: "file-base64", value: base64, filename: file.name, title: file.name.replace(/\.[^.]+$/, "") }],
          runtime.provider !== "local-heuristic" ? toRuntimePayload(runtime) : undefined,
          () => {},
          true
        );
        await refreshState(vaultId);
        const merged = res.result.autoMerged ?? [];
        const held = res.result.heldForReview?.length ?? 0;
        notify(t("toastAutoMerged", { merged: merged.length, held }));
        if (held > 0) setActiveTab("inbox");
        else if (merged[0]) void openPage(merged[0].slug);
      } catch (err) {
        notify(err instanceof Error ? err.message : String(err));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleQuickCompileUrl = async (url: string) => {
    if (!vaultId) return;
    notify(t("toastCompiling"));
    try {
      const res = await api.compileStream(
        vaultId,
        [{ kind: "url", value: url }],
        runtime.provider !== "local-heuristic" ? toRuntimePayload(runtime) : undefined,
        () => {},
        true
      );
      await refreshState(vaultId);
      const merged = res.result.autoMerged ?? [];
      const held = res.result.heldForReview?.length ?? 0;
      notify(t("toastAutoMerged", { merged: merged.length, held }));
      if (held > 0) setActiveTab("inbox");
      else if (merged[0]) void openPage(merged[0].slug);
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err));
    }
  };

  const switchVault = async (id: string) => {
    setVaultId(id);
    const st = await refreshState(id);
    if (st.pages[0]) {
      const { page } = await api.getPage(id, st.pages[0].slug);
      setActivePage(page);
    } else {
      setActivePage(null);
    }
  };

  const openPage = async (slug: string) => {
    if (!vaultId) return;
    try {
      const { page } = await api.getPage(vaultId, slug);
      setActivePage(page);
      setActiveTab("wiki");
    } catch {
      notify(t("toastNotCompiled", { slug }));
    }
  };

  const handleSavePage = async (slug: string, rawMarkdown: string) => {
    const res = await api.savePage(vaultId, slug, rawMarkdown);
    setActivePage(res.page);
    await refreshState(vaultId);
    notify(t("toastSaved", { slug }));
  };

  const handleAcceptProposal = async (id: string) => {
    const res = await api.acceptProposal(vaultId, id);
    await refreshState(vaultId);
    setActivePage(res.page);
    notify(t("toastAccepted", { slug: res.page.slug }));
  };

  const handleRejectProposal = async (id: string) => {
    await api.rejectProposal(vaultId, id);
    await refreshState(vaultId);
    notify(t("toastRejected"));
  };

  const handleAcceptAllProposals = async (onlySafe: boolean) => {
    const res = await api.acceptAllProposals(vaultId, onlySafe);
    await refreshState(vaultId);
    notify(t("toastAcceptedBatch", { n: res.acceptedCount }));
  };

  const handleOpenLocalVault = async (dir: string, schema: "personal" | "codebase") => {
    const res = await api.openVault(dir, schema);
    await switchVault(res.id);
    notify(t("toastOpened", { label: res.label }));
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
      className="relative flex h-screen w-screen overflow-hidden bg-[#09090b] text-zinc-100"
    >
      {/* Left Navigation Sidebar */}
      <aside className="flex w-64 shrink-0 flex-col border-r border-white/8 bg-[#0c0c0f]">
        {/* Brand Header */}
        <div className="flex items-center justify-between border-b border-white/8 px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <img
              src="/favicon.svg"
              alt="Kolv"
              className="h-7 w-7 rounded-lg shadow-lg shadow-indigo-500/20"
            />
            <div>
              <div className="text-sm font-bold tracking-tight text-white">Kolv</div>
              <div className="text-[10px] font-medium text-zinc-500">{t("brandSubtitle")}</div>
            </div>
          </div>
          <span className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">v0.1</span>
        </div>

        {/* Vault Switcher */}
        <div className="border-b border-white/8 p-3">
          <label className="mb-1 block text-[10px] font-semibold tracking-wider text-zinc-500 uppercase">
            {t("activeVault")}
          </label>
          <select
            value={vaultId}
            onChange={(e) => void switchVault(e.target.value)}
            className="w-full rounded-lg border border-white/10 bg-zinc-900/90 px-2.5 py-1.5 text-xs font-medium text-zinc-200 focus:border-indigo-500/60 focus:outline-none"
          >
            {vaults.map((v) => (
              <option key={v.id} value={v.id}>
                {formatVaultLabel(v)}
              </option>
            ))}
          </select>
        </div>

        {/* Primary View Navigation */}
        <nav className="space-y-1 border-b border-white/8 p-2.5">
          {[
            { id: "graph" as const, label: t("navGraph"), icon: Network },
            { id: "wiki" as const, label: t("navWiki"), icon: BookOpen },
            {
              id: "inbox" as const,
              label: t("navInbox"),
              icon: GitPullRequest,
              badge: pendingCount,
              alert: contradictionCount > 0,
            },
            { id: "compile" as const, label: t("navCompile"), icon: Cpu },
          ].map(({ id, label, icon: Icon, badge, alert }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                onClick={() => setActiveTab(id)}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium transition ${
                  active
                    ? "bg-white/10 text-white shadow-inner"
                    : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200"
                }`}
              >
                <span className="flex items-center gap-2">
                  <Icon className={`h-3.5 w-3.5 ${active ? "text-indigo-400" : "text-zinc-500"}`} />
                  {label}
                </span>
                {typeof badge === "number" && badge > 0 && (
                  <span
                    className={`flex items-center gap-1 rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                      alert ? "bg-rose-500/20 text-rose-300" : "bg-indigo-500/20 text-indigo-300"
                    }`}
                  >
                    {alert && <AlertTriangle className="h-2.5 w-2.5" />}
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Compiled Wiki Pages List */}
        <div className="flex flex-1 flex-col overflow-hidden p-2.5">
          <div className="relative mb-2">
            <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-zinc-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t("filterPlaceholder")}
              className="w-full rounded-lg border border-white/8 bg-zinc-950 py-1.5 pr-2.5 pl-8 text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-indigo-500/50 focus:outline-none"
            />
          </div>

          <div className="flex-1 overflow-y-auto space-y-0.5">
            {filteredPages.map((p) => {
              const isSelected = activeTab === "wiki" && activePage?.slug === p.slug;
              return (
                <button
                  key={p.slug}
                  onClick={() => void openPage(p.slug)}
                  className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                    isSelected
                      ? "bg-indigo-500/15 text-indigo-200"
                      : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200"
                  }`}
                >
                  <span className="truncate">{p.title}</span>
                  <span className="ml-2 shrink-0 font-mono text-[10px] text-zinc-600">{p.linkCount}↗</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Footer Controls: MCP + System Settings */}
        <div className="border-t border-white/8 p-2.5 space-y-1.5">
          <button
            onClick={() => setShowMcp(true)}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-indigo-500/35 bg-indigo-500/12 py-1.5 text-xs font-medium text-indigo-300 transition hover:bg-indigo-500/20"
          >
            <Plug className="h-3.5 w-3.5" />
            {t("mcpConnect")}
          </button>
          <button
            onClick={() => setShowSettings(true)}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/8 bg-white/[0.02] py-1.5 text-xs text-zinc-300 hover:bg-white/[0.06] hover:text-white"
          >
            <Settings2 className="h-3.5 w-3.5 text-zinc-400" />
            {t("systemSettings")}
          </button>
        </div>
      </aside>

      {/* Main Content Workspace */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Sleek Top Status Bar */}
        <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-white/8 bg-[#0c0c0f]/80 px-5 backdrop-blur-md">
          <div className="flex min-w-0 items-center gap-2.5 text-xs">
            <span className="truncate font-semibold text-zinc-100">{state?.config.vaultName ?? t("loading")}</span>
            {state && (
              <span className="shrink-0 whitespace-nowrap rounded-md border border-white/8 bg-white/[0.03] px-2 py-0.5 font-mono text-[10px] text-zinc-400">
                {t("schemaPrefix")}: {state.config.schema}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2 text-[11px] text-zinc-400">
            {state?.gitHistory[0] && (
              <span className="hidden max-w-[210px] items-center gap-1.5 truncate font-mono text-zinc-500 2xl:flex">
                <GitBranch className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <span className="truncate">
                  {state.gitHistory[0].hash} · {state.gitHistory[0].message}
                </span>
              </span>
            )}
            <span className="hidden shrink-0 whitespace-nowrap rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-medium text-emerald-300 lg:inline-flex">
              {t("localFirstBadge")}
            </span>

            {/* Cmd+K Global Command Palette Trigger */}
            <button
              onClick={() => setShowCmdK(true)}
              className="flex shrink-0 whitespace-nowrap items-center gap-2 rounded-lg border border-white/10 bg-zinc-950/90 px-2.5 py-1 text-[11px] text-zinc-400 transition hover:border-indigo-500/45 hover:text-zinc-200"
            >
              <Search className="h-3 w-3 text-indigo-400" />
              <span className="hidden md:inline">{t("cmdkTrigger")}</span>
              <kbd className="flex items-center gap-0.5 rounded bg-white/8 px-1 py-0.5 font-mono text-[10px] text-zinc-300">
                <Command className="h-2.5 w-2.5" />K
              </kbd>
            </button>

            {/* Prominent Language Switcher (EN / 中文) */}
            <button
              onClick={toggleLocale}
              title="Switch Language / 切换语言"
              className="flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-lg border border-white/12 bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition hover:border-indigo-500/45 hover:bg-indigo-500/15 hover:text-white"
            >
              <Languages className="h-3.5 w-3.5 text-indigo-400" />
              <span>{locale === "zh" ? "中文 / EN" : "EN / 中文"}</span>
            </button>

            {/* Quick System Settings Button in Header */}
            <button
              onClick={() => setShowSettings(true)}
              className="flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition hover:bg-white/[0.08] hover:text-white"
            >
              <Settings2 className="h-3.5 w-3.5 text-zinc-400" />
              <span className="hidden sm:inline">{t("settingsShort")}</span>
            </button>
          </div>
        </header>

        {/* Active View Body */}
        <main className="relative flex-1 overflow-hidden">
          {!state ? (
            <div className="flex h-full items-center justify-center text-xs text-zinc-500">{t("booting")}</div>
          ) : activeTab === "graph" ? (
            <GraphView
              graph={state.graph}
              onSelectPage={(slug) => void openPage(slug)}
              onOpenInbox={() => setActiveTab("inbox")}
            />
          ) : activeTab === "wiki" ? (
            <WikiView
              page={activePage}
              onNavigate={(slug) => void openPage(slug)}
              onSave={handleSavePage}
            />
          ) : activeTab === "inbox" ? (
            <ReviewInboxView
              proposals={state.proposals}
              onAccept={handleAcceptProposal}
              onReject={handleRejectProposal}
              onAcceptAll={handleAcceptAllProposals}
              onOpenPage={(slug) => void openPage(slug)}
            />
          ) : (
            <CompileAskView
              vaultId={vaultId}
              runtime={runtime}
              onCompiled={async ({ mergedCount, heldCount }) => {
                await refreshState(vaultId);
                notify(
                  mergedCount > 0
                    ? t("toastAutoMerged", { merged: mergedCount, held: heldCount })
                    : t("toastCompiled")
                );
              }}
              onOpenPage={(slug) => void openPage(slug)}
              onOpenInbox={() => setActiveTab("inbox")}
            />
          )}

          {toast && (
            <div className="pointer-events-none absolute right-5 bottom-5 rounded-xl border border-emerald-500/35 bg-zinc-950/95 px-4 py-2.5 text-xs font-medium text-emerald-300 shadow-2xl backdrop-blur-md">
              ✓ {toast}
            </div>
          )}
        </main>
      </div>

      {showCmdK && (
        <CommandPalette
          pages={state?.pages ?? []}
          onOpenPage={(slug) => void openPage(slug)}
          onNavigateTab={(tab) => setActiveTab(tab)}
          onCompileUrl={(url) => void handleQuickCompileUrl(url)}
          onOpenMcp={() => setShowMcp(true)}
          onOpenSettings={() => setShowSettings(true)}
          onToggleLocale={toggleLocale}
          onClose={() => setShowCmdK(false)}
        />
      )}

      {globalDragging && (
        <div
          onDragLeave={() => setGlobalDragging(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-indigo-950/75 p-6 backdrop-blur-md"
        >
          <div className="flex flex-col items-center rounded-3xl border-2 border-dashed border-indigo-400 bg-zinc-950/90 px-12 py-10 text-center shadow-2xl">
            <FileUp className="mb-3 h-12 w-12 text-indigo-400" />
            <div className="text-lg font-bold text-white">{t("dropOverlayTitle")}</div>
            <p className="mt-2 max-w-md text-xs text-zinc-300">{t("dropOverlaySub")}</p>
          </div>
        </div>
      )}

      {showMcp && vaultId && <McpModal vaultId={vaultId} onClose={() => setShowMcp(false)} />}
      {showSettings && (
        <SettingsModal
          vaultId={vaultId}
          runtime={runtime}
          onChange={setRuntime}
          onOpenLocalVault={handleOpenLocalVault}
          onClose={() => setShowSettings(false)}
        />
      )}
    </div>
  );
}
