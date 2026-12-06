import { useEffect, useId, useRef, useState } from "react";
import { Check, Code2, Copy, Download, Eye, ZoomIn, ZoomOut } from "lucide-react";
import { useI18n } from "../i18n";

type MermaidApi = typeof import("mermaid")["default"];
let mermaidPromise: Promise<MermaidApi> | null = null;

function loadMermaid(): Promise<MermaidApi> {
  if (!mermaidPromise) {
    mermaidPromise = import("mermaid").then(({ default: mermaid }) => {
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        suppressErrorRendering: true,
        htmlLabels: false,
        // Lock down directive overrides so untrusted compiled Markdown cannot inject themeCSS/fontFamily/htmlLabels
        secure: [
          "secure",
          "securityLevel",
          "startOnLoad",
          "maxTextSize",
          "maxEdges",
          "suppressErrorRendering",
          "themeCSS",
          "fontFamily",
          "altFontFamily",
          "htmlLabels",
        ],
        theme: "base",
        flowchart: {
          diagramPadding: 20,
          padding: 18,
          useMaxWidth: false,
        },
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
      return mermaid;
    });
  }
  return mermaidPromise;
}

function stripUnsafeCssUrls(css: string): string {
  // Strip CSS comments first, then allowlist ONLY internal SVG fragment refs `url(#...)`
  // so hex escapes (`\68ttps://`), HTML entities, `data:`, `//`, or `http(s):` can never trigger fetches.
  const noComments = css.replace(/\/\*[\s\S]*?\*\//g, "");
  return noComments
    .replace(/@import\b[^;]*;?/gi, "")
    .replace(/image-set\s*\([^)]*\)/gi, "none")
    .replace(/url\s*\(\s*([^)]*)\)/gi, (_full, rawArg: string) => {
      const inner = rawArg.trim().replace(/^['"]|['"]$/g, "").trim();
      return /^#[A-Za-z0-9_.:-]+$/.test(inner) ? `url(${inner})` : "none";
    });
}

/**
 * Strips any external `url(http...)` / `@import` / `image-set(...)` directives inside SVG
 * `<style>` blocks AND inline `style="..."` attributes so compiled Mermaid diagrams can
 * never trigger outbound network requests or CSS exfiltration.
 */
function sanitizeMermaidSvg(rawSvg: string): string {
  const withoutStyleBlocks = rawSvg.replace(
    /(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi,
    (_full, open: string, css: string, close: string) => `${open}${stripUnsafeCssUrls(css)}${close}`
  );
  return withoutStyleBlocks.replace(
    /\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi,
    (_full, dbl: string | undefined, sgl: string | undefined) => {
      const rawStyle = dbl ?? sgl ?? "";
      const cleaned = stripUnsafeCssUrls(rawStyle);
      return `style="${cleaned.replace(/"/g, "&quot;")}"`;
    }
  );
}

export function MermaidDiagram({ code }: { code: string }) {
  const { t } = useI18n();
  const reactId = useId().replace(/:/g, "");
  const [svg, setSvg] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [showSource, setShowSource] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    setError(null);
    setSvg("");

    const renderId = `kolv_mermaid_${reactId}_${Math.random().toString(36).slice(2, 7)}`;
    const cleanupOrphan = () => {
      document.getElementById(`d${renderId}`)?.remove();
    };

    loadMermaid()
      .then((mermaid) => {
        if (!active) return;
        return mermaid.render(renderId, code.trim());
      })
      .then((result) => {
        if (active && result) setSvg(sanitizeMermaidSvg(result.svg));
      })
      .catch((err) => {
        cleanupOrphan();
        if (active) {
          setSvg("");
          setError(err instanceof Error ? err.message : String(err));
        }
      });

    return () => {
      active = false;
      cleanupOrphan();
    };
  }, [code, reactId]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopy = async () => {
    try {
      if (!navigator.clipboard?.writeText) return;
      await navigator.clipboard.writeText(code);
      setCopied(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard denied or unavailable
    }
  };

  const handleDownload = () => {
    if (!svg || error) return;
    const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "kolv-architecture.svg";
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Defer revoke so Safari/Firefox can start the async download before the blob URL disappears
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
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
            onClick={() => void handleCopy()}
            className="flex items-center gap-1 rounded-md px-2 py-0.5 text-zinc-300 hover:bg-white/8 hover:text-white"
          >
            {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
            {copied ? t("copied") : t("copy")}
          </button>
          {svg && !error && (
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
              className="mx-auto block transition-all duration-150 [&_svg]:mx-auto [&_svg]:block [&_svg]:h-auto [&_svg]:w-full [&_svg]:max-w-none"
              style={{ width: `${Math.round(zoom * 100)}%`, minWidth: zoom > 1 ? `${Math.round(zoom * 100)}%` : undefined }}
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
