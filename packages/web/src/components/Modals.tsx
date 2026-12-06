import { useEffect, useState } from "react";
import { Check, Copy, Plug, Settings2, Terminal, Wifi, X } from "lucide-react";
import { api, toRuntimePayload, type RuntimeConfig } from "../api";
import { useI18n } from "../i18n";

export function McpModal({ vaultId, onClose }: { vaultId: string; onClose: () => void }) {
  const { t } = useI18n();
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
            {t("mcpModalTitle")}
          </div>
          <button onClick={onClose} className="rounded-lg p-1 text-zinc-400 hover:bg-white/5 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-1.5 text-xs text-zinc-400">{t("mcpModalDesc")}</p>

        {data && (
          <div className="mt-5 space-y-4">
            <div>
              <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-zinc-300">
                <span className="flex items-center gap-1.5">
                  <Terminal className="h-3.5 w-3.5 text-emerald-400" />
                  {t("claudeCodeCli")}
                </span>
                <button
                  onClick={() => copy("cli", data.claudeCodeCmd)}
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

            <div>
              <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-zinc-300">
                <span className="flex items-center gap-1.5">
                  {t("genericMcpConfig")}
                  <code className="rounded bg-white/8 px-1.5 py-0.5 text-[10px] text-indigo-300">mcp.json</code>
                </span>
                <button
                  onClick={() => copy("json", data.jsonConfig)}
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

            <div className="rounded-xl border border-white/8 bg-white/[0.02] p-3 text-[11px] text-zinc-400">
              <strong className="text-zinc-200">{t("mcpToolsLabel")}</strong>{" "}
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
  vaultId,
  runtime,
  onChange,
  onOpenLocalVault,
  onClose,
}: {
  vaultId: string;
  runtime: RuntimeConfig;
  onChange: (next: RuntimeConfig) => void;
  onOpenLocalVault: (dir: string, schema: "personal" | "codebase") => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [localDir, setLocalDir] = useState("");
  const [schema, setSchema] = useState<"personal" | "codebase">("personal");
  const [opening, setOpening] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  const needsApiKey =
    (runtime.provider !== "local-heuristic" && runtime.provider !== "ollama") ||
    runtime.embeddingProvider === "openai" ||
    runtime.embeddingProvider === "gemini";

  const needsBaseUrl =
    runtime.provider === "openai" ||
    runtime.provider === "anthropic" ||
    runtime.provider === "ollama" ||
    runtime.embeddingProvider === "openai" ||
    runtime.embeddingProvider === "ollama";

  const handleTest = async () => {
    if (!vaultId) return;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await api.testConnection(vaultId, toRuntimePayload(runtime));
      setTestResult({ ok: res.ok, message: res.message });
    } catch (err) {
      setTestResult({ ok: false, message: err instanceof Error ? err.message : String(err) });
    } finally {
      setTesting(false);
    }
  };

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
            {t("settingsModalTitle")}
          </div>
          <button onClick={onClose} className="rounded-lg p-1 text-zinc-400 hover:bg-white/5 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-4 text-xs">
          <div>
            <label className="mb-1.5 block font-medium text-zinc-300">{t("llmProviderLabel")}</label>
            <select
              value={runtime.provider}
              onChange={(e) => onChange({ ...runtime, provider: e.target.value })}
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
                  placeholder="gpt-4o-mini / qwen2.5:7b"
                  className="w-full rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 font-mono text-zinc-100 disabled:opacity-45 focus:outline-none"
                />
              </div>
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="font-medium text-zinc-300">{t("apiKeyLabel")}</label>
                  {runtime.apiKey && (
                    <button
                      type="button"
                      onClick={() => onChange({ ...runtime, apiKey: "" })}
                      className="text-[10px] text-rose-400 hover:text-rose-300"
                    >
                      {t("clearKeyBtn")}
                    </button>
                  )}
                </div>
                <input
                  type="password"
                  value={runtime.apiKey}
                  onChange={(e) => onChange({ ...runtime, apiKey: e.target.value })}
                  placeholder={needsApiKey ? "sk-..." : t("apiKeyNotNeeded")}
                  className="w-full rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 font-mono text-zinc-100 focus:outline-none"
                />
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
                placeholder={runtime.provider === "ollama" ? "http://localhost:11434" : "https://api.openai.com/v1"}
                className="w-full rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 font-mono text-zinc-100 focus:outline-none"
              />
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-zinc-500">{t("settingsSavedHint")}</span>
            <button
              type="button"
              onClick={() => void handleTest()}
              disabled={testing}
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
                <option value="local-hybrid">{t("optEmbedLocal")}</option>
                <option value="ollama">{t("optEmbedOllama")}</option>
                <option value="openai">{t("optEmbedOpenai")}</option>
                <option value="gemini">{t("optEmbedGemini")}</option>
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
            <label className="mb-1.5 block font-medium text-zinc-300">{t("openLocalVaultLabel")}</label>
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
                <option value="personal">{t("schemaPersonal")}</option>
                <option value="codebase">{t("schemaCodebase")}</option>
              </select>
            </div>
            <button
              onClick={handleOpen}
              disabled={opening || !localDir.trim()}
              className="mt-2.5 w-full rounded-xl border border-indigo-500/40 bg-indigo-500/15 py-2 font-medium text-indigo-300 hover:bg-indigo-500/25 disabled:opacity-40"
            >
              {opening ? t("openingVaultBtn") : t("openLocalVaultBtn")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
