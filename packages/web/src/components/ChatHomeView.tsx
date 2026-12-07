import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  FileUp,
  FolderOpen,
  Globe,
  Loader2,
  Plus,
  Sparkles,
} from "lucide-react";
import {
  api,
  toRuntimePayload,
  type AskResponse,
  type PageListItem,
  type RuntimeConfig,
} from "../api";
import { useI18n } from "../i18n";
import { MarkdownContent } from "./MarkdownContent";

interface ChatTurn {
  id: string;
  role: "user" | "assistant" | "system";
  text: string;
  answer?: AskResponse;
  mergedSlugs?: Array<{ slug: string; title: string }>;
  heldCount?: number;
  isError?: boolean;
}

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const URL_ONLY_RE = /^https?:\/\/\S+$/i;

export function ChatHomeView({
  vaultId,
  vaultLabel,
  pages,
  pendingConflicts,
  runtime,
  onOpenPage,
  onOpenConflicts,
  onOpenConnectAi,
  onRefreshState,
  onNotify,
}: {
  vaultId: string;
  vaultLabel: string;
  pages: PageListItem[];
  pendingConflicts: number;
  runtime: RuntimeConfig;
  onOpenPage: (slug: string) => void;
  onOpenConflicts: () => void;
  onOpenConnectAi: () => void;
  onRefreshState: () => Promise<void>;
  onNotify: (msg: string, tone?: "success" | "error" | "info") => void;
}) {
  const { locale } = useI18n();
  const isZh = locale === "zh";

  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [busyHint, setBusyHint] = useState("");
  const [showAddMenu, setShowAddMenu] = useState(false);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setTurns([]);
    setInput("");
  }, [vaultId]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [turns, busy]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setShowAddMenu(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, []);

  const ingestSourcesInline = async (
    label: string,
    inputs: Array<{ kind: "path" | "url" | "text" | "codebase" | "file-base64"; value: string; title?: string; filename?: string }>
  ) => {
    setBusy(true);
    setBusyHint(isZh ? `正在消化「${label}」并整理进记忆库...` : `Learning "${label}" into your memory...`);
    setTurns((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: "user", text: isZh ? `添加资料：${label}` : `Add source: ${label}` },
    ]);

    try {
      const res = await api.compileStream(
        vaultId,
        inputs,
        toRuntimePayload(runtime, locale),
        (ev) => {
          if (ev.message) setBusyHint(ev.message);
        },
        true
      );
      await onRefreshState();
      const merged = res.result.autoMerged ?? [];
      const held = res.result.heldForReview?.length ?? 0;

      const summaryText =
        merged.length > 0 && held === 0
          ? isZh
            ? `已自动整理完成，新增/更新了 **${merged.length} 篇**记忆，现在可以直接向我提问，或同步给 Claude / Cursor 使用。`
            : `Done! Saved **${merged.length}** memory page(s). You can ask about it right away or sync it to your AI tools.`
          : held > 0
            ? isZh
              ? `已自动存入 **${merged.length} 篇**记忆，另外发现 **${held} 处内容与旧记录有冲突**，需要你快速确认。`
              : `Saved **${merged.length}** page(s), and found **${held} conflict(s)** with older notes for your confirmation.`
            : isZh
              ? "这份资料的内容此前已经记住过了，没有新变化。"
              : "This source is already up to date in your memory.";

      setTurns((prev) => [
        ...prev,
        {
          id: `s-${Date.now()}`,
          role: "system",
          text: summaryText,
          mergedSlugs: merged.map((m) => ({ slug: m.slug, title: m.title })),
          heldCount: held,
        },
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setTurns((prev) => [
        ...prev,
        { id: `e-${Date.now()}`, role: "system", text: msg, isError: true },
      ]);
      onNotify(msg, "error");
    } finally {
      setBusy(false);
      setBusyHint("");
    }
  };

  const handleSubmit = async (overrideText?: string) => {
    const raw = (overrideText ?? input).trim();
    if (!raw || busy) return;
    setInput("");
    setShowAddMenu(false);

    // If user pastes a bare URL, automatically learn it into memory!
    if (URL_ONLY_RE.test(raw)) {
      await ingestSourcesInline(raw, [{ kind: "url", value: raw }]);
      return;
    }

    setTurns((prev) => [...prev, { id: `u-${Date.now()}`, role: "user", text: raw }]);
    setBusy(true);
    setBusyHint(isZh ? "正在查阅你的记忆库..." : "Searching your memory...");

    try {
      const answer = await api.ask(vaultId, raw, toRuntimePayload(runtime, locale));
      setTurns((prev) => [
        ...prev,
        { id: `a-${Date.now()}`, role: "assistant", text: answer.answer, answer },
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setTurns((prev) => [
        ...prev,
        { id: `e-${Date.now()}`, role: "assistant", text: msg, isError: true },
      ]);
    } finally {
      setBusy(false);
      setBusyHint("");
    }
  };

  const handlePickFolder = async () => {
    setShowAddMenu(false);
    if (busy) return;
    try {
      const picked = await api.pickFolder();
      if (!picked.path) return;
      const kind = picked.suggestedSchema === "codebase" ? "codebase" : "path";
      await ingestSourcesInline(picked.name || picked.path, [
        { kind, value: picked.path, title: picked.name },
      ]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleUploadFile = (file: File) => {
    setShowAddMenu(false);
    if (busy) return;
    if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) {
      onNotify(
        isZh ? `文件大小不支持（需在 25MB 以内）：${file.name}` : `Unsupported file size (max 25MB): ${file.name}`,
        "error"
      );
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      const base64 = dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl;
      if (!base64) return;
      void ingestSourcesInline(file.name, [
        { kind: "file-base64", value: base64, filename: file.name, title: file.name.replace(/\.[^.]+$/, "") },
      ]);
    };
    reader.readAsDataURL(file);
  };

  const starters = pages.length > 0
    ? [
        {
          title: isZh ? "帮我理清核心脉络" : "Summarize the big picture",
          prompt: isZh
            ? `用通俗易懂的话，帮我梳理「${vaultLabel}」的整体架构和最核心的几个部分。`
            : `Give me a clear, high-level overview of "${vaultLabel}" and its core components.`,
        },
        {
          title: isZh ? "有哪些必看的踩坑或重点？" : "Key gotchas & takeaways",
          prompt: isZh
            ? `结合「${vaultLabel}」里现有的记录，有哪些最容易踩坑、或者需要特别注意的结论？`
            : `What are the most important gotchas, pitfalls, or key conclusions in "${vaultLabel}"?`,
        },
        {
          title: isZh ? `深入聊聊「${pages[0].title}」` : `Deep dive: ${pages[0].title}`,
          prompt: isZh
            ? `详细解释一下「${pages[0].title}」，以及它和其他部分是怎么关联的？`
            : `Explain "${pages[0].title}" in detail and how it connects to the rest of the knowledge base.`,
        },
      ]
    : [
        {
          title: isZh ? "导入一个本地文件夹" : "Add a local folder",
          prompt: "__PICK_FOLDER__",
        },
      ];

  return (
    <div className="flex h-full flex-col bg-[#0b0d12]">
      {/* Quiet Conflict Banner (only when actual conflicts exist) */}
      {pendingConflicts > 0 && (
        <div className="border-b border-amber-500/20 bg-amber-500/[0.06] px-6 py-2">
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 text-xs">
            <span className="flex items-center gap-2 text-amber-200/90">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-400 shrink-0" />
              {isZh
                ? `发现 ${pendingConflicts} 处新旧内容冲突，建议快速确认以保持记忆准确`
                : `${pendingConflicts} conflict(s) detected between old and new notes`}
            </span>
            <button
              onClick={onOpenConflicts}
              className="shrink-0 rounded-md bg-amber-500/15 px-2.5 py-1 font-medium text-amber-200 transition hover:bg-amber-500/25"
            >
              {isZh ? "去确认" : "Review"}
            </button>
          </div>
        </div>
      )}

      {/* Main Scrollable Chat Canvas */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-6 py-8">
        <div className="mx-auto max-w-3xl">
          {turns.length === 0 ? (
            <div className="flex min-h-[52vh] flex-col items-center justify-center text-center">
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500/25 to-violet-500/20 ring-1 ring-indigo-400/30">
                <Sparkles className="h-5 w-5 text-indigo-300" />
              </div>
              <h1 className="text-xl font-semibold tracking-tight text-white">
                {vaultLabel}
              </h1>
              <p className="mt-2 max-w-md text-sm text-zinc-400">
                {isZh
                  ? `已记住 ${pages.length} 篇资料。直接提问、拖入文件或粘贴网页链接即可开始。`
                  : `${pages.length} memory page(s) ready. Ask anything, drop a file, or paste a web link.`}
              </p>

              {/* 3 Calm Starter Cards */}
              <div className="mt-8 grid w-full grid-cols-1 gap-2.5 sm:grid-cols-3 text-left">
                {starters.map((s, idx) => (
                  <button
                    key={idx}
                    onClick={() => {
                      if (s.prompt === "__PICK_FOLDER__") void handlePickFolder();
                      else void handleSubmit(s.prompt);
                    }}
                    className="group rounded-2xl border border-white/8 bg-white/[0.025] p-4 transition hover:border-indigo-500/35 hover:bg-white/[0.045]"
                  >
                    <div className="text-xs font-medium text-zinc-200 group-hover:text-white">
                      {s.title}
                    </div>
                    {s.prompt !== "__PICK_FOLDER__" && (
                      <div className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-zinc-500">
                        {s.prompt}
                      </div>
                    )}
                  </button>
                ))}
              </div>

              {/* Subtle Quick Action Links */}
              <div className="mt-6 flex flex-wrap items-center justify-center gap-4 text-xs text-zinc-500">
                <button
                  onClick={() => void handlePickFolder()}
                  className="flex items-center gap-1.5 transition hover:text-zinc-200"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-indigo-400" />
                  {isZh ? "导入本地文件夹 / 项目" : "Add local folder / repo"}
                </button>
                <span className="text-zinc-700">·</span>
                <button
                  onClick={onOpenConnectAi}
                  className="flex items-center gap-1.5 transition hover:text-zinc-200"
                >
                  <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
                  {isZh ? "一键同步给 Claude / Cursor" : "Sync to Claude / Cursor"}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-6 pb-4">
              {turns.map((turn) => (
                <div
                  key={turn.id}
                  className={`flex ${turn.role === "user" ? "justify-end" : "justify-start"}`}
                >
                  {turn.role === "user" ? (
                    <div className="max-w-[82%] rounded-2xl rounded-br-md bg-indigo-600/90 px-4 py-2.5 text-sm leading-relaxed text-white shadow-sm">
                      {turn.text}
                    </div>
                  ) : turn.role === "system" ? (
                    <div
                      className={`w-full rounded-2xl border p-4 text-sm ${
                        turn.isError
                          ? "border-rose-500/30 bg-rose-500/10 text-rose-200"
                          : "border-emerald-500/25 bg-emerald-500/[0.07] text-zinc-200"
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        {turn.isError ? (
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                        ) : (
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                        )}
                        <div className="min-w-0 flex-1 space-y-2.5">
                          <MarkdownContent markdown={turn.text} onNavigate={onOpenPage} />
                          {turn.mergedSlugs && turn.mergedSlugs.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {turn.mergedSlugs.slice(0, 6).map((m) => (
                                <button
                                  key={m.slug}
                                  onClick={() => onOpenPage(m.slug)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-zinc-950/70 px-2.5 py-1 text-xs text-indigo-300 transition hover:border-indigo-400/50 hover:text-indigo-200"
                                >
                                  <BookOpen className="h-3 w-3" />
                                  {m.title}
                                </button>
                              ))}
                            </div>
                          )}
                          {turn.heldCount && turn.heldCount > 0 ? (
                            <button
                              onClick={onOpenConflicts}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500/20 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/30"
                            >
                              <AlertTriangle className="h-3.5 w-3.5" />
                              {isZh ? "立即确认冲突 →" : "Review conflicts →"}
                            </button>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="w-full space-y-3">
                      <div
                        className={`rounded-2xl border p-5 text-sm leading-relaxed ${
                          turn.isError
                            ? "border-rose-500/30 bg-rose-500/10 text-rose-200"
                            : "border-white/8 bg-white/[0.025] text-zinc-200"
                        }`}
                      >
                        <MarkdownContent markdown={turn.text} onNavigate={onOpenPage} />

                        {turn.answer?.referencedPages && turn.answer.referencedPages.length > 0 && (
                          <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-white/8 pt-3">
                            <span className="mr-1 text-[11px] text-zinc-500">
                              {isZh ? "参考记忆：" : "Sources:"}
                            </span>
                            {turn.answer.referencedPages.map((rp) => (
                              <button
                                key={rp.slug}
                                onClick={() => onOpenPage(rp.slug)}
                                className="inline-flex items-center gap-1 rounded-lg border border-white/8 bg-zinc-950/80 px-2.5 py-1 text-xs text-zinc-300 transition hover:border-indigo-500/40 hover:text-white"
                              >
                                <BookOpen className="h-3 w-3 text-indigo-400" />
                                {rp.title}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              ))}

              {busy && (
                <div className="flex items-center gap-2.5 rounded-2xl border border-white/8 bg-white/[0.02] px-4 py-3 text-xs text-zinc-400">
                  <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
                  <span>{busyHint || (isZh ? "思考中..." : "Thinking...")}</span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Unified Calm Composer */}
      <div className="border-t border-white/6 bg-[#0b0d12]/90 px-6 py-4 backdrop-blur-md">
        <div className="mx-auto max-w-3xl">
          <div className="relative flex items-end gap-2 rounded-2xl border border-white/12 bg-zinc-900/90 p-2 shadow-lg transition focus-within:border-indigo-500/50">
            {/* + Add Source Menu */}
            <div ref={menuRef} className="relative">
              <button
                type="button"
                disabled={busy}
                onClick={() => setShowAddMenu((v) => !v)}
                title={isZh ? "添加本地文件或文件夹" : "Add file or folder"}
                className="flex h-9 w-9 items-center justify-center rounded-xl text-zinc-400 transition hover:bg-white/8 hover:text-white disabled:opacity-40"
              >
                <Plus className="h-4 w-4" />
              </button>

              {showAddMenu && (
                <div className="absolute bottom-12 left-0 z-30 w-56 rounded-xl border border-white/12 bg-zinc-950 p-1.5 shadow-2xl">
                  <button
                    onClick={() => void handlePickFolder()}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-zinc-200 transition hover:bg-white/8"
                  >
                    <FolderOpen className="h-4 w-4 text-indigo-400" />
                    <div>
                      <div className="font-medium">{isZh ? "选择本地文件夹" : "Pick local folder"}</div>
                      <div className="text-[10px] text-zinc-500">{isZh ? "代码项目或文档目录" : "Code repo or docs folder"}</div>
                    </div>
                  </button>
                  <button
                    onClick={() => {
                      setShowAddMenu(false);
                      fileInputRef.current?.click();
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-zinc-200 transition hover:bg-white/8"
                  >
                    <FileUp className="h-4 w-4 text-emerald-400" />
                    <div>
                      <div className="font-medium">{isZh ? "上传本地文件" : "Upload a file"}</div>
                      <div className="text-[10px] text-zinc-500">PDF · Markdown · TXT</div>
                    </div>
                  </button>
                  <div className="my-1 border-t border-white/8" />
                  <div className="flex items-center gap-2 px-3 py-1.5 text-[10px] text-zinc-500">
                    <Globe className="h-3.5 w-3.5 text-zinc-400" />
                    {isZh ? "也可直接粘贴网址回车保存" : "Or paste any URL & press Enter"}
                  </div>
                </div>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.md,.txt,.markdown"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) handleUploadFile(f);
                }}
              />
            </div>

            <textarea
              rows={1}
              value={input}
              disabled={busy}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleSubmit();
                }
              }}
              placeholder={
                isZh
                  ? "问任何关于你资料的问题，或直接粘贴网页链接保存..."
                  : "Ask anything about your memory, or paste a URL to learn it..."
              }
              className="max-h-36 flex-1 resize-none bg-transparent py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
            />

            <button
              type="button"
              disabled={busy || !input.trim()}
              onClick={() => void handleSubmit()}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white transition hover:bg-indigo-500 disabled:bg-white/8 disabled:text-zinc-600"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
            </button>
          </div>
          <div className="mt-2 text-center text-[11px] text-zinc-600">
            {isZh
              ? "所有资料保存在本机 · 直接拖入文件即可自动整理入库"
              : "100% local files · Drag & drop any PDF, Markdown, or text file anywhere"}
          </div>
        </div>
      </div>
    </div>
  );
}
