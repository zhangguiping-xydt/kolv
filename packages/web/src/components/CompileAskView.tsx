import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  Cpu,
  FileText,
  FileUp,
  FolderGit2,
  GitPullRequest,
  Globe,
  MessageSquare,
  Radio,
  Send,
  Sparkles,
  Terminal,
  Video,
} from "lucide-react";
import { api, toRuntimePayload, type AskResponse, type RuntimeConfig } from "../api";
import { localizeMatchMode, useI18n, type I18nKey } from "../i18n";
import { MarkdownContent } from "./MarkdownContent";

type InputMode = "file" | "text" | "url" | "codebase";

function detectUrlBadge(url: string): { key: I18nKey; color: string } | null {
  const u = url.trim();
  if (!u) return null;
  if (/github\.com\/[^/]+\/[^/]+\/(pull|issues)\/\d+/i.test(u))
    return { key: "parserGhPr", color: "text-purple-300 border-purple-500/35 bg-purple-500/15" };
  if (/github\.com\/[^/]+\/[^/?#]+/i.test(u))
    return { key: "parserGhRepo", color: "text-indigo-300 border-indigo-500/35 bg-indigo-500/15" };
  if (/youtube\.com\/watch|youtu\.be\/|youtube\.com\/shorts/i.test(u))
    return { key: "parserYoutube", color: "text-rose-300 border-rose-500/35 bg-rose-500/15" };
  if (/bilibili\.com\/video\/BV/i.test(u))
    return { key: "parserBili", color: "text-sky-300 border-sky-500/35 bg-sky-500/15" };
  if (/^https?:\/\//i.test(u))
    return { key: "parserWeb", color: "text-emerald-300 border-emerald-500/35 bg-emerald-500/15" };
  return null;
}

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

export function CompileAskView({
  vaultId,
  runtime,
  onCompiled,
  onOpenPage,
  onOpenInbox,
  onOpenSettings,
}: {
  vaultId: string;
  runtime: RuntimeConfig;
  onCompiled: (summary: { mergedCount: number; heldCount: number; targetVaultId: string }) => Promise<void>;
  onOpenPage: (slug: string) => void;
  onOpenInbox: () => void;
  onOpenSettings?: () => void;
}) {
  const { t, locale } = useI18n();
  const [inputKind, setInputKind] = useState<InputMode>("file");
  const [title, setTitle] = useState("");
  const [noteText, setNoteText] = useState("");
  const [urlInput, setUrlInput] = useState("");
  const [codebasePath, setCodebasePath] = useState("");
  const [pickingFolder, setPickingFolder] = useState(false);
  const [uploadedFile, setUploadedFile] = useState<{ filename: string; base64: string; sizeKb: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const logEndRef = useRef<HTMLDivElement | null>(null);
  const fileReadSeqRef = useRef(0);
  const autoTitleRef = useRef<string | null>(null);
  const compileAbortRef = useRef<AbortController | null>(null);
  const askAbortRef = useRef<AbortController | null>(null);

  const [compiling, setCompiling] = useState(false);
  const [autoMergeClean, setAutoMergeClean] = useState(true);
  const [progress, setProgress] = useState(0);
  const [logs, setLogs] = useState<Array<{ stage: string; message: string; progress: number }>>([]);
  const [stagedCount, setStagedCount] = useState<number | null>(null);
  const [autoMergedPages, setAutoMergedPages] = useState<Array<{ slug: string; title: string }>>([]);
  const [compileError, setCompileError] = useState<string | null>(null);

  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<AskResponse | null>(null);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [logs]);

  useEffect(() => {
    return () => {
      compileAbortRef.current?.abort();
      askAbortRef.current?.abort();
    };
  }, []);

  const loadFile = (file: File) => {
    setCompileError(null);
    if (file.size === 0) {
      setCompileError(t("fileEmpty", { name: file.name }));
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setCompileError(t("fileTooLarge", { name: file.name }));
      return;
    }
    const seq = ++fileReadSeqRef.current;
    const reader = new FileReader();
    reader.onload = () => {
      if (seq !== fileReadSeqRef.current) return;
      const result = String(reader.result || "");
      const base64 = result.includes(",") ? result.split(",")[1] : result;
      if (!base64) {
        setCompileError(t("fileEmpty", { name: file.name }));
        return;
      }
      setUploadedFile({
        filename: file.name,
        base64,
        sizeKb: Math.max(1, Math.round(file.size / 1024)),
      });
      const derivedTitle = file.name.replace(/\.[^.]+$/, "");
      if (!title.trim() || title === autoTitleRef.current) {
        setTitle(derivedTitle);
        autoTitleRef.current = derivedTitle;
      }
    };
    reader.onerror = () => {
      if (seq !== fileReadSeqRef.current) return;
      setCompileError(t("fileReadError", { name: file.name }));
    };
    reader.onabort = () => {
      if (seq !== fileReadSeqRef.current) return;
      setCompileError(t("fileReadError", { name: file.name }));
    };
    reader.readAsDataURL(file);
  };

  const buildRuntimePayload = () => toRuntimePayload(runtime, locale);

  const runCompile = async (
    override?: Array<{ kind: "path" | "url" | "text" | "codebase" | "file-base64"; value: string; title?: string; filename?: string }>
  ) => {
    let inputs = override;
    if (!inputs) {
      if (inputKind === "file") {
        if (!uploadedFile) return;
        inputs = [
          {
            kind: "file-base64",
            value: uploadedFile.base64,
            filename: uploadedFile.filename,
            title: title.trim() || uploadedFile.filename,
          },
        ];
      } else if (inputKind === "text") {
        if (!noteText.trim()) return;
        inputs = [{ kind: "text", value: noteText.trim(), title: title.trim() || undefined }];
      } else if (inputKind === "url") {
        if (!urlInput.trim()) return;
        inputs = [{ kind: "url", value: urlInput.trim(), title: title.trim() || undefined }];
      } else {
        if (!codebasePath.trim()) return;
        inputs = [{ kind: "codebase", value: codebasePath.trim(), title: title.trim() || undefined }];
      }
    }

    compileAbortRef.current?.abort();
    const controller = new AbortController();
    compileAbortRef.current = controller;
    const targetVaultId = vaultId;

    setCompiling(true);
    setCompileError(null);
    setStagedCount(null);
    setAutoMergedPages([]);
    setProgress(5);
    setLogs([{ stage: "scan", message: t("sseConnected"), progress: 5 }]);

    try {
      const res = await api.compileStream(
        targetVaultId,
        inputs,
        buildRuntimePayload(),
        (ev) => {
          if (controller.signal.aborted) return;
          setProgress(ev.progress);
          setLogs((prev) => [...prev, ev]);
        },
        autoMergeClean,
        controller.signal
      );
      if (controller.signal.aborted) return;
      setProgress(100);
      const held = res.result.heldForReview?.length ?? res.result.proposals.length;
      const merged = res.result.autoMerged ?? [];
      setStagedCount(held);
      setAutoMergedPages(merged.map((m) => ({ slug: m.slug, title: m.title })));
      await onCompiled({ mergedCount: merged.length, heldCount: held, targetVaultId });
    } catch (err) {
      if (!controller.signal.aborted) {
        setCompileError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (!controller.signal.aborted) setCompiling(false);
    }
  };

  const runSampleContradiction = () => {
    const sampleTitle = "Graph Index Benchmark Update 2026";
    const sampleText =
      "New production telemetry shows Local-First Data Sovereignty and Hybrid SQLite + Graph Indexing are never bottlenecked by disk IO under 50k Markdown files. Contrary to older cloud vector DB claims, flat dense embeddings are outdated and no longer outperform SQLite FTS5 + 1-hop wikilink traversal on technical code repositories.";
    setInputKind("text");
    setTitle(sampleTitle);
    autoTitleRef.current = null;
    setNoteText(sampleText);
    void runCompile([{ kind: "text", title: sampleTitle, value: sampleText }]);
  };

  const handleAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim() || !vaultId) return;
    askAbortRef.current?.abort();
    const controller = new AbortController();
    askAbortRef.current = controller;
    setAsking(true);
    setAskError(null);
    try {
      const res = await api.ask(vaultId, question.trim(), buildRuntimePayload(), controller.signal);
      if (!controller.signal.aborted) setAnswer(res);
    } catch (err) {
      if (!controller.signal.aborted) {
        setAskError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (!controller.signal.aborted) setAsking(false);
    }
  };

  const urlBadge = inputKind === "url" ? detectUrlBadge(urlInput) : null;
  const canCompile =
    inputKind === "file"
      ? Boolean(uploadedFile)
      : inputKind === "text"
        ? Boolean(noteText.trim())
        : inputKind === "url"
          ? Boolean(urlInput.trim())
          : Boolean(codebasePath.trim());

  return (
    <div className="grid h-full grid-cols-1 divide-y divide-white/8 overflow-y-auto lg:grid-cols-2 lg:divide-x lg:divide-y-0">
      {/* Left Pane: Knowledge Compiler */}
      <div className="flex flex-col p-6">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Cpu className="h-4 w-4 text-indigo-400" />
              {t("compilerTitle")}
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">{t("compilerDesc")}</p>
          </div>
          <button
            onClick={runSampleContradiction}
            disabled={compiling}
            className="flex shrink-0 items-center gap-1.5 rounded-lg border border-indigo-500/35 bg-indigo-500/12 px-2.5 py-1.5 text-[11px] font-medium text-indigo-300 hover:bg-indigo-500/20 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {t("sampleCompile")}
          </button>
        </div>

        {/* Input Mode Tabs */}
        <div className="mt-5 grid grid-cols-4 gap-1.5 rounded-xl border border-white/8 bg-zinc-950 p-1 text-xs">
          {[
            { id: "file" as const, label: t("tabFile"), icon: FileUp },
            { id: "url" as const, label: t("tabUrl"), icon: Globe },
            { id: "codebase" as const, label: t("tabRepo"), icon: FolderGit2 },
            { id: "text" as const, label: t("tabNote"), icon: FileText },
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setInputKind(id)}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-[11px] font-medium transition ${
                inputKind === id ? "bg-white/10 text-white" : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{label}</span>
            </button>
          ))}
        </div>

        <div className="mt-4 space-y-3">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={
              inputKind === "codebase"
                ? t("titlePlaceholderRepo")
                : inputKind === "url"
                  ? t("titlePlaceholderUrl")
                  : t("titlePlaceholderDefault")
            }
            className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3.5 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500/60 focus:outline-none"
          />

          {inputKind === "file" ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setDragging(true);
              }}
              onDragLeave={(e) => {
                e.stopPropagation();
                if (e.currentTarget === e.target) setDragging(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setDragging(false);
                const file = e.dataTransfer.files?.[0];
                if (file) loadFile(file);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-8 text-center transition ${
                dragging
                  ? "border-indigo-400 bg-indigo-500/15"
                  : uploadedFile
                    ? "border-emerald-500/40 bg-emerald-500/5"
                    : "border-white/12 bg-zinc-950/60 hover:border-white/25 hover:bg-white/[0.02]"
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.md,.mdx,.txt,.json,.yaml,.yml,.csv"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) loadFile(file);
                }}
              />
              {uploadedFile ? (
                <>
                  <CheckCircle2 className="mb-2 h-7 w-7 text-emerald-400" />
                  <div className="text-xs font-semibold text-zinc-100">{uploadedFile.filename}</div>
                  <div className="mt-1 font-mono text-[11px] text-zinc-400">
                    {uploadedFile.sizeKb} KB · {t("fileReadySub")}
                  </div>
                </>
              ) : (
                <>
                  <FileUp className="mb-2 h-7 w-7 text-indigo-400/80" />
                  <div className="text-xs font-medium text-zinc-200">{t("dropTitle")}</div>
                  <div className="mt-1 text-[11px] text-zinc-500">{t("dropSub")}</div>
                </>
              )}
            </div>
          ) : inputKind === "text" ? (
            <textarea
              rows={6}
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder={t("notePlaceholder")}
              className="w-full resize-none rounded-xl border border-white/10 bg-zinc-950 p-3.5 text-xs leading-relaxed text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500/60 focus:outline-none"
            />
          ) : inputKind === "url" ? (
            <div className="space-y-2">
              <input
                type="text"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder={t("urlPlaceholder")}
                className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3.5 py-2.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500/60 focus:outline-none"
              />
              {urlBadge ? (
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium ${urlBadge.color}`}
                  >
                    <Sparkles className="h-3 w-3" />
                    {t("autoDetected")}: {t(urlBadge.key)}
                  </span>
                </div>
              ) : (
                <div className="flex flex-wrap gap-1.5 text-[10px] text-zinc-500">
                  <span className="inline-flex items-center gap-1 rounded bg-white/5 px-2 py-0.5">
                    <GitPullRequest className="h-3 w-3 text-purple-400" /> {t("pillGh")}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded bg-white/5 px-2 py-0.5">
                    <Video className="h-3 w-3 text-rose-400" /> {t("pillYt")}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded bg-white/5 px-2 py-0.5">
                    <Video className="h-3 w-3 text-sky-400" /> {t("pillBili")}
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="flex gap-2">
              <input
                type="text"
                value={codebasePath}
                onChange={(e) => setCodebasePath(e.target.value)}
                placeholder={t("repoPlaceholder")}
                className="min-w-0 flex-1 rounded-xl border border-white/10 bg-zinc-950 px-3.5 py-2.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500/60 focus:outline-none"
              />
              <button
                type="button"
                disabled={pickingFolder || compiling}
                onClick={async () => {
                  setPickingFolder(true);
                  setCompileError(null);
                  try {
                    const res = await api.pickFolder();
                    if (res.path && !res.cancelled) {
                      setCodebasePath(res.path);
                      if (!title.trim() && res.name) setTitle(res.name);
                    }
                  } catch (err) {
                    setCompileError(err instanceof Error ? err.message : String(err));
                  } finally {
                    setPickingFolder(false);
                  }
                }}
                className="flex shrink-0 items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-3 py-2 text-xs font-medium text-zinc-200 transition hover:border-indigo-500/45 hover:bg-indigo-500/15 hover:text-white disabled:opacity-40"
              >
                <FolderGit2 className="h-3.5 w-3.5 text-indigo-400" />
                {pickingFolder ? t("browsingFolderBtn") : t("browseFolderBtn")}
              </button>
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setAutoMergeClean((v) => !v)}
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                autoMergeClean
                  ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-300"
                  : "border-white/10 bg-white/[0.03] text-zinc-400"
              }`}
            >
              {autoMergeClean ? t("smartAutoMergeOn") : t("smartAutoMergeOff")}
            </button>
          </div>

          <button
            onClick={() => void runCompile()}
            disabled={compiling || !canCompile}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-500 py-2.5 text-xs font-semibold text-white shadow-lg shadow-indigo-500/20 transition hover:bg-indigo-400 disabled:opacity-40"
          >
            <Cpu className={`h-4 w-4 ${compiling ? "animate-spin" : ""}`} />
            {compiling ? t("compilingBtn", { p: progress }) : t("compileBtn")}
          </button>
        </div>

        {/* Real-Time SSE Streaming Compiler Console */}
        <div className="mt-5 flex-1 rounded-2xl border border-white/8 bg-zinc-950 p-4">
          <div className="mb-2.5 flex items-center justify-between text-[11px] text-zinc-400">
            <span className="flex items-center gap-1.5 font-mono">
              <Terminal className="h-3.5 w-3.5 text-emerald-400" />
              sse-compiler-stream
              {compiling && (
                <span className="ml-1 inline-flex items-center gap-1 rounded-full bg-indigo-500/20 px-2 py-0.5 text-[10px] text-indigo-300">
                  <Radio className="h-2.5 w-2.5 animate-pulse" /> LIVE
                </span>
              )}
            </span>
            <span className="font-mono text-[10px] text-zinc-500">
              {locale === "zh" ? "引擎" : "engine"}: {runtime.provider}
            </span>
          </div>

          {(compiling || progress > 0) && (
            <div className="mb-3 h-1.5 w-full overflow-hidden rounded-full bg-white/8">
              <div
                className="h-full rounded-full bg-gradient-to-r from-indigo-500 via-violet-400 to-emerald-400 transition-all duration-300"
                style={{ width: `${progress}%` }}
              />
            </div>
          )}

          {compileError && (
            <div className="mb-3 rounded-lg border border-rose-500/35 bg-rose-500/10 p-2.5 text-xs text-rose-300">
              {compileError}
            </div>
          )}

          {logs.length === 0 ? (
            <p className="font-mono text-[11px] text-zinc-600">{t("streamReady")}</p>
          ) : (
            <div className="max-h-44 space-y-1.5 overflow-y-auto font-mono text-[11px]">
              {logs.map((l, i) => {
                const isWarn = l.message.includes("⚠");
                const isOk = l.message.includes("✓");
                return (
                  <div key={i} className="flex items-start gap-2">
                    <span className="w-9 shrink-0 text-emerald-400">{l.progress}%</span>
                    <span className="w-24 shrink-0 text-indigo-300">[{l.stage}]</span>
                    <span
                      className={
                        isWarn ? "text-amber-300" : isOk ? "text-emerald-300" : "text-zinc-300"
                      }
                    >
                      {l.message}
                    </span>
                  </div>
                );
              })}
              <div ref={logEndRef} />
            </div>
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            {autoMergedPages.length > 0 && (
              <button
                onClick={() => onOpenPage(autoMergedPages[0].slug)}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25"
              >
                {t("autoMergedCta", { n: autoMergedPages.length })}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
            {stagedCount !== null && stagedCount > 0 && (
              <button
                onClick={onOpenInbox}
                className="flex items-center gap-1.5 rounded-lg border border-rose-500/35 bg-rose-500/15 px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/25"
              >
                {t("inspectStaged", { n: stagedCount })}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Right Pane: Grounded Q&A */}
      <div className="flex flex-col p-6">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
            <MessageSquare className="h-4 w-4 text-emerald-400" />
            {t("askTitle")}
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">{t("askDesc")}</p>
        </div>

        <form onSubmit={handleAsk} className="mt-5 flex gap-2">
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={t("askPlaceholder")}
            className="flex-1 rounded-xl border border-white/10 bg-zinc-950 px-3.5 py-2.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
          />
          <button
            type="submit"
            disabled={asking || !question.trim()}
            className="flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
          >
            <Send className="h-3.5 w-3.5" />
            {asking ? "..." : t("askBtn")}
          </button>
        </form>

        {/* Suggested Prompts */}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {[t("suggestedQ1"), t("suggestedQ2"), t("suggestedQ3")].map((q) => (
            <button
              key={q}
              onClick={() => setQuestion(q)}
              className="rounded-lg border border-white/8 bg-white/[0.02] px-2.5 py-1 text-[11px] text-zinc-400 hover:border-white/15 hover:text-zinc-200"
            >
              {q}
            </button>
          ))}
        </div>

        <div className="mt-5 flex-1 overflow-y-auto rounded-2xl border border-white/8 bg-zinc-950 p-5">
          {askError && (
            <div className="mb-3 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {askError}
            </div>
          )}
          {!answer ? (
            <div className="flex h-full flex-col items-center justify-center text-center text-zinc-600">
              <Sparkles className="mb-2 h-7 w-7 opacity-40" />
              <p className="text-xs">{t("askEmpty")}</p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
                <span>{t("groundedAnswer")}</span>
                <div className="flex items-center gap-2 font-mono text-[10px]">
                  <span className="rounded bg-white/5 px-1.5 py-0.5 text-zinc-400">llm: {answer.providerUsed}</span>
                  {answer.embeddingModel && (
                    <span className="rounded bg-emerald-500/12 px-1.5 py-0.5 text-emerald-300">
                      vec: {answer.embeddingModel}
                    </span>
                  )}
                </div>
              </div>

              {answer.llmWarning && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                  <span>⚠ {answer.llmWarning}</span>
                  {onOpenSettings && (
                    <button
                      onClick={onOpenSettings}
                      className="shrink-0 rounded-md border border-amber-400/40 bg-amber-400/15 px-2 py-0.5 text-[10px] font-medium text-amber-100 transition hover:bg-amber-400/25"
                    >
                      {t("settingsShort")}
                    </button>
                  )}
                </div>
              )}

              <MarkdownContent markdown={answer.answer} onNavigate={onOpenPage} compact />

              {answer.referencedPages.length > 0 && (
                <div className="border-t border-white/8 pt-3">
                  <div className="mb-2 text-[10px] font-semibold tracking-wider text-zinc-500 uppercase">
                    {t("referencedEntries")}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {answer.referencedPages.map((p) => (
                      <button
                        key={p.slug}
                        onClick={() => onOpenPage(p.slug)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1 font-mono text-[11px] text-indigo-300 hover:bg-indigo-500/20"
                      >
                        <span>[[{p.slug}]]</span>
                        {p.matchMode && (
                          <span className="rounded bg-black/40 px-1 py-0.5 text-[9px] uppercase text-emerald-300">
                            {localizeMatchMode(p.matchMode, locale)}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {answer.citations.length > 0 && (
                <div className="border-t border-white/8 pt-3">
                  <div className="mb-2 text-[10px] font-semibold tracking-wider text-zinc-500 uppercase">
                    {t("underlyingEvidence")}
                  </div>
                  <div className="space-y-2">
                    {answer.citations.slice(0, 4).map((c, idx) => (
                      <div key={idx} className="rounded-xl border border-white/8 bg-white/[0.02] p-2.5 text-[11px]">
                        <div className="font-medium text-zinc-200">
                          {c.source} <span className="font-mono text-zinc-500">({c.location})</span>
                        </div>
                        {c.excerpt && <p className="mt-1 text-zinc-400 italic">“{c.excerpt}”</p>}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
