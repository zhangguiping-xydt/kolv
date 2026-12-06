import { useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowUpRight, GitPullRequest, MousePointerClick, Sparkles } from "lucide-react";
import type { GraphNode, KnowledgeGraph } from "../api";
import { useI18n } from "../i18n";

interface SimNode extends GraphNode {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
}

const CATEGORY_COLORS: Record<string, string> = {
  Paradigms: "#818cf8",
  Architecture: "#818cf8",
  Critique: "#fb7185",
  Infrastructure: "#34d399",
  Modules: "#38bdf8",
  "Agent Infra": "#c084fc",
  "UX & Trust": "#fbbf24",
  Verification: "#f97316",
  Principles: "#2dd4bf",
  ADR: "#f59e0b",
  Gotchas: "#fb7185",
  Optimization: "#a78bfa",
  Concepts: "#60a5fa",
};

function colorFor(cat: string): string {
  return CATEGORY_COLORS[cat] ?? "#818cf8";
}

function wrapLabel(title: string, maxCharsPerLine = 22): string[] {
  if (title.length <= maxCharsPerLine) return [title];
  const words = title.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    if (!current) {
      current = w;
    } else if (current.length + 1 + w.length <= maxCharsPerLine) {
      current += " " + w;
    } else {
      lines.push(current);
      current = w;
      if (lines.length === 1 && current.length > maxCharsPerLine) {
        current = current.slice(0, maxCharsPerLine - 1) + "…";
        break;
      }
    }
  }
  if (current) {
    if (lines.length >= 2) {
      lines[1] = (lines[1] + " " + current).slice(0, maxCharsPerLine - 1) + "…";
    } else {
      lines.push(current);
    }
  }
  return lines.slice(0, 2);
}

export function GraphView({
  graph,
  onSelectPage,
  onOpenInbox,
}: {
  graph: KnowledgeGraph;
  onSelectPage: (slug: string) => void;
  onOpenInbox: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const simRef = useRef<SimNode[]>([]);
  const dragRef = useRef<{ node: SimNode | null; moved: boolean }>({ node: null, moved: false });
  const hoverRef = useRef<SimNode | null>(null);
  const [selected, setSelected] = useState<GraphNode | null>(null);
  const { t } = useI18n();

  useEffect(() => {
    setSelected(null);
  }, [graph.stats.pageCount, graph.nodes[0]?.id]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const dpr = window.devicePixelRatio || 1;
    let width = container.clientWidth;
    let height = container.clientHeight;

    const resize = () => {
      width = container.clientWidth;
      height = container.clientHeight;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    };
    resize();
    window.addEventListener("resize", resize);

    const existingPos = new Map(simRef.current.map((n) => [n.id, { x: n.x, y: n.y }]));
    const cx = width / 2;
    const cy = height / 2;
    const spreadX = Math.min(width * 0.34, 340);
    const spreadY = Math.min(height * 0.32, 230);

    const nodes: SimNode[] = graph.nodes.map((n, i) => {
      const prev = existingPos.get(n.id);
      const angle = (i / Math.max(1, graph.nodes.length)) * Math.PI * 2 - Math.PI / 2;
      const ring = i % 2 === 0 ? 1.0 : 0.72;
      return {
        ...n,
        x: prev ? prev.x : cx + Math.cos(angle) * spreadX * ring,
        y: prev ? prev.y : cy + Math.sin(angle) * spreadY * ring,
        vx: 0,
        vy: 0,
        radius: Math.min(19, 10 + n.degree * 1.5),
      };
    });
    simRef.current = nodes;
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));

    let animId = 0;
    let tick = 0;

    const step = () => {
      tick++;
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        // Gentle pull toward center
        a.vx += (width / 2 - a.x) * 0.0012;
        a.vy += (height / 2 - a.y) * 0.0014;

        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const distSq = dx * dx + dy * dy + 0.01;
          const dist = Math.sqrt(distSq);
          // Stronger repulsion to prevent label overlap
          const repulse = 12500 / distSq;
          const minDist = 175;
          const extra = dist < minDist ? (minDist - dist) * 0.035 : 0;
          const fx = (dx / dist) * (repulse + extra);
          const fy = (dy / dist) * (repulse + extra);
          a.vx -= fx;
          a.vy -= fy;
          b.vx += fx;
          b.vy += fy;
        }
      }

      for (const e of graph.edges) {
        const a = nodeMap.get(e.source);
        const b = nodeMap.get(e.target);
        if (!a || !b) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const ideal = 220;
        const force = (dist - ideal) * 0.0055;
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;
        a.vx += fx;
        a.vy += fy;
        b.vx -= fx;
        b.vy -= fy;
      }

      for (const n of nodes) {
        if (dragRef.current.node === n) {
          n.vx = 0;
          n.vy = 0;
          continue;
        }
        n.vx *= 0.84;
        n.vy *= 0.84;
        n.x = Math.max(105, Math.min(width - 105, n.x + n.vx));
        n.y = Math.max(92, Math.min(height - 128, n.y + n.vy));
      }

      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, width, height);

        // Subtle radial ambient center vignette
        const bgGrad = ctx.createRadialGradient(width / 2, height / 2, 40, width / 2, height / 2, Math.max(width, height) * 0.55);
        bgGrad.addColorStop(0, "rgba(99, 102, 241, 0.045)");
        bgGrad.addColorStop(1, "rgba(9, 9, 11, 0)");
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, width, height);

        // Dot grid background
        ctx.fillStyle = "rgba(255,255,255,0.045)";
        const gridStep = 32;
        for (let gx = 16; gx < width; gx += gridStep) {
          for (let gy = 16; gy < height; gy += gridStep) {
            ctx.fillRect(gx, gy, 1, 1);
          }
        }

        const hovered = hoverRef.current;
        const connectedToHover = new Set<string>();
        if (hovered) {
          connectedToHover.add(hovered.id);
          for (const e of graph.edges) {
            if (e.source === hovered.id) connectedToHover.add(e.target);
            if (e.target === hovered.id) connectedToHover.add(e.source);
          }
        }

        // Draw edges with improved idle legibility
        for (const e of graph.edges) {
          const a = nodeMap.get(e.source);
          const b = nodeMap.get(e.target);
          if (!a || !b) continue;
          const isHot = hovered && (e.source === hovered.id || e.target === hovered.id);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          const mx = (a.x + b.x) / 2 + (b.y - a.y) * 0.07;
          const my = (a.y + b.y) / 2 - (b.x - a.x) * 0.07;
          ctx.quadraticCurveTo(mx, my, b.x, b.y);
          ctx.strokeStyle = isHot
            ? "rgba(129, 140, 248, 0.8)"
            : hovered
              ? "rgba(255, 255, 255, 0.05)"
              : "rgba(161, 161, 170, 0.26)";
          ctx.lineWidth = isHot ? 2 : 1.15;
          ctx.stroke();
        }

        const pulse = (Math.sin(tick * 0.07) + 1) / 2;
        for (const n of nodes) {
          const color = colorFor(n.category);
          const dimmed = hovered && !connectedToHover.has(n.id);
          const isHovered = hovered?.id === n.id;

          if (n.hasContradiction || n.hasPendingProposal) {
            ctx.beginPath();
            ctx.arc(n.x, n.y, n.radius + 7 + pulse * 6, 0, Math.PI * 2);
            ctx.strokeStyle = n.hasContradiction
              ? `rgba(244, 63, 94, ${0.4 + pulse * 0.48})`
              : `rgba(251, 191, 36, ${0.3 + pulse * 0.38})`;
            ctx.lineWidth = 2;
            ctx.stroke();
          }

          const grad = ctx.createRadialGradient(n.x, n.y, 1, n.x, n.y, n.radius * 2.6);
          grad.addColorStop(0, dimmed ? "rgba(129,140,248,0.04)" : `${color}48`);
          grad.addColorStop(1, "rgba(0,0,0,0)");
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(n.x, n.y, n.radius * 2.6, 0, Math.PI * 2);
          ctx.fill();

          ctx.beginPath();
          ctx.arc(n.x, n.y, isHovered ? n.radius + 2.5 : n.radius, 0, Math.PI * 2);
          ctx.fillStyle = dimmed ? "rgba(63,63,70,0.45)" : color;
          ctx.fill();
          ctx.lineWidth = isHovered ? 2.5 : 1.5;
          ctx.strokeStyle = isHovered ? "#ffffff" : "rgba(9,9,11,0.9)";
          ctx.stroke();

          // Multi-line crisp label with subtle dark halo so edges never obscure text
          const labelLines = wrapLabel(n.title, 24);
          ctx.font = `${isHovered ? "600 12px" : "500 11.5px"} -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "top";
          const startY = n.y + n.radius + 9;
          labelLines.forEach((line, lineIdx) => {
            const ly = startY + lineIdx * 14;
            const tw = ctx.measureText(line).width;
            ctx.fillStyle = "rgba(9, 9, 11, 0.72)";
            ctx.beginPath();
            ctx.roundRect(n.x - tw / 2 - 5, ly - 1.5, tw + 10, 14, 4);
            ctx.fill();

            ctx.fillStyle = dimmed ? "rgba(161,161,170,0.3)" : isHovered ? "#ffffff" : "rgba(244,244,245,0.92)";
            ctx.fillText(line, n.x, ly);
          });
        }

        ctx.restore();
      }

      animId = requestAnimationFrame(step);
    };

    animId = requestAnimationFrame(step);

    const findNodeAt = (clientX: number, clientY: number): SimNode | null => {
      const rect = canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      for (let i = nodes.length - 1; i >= 0; i--) {
        const n = nodes[i];
        const dx = x - n.x;
        const dy = y - n.y;
        if (dx * dx + dy * dy <= (n.radius + 10) * (n.radius + 10)) return n;
      }
      return null;
    };

    const onDown = (e: MouseEvent) => {
      const hit = findNodeAt(e.clientX, e.clientY);
      dragRef.current = { node: hit, moved: false };
    };
    const onMove = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      if (dragRef.current.node) {
        dragRef.current.node.x = e.clientX - rect.left;
        dragRef.current.node.y = e.clientY - rect.top;
        dragRef.current.moved = true;
      } else {
        const hit = findNodeAt(e.clientX, e.clientY);
        hoverRef.current = hit;
        canvas.style.cursor = hit ? "pointer" : "default";
      }
    };
    const onUp = () => {
      if (dragRef.current.node && !dragRef.current.moved) {
        setSelected(dragRef.current.node);
      }
      dragRef.current = { node: null, moved: false };
    };

    canvas.addEventListener("mousedown", onDown);
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener("resize", resize);
      canvas.removeEventListener("mousedown", onDown);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [graph]);

  const categories = Array.from(new Set(graph.nodes.map((n) => n.category)));
  const contraLabel =
    graph.stats.contradictionCount === 1
      ? t("contradictionAlertSingular")
      : t("contradictionAlertPlural", { n: graph.stats.contradictionCount });

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden bg-[#09090b]">
      <canvas ref={canvasRef} className="block h-full w-full" />

      {/* Top-Left Floating HUD */}
      <div className="pointer-events-none absolute top-4 left-4 flex flex-wrap items-center gap-2">
        <div className="pointer-events-auto flex items-center gap-3 rounded-xl border border-white/10 bg-zinc-950/85 px-3.5 py-2 text-xs backdrop-blur-md">
          <span className="flex items-center gap-1.5 font-medium text-zinc-200">
            <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
            {graph.stats.pageCount} {t("nodes")}
          </span>
          <span className="text-zinc-700">|</span>
          <span className="text-zinc-400">
            {graph.stats.edgeCount} {t("wikilinks")}
          </span>
          <span className="text-zinc-700">|</span>
          <span className="text-zinc-400">
            {graph.stats.citationCount} {t("citations")}
          </span>
        </div>

        {graph.stats.contradictionCount > 0 && (
          <button
            onClick={onOpenInbox}
            className="pointer-events-auto flex items-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/15 px-3 py-2 text-xs font-medium text-rose-300 backdrop-blur-md transition hover:bg-rose-500/25"
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            {contraLabel}
          </button>
        )}
      </div>

      {/* Bottom-Left Category Legend (never overlapped by Top-Right Inspector) */}
      <div className="pointer-events-none absolute right-52 bottom-4 left-4 flex flex-wrap gap-2">
        {categories.map((cat) => (
          <div
            key={cat}
            className="flex items-center gap-1.5 rounded-lg border border-white/8 bg-zinc-950/85 px-2.5 py-1 text-[11px] text-zinc-400 backdrop-blur-sm"
          >
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: colorFor(cat) }} />
            {cat}
          </div>
        ))}
      </div>

      {/* Bottom-Right Subtle Discovery Hint */}
      <div className="pointer-events-none absolute right-4 bottom-4 hidden items-center gap-1.5 rounded-lg border border-white/8 bg-zinc-950/80 px-2.5 py-1 text-[11px] text-zinc-500 backdrop-blur-sm sm:flex">
        <MousePointerClick className="h-3 w-3 text-indigo-400" />
        {t("graphHint")}
      </div>

      {/* Top-Right Selected Node Inspector */}
      {selected && (
        <div className="absolute top-4 right-5 w-80 rounded-2xl border border-white/12 bg-zinc-950/94 p-4 shadow-2xl backdrop-blur-xl">
          <div className="flex items-start justify-between gap-2">
            <div>
              <span
                className="inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-medium"
                style={{ backgroundColor: `${colorFor(selected.category)}22`, color: colorFor(selected.category) }}
              >
                {selected.category}
              </span>
              <h3 className="mt-2 text-sm font-semibold text-zinc-100">{selected.title}</h3>
            </div>
            <button
              onClick={() => setSelected(null)}
              className="rounded-md px-1.5 py-0.5 text-xs text-zinc-500 hover:bg-white/5 hover:text-zinc-200"
            >
              ✕
            </button>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-zinc-400">{selected.summary}</p>

          {selected.hasContradiction && (
            <div className="mt-3 flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-2 text-[11px] text-rose-300">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              {t("pendingContradictionOnNode")}
            </div>
          )}

          <div className="mt-3 flex flex-wrap gap-1.5">
            {selected.tags.map((tag) => (
              <span key={tag} className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                #{tag}
              </span>
            ))}
          </div>

          <div className="mt-4 flex gap-2">
            <button
              onClick={() => onSelectPage(selected.slug)}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-indigo-400"
            >
              {t("openWikiEntry")}
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
            {selected.hasPendingProposal && (
              <button
                onClick={onOpenInbox}
                className="flex items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-500/20"
              >
                <GitPullRequest className="h-3.5 w-3.5" />
                {t("diffBtn")}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
