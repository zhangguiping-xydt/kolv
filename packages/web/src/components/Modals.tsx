import { useEffect, useState } from "react";
import { Check, Copy, Plug, Settings2, Terminal, X } from "lucide-react";
import { api, type RuntimeConfig } from "../api";

export function McpModal({ vaultId, onClose }: { vaultId: string; onClose: () => void }) {
  const [data, setData] = useState<{ vaultDir: string; claudeCodeCmd: string; jsonConfig: string } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    void api.getMcpConfig(vaultId).then(setData);
  }, [vaultId]);

  const copy = (label: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopied(label);
    setTimeout(() => setCopied(null), 1600);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl rounded-2xl border border-white/12 bg-zinc-950 p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Plug className="h-4 w-4 text-indigo-400" />
            Connect AI Agents via MCP
          </div>
          <button onClick={onClose} className="rounded-lg p-1 text-zinc-400 hover:bg-white/5 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-1.5 text-xs text-zinc-400">
          Expose this compiled Markdown vault to Claude Code, Cursor, Codex, or Antigravity with zero cloud sync.
        </p>

        {data && (
          <div className="mt-5 space-y-4">
            <div>
              <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-zinc-300">
                <span className="flex items-center gap-1.5">
                  <Terminal className="h-3.5 w-3.5 text-emerald-400" />
                  Claude Code (1-line CLI)
                </span>
                <button
                  onClick={() => copy("cli", data.claudeCodeCmd)}
                  className="flex items-center gap-1 rounded-md bg-white/5 px-2 py-0.5 text-[11px] text-zinc-300 hover:bg-white/10"
                >
                  {copied === "cli" ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                  {copied === "cli" ? "Copied" : "Copy"}
                </button>
              </div>
              <pre className="whitespace-pre-wrap break-all rounded-xl border border-white/8 bg-black/60 p-3 font-mono text-[11px] text-emerald-300">
                {data.claudeCodeCmd}
              </pre>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-zinc-300">
                <span className="flex items-center gap-1.5">
                  Cursor / Claude Desktop / Generic MCP
                  <code className="rounded bg-white/8 px-1.5 py-0.5 text-[10px] text-indigo-300">mcp.json</code>
                </span>
                <button
                  onClick={() => copy("json", data.jsonConfig)}
                  className="flex items-center gap-1 rounded-md bg-white/5 px-2 py-0.5 text-[11px] text-zinc-300 hover:bg-white/10"
                >
                  {copied === "json" ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                  {copied === "json" ? "Copied" : "Copy"}
                </button>
              </div>
              <pre className="overflow-x-auto rounded-xl border border-white/8 bg-black/60 p-3 font-mono text-[11px] text-indigo-200">
                {data.jsonConfig}
              </pre>
            </div>

            <div className="rounded-xl border border-white/8 bg-white/[0.02] p-3 text-[11px] text-zinc-400">
              <strong className="text-zinc-200">5 Built-in MCP Tools:</strong>{" "}
              <code>kolv_search</code>, <code>kolv_read_page</code>, <code>kolv_graph_neighbors</code>,{" "}
              <code>kolv_list_contradictions</code>, <code>kolv_propose_knowledge</code>.
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function SettingsModal({
  runtime,
  onChange,
  onOpenLocalVault,
  onClose,
}: {
  runtime: RuntimeConfig;
  onChange: (next: RuntimeConfig) => void;
  onOpenLocalVault: (dir: string, schema: "personal" | "codebase") => Promise<void>;
  onClose: () => void;
}) {
  const [localDir, setLocalDir] = useState("");
  const [schema, setSchema] = useState<"personal" | "codebase">("personal");
  const [opening, setOpening] = useState(false);

  const handleOpen = async () => {
    if (!localDir.trim()) return;
    setOpening(true);
    try {
      await onOpenLocalVault(localDir.trim(), schema);
      onClose();
    } finally {
      setOpening(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-white/12 bg-zinc-950 p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Settings2 className="h-4 w-4 text-indigo-400" />
            Compiler Engine &amp; Local Vaults
          </div>
          <button onClick={onClose} className="rounded-lg p-1 text-zinc-400 hover:bg-white/5 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-4 text-xs">
          <div>
            <label className="mb-1.5 block font-medium text-zinc-300">LLM Provider</label>
            <select
              value={runtime.provider}
              onChange={(e) => onChange({ ...runtime, provider: e.target.value })}
              className="w-full rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 text-zinc-100 focus:border-indigo-500/60 focus:outline-none"
            >
              <option value="local-heuristic">Local Zero-Key Compiler (Offline Heuristic)</option>
              <option value="openai">OpenAI / OpenAI-Compatible (DeepSeek, OpenRouter)</option>
              <option value="anthropic">Anthropic (Claude)</option>
              <option value="gemini">Google Gemini</option>
              <option value="ollama">Local Ollama (100% Air-Gapped)</option>
            </select>
          </div>

          {runtime.provider !== "local-heuristic" && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1.5 block font-medium text-zinc-300">Model</label>
                  <input
                    type="text"
                    value={runtime.model}
                    onChange={(e) => onChange({ ...runtime, model: e.target.value })}
                    placeholder="gpt-4o-mini / qwen2.5:7b"
                    className="w-full rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 font-mono text-zinc-100 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block font-medium text-zinc-300">API Key (Session only)</label>
                  <input
                    type="password"
                    value={runtime.apiKey}
                    onChange={(e) => onChange({ ...runtime, apiKey: e.target.value })}
                    placeholder={runtime.provider === "ollama" ? "Not needed" : "sk-..."}
                    className="w-full rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 font-mono text-zinc-100 focus:outline-none"
                  />
                </div>
              </div>
              {(runtime.provider === "openai" || runtime.provider === "ollama") && (
                <div>
                  <label className="mb-1.5 block font-medium text-zinc-300">Custom Base URL (optional)</label>
                  <input
                    type="text"
                    value={runtime.baseUrl}
                    onChange={(e) => onChange({ ...runtime, baseUrl: e.target.value })}
                    placeholder={runtime.provider === "ollama" ? "http://localhost:11434" : "https://api.openai.com/v1"}
                    className="w-full rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 font-mono text-zinc-100 focus:outline-none"
                  />
                </div>
              )}
            </>
          )}

          <div className="border-t border-white/8 pt-4">
            <label className="mb-1.5 block font-medium text-zinc-300">Semantic Embedding Engine (Hybrid FTS5 + Vector RRF)</label>
            <div className="grid grid-cols-2 gap-3">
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
                <option value="local-hybrid">Local 384d Hybrid (Zero-Key)</option>
                <option value="ollama">Ollama Local Neural (Air-Gapped)</option>
                <option value="openai">OpenAI / Compatible Embeddings</option>
                <option value="gemini">Google Gemini Embeddings</option>
              </select>
              <input
                type="text"
                value={runtime.embeddingModel}
                onChange={(e) => onChange({ ...runtime, embeddingModel: e.target.value })}
                disabled={runtime.embeddingProvider === "local-hybrid"}
                placeholder="nomic-embed-text / bge-m3"
                className="rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 font-mono text-zinc-100 disabled:opacity-50 focus:outline-none"
              />
            </div>
          </div>

          <div className="border-t border-white/8 pt-4">
            <label className="mb-1.5 block font-medium text-zinc-300">Open or Create Local Obsidian/Markdown Vault</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={localDir}
                onChange={(e) => setLocalDir(e.target.value)}
                placeholder="/Users/you/my-obsidian-vault"
                className="flex-1 rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 font-mono text-zinc-100 focus:outline-none"
              />
              <select
                value={schema}
                onChange={(e) => setSchema(e.target.value as "personal" | "codebase")}
                className="rounded-xl border border-white/10 bg-zinc-900 px-2.5 py-2 text-zinc-200"
              >
                <option value="personal">Personal</option>
                <option value="codebase">Codebase</option>
              </select>
            </div>
            <button
              onClick={handleOpen}
              disabled={opening || !localDir.trim()}
              className="mt-2.5 w-full rounded-xl border border-indigo-500/40 bg-indigo-500/15 py-2 font-medium text-indigo-300 hover:bg-indigo-500/25 disabled:opacity-40"
            >
              {opening ? "Opening Vault..." : "Open Local Folder as Kolv Vault"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
