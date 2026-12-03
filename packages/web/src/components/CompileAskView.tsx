import { useState } from "react";
import {
  ArrowRight,
  Cpu,
  FileText,
  FolderGit2,
  Globe,
  MessageSquare,
  Send,
  Sparkles,
  Terminal,
} from "lucide-react";
import { api, type AskResponse } from "../api";

export function CompileAskView({
  vaultId,
  runtime,
  onCompiled,
  onOpenPage,
  onOpenInbox,
}: {
  vaultId: string;
  runtime: { provider: string; model: string; apiKey: string; baseUrl: string };
  onCompiled: () => Promise<void>;
  onOpenPage: (slug: string) => void;
  onOpenInbox: () => void;
}) {
  const [inputKind, setInputKind] = useState<"text" | "codebase" | "url">("text");
  const [title, setTitle] = useState("");
  const [value, setValue] = useState("");
  const [compiling, setCompiling] = useState(false);
  const [logs, setLogs] = useState<Array<{ stage: string; message: string; progress: number }>>([]);
  const [stagedCount, setStagedCount] = useState<number | null>(null);
  const [compileError, setCompileError] = useState<string | null>(null);

  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [answer, setAnswer] = useState<AskResponse | null>(null);

  const runCompile = async (override?: { kind: "text" | "codebase" | "url"; title?: string; value: string }) => {
    const payload = override ?? { kind: inputKind, title, value };
    if (!payload.value.trim()) return;
    setCompiling(true);
    setCompileError(null);
    setStagedCount(null);
    setLogs([{ stage: "scan", message: "Starting Kolv incremental knowledge compiler...", progress: 5 }]);

    try {
      const res = await api.compile(
        vaultId,
        [{ kind: payload.kind, value: payload.value.trim(), title: payload.title?.trim() || undefined }],
        runtime.provider !== "local-heuristic" ? runtime : undefined
      );
      setLogs(res.events);
      setStagedCount(res.result.proposals.length);
      await onCompiled();
    } catch (err) {
      setCompileError(err instanceof Error ? err.message : String(err));
    } finally {
      setCompiling(false);
    }
  };

  const runSampleContradiction = () => {
    const sampleTitle = "Graph Index Benchmark Update 2026";
    const sampleText =
      "New production telemetry shows Local-First Data Sovereignty and Hybrid SQLite + Graph Indexing are never bottlenecked by disk IO under 50k Markdown files. Contrary to older cloud vector DB claims, flat dense embeddings are outdated and no longer outperform SQLite FTS5 + 1-hop wikilink traversal on technical code repositories.";
    setInputKind("text");
    setTitle(sampleTitle);
    setValue(sampleText);
    void runCompile({ kind: "text", title: sampleTitle, value: sampleText });
  };

  const handleAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim()) return;
    setAsking(true);
    try {
      const res = await api.ask(
        vaultId,
        question.trim(),
        runtime.provider !== "local-heuristic" ? runtime : undefined
      );
      setAnswer(res);
    } finally {
      setAsking(false);
    }
  };

  return (
    <div className="grid h-full grid-cols-1 divide-y divide-white/8 overflow-y-auto lg:grid-cols-2 lg:divide-x lg:divide-y-0">
      {/* Left Pane: Knowledge Compiler */}
      <div className="flex flex-col p-6">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Cpu className="h-4 w-4 text-indigo-400" />
              Knowledge Compiler
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Compile notes, URLs, or local Git codebases into reviewed Markdown Wiki entries.
            </p>
          </div>
          <button
            onClick={runSampleContradiction}
            disabled={compiling}
            className="flex items-center gap-1.5 rounded-lg border border-indigo-500/35 bg-indigo-500/12 px-2.5 py-1.5 text-[11px] font-medium text-indigo-300 hover:bg-indigo-500/20 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            1-Click Sample Compile
          </button>
        </div>

        {/* Input Mode Tabs */}
        <div className="mt-5 grid grid-cols-3 gap-2 rounded-xl border border-white/8 bg-zinc-950 p-1 text-xs">
          {[
            { id: "text" as const, label: "Note / Paper", icon: FileText },
            { id: "codebase" as const, label: "Git Codebase", icon: FolderGit2 },
            { id: "url" as const, label: "Web URL", icon: Globe },
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setInputKind(id)}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 font-medium transition ${
                inputKind === id ? "bg-white/10 text-white" : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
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
                ? "Optional repository display name"
                : inputKind === "url"
                  ? "Optional article title"
                  : "Entry title (e.g. 'SQLite WAL Benchmarks')"
            }
            className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3.5 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500/60 focus:outline-none"
          />

          {inputKind === "text" ? (
            <textarea
              rows={7}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="Paste paper excerpts, meeting notes, architecture thoughts, or Claude/Cursor findings..."
              className="w-full resize-none rounded-xl border border-white/10 bg-zinc-950 p-3.5 text-xs leading-relaxed text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500/60 focus:outline-none"
            />
          ) : (
            <input
              type="text"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={
                inputKind === "codebase"
                  ? "/absolute/path/to/your/git-repo"
                  : "https://example.com/article"
              }
              className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3.5 py-2.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500/60 focus:outline-none"
            />
          )}

          <button
            onClick={() => void runCompile()}
            disabled={compiling || !value.trim()}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-500 py-2.5 text-xs font-semibold text-white shadow-lg shadow-indigo-500/20 transition hover:bg-indigo-400 disabled:opacity-40"
          >
            <Cpu className="h-4 w-4" />
            {compiling ? "Compiling into Knowledge Graph..." : "Compile & Stage Diff Proposal"}
          </button>
        </div>

        {/* Live Compiler Console */}
        <div className="mt-5 flex-1 rounded-2xl border border-white/8 bg-zinc-950 p-4">
          <div className="mb-2.5 flex items-center justify-between text-[11px] text-zinc-400">
            <span className="flex items-center gap-1.5 font-mono">
              <Terminal className="h-3.5 w-3.5 text-emerald-400" />
              compiler-pipeline
            </span>
            <span className="font-mono text-[10px] text-zinc-500">engine: {runtime.provider}</span>
          </div>

          {compileError && (
            <div className="mb-3 rounded-lg border border-rose-500/35 bg-rose-500/10 p-2.5 text-xs text-rose-300">
              {compileError}
            </div>
          )}

          {logs.length === 0 ? (
            <p className="font-mono text-[11px] text-zinc-600">
              Ready. Compiled changes never overwrite notes directly — they stage into the Review Inbox.
            </p>
          ) : (
            <div className="space-y-1.5 font-mono text-[11px]">
              {logs.map((l, i) => (
                <div key={i} className="flex items-start gap-2 text-zinc-300">
                  <span className="w-9 shrink-0 text-emerald-400">{l.progress}%</span>
                  <span className="w-24 shrink-0 text-indigo-300">[{l.stage}]</span>
                  <span className="text-zinc-300">{l.message}</span>
                </div>
              ))}
            </div>
          )}

          {stagedCount !== null && stagedCount > 0 && (
            <button
              onClick={onOpenInbox}
              className="mt-4 flex items-center gap-1.5 rounded-lg bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25"
            >
              Inspect {stagedCount} staged diff proposal(s) in Review Inbox
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Right Pane: Grounded Q&A */}
      <div className="flex flex-col p-6">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
            <MessageSquare className="h-4 w-4 text-emerald-400" />
            Ask Compiled Vault
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Hybrid SQLite FTS5 + 1-hop knowledge graph expansion with strict source citations.
          </p>
        </div>

        <form onSubmit={handleAsk} className="mt-5 flex gap-2">
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask across your compiled wiki (e.g. 'Why does Kolv use SQLite FTS5?')"
            className="flex-1 rounded-xl border border-white/10 bg-zinc-950 px-3.5 py-2.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
          />
          <button
            type="submit"
            disabled={asking || !question.trim()}
            className="flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
          >
            <Send className="h-3.5 w-3.5" />
            {asking ? "..." : "Ask"}
          </button>
        </form>

        {/* Suggested Prompts */}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {[
            "Why compiled wiki instead of stateless RAG?",
            "How does the MCP bridge prevent agent memory drift?",
            "How does SQLite FTS5 + Git work?",
          ].map((q) => (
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
          {!answer ? (
            <div className="flex h-full flex-col items-center justify-center text-center text-zinc-600">
              <Sparkles className="mb-2 h-7 w-7 opacity-40" />
              <p className="text-xs">Ask a question to synthesize grounded answers from your linked wiki pages.</p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between text-[11px] text-zinc-500">
                <span>Grounded Answer</span>
                <span className="font-mono">provider: {answer.providerUsed}</span>
              </div>

              <div className="space-y-2 text-xs leading-relaxed text-zinc-200 whitespace-pre-wrap">
                {answer.answer}
              </div>

              {answer.referencedPages.length > 0 && (
                <div className="border-t border-white/8 pt-3">
                  <div className="mb-2 text-[10px] font-semibold tracking-wider text-zinc-500 uppercase">
                    Referenced Wiki Entries
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {answer.referencedPages.map((p) => (
                      <button
                        key={p.slug}
                        onClick={() => onOpenPage(p.slug)}
                        className="rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1 font-mono text-[11px] text-indigo-300 hover:bg-indigo-500/20"
                      >
                        [[{p.slug}]]
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {answer.citations.length > 0 && (
                <div className="border-t border-white/8 pt-3">
                  <div className="mb-2 text-[10px] font-semibold tracking-wider text-zinc-500 uppercase">
                    Underlying Evidence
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
