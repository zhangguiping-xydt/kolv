import { useEffect, useRef, useState } from "react";
import { Check, Copy, FolderOpen, Loader2, Plug, Settings2, Sparkles, Terminal, Wifi, X } from "lucide-react";
import {
  api,
  toRuntimePayload,
  type ContextPackResult,
  type EnvironmentProviderStatus,
  type PublicSavedCredentials,
  type RuntimeConfig,
} from "../api";
import { useI18n } from "../i18n";
import { ImpactPanel } from "./ImpactPanel";
import { EvidencePanel } from "./EvidencePanel";

const DEFAULT_LLM_MODEL_BY_PROVIDER: Record<string, string> = {
  "local-heuristic": "",
  openai: "gpt-4o-mini",
  anthropic: "claude-3-5-sonnet-latest",
  gemini: "gemini-2.5-flash",
  ollama: "qwen2.5:7b",
};

function useEscapeClose(onClose: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
}

export function McpModal({ vaultId, onClose }: { vaultId: string; onClose: () => void }) {
  const { t, locale } = useI18n();
  const isZh = locale === "zh";
  const [tab, setTab] = useState<"pack" | "mcp">("pack");

  // Tab 1: Context Pack for ANY AI (ChatGPT, Claude, Gemini, Doubao, docs, writing)
  const [packTask, setPackTask] = useState("");
  const [packWhen, setPackWhen] = useState<Record<string, string>>();
  const [packBudget, setPackBudget] = useState<400 | 1500 | 3000 | 6000>(3000);
  const [excerpt, setExcerpt] = useState<string | null>(null);
  const requestId = useRef(0);
  const [packData, setPackData] = useState<ContextPackResult | null>(null);
  const [packing, setPacking] = useState(false);
  const [packError, setPackError] = useState<string | null>(null);

  // Tab 2: One-Click Auto-Attach + Manual MCP snippets for Coding Agents
  const [data, setData] = useState<{
    vaultDir: string;
    claudeCodeCmd: string;
    codexCliCmd?: string;
    jsonConfig: string;
  } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attachDir, setAttachDir] = useState("");
  const [pickingAttachDir, setPickingAttachDir] = useState(false);
  const [attachTargets, setAttachTargets] = useState<Record<"claude" | "cursor" | "agents", boolean>>({
    claude: true,
    cursor: true,
    agents: true,
  });
  const [attaching, setAttaching] = useState(false);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [attachResult, setAttachResult] = useState<{ writtenFiles: string[]; includedPages: number } | null>(null);

  const [copied, setCopied] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEscapeClose(onClose);

  const generatePack = async (taskText: string, budget: number, when?: Record<string, string>) => {
    const id = ++requestId.current;
    setExcerpt(null);
    setPackData(null);
    setPacking(true);
    setPackError(null);
    try {
      const res = await api.buildContextPack(vaultId, {
        task:
          taskText.trim() ||
          (isZh ? "项目核心架构、重要结论与历史避坑规范" : "core architecture, key findings, and gotchas"),
        maxTokens: budget,
        when,
        language: locale,
        format: "markdown",
      });
      if (id === requestId.current) setPackData(res);
    } catch (err) {
      if (id === requestId.current) setPackError(err instanceof Error ? err.message : String(err));
    } finally {
      if (id === requestId.current) setPacking(false);
    }
  };

  const preview = async (location: string) => {
    const id = ++requestId.current;
    setExcerpt("…");
    try {
      const result = await api.previewCitation(vaultId, { source: "", location, indexed: true });
      if (id === requestId.current) setExcerpt(result.lines?.map(l => `${l.line}  ${l.text}`).join("\n")
        || (isZh ? "无法核对这个位置，请重新编译项目。" : "Cannot verify this location. Recompile the project."));
    } catch (err) {
      if (id === requestId.current) setExcerpt(String(err));
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    setLoadError(null);
    setData(null);
    api
      .getMcpConfig(vaultId, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setData(res);
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setLoadError(err instanceof Error ? err.message : t("mcpLoadError"));
        }
      });
    setPackBudget(3000);
    setPackWhen(undefined);
    setPackData(null);
    void generatePack("", 3000);
    return () => {
      requestId.current++;
      controller.abort();
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vaultId, locale]);

  const copy = async (label: string, text: string) => {
    setCopyError(null);
    try {
      if (!navigator.clipboard?.writeText) throw new Error("unavailable");
      await navigator.clipboard.writeText(text);
      setCopied(label);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(null), 1800);
    } catch {
      setCopyError(t("clipboardFailed"));
    }
  };

  const handlePickAttachDir = async () => {
    setPickingAttachDir(true);
    setAttachError(null);
    try {
      const res = await api.pickFolder();
      if (res.path && !res.cancelled) {
        setAttachDir(res.path);
        setAttachResult(null);
      }
    } catch (err) {
      setAttachError(err instanceof Error ? err.message : String(err));
    } finally {
      setPickingAttachDir(false);
    }
  };

  const handleAttachProject = async () => {
    const selected = (["claude", "cursor", "agents"] as const).filter((k) => attachTargets[k]);
    if (!attachDir.trim() || selected.length === 0) return;
    setAttaching(true);
    setAttachError(null);
    setAttachResult(null);
    try {
      const res = await api.attachProject(vaultId, {
        targetDir: attachDir.trim(),
        targets: selected,
        language: locale,
      });
      setAttachResult({ writtenFiles: res.writtenFiles, includedPages: res.includedPages });
    } catch (err) {
      setAttachError(err instanceof Error ? err.message : String(err));
    } finally {
      setAttaching(false);
    }
  };

  const starterTasks = isZh
    ? ["梳理核心架构与模块职责", "总结历史踩坑与排查解法", "整理写作/汇报用的核心论据"]
    : ["Architecture & core modules", "Recurring bugs & gotchas", "Key evidence for writing / review"];

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-white/12 bg-zinc-950 p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Plug className="h-4 w-4 text-indigo-400" />
            {t("mcpModalTitle")}
          </div>
          <button onClick={onClose} className="rounded-lg p-1 text-zinc-400 hover:bg-white/5 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-1.5 text-xs text-zinc-400">{t("mcpModalDesc")}</p>

        {/* Clean 2-Mode Switcher: Any AI (Context Pack) vs Coding AI (Auto-Attach MCP) */}
        <div className="mt-4 grid grid-cols-2 gap-1 rounded-xl border border-white/8 bg-zinc-900/70 p-1 text-xs">
          <button
            type="button"
            onClick={() => setTab("pack")}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 font-medium transition ${
              tab === "pack" ? "bg-indigo-500/20 text-indigo-200" : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            {isZh ? "打包给任意 AI 用（写作 / 研究 / 网页 AI）" : "Context Pack (Any Chat AI)"}
          </button>
          <button
            type="button"
            onClick={() => setTab("mcp")}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 font-medium transition ${
              tab === "mcp" ? "bg-indigo-500/20 text-indigo-200" : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Terminal className="h-3.5 w-3.5" />
            {isZh ? "自动接入编程 AI（Claude Code / Cursor / Codex）" : "Auto-Connect Coding AI (MCP)"}
          </button>
        </div>

        {copyError && (
          <div className="mt-3 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            {copyError}
          </div>
        )}

        {tab === "pack" ? (
          <div className="mt-4 space-y-3.5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void generatePack(packTask, packBudget, packWhen);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={packTask}
                onChange={(e) => {
                  requestId.current++;
                  setPackWhen(undefined);
                  setPackTask(e.target.value);
                  setPackData(null);
                  setPackError(null);
                  setPacking(false);
                }}
                placeholder={
                  isZh
                    ? "输入你准备做的事（如：写一份架构评审、梳理论文分歧、排查报错...）"
                    : "What are you working on? (e.g. architecture review, paper synthesis, bug fix...)"
                }
                className="flex-1 rounded-xl border border-white/10 bg-zinc-900 px-3.5 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500/60 focus:outline-none"
              />
              <button
                type="submit"
                disabled={packing}
                className="flex shrink-0 items-center gap-1.5 rounded-xl bg-white/10 px-3.5 py-2 text-xs font-medium text-white hover:bg-white/15 disabled:opacity-40"
              >
                {packing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5 text-indigo-400" />}
                {isZh ? "重新打包" : "Pack"}
              </button>
            </form>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {starterTasks.map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => {
                      setPackWhen(undefined);
                      setPackTask(st);
                      void generatePack(st, packBudget);
                    }}
                    className="rounded-lg border border-white/8 bg-white/[0.03] px-2.5 py-1 text-[11px] text-zinc-400 hover:border-white/15 hover:text-zinc-200"
                  >
                    {st}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1 rounded-lg border border-white/8 bg-zinc-900 p-0.5 text-[10px]">
                {([400, 1500, 3000, 6000] as const).map((b) => (
                  <button
                    key={b}
                    type="button"
                    aria-pressed={packBudget === b}
                    disabled={b === 400 && !packTask.trim()}
                    onClick={() => {
                      setPackBudget(b);
                      void generatePack(packTask, b, packWhen);
                    }}
                    className={`rounded-md px-2 py-0.5 font-medium transition ${
                      packBudget === b ? "bg-indigo-500/25 text-indigo-200" : "text-zinc-500 hover:text-zinc-300"
                    }`}
                  >
                    {b === 400 ? (isZh ? "源码定位" : "Locate") : b === 1500 ? (isZh ? "精炼" : "Compact") : b === 3000 ? (isZh ? "标准" : "Balanced") : isZh ? "完整" : "Full"}
                  </button>
                ))}
              </div>
            </div>

            {packTask.trim() && (
              <EvidencePanel key={JSON.stringify([vaultId, packTask, locale])} vaultId={vaultId} task={packTask.trim()}
                when={packWhen} setWhen={(when) => {
                  setPackWhen(when);
                  void generatePack(packTask, packBudget, when);
                }} />
            )}
            {packTask.trim() && (
              <ImpactPanel key={JSON.stringify([vaultId, packTask, packWhen, locale])} vaultId={vaultId}
                task={packTask.trim()} when={packWhen} />
            )}
            {packError && (
              <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                {packError}
              </div>
            )}

            {packData && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/8 bg-white/[0.025] px-3.5 py-2 text-[11px] text-zinc-300">
                  <span>
                    {isZh
                      ? `已精选 ${packData.includedPages.length} 篇最相关词条 · 约 ${packData.packTokens.toLocaleString()} tokens`
                      : `Packed ${packData.includedPages.length} relevant pages · ~${packData.packTokens.toLocaleString()} tokens`}
                  </span>
                  {packData.mode !== "brief" && packData.tokensSaved > 0 && (
                    <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
                      {isZh
                        ? `比全库直塞节省 ${packData.compressionPercent}% 上下文`
                        : `${packData.compressionPercent}% smaller than full vault`}
                    </span>
                  )}
                </div>

                <pre className="max-h-56 overflow-auto whitespace-pre-wrap rounded-xl border border-white/8 bg-black/60 p-3.5 font-mono text-[11px] leading-relaxed text-zinc-300">
                  {packData.content}
                </pre>

                {packData.mode === "brief" && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap gap-2">
                      {Array.from(packData.content.matchAll(/^- `([^`\n]+:\d+)` · /gm), ([, location]) => (
                        <button key={location} type="button" disabled={packing} onClick={() => void preview(location)}
                          className="max-w-full truncate rounded-md bg-indigo-500/15 px-2 py-1 text-xs text-indigo-200 hover:bg-indigo-500/25">
                          {isZh ? "查看源码" : "Preview"} · {location}
                        </button>
                      ))}
                    </div>
                    {excerpt && <pre className="max-h-48 overflow-auto rounded-lg bg-black/60 p-3 text-xs text-zinc-200">{excerpt}</pre>}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => void copy("pack", packData.content)}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 py-2.5 text-xs font-semibold text-white shadow-lg shadow-indigo-500/20 transition hover:bg-indigo-500"
                >
                  {copied === "pack" ? <Check className="h-4 w-4 text-emerald-300" /> : <Copy className="h-4 w-4" />}
                  {copied === "pack"
                    ? isZh
                      ? "已复制！直接去 ChatGPT / Claude / 豆包 / Gemini 粘贴即可"
                      : "Copied! Paste directly into ChatGPT, Claude, or Gemini"
                    : isZh
                      ? "一键复制知识包（粘贴给任意 AI 直接用）"
                      : "Copy Context Pack for Any AI"}
                </button>
              </>
            )}
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {/* One-Click Auto-Attach to Project Folder */}
            <div className="rounded-2xl border border-indigo-500/25 bg-indigo-500/[0.05] p-4 space-y-3">
              <div>
                <div className="text-xs font-semibold text-white">
                  {isZh ? "一键自动写入项目配置（免手改 JSON）" : "1-Click Project Auto-Attach"}
                </div>
                <p className="mt-0.5 text-[11px] text-zinc-400">
                  {isZh
                    ? "选一个本地项目目录，自动写入 MCP 配置与精炼记忆规则；已有配置与手写规则绝不被覆盖。"
                    : "Pick a local project folder to safely upsert MCP config & managed rule blocks without overwriting your own notes."}
                </p>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={pickingAttachDir || attaching}
                  onClick={() => void handlePickAttachDir()}
                  className="flex shrink-0 items-center gap-1.5 rounded-xl border border-white/12 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 hover:border-indigo-500/50 hover:text-white disabled:opacity-40"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-indigo-400" />
                  {pickingAttachDir ? (isZh ? "选择中..." : "Picking...") : isZh ? "选择项目文件夹" : "Pick Project"}
                </button>
                <input
                  type="text"
                  value={attachDir}
                  onChange={(e) => {
                    setAttachDir(e.target.value);
                    setAttachResult(null);
                  }}
                  placeholder={isZh ? "/Users/you/my-project" : "/path/to/your-project"}
                  className="min-w-0 flex-1 rounded-xl border border-white/10 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-indigo-500/60 focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap gap-3 text-[11px] text-zinc-300">
                {(
                  [
                    { id: "claude", label: "Claude Code (.mcp.json + CLAUDE.md)" },
                    { id: "cursor", label: "Cursor (.cursor/mcp.json + rules)" },
                    { id: "agents", label: "Codex (AGENTS.md)" },
                  ] as const
                ).map((item) => (
                  <label key={item.id} className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={attachTargets[item.id]}
                      onChange={(e) =>
                        setAttachTargets((prev) => ({ ...prev, [item.id]: e.target.checked }))
                      }
                      className="accent-indigo-500"
                    />
                    <span>{item.label}</span>
                  </label>
                ))}
              </div>

              <button
                type="button"
                disabled={
                  attaching ||
                  !attachDir.trim() ||
                  (!attachTargets.claude && !attachTargets.cursor && !attachTargets.agents)
                }
                onClick={() => void handleAttachProject()}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-40"
              >
                {attaching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plug className="h-3.5 w-3.5" />}
                {attaching ? (isZh ? "正在写入配置..." : "Attaching...") : isZh ? "一键自动接入该项目" : "Auto-Attach Project"}
              </button>

              {attachError && (
                <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300">
                  ✕ {attachError}
                </div>
              )}

              {attachResult && (
                <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2.5 text-[11px] text-emerald-200">
                  <div className="font-medium">
                    ✓ {isZh ? "接入成功！下次在该目录启动 AI 编程助手即自动生效：" : "Attached! Active on your next agent session:"}
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {attachResult.writtenFiles.map((f) => (
                      <code key={f} className="rounded bg-black/40 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                        {f}
                      </code>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {loadError && (
              <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                {loadError}
              </div>
            )}

            {data && (
              <details className="rounded-xl border border-white/8 bg-white/[0.02] p-3.5 text-xs">
                <summary className="cursor-pointer font-medium text-zinc-300 hover:text-white">
                  {isZh ? "或手动复制 CLI 命令与 mcp.json 配置" : "Or copy CLI command & mcp.json manually"}
                </summary>
                <div className="mt-3 space-y-3">
                  <div>
                    <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-zinc-300">
                      <span className="flex items-center gap-1.5">
                        <Terminal className="h-3.5 w-3.5 text-emerald-400" />
                        {t("claudeCodeCli")}
                      </span>
                      <button
                        onClick={() => void copy("cli", data.claudeCodeCmd)}
                        className="flex items-center gap-1 rounded-md bg-white/5 px-2 py-0.5 text-[11px] text-zinc-300 hover:bg-white/10"
                      >
                        {copied === "cli" ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                        {copied === "cli" ? t("copied") : t("copy")}
                      </button>
                    </div>
                    <pre className="whitespace-pre-wrap break-all rounded-xl border border-white/8 bg-black/60 p-3 font-mono text-[11px] text-emerald-300">
                      {data.claudeCodeCmd}
                    </pre>
                  </div>

                  {data.codexCliCmd && (
                    <div>
                      <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-zinc-300">
                        <span className="flex items-center gap-1.5">
                          <Terminal className="h-3.5 w-3.5 text-sky-400" />
                          {isZh ? "Codex CLI（一行命令接入）" : "Codex CLI (1-line command)"}
                        </span>
                        <button
                          onClick={() => void copy("codex", data.codexCliCmd!)}
                          className="flex items-center gap-1 rounded-md bg-white/5 px-2 py-0.5 text-[11px] text-zinc-300 hover:bg-white/10"
                        >
                          {copied === "codex" ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                          {copied === "codex" ? t("copied") : t("copy")}
                        </button>
                      </div>
                      <pre className="whitespace-pre-wrap break-all rounded-xl border border-white/8 bg-black/60 p-3 font-mono text-[11px] text-sky-300">
                        {data.codexCliCmd}
                      </pre>
                    </div>
                  )}

                  <div>
                    <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-zinc-300">
                      <span className="flex items-center gap-1.5">
                        {t("genericMcpConfig")}
                        <code className="rounded bg-white/8 px-1.5 py-0.5 text-[10px] text-indigo-300">mcp.json</code>
                      </span>
                      <button
                        onClick={() => void copy("json", data.jsonConfig)}
                        className="flex items-center gap-1 rounded-md bg-white/5 px-2 py-0.5 text-[11px] text-zinc-300 hover:bg-white/10"
                      >
                        {copied === "json" ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                        {copied === "json" ? t("copied") : t("copy")}
                      </button>
                    </div>
                    <pre className="overflow-x-auto rounded-xl border border-white/8 bg-black/60 p-3 font-mono text-[11px] text-indigo-200">
                      {data.jsonConfig}
                    </pre>
                  </div>

                  <div className="rounded-xl border border-white/8 bg-white/[0.02] p-2.5 text-[11px] text-zinc-400">
                    <strong className="text-zinc-200">{t("mcpToolsLabel")}</strong>{" "}
                    <code>kolv_search</code>, <code>kolv_read_page</code>, <code>kolv_graph_neighbors</code>,{" "}
                    <code>kolv_list_contradictions</code>, <code>kolv_propose_knowledge</code>,{" "}
                    <code>kolv_get_context_pack</code>, <code>kolv_mine_hotspots</code>,{" "}
                    <code>kolv_inspect_subsystem</code>.
                  </div>
                </div>
              </details>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function SettingsModal({
  vaultId,
  runtime,
  onChange,
  onOpenLocalVault,
  onSaved,
  onClose,
}: {
  vaultId: string;
  runtime: RuntimeConfig;
  onChange: (next: RuntimeConfig) => void;
  onOpenLocalVault: (dir: string, schema: "personal" | "codebase") => Promise<void>;
  onSaved?: () => void;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const [localDir, setLocalDir] = useState("");
  const [pickingFolder, setPickingFolder] = useState(false);
  const [schema, setSchema] = useState<"personal" | "codebase">("personal");
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [envStatus, setEnvStatus] = useState<EnvironmentProviderStatus | null>(null);
  const [savedCreds, setSavedCreds] = useState<PublicSavedCredentials | null>(null);
  const [savingCreds, setSavingCreds] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const testAbortRef = useRef<AbortController | null>(null);

  useEscapeClose(onClose);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      api.getEnvStatus(controller.signal).catch(() => null),
      api.getSavedCredentials(controller.signal).catch(() => null),
    ]).then(([st, creds]) => {
      if (controller.signal.aborted) return;
      if (st) setEnvStatus(st);
      if (creds) setSavedCreds(creds);
    });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    setTestResult(null);
  }, [runtime.provider, runtime.model, runtime.apiKey, runtime.baseUrl]);

  useEffect(() => {
    return () => {
      testAbortRef.current?.abort();
    };
  }, []);

  const needsApiKey =
    (runtime.provider !== "local-heuristic" && runtime.provider !== "ollama") ||
    runtime.embeddingProvider === "openai" ||
    runtime.embeddingProvider === "gemini";

  const needsBaseUrl =
    runtime.provider === "openai" ||
    runtime.provider === "anthropic" ||
    runtime.provider === "gemini" ||
    runtime.provider === "ollama" ||
    runtime.embeddingProvider === "openai" ||
    runtime.embeddingProvider === "ollama";

  const handleTest = async () => {
    if (!vaultId) return;
    testAbortRef.current?.abort();
    const controller = new AbortController();
    testAbortRef.current = controller;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await api.testConnection(vaultId, toRuntimePayload(runtime), controller.signal);
      if (!controller.signal.aborted) {
        setTestResult({ ok: res.ok, message: res.message });
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setTestResult({ ok: false, message: err instanceof Error ? err.message : String(err) });
      }
    } finally {
      if (!controller.signal.aborted) setTesting(false);
    }
  };

  const handleOpen = async () => {
    if (!localDir.trim()) return;
    setOpening(true);
    setOpenError(null);
    try {
      await onOpenLocalVault(localDir.trim(), schema);
      onClose();
    } catch (err) {
      setOpenError(err instanceof Error ? err.message : String(err));
    } finally {
      setOpening(false);
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-white/12 bg-zinc-950 p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Settings2 className="h-4 w-4 text-indigo-400" />
            {t("settingsModalTitle")}
          </div>
          <button onClick={onClose} className="rounded-lg p-1 text-zinc-400 hover:bg-white/5 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-4 text-xs">
          {envStatus && envStatus.detected.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-500/25 bg-indigo-500/8 px-3 py-2 text-[11px] text-indigo-200">
              <span>
                {locale === "zh" ? "检测到本机环境变量：" : "Detected env: "}
                {envStatus.detected
                  .map((d) => (d.envVar ? `${d.provider} (${d.envVar})` : `${d.provider} (${d.model})`))
                  .join(" · ")}
              </span>
              {runtime.provider === "local-heuristic" && (
                <button
                  type="button"
                  onClick={() =>
                    onChange({
                      ...runtime,
                      provider: envStatus.recommended.provider,
                      model: envStatus.recommended.model,
                      baseUrl: "",
                    })
                  }
                  className="rounded-md border border-emerald-400/40 bg-emerald-500/20 px-2 py-0.5 text-[10px] font-medium text-emerald-100 hover:bg-emerald-500/30"
                >
                  {locale === "zh" ? `启用 ${envStatus.recommended.provider}` : `Use ${envStatus.recommended.provider}`}
                </button>
              )}
            </div>
          )}
          <div>
            <label className="mb-1.5 block font-medium text-zinc-300">{t("llmProviderLabel")}</label>
            <select
              value={runtime.provider}
              onChange={(e) => {
                const nextProvider = e.target.value;
                onChange({
                  ...runtime,
                  provider: nextProvider,
                  model: DEFAULT_LLM_MODEL_BY_PROVIDER[nextProvider] ?? "",
                  baseUrl: "",
                });
              }}
              className="w-full rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 text-zinc-100 focus:border-indigo-500/60 focus:outline-none"
            >
              <option value="local-heuristic">{t("optLocalCompiler")}</option>
              <option value="openai">{t("optOpenai")}</option>
              <option value="anthropic">{t("optAnthropic")}</option>
              <option value="gemini">{t("optGemini")}</option>
              <option value="ollama">{t("optOllama")}</option>
            </select>
          </div>

          {(runtime.provider !== "local-heuristic" || needsApiKey) && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1.5 block font-medium text-zinc-300">{t("modelLabel")}</label>
                <input
                  type="text"
                  value={runtime.model}
                  onChange={(e) => onChange({ ...runtime, model: e.target.value })}
                  disabled={runtime.provider === "local-heuristic"}
                  placeholder={DEFAULT_LLM_MODEL_BY_PROVIDER[runtime.provider] || "gpt-4o-mini"}
                  className="w-full rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 font-mono text-zinc-100 disabled:opacity-45 focus:outline-none"
                />
              </div>
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="font-medium text-zinc-300">{t("apiKeyLabel")}</label>
                  {runtime.apiKey ? (
                    <button
                      type="button"
                      onClick={() => onChange({ ...runtime, apiKey: "" })}
                      className="text-[10px] text-rose-400 hover:text-rose-300"
                    >
                      {t("clearKeyBtn")}
                    </button>
                  ) : savedCreds?.hasApiKey && savedCreds.provider === runtime.provider ? (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const updated = await api.saveCredentials({
                            provider: runtime.provider,
                            model: runtime.model,
                            baseUrl: runtime.baseUrl,
                            clearApiKey: true,
                            embeddingProvider: runtime.embeddingProvider,
                            embeddingModel: runtime.embeddingModel,
                          });
                          setSavedCreds(updated);
                        } catch (err) {
                          setSaveError(err instanceof Error ? err.message : String(err));
                        }
                      }}
                      className="text-[10px] text-rose-400 hover:text-rose-300"
                    >
                      {locale === "zh" ? "清除已存密钥" : "Clear saved key"}
                    </button>
                  ) : null}
                </div>
                <input
                  type="password"
                  value={runtime.apiKey}
                  onChange={(e) => onChange({ ...runtime, apiKey: e.target.value })}
                  placeholder={
                    savedCreds?.hasApiKey && savedCreds.provider === runtime.provider
                      ? `${savedCreds.apiKeyPreview || "••••"} (${locale === "zh" ? "已安全保存在本机" : "saved locally"})`
                      : needsApiKey
                        ? "sk-..."
                        : t("apiKeyNotNeeded")
                  }
                  className="w-full rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 font-mono text-zinc-100 focus:outline-none"
                />
                {savedCreds?.hasApiKey && savedCreds.provider === runtime.provider && !runtime.apiKey && (
                  <p className="mt-1 text-[10px] text-emerald-400/90">
                    ✓{" "}
                    {locale === "zh"
                      ? "已以 0600 权限保存在 ~/.kolv/credentials.json，重启浏览器不丢失"
                      : "Stored securely at ~/.kolv/credentials.json (0600), persists across restarts"}
                  </p>
                )}
              </div>
            </div>
          )}

          {needsBaseUrl && (
            <div>
              <label className="mb-1.5 block font-medium text-zinc-300">{t("baseUrlLabel")}</label>
              <input
                type="text"
                value={runtime.baseUrl}
                onChange={(e) => onChange({ ...runtime, baseUrl: e.target.value })}
                placeholder={
                  runtime.provider === "ollama"
                    ? "http://localhost:11434"
                    : runtime.provider === "anthropic"
                      ? "https://api.anthropic.com"
                      : runtime.provider === "gemini"
                        ? "https://generativelanguage.googleapis.com"
                        : "https://api.openai.com/v1"
                }
                className="w-full rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 font-mono text-zinc-100 focus:outline-none"
              />
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-zinc-500">{t("settingsSavedHint")}</span>
            <button
              type="button"
              onClick={() => void handleTest()}
              disabled={testing || !vaultId}
              className="flex shrink-0 items-center gap-1.5 rounded-lg border border-indigo-500/35 bg-indigo-500/12 px-3 py-1.5 text-[11px] font-medium text-indigo-300 hover:bg-indigo-500/20 disabled:opacity-50"
            >
              <Wifi className="h-3.5 w-3.5" />
              {testing ? t("testingConnectionBtn") : t("testConnectionBtn")}
            </button>
          </div>

          {testResult && (
            <div
              className={`rounded-xl border px-3 py-2 font-mono text-[11px] ${
                testResult.ok
                  ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                  : "border-rose-500/35 bg-rose-500/10 text-rose-300"
              }`}
            >
              {testResult.ok ? "✓ " : "✕ "}
              {testResult.message}
            </div>
          )}

          <div className="border-t border-white/8 pt-4">
            <label className="mb-1.5 block font-medium text-zinc-300">{t("embeddingSectionLabel")}</label>
            <div className={runtime.embeddingProvider === "local-hybrid" ? "grid grid-cols-1" : "grid grid-cols-2 gap-3"}>
              <select
                value={runtime.embeddingProvider}
                onChange={(e) => {
                  const ep = e.target.value as RuntimeConfig["embeddingProvider"];
                  const defModel =
                    ep === "openai"
                      ? "text-embedding-3-small"
                      : ep === "gemini"
                        ? "text-embedding-004"
                        : ep === "ollama"
                          ? "nomic-embed-text"
                          : "local-hybrid-384d";
                  onChange({ ...runtime, embeddingProvider: ep, embeddingModel: defModel });
                }}
                className="rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 text-zinc-100 focus:border-indigo-500/60 focus:outline-none"
              >
                <option value="local-hybrid">{t("optEmbedLocal")}</option>
                <option value="ollama">{t("optEmbedOllama")}</option>
                <option value="openai">{t("optEmbedOpenai")}</option>
                <option value="gemini">{t("optEmbedGemini")}</option>
              </select>
              {runtime.embeddingProvider !== "local-hybrid" && (
                <input
                  type="text"
                  value={runtime.embeddingModel}
                  onChange={(e) => onChange({ ...runtime, embeddingModel: e.target.value })}
                  placeholder="nomic-embed-text / bge-m3"
                  className="rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 font-mono text-zinc-100 focus:outline-none"
                />
              )}
            </div>
          </div>

          <div className="border-t border-white/8 pt-4">
            <label className="mb-1.5 block font-medium text-zinc-300">{t("openLocalVaultLabel")}</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={localDir}
                onChange={(e) => {
                  setLocalDir(e.target.value);
                  setOpenError(null);
                }}
                placeholder="/Users/you/my-obsidian-vault"
                className="min-w-0 flex-1 rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 font-mono text-zinc-100 focus:outline-none"
              />
              <button
                type="button"
                disabled={pickingFolder || opening}
                onClick={async () => {
                  setPickingFolder(true);
                  setOpenError(null);
                  try {
                    const res = await api.pickFolder();
                    if (res.path && !res.cancelled) {
                      setLocalDir(res.path);
                      if (res.suggestedSchema) setSchema(res.suggestedSchema);
                    }
                  } catch (err) {
                    setOpenError(err instanceof Error ? err.message : String(err));
                  } finally {
                    setPickingFolder(false);
                  }
                }}
                className="flex shrink-0 items-center gap-1 rounded-xl border border-white/12 bg-white/[0.04] px-2.5 py-2 text-zinc-200 transition hover:border-indigo-500/45 hover:bg-indigo-500/15 hover:text-white disabled:opacity-40"
              >
                <FolderOpen className="h-3.5 w-3.5 text-indigo-400" />
                {pickingFolder ? t("browsingFolderBtn") : t("browseFolderBtn")}
              </button>
              <select
                value={schema}
                onChange={(e) => setSchema(e.target.value as "personal" | "codebase")}
                className="rounded-xl border border-white/10 bg-zinc-900 px-2.5 py-2 text-zinc-200"
              >
                <option value="personal">{t("schemaPersonal")}</option>
                <option value="codebase">{t("schemaCodebase")}</option>
              </select>
            </div>
            {openError && (
              <div className="mt-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300">
                {openError}
              </div>
            )}
            <button
              onClick={() => void handleOpen()}
              disabled={opening || !localDir.trim()}
              className="mt-2.5 w-full rounded-xl border border-indigo-500/40 bg-indigo-500/15 py-2 font-medium text-indigo-300 hover:bg-indigo-500/25 disabled:opacity-40"
            >
              {opening ? t("openingVaultBtn") : t("openLocalVaultBtn")}
            </button>
          </div>

          {saveError && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300">
              {saveError}
            </div>
          )}

          <div className="flex items-center justify-between gap-2 border-t border-white/8 pt-4">
            <span className="text-[10px] text-zinc-500">
              {locale === "zh"
                ? "保存至本机 ~/.kolv/credentials.json (0600)，绝不进 Git"
                : "Saves locally to ~/.kolv/credentials.json (0600), never in Git"}
            </span>
            <button
              type="button"
              disabled={savingCreds}
              onClick={async () => {
                setSavingCreds(true);
                setSaveError(null);
                try {
                  const updated = await api.saveCredentials({
                    provider: runtime.provider,
                    model: runtime.model.trim() || undefined,
                    baseUrl: runtime.baseUrl.trim() || undefined,
                    apiKey: runtime.apiKey.trim() || undefined,
                    embeddingProvider: runtime.embeddingProvider,
                    embeddingModel: runtime.embeddingModel.trim() || undefined,
                  });
                  setSavedCreds(updated);
                  // Once securely persisted on disk (0600), clear plaintext apiKey from browser memory/sessionStorage
                  onChange({ ...runtime, apiKey: "" });
                  onSaved?.();
                  onClose();
                } catch (err) {
                  setSaveError(err instanceof Error ? err.message : String(err));
                } finally {
                  setSavingCreds(false);
                }
              }}
              className="flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" />
              {savingCreds ? (locale === "zh" ? "保存中..." : "Saving...") : t("saveSettingsBtn")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
