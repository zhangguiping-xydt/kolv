import { useEffect, useId, useState } from "react";
import mermaid from "mermaid";
import { Check, Code2, Copy, Download, Eye, ZoomIn, ZoomOut } from "lucide-react";
import { useI18n } from "../i18n";

let mermaidInitialized = false;

function ensureMermaidInit() {
  if (mermaidInitialized) return;
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    theme: "base",
    fontFamily: '-apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif',
    themeVariables: {
      darkMode: true,
      background: "#0c0c12",
      primaryColor: "#171726",
      primaryTextColor: "#f4f4f5",
      primaryBorderColor: "#818cf8",
      secondaryColor: "#121f1c",
      secondaryTextColor: "#d1fae5",
      secondaryBorderColor: "#34d399",
      tertiaryColor: "#1f1629",
      tertiaryTextColor: "#e9d5ff",
      tertiaryBorderColor: "#c084fc",
      lineColor: "#94a3b8",
      textColor: "#e4e4e7",
      clusterBkg: "#101018",
      clusterBorder: "#4f46e5",
      edgeLabelBackground: "#09090d",
      actorBkg: "#171726",
      actorBorder: "#818cf8",
      actorTextColor: "#f4f4f5",
      actorLineColor: "#52525b",
      signalColor: "#a5b4fc",
      signalTextColor: "#e4e4e7",
    },
  });
  mermaidInitialized = true;
}

export function MermaidDiagram({ code }: { code: string }) {
  const { t } = useI18n();
  const reactId = useId().replace(/:/g, "");
  const [svg, setSvg] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [showSource, setShowSource] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    ensureMermaidInit();
    setError(null);

    const renderId = `kolv_mermaid_${reactId}_${Math.random().toString(36).slice(2, 7)}`;
    mermaid
      .render(renderId, code.trim())
      .then(({ svg: rendered }) => {
        if (active) setSvg(rendered);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : String(err));
      });

    return () => {
      active = false;
    };
  }, [code, reactId]);

  const handleCopy = () => {
    void navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleDownload = () => {
    if (!svg) return;
    const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "kolv-architecture.svg";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="my-4 overflow-hidden rounded-2xl border border-indigo-500/25 bg-[#0c0c12] shadow-xl shadow-black/30">
      {/* Diagram Toolbar */}
      <div className="flex items-center justify-between border-b border-white/8 bg-white/[0.025] px-3.5 py-2 text-[11px]">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-indigo-400" />
          <span className="font-mono font-medium text-indigo-200">{t("mermaidTitle")}</span>
        </div>
        <div className="flex items-center gap-1">
          {!showSource && !error && (
            <>
              <button
                onClick={() => setZoom((z) => Math.max(0.65, Number((z - 0.15).toFixed(2))))}
                title={t("zoomOut")}
                className="rounded-md p-1 text-zinc-400 hover:bg-white/8 hover:text-white"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => setZoom(1)}
                title={t("resetZoom")}
                className="rounded-md px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 hover:bg-white/8 hover:text-white"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                onClick={() => setZoom((z) => Math.min(1.8, Number((z + 0.15).toFixed(2))))}
                title={t("zoomIn")}
                className="rounded-md p-1 text-zinc-400 hover:bg-white/8 hover:text-white"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <span className="mx-1 text-zinc-700">|</span>
            </>
          )}
          <button
            onClick={() => setShowSource((s) => !s)}
            className="flex items-center gap-1 rounded-md px-2 py-0.5 text-zinc-300 hover:bg-white/8 hover:text-white"
          >
            {showSource ? <Eye className="h-3 w-3" /> : <Code2 className="h-3 w-3" />}
            {showSource ? t("diagram") : t("code")}
          </button>
          <button
            onClick={handleCopy}
            className="flex items-center gap-1 rounded-md px-2 py-0.5 text-zinc-300 hover:bg-white/8 hover:text-white"
          >
            {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
            {copied ? t("copied") : t("copy")}
          </button>
          {svg && (
            <button
              onClick={handleDownload}
              title={t("downloadSvg")}
              className="rounded-md p-1 text-zinc-400 hover:bg-white/8 hover:text-white"
            >
              <Download className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Body */}
      {showSource || error ? (
        <div className="p-4">
          {error && (
            <div className="mb-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-300">
              Mermaid syntax fallback: {error}
            </div>
          )}
          <pre className="overflow-x-auto font-mono text-xs leading-6 text-zinc-300">{code}</pre>
        </div>
      ) : (
        <div className="overflow-auto p-5">
          {svg ? (
            <div
              className="mx-auto flex justify-center transition-transform duration-150 [&_svg]:max-w-full [&_svg]:h-auto"
              style={{ transform: `scale(${zoom})`, transformOrigin: "top center" }}
              dangerouslySetInnerHTML={{ __html: svg }}
            />
          ) : (
            <div className="py-8 text-center font-mono text-xs text-zinc-500">{t("renderingMermaid")}</div>
          )}
        </div>
      )}
    </div>
  );
}
