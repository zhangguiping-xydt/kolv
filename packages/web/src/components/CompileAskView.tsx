import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  FileText,
  FileUp,
  FolderOpen,
  GitPullRequest,
  Globe,
  Loader2,
  MessageSquare,
  Send,
  Sparkles,
  Terminal,
  Video,
} from "lucide-react";
import {
  api,
  toRuntimePayload,
  type AskResponse,
  type DiscoveredAgentSession,
  type RuntimeConfig,
} from "../api";
import { useI18n, type I18nKey } from "../i18n";
import { MarkdownContent } from "./MarkdownContent";

type InputMode = "file" | "folder" | "url" | "sessions" | "text";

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
  pages = [],
  runtime,
  onCompiled,
  onOpenPage,
  onOpenInbox,
  onOpenSettings,
}: {
  vaultId: string;
  pages?: Array<{ slug: string; title: string; category?: string }>;
  runtime: RuntimeConfig;
  onCompiled: (summary: { mergedCount: number; heldCount: number; targetVaultId: string }) => Promise<void>;
  onOpenPage: (slug: string) => void;
  onOpenInbox: () => void;
  onOpenSettings?: () => void;
}) {
  const { t, locale } = useI18n();
  const isZh = locale === "zh";

  const [inputKind, setInputKind] = useState<InputMode>("file");
  const [noteTitle, setNoteTitle] = useState("");
  const [noteText, setNoteText] = useState("");
  const [urlInput, setUrlInput] = useState("");
  const [folderPath, setFolderPath] = useState("");
  const [folderKind, setFolderKind] = useState<"codebase" | "path">("path");
  const [pickingFolder, setPickingFolder] = useState(false);
  const [uploadedFile, setUploadedFile] = useState<{ filename: string; base64: string; sizeKb: number } | null>(null);
  const [localSessions, setLocalSessions] = useState<DiscoveredAgentSession[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [dragging, setDragging] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const fileReadSeqRef = useRef(0);
  const compileAbortRef = useRef<AbortController | null>(null);
  const askAbortRef = useRef<AbortController | null>(null);

  const [compiling, setCompiling] = useState(false);
  const [progress, setProgress] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [logs, setLogs] = useState<Array<{ stage: string; message: string; progress: number }>>([]);
  const [showLogs, setShowLogs] = useState(false);
  const [stagedCount, setStagedCount] = useState<number | null>(null);
  const [autoMergedPages, setAutoMergedPages] = useState<Array<{ slug: string; title: string }>>([]);
  const [compileError, setCompileError] = useState<string | null>(null);

  useEffect(() => {
    if (!compiling) {
      setElapsedSec(0);
      return;
    }
    const started = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - started) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [compiling]);

  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<AskResponse | null>(null);
  const [copiedAnswer, setCopiedAnswer] = useState(false);

  useEffect(() => {
    if (inputKind !== "sessions" || localSessions.length > 0) return;
    setLoadingSessions(true);
    api
      .listAgentSessions()
      .then((res) => setLocalSessions(res.sessions))
      .catch(() => {})
      .finally(() => setLoadingSessions(false));
  }, [inputKind, localSessions.length]);

  useEffect(() => {
    return () => {
      compileAbortRef.current?.abort();
      askAbortRef.current?.abort();
    };
  }, []);

  const buildRuntimePayload = () => toRuntimePayload(runtime, locale);

  const runCompile = async (
    override?: Array<{ kind: "path" | "url" | "text" | "codebase" | "file-base64"; value: string; title?: string; filename?: string }>
  ) => {
    let inputs = override;
    if (!inputs && inputKind === "sessions") {
      if (localSessions.length === 0) return;
      setCompiling(true);
      setCompileError(null);
      setStagedCount(null);
      setAutoMergedPages([]);
      setProgress(25);
      setLogs([
        {
          stage: "scan",
          message: isZh
            ? `正在扫描本机 ${localSessions.length} 条 AI 对话并脱敏提炼...`
            : `Scanning ${localSessions.length} local AI sessions (scrubbing secrets)...`,
          progress: 25,
        },
      ]);
      try {
        const res = await api.distillSessions(vaultId, {
          sessionPaths: localSessions.map((s) => s.path),
          autoMergeClean: true,
          runtime: buildRuntimePayload(),
        });
        setProgress(100);
        setLogs((prev) => [
          ...prev,
          { stage: "done", message: res.message, progress: 100 },
          ...(res.llmWarning ? [{ stage: "warn", message: `⚠ ${res.llmWarning}`, progress: 100 }] : []),
        ]);
        if (res.autoMerged && res.mergedSlug) {
          setAutoMergedPages([{ slug: res.mergedSlug, title: res.proposal?.title || res.mergedSlug }]);
          await onCompiled({ mergedCount: 1, heldCount: 0, targetVaultId: vaultId });
        } else if (res.proposal) {
          setStagedCount(1);
          await onCompiled({ mergedCount: 0, heldCount: 1, targetVaultId: vaultId });
        }
      } catch (err) {
        setCompileError(err instanceof Error ? err.message : String(err));
      } finally {
        setCompiling(false);
      }
      return;
    }

    if (!inputs) {
      if (inputKind === "file") {
        if (!uploadedFile) return;
        inputs = [
          {
            kind: "file-base64",
            value: uploadedFile.base64,
            filename: uploadedFile.filename,
            title: uploadedFile.filename.replace(/\.[^.]+$/, ""),
          },
        ];
      } else if (inputKind === "folder") {
        if (!folderPath.trim()) return;
        const cleanName = folderPath.trim().split(/[\\/]/).filter(Boolean).pop();
        inputs = [{ kind: folderKind, value: folderPath.trim(), title: cleanName }];
      } else if (inputKind === "url") {
        if (!urlInput.trim()) return;
        inputs = [{ kind: "url", value: urlInput.trim() }];
      } else {
        if (!noteText.trim()) return;
        inputs = [{ kind: "text", value: noteText.trim(), title: noteTitle.trim() || undefined }];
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
    setProgress(8);
    setLogs([{ stage: "scan", message: isZh ? "正在读取资料..." : "Reading source...", progress: 8 }]);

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
        true,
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
        const rawMsg = err instanceof Error ? err.message : String(err);
        let displayMsg = rawMsg;
        if (isZh) {
          if (/Blocked (?:private|loopback|local)/i.test(rawMsg)) {
            displayMsg = `出于安全限制，禁止抓取内网或本机地址（${rawMsg}）`;
          } else if (/^fetch failed$|ENOTFOUND|EAI_AGAIN|getaddrinfo/i.test(rawMsg)) {
            displayMsg = "无法访问该网址，请检查链接拼写或当前网络连接。";
          }
        }
        setCompileError(displayMsg);
      }
    } finally {
      if (!controller.signal.aborted) setCompiling(false);
    }
  };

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

  const handlePickFolder = async () => {
    if (pickingFolder || compiling) return;
    setPickingFolder(true);
    setCompileError(null);
    try {
      const res = await api.pickFolder();
      if (res.path && !res.cancelled) {
        setFolderPath(res.path);
        setFolderKind(res.suggestedSchema === "codebase" ? "codebase" : "path");
      }
    } catch (err) {
      setCompileError(err instanceof Error ? err.message : String(err));
    } finally {
      setPickingFolder(false);
    }
  };

  const submitQuestion = async (qText: string) => {
    const trimmed = qText.trim();
    if (!trimmed || !vaultId) return;
    setQuestion(trimmed);
    askAbortRef.current?.abort();
    const controller = new AbortController();
    askAbortRef.current = controller;
    setAsking(true);
    setAskError(null);
    try {
      const res = await api.ask(vaultId, trimmed, buildRuntimePayload(), controller.signal);
      if (!controller.signal.aborted) setAnswer(res);
    } catch (err) {
      if (!controller.signal.aborted) {
        setAskError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (!controller.signal.aborted) setAsking(false);
    }
  };

  const handleAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitQuestion(question);
  };

  const urlBadge = inputKind === "url" ? detectUrlBadge(urlInput) : null;
  const canCompile =
    inputKind === "file"
      ? Boolean(uploadedFile)
      : inputKind === "folder"
        ? Boolean(folderPath.trim())
        : inputKind === "url"
          ? Boolean(urlInput.trim())
          : inputKind === "sessions"
            ? localSessions.length > 0
            : Boolean(noteText.trim());

  const latestLog = logs.length > 0 ? logs[logs.length - 1].message : "";
  const compileWarnings = logs.filter((l) => l.stage === "warn" || l.message.includes("⚠"));
  const displayProgress = compiling
    ? Math.min(92, Math.max(progress, Math.round(progress + (90 - progress) * (1 - Math.exp(-elapsedSec / 22)))))
    : progress;
  const folderName = folderPath ? folderPath.split(/[\\/]/).filter(Boolean).pop() || folderPath : "";

  return (
    <div className="grid h-full grid-cols-1 divide-y divide-white/6 overflow-y-auto bg-[#0b0d12] lg:grid-cols-2 lg:divide-x lg:divide-y-0">
      {/* Left Pane: Clean Source Importer */}
      <div className="flex flex-col p-6">
        <div>
          <h2 className="text-sm font-semibold text-white">
            {isZh ? "导入资料" : "Add to Knowledge Base"}
          </h2>
          <p className="mt-1 text-xs text-zinc-400">
            {isZh
              ? "拖入文档、选个本地文件夹，或贴一条网页/视频链接；无冲突自动入库，有冲突送进 Diff 审核箱。"
              : "Drop a file, pick a local folder, or paste a link. Clean updates merge automatically; conflicts pause in Diff Review."}
          </p>
        </div>

        {/* Blueprint's Multi-Source Input Tabs */}
        <div className="mt-5 grid grid-cols-5 gap-1 rounded-xl border border-white/8 bg-zinc-950 p-1 text-xs">
          {[
            { id: "file" as const, label: isZh ? "文档" : "File", icon: FileUp },
            { id: "folder" as const, label: isZh ? "文件夹" : "Folder", icon: FolderOpen },
            { id: "url" as const, label: isZh ? "网页" : "URL", icon: Globe },
            { id: "sessions" as const, label: isZh ? "AI 对话" : "AI Chats", icon: Terminal },
            { id: "text" as const, label: isZh ? "随手记" : "Note", icon: FileText },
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

        {/* Focused Input Area (zero extra fields!) */}
        <div className="mt-4 space-y-3.5">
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
              className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-10 text-center transition ${
                dragging
                  ? "border-indigo-400 bg-indigo-500/15"
                  : uploadedFile
                    ? "border-emerald-500/40 bg-emerald-500/[0.05]"
                    : "border-white/12 bg-white/[0.02] hover:border-white/25 hover:bg-white/[0.04]"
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
                  <div className="mt-1 text-[11px] text-zinc-400">
                    {uploadedFile.sizeKb} KB · {isZh ? "已就绪，点击下方按钮开始整理" : "Ready to compile"}
                  </div>
                </>
              ) : (
                <>
                  <FileUp className="mb-2.5 h-7 w-7 text-indigo-400/80" />
                  <div className="text-xs font-medium text-zinc-200">
                    {isZh ? "点击选择或直接把文件拖到这里" : "Click to pick or drag a file here"}
                  </div>
                  <div className="mt-1 text-[11px] text-zinc-500">PDF · Markdown · TXT · CSV</div>
                </>
              )}
            </div>
          ) : inputKind === "folder" ? (
            <div className="space-y-3">
              <button
                type="button"
                disabled={pickingFolder || compiling}
                onClick={() => void handlePickFolder()}
                className={`flex w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-9 text-center transition disabled:opacity-50 ${
                  folderPath
                    ? "border-emerald-500/40 bg-emerald-500/[0.05]"
                    : "border-white/12 bg-white/[0.02] hover:border-indigo-400/50 hover:bg-indigo-500/[0.05]"
                }`}
              >
                <FolderOpen className={`mb-2.5 h-7 w-7 ${folderPath ? "text-emerald-400" : "text-indigo-400"}`} />
                {folderPath ? (
                  <>
                    <div className="text-xs font-semibold text-white">{folderName}</div>
                    <div className="mt-1 max-w-full truncate font-mono text-[11px] text-zinc-500">{folderPath}</div>
                    <div className="mt-2 text-[11px] text-indigo-300">
                      {isZh ? "点击更换文件夹" : "Click to change folder"}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-xs font-medium text-zinc-200">
                      {pickingFolder
                        ? isZh
                          ? "正在打开系统文件夹选择器..."
                          : "Opening folder picker..."
                        : isZh
                          ? "点击打开访达 / 资源管理器选择文件夹"
                          : "Click to choose a local folder"}
                    </div>
                    <div className="mt-1 text-[11px] text-zinc-500">
                      {isZh
                        ? "自动识别是代码仓库还是文档笔记目录，无需手动输入路径"
                        : "Automatically detects code repos vs document folders"}
                    </div>
                  </>
                )}
              </button>
            </div>
          ) : inputKind === "url" ? (
            <div className="space-y-2.5">
              <input
                type="text"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && canCompile && !compiling) void runCompile();
                }}
                placeholder={isZh ? "粘贴文章、GitHub 仓库/PR、YouTube 或 B 站链接..." : "Paste an article, GitHub repo/PR, or video URL..."}
                className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3.5 py-3 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500/60 focus:outline-none"
              />
              {urlBadge ? (
                <span
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium ${urlBadge.color}`}
                >
                  <Sparkles className="h-3 w-3" />
                  {t(urlBadge.key)}
                </span>
              ) : (
                <div className="flex flex-wrap gap-1.5 text-[11px] text-zinc-500">
                  <span className="inline-flex items-center gap-1 rounded-md bg-white/[0.04] px-2 py-0.5">
                    <GitPullRequest className="h-3 w-3 text-purple-400" /> GitHub
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-md bg-white/[0.04] px-2 py-0.5">
                    <Video className="h-3 w-3 text-rose-400" /> YouTube
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-md bg-white/[0.04] px-2 py-0.5">
                    <Video className="h-3 w-3 text-sky-400" /> B站
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-md bg-white/[0.04] px-2 py-0.5">
                    <Globe className="h-3 w-3 text-emerald-400" /> {isZh ? "任意网页" : "Web articles"}
                  </span>
                </div>
              )}
            </div>
          ) : inputKind === "sessions" ? (
            <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-5 text-center">
              <Terminal className="mx-auto mb-2.5 h-7 w-7 text-indigo-400" />
              {loadingSessions ? (
                <div className="flex items-center justify-center gap-2 text-xs text-zinc-400">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />
                  {isZh ? "正在扫描本机 Claude Code / Codex 对话..." : "Scanning local AI sessions..."}
                </div>
              ) : localSessions.length > 0 ? (
                <>
                  <div className="text-xs font-semibold text-white">
                    {isZh
                      ? `已发现本机 ${localSessions.length} 条 Claude Code / Codex 对话`
                      : `Found ${localSessions.length} local Claude Code / Codex sessions`}
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-400">
                    {isZh
                      ? "成对提炼历史「问题/纠正 → 根因与解法」入库；所有 API Key 与密钥将在本地自动脱敏。"
                      : "Extracts paired problem-and-solution lessons into your wiki; all secrets are redacted locally."}
                  </p>
                </>
              ) : (
                <div className="text-xs text-zinc-500">
                  {isZh
                    ? "当前机器未检测到本地 Claude Code 或 Codex 对话记录。"
                    : "No local Claude Code or Codex sessions found on this machine."}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              <input
                type="text"
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                placeholder={isZh ? "标题（可选）" : "Title (optional)"}
                className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3.5 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500/60 focus:outline-none"
              />
              <textarea
                rows={6}
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder={isZh ? "粘贴会议纪要、读书摘录、架构想法或排查笔记..." : "Paste meeting notes, excerpts, or engineering takeaways..."}
                className="w-full resize-none rounded-xl border border-white/10 bg-zinc-950 p-3.5 text-xs leading-relaxed text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500/60 focus:outline-none"
              />
            </div>
          )}

          <button
            onClick={() => void runCompile()}
            disabled={compiling || !canCompile}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 py-2.5 text-xs font-semibold text-white shadow-lg shadow-indigo-500/20 transition hover:bg-indigo-500 disabled:opacity-40"
          >
            {compiling ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {compiling
              ? isZh
                ? `正在整理入库 (${progress}%)...`
                : `Compiling (${progress}%)...`
              : isZh
                ? "开始整理并入库"
                : "Compile into Knowledge Base"}
          </button>
        </div>

        {/* Calm Inline Status & Outcome (only visible when active, error, or completed!) */}
        {(compiling || compileError || autoMergedPages.length > 0 || (stagedCount !== null && stagedCount > 0)) && (
          <div className="mt-5 rounded-2xl border border-white/8 bg-white/[0.025] p-4 space-y-3">
            {compiling && (
              <>
                <div className="flex items-center justify-between text-xs text-zinc-300">
                  <span className="truncate">
                    {latestLog || (isZh ? "处理中..." : "Working...")}
                    {elapsedSec >= 3 && (
                      <span className="ml-1.5 text-zinc-500">({elapsedSec}s)</span>
                    )}
                  </span>
                  <span className="ml-2 shrink-0 font-mono text-[11px] text-indigo-300">{displayProgress}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/8">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-emerald-400 transition-all duration-500"
                    style={{ width: `${displayProgress}%` }}
                  />
                </div>
              </>
            )}

            {!compiling && compileWarnings.length > 0 && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-[11px] text-amber-200">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span>{compileWarnings[compileWarnings.length - 1].message.replace(/^⚠\s*/, "")}</span>
              </div>
            )}

            {compileError && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                <span>{compileError}</span>
              </div>
            )}

            {!compiling && (autoMergedPages.length > 0 || (stagedCount !== null && stagedCount > 0)) && (
              <div className="space-y-2.5">
                {autoMergedPages.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-200">
                    <span className="flex items-center gap-1.5">
                      <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                      {isZh
                        ? `已自动整理并写入 ${autoMergedPages.length} 篇词条`
                        : `Added/updated ${autoMergedPages.length} page(s)`}
                    </span>
                    <button
                      onClick={() => onOpenPage(autoMergedPages[0].slug)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2.5 py-1 text-xs font-medium text-emerald-200 hover:bg-emerald-500/25"
                    >
                      {isZh ? "查看新词条" : "Open page"}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {stagedCount !== null && stagedCount > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                    <span>
                      {isZh
                        ? `发现 ${stagedCount} 处内容冲突，已暂存等待确认`
                        : `${stagedCount} conflict(s) held for your review`}
                    </span>
                    <button
                      onClick={onOpenInbox}
                      className="inline-flex items-center gap-1 font-medium text-amber-100 hover:underline"
                    >
                      {isZh ? "去 Diff 审核箱 →" : "Review Diff →"}
                    </button>
                  </div>
                )}
              </div>
            )}

            {logs.length > 1 && (
              <div>
                <button
                  onClick={() => setShowLogs((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] text-zinc-500 hover:text-zinc-300"
                >
                  {isZh ? "查看处理步骤" : "Show details"}
                  {showLogs ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                </button>
                {showLogs && (
                  <div className="mt-2 max-h-36 space-y-1 overflow-y-auto rounded-xl bg-zinc-950/80 p-2.5 font-mono text-[10px] text-zinc-400">
                    {logs.map((l, i) => (
                      <div key={i}>
                        <span className="text-emerald-400">{l.progress}%</span> {l.message}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right Pane: Clean Grounded Q&A */}
      <div className="flex flex-col p-6">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
            <MessageSquare className="h-4 w-4 text-emerald-400" />
            {isZh ? "向知识库提问" : "Ask Your Knowledge Base"}
          </h2>
          <p className="mt-1 text-xs text-zinc-400">
            {isZh
              ? "回答严格基于你已整理的词条，并附上可点击的原文出处。"
              : "Answers stay grounded in your compiled pages with clickable source citations."}
          </p>
        </div>

        <form onSubmit={handleAsk} className="mt-5 flex gap-2">
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={isZh ? "输入你想查的问题，按回车提问..." : "Ask a question about your notes or codebase..."}
            className="flex-1 rounded-xl border border-white/10 bg-zinc-950 px-3.5 py-2.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
          />
          <button
            type="submit"
            disabled={asking || !question.trim()}
            className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-40"
          >
            {asking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            {asking ? "" : isZh ? "提问" : "Ask"}
          </button>
        </form>

        {/* 1-Click Starter Questions (Vault-Aware! Never show Demo RAG questions on empty personal vaults) */}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {(() => {
            if (vaultId.startsWith("demo-")) {
              return [t("suggestedQ1"), t("suggestedQ2"), t("suggestedQ3")];
            }
            if (pages.length === 0) {
              return [];
            }
            const starters: string[] = [];
            const archPage = pages.find((p) => /architecture|架构/i.test(p.slug) || /架构/.test(p.title));
            const rulesPage = pages.find((p) => /learned-rules|gotcha|避坑/i.test(p.slug) || /避坑|踩坑/.test(p.title));
            const guidePage = pages.find((p) => /reading-guide|guide|指南/i.test(p.slug) || /指南/.test(p.title));
            const shortTitle = (raw: string) => (raw.length > 26 ? `${raw.slice(0, 26)}…` : raw);
            if (archPage) {
              starters.push(
                isZh
                  ? `${shortTitle(archPage.title)} 里包含哪些核心模块？`
                  : `What are the core modules in ${shortTitle(archPage.title)}?`
              );
            }
            if (rulesPage) {
              starters.push(isZh ? "我之前排查踩过哪些坑？怎么解决的？" : "What recurring bugs and fixes have I hit?");
            }
            if (guidePage) {
              starters.push(isZh ? "如何快速上手并启动这个项目？" : "How do I get started and run this project?");
            }
            for (const p of pages) {
              if (starters.length >= 3) break;
              const q = isZh ? `总结「${shortTitle(p.title)}」的核心要点` : `Summarize key takeaways from "${shortTitle(p.title)}"`;
              if (!starters.includes(q)) starters.push(q);
            }
            return starters.slice(0, 3);
          })().map((q) => (
            <button
              key={q}
              type="button"
              disabled={asking}
              onClick={() => void submitQuestion(q)}
              className="max-w-full truncate rounded-lg border border-white/8 bg-white/[0.025] px-2.5 py-1 text-[11px] text-zinc-400 transition hover:border-white/15 hover:text-zinc-200 disabled:opacity-40"
            >
              {q}
            </button>
          ))}
        </div>

        <div className="mt-4 flex-1 overflow-y-auto rounded-2xl border border-white/8 bg-white/[0.02] p-5">
          {askError && (
            <div className="mb-3 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {askError}
            </div>
          )}
          {!answer ? (
            <div className="flex h-full flex-col items-center justify-center text-center text-zinc-500">
              <Sparkles className="mb-2 h-6 w-6 opacity-40" />
              <p className="text-xs">
                {isZh ? "点上方任意问题试试，或输入你想了解的内容" : "Click a question above or ask anything about this vault"}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {answer.llmWarning && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                  <span>⚠ {answer.llmWarning}</span>
                  {onOpenSettings && (
                    <button
                      onClick={onOpenSettings}
                      className="shrink-0 rounded-md border border-amber-400/40 bg-amber-400/15 px-2 py-0.5 text-[10px] font-medium text-amber-100 hover:bg-amber-400/25"
                    >
                      {t("settingsShort")}
                    </button>
                  )}
                </div>
              )}

              <div className="flex items-center justify-end">
                <button
                  type="button"
                  onClick={async () => {
                    const citLines = answer.citations
                      .slice(0, 6)
                      .map((c, idx) => `[${idx + 1}] ${c.source} (${c.location})${c.excerpt ? `: "${c.excerpt}"` : ""}`);
                    const text =
                      citLines.length > 0
                        ? `${answer.answer}\n\n${isZh ? "原文出处" : "Sources"}:\n${citLines.join("\n")}`
                        : answer.answer;
                    let ok = false;
                    try {
                      if (navigator.clipboard?.writeText) {
                        await navigator.clipboard.writeText(text);
                        ok = true;
                      }
                    } catch {
                      ok = false;
                    }
                    if (!ok) {
                      try {
                        const ta = document.createElement("textarea");
                        ta.value = text;
                        ta.style.position = "fixed";
                        ta.style.opacity = "0";
                        document.body.appendChild(ta);
                        ta.select();
                        ok = document.execCommand("copy");
                        document.body.removeChild(ta);
                      } catch {
                        ok = false;
                      }
                    }
                    if (ok) {
                      setCopiedAnswer(true);
                      window.setTimeout(() => setCopiedAnswer(false), 1800);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition hover:border-indigo-500/40 hover:text-white"
                >
                  {copiedAnswer ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3 text-indigo-400" />}
                  {copiedAnswer
                    ? isZh
                      ? "已复制（含出处）"
                      : "Copied with sources"
                    : isZh
                      ? "复制回答（含出处）"
                      : "Copy with sources"}
                </button>
              </div>

              <MarkdownContent markdown={answer.answer} onNavigate={onOpenPage} compact />

              {answer.referencedPages.length > 0 && (
                <div className="border-t border-white/8 pt-3">
                  <div className="mb-2 text-[11px] text-zinc-500">
                    {isZh ? "参考词条" : "Referenced Pages"}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {answer.referencedPages.map((p) => (
                      <button
                        key={p.slug}
                        onClick={() => onOpenPage(p.slug)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-zinc-950/80 px-2.5 py-1 text-xs text-zinc-200 transition hover:border-indigo-500/45 hover:text-white"
                      >
                        <BookOpen className="h-3 w-3 text-indigo-400" />
                        <span>{p.title}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {answer.citations.length > 0 && (
                <div className="border-t border-white/8 pt-3">
                  <div className="mb-2 text-[11px] text-zinc-500">
                    {isZh ? "原文出处" : "Source Evidence"}
                  </div>
                  <div className="space-y-2">
                    {answer.citations.slice(0, 4).map((c, idx) => (
                      <div key={idx} className="rounded-xl border border-white/8 bg-zinc-950/60 p-2.5 text-[11px]">
                        <div className="font-medium text-zinc-200">
                          {c.source} <span className="text-zinc-500">· {c.location}</span>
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
