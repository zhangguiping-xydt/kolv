import { useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowUpRight, GitPullRequest, Sparkles } from "lucide-react";
import type { GraphNode, KnowledgeGraph } from "../api";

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

    // Initialize node positions in a clean golden-angle spiral
    const existingPos = new Map(simRef.current.map((n) => [n.id, { x: n.x, y: n.y }]));
    const cx = width / 2;
    const cy = height / 2;
    const spread = Math.min(width, height) * 0.28;

    const nodes: SimNode[] = graph.nodes.map((n, i) => {
      const prev = existingPos.get(n.id);
      const angle = i * 2.39996;
      const r = spread * Math.sqrt((i + 1) / Math.max(1, graph.nodes.length));
      return {
        ...n,
        x: prev ? prev.x : cx + Math.cos(angle) * r,
        y: prev ? prev.y : cy + Math.sin(angle) * r,
        vx: 0,
        vy: 0,
        radius: Math.min(20, 9 + n.degree * 1.8),
      };
    });
    simRef.current = nodes;
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));

    let animId = 0;
    let tick = 0;

    const step = () => {
      tick++;
      // Physics forces
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        // Gentle pull to center
        a.vx += (width / 2 - a.x) * 0.0016;
        a.vy += (height / 2 - a.y) * 0.0016;

        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const distSq = dx * dx + dy * dy + 0.01;
          const dist = Math.sqrt(distSq);
          const repulse = 5200 / distSq;
          const fx = (dx / dist) * repulse;
          const fy = (dy / dist) * repulse;
          a.vx -= fx;
          a.vy -= fy;
          b.vx += fx;
          b.vy += fy;
        }
      }

      // Edge springs
      for (const e of graph.edges) {
        const a = nodeMap.get(e.source);
        const b = nodeMap.get(e.target);
        if (!a || !b) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const ideal = 165;
        const force = (dist - ideal) * 0.007;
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
        n.vx *= 0.86;
        n.vy *= 0.86;
        n.x = Math.max(60, Math.min(width - 60, n.x + n.vx));
        n.y = Math.max(60, Math.min(height - 60, n.y + n.vy));
      }

      // Draw
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, width, height);

        // Subtle dot grid background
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

        // Draw edges
        for (const e of graph.edges) {
          const a = nodeMap.get(e.source);
          const b = nodeMap.get(e.target);
          if (!a || !b) continue;
          const isHot = hovered && (e.source === hovered.id || e.target === hovered.id);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          const mx = (a.x + b.x) / 2 + (b.y - a.y) * 0.08;
          const my = (a.y + b.y) / 2 - (b.x - a.x) * 0.08;
          ctx.quadraticCurveTo(mx, my, b.x, b.y);
          ctx.strokeStyle = isHot
            ? "rgba(129, 140, 248, 0.72)"
            : hovered
              ? "rgba(255, 255, 255, 0.04)"
              : "rgba(148, 163, 184, 0.18)";
          ctx.lineWidth = isHot ? 1.8 : 1;
          ctx.stroke();
        }

        // Draw nodes
        const pulse = (Math.sin(tick * 0.07) + 1) / 2;
        for (const n of nodes) {
          const color = colorFor(n.category);
          const dimmed = hovered && !connectedToHover.has(n.id);
          const isHovered = hovered?.id === n.id;

          // Pulsing alert halo for contradictions or pending proposals
          if (n.hasContradiction || n.hasPendingProposal) {
            ctx.beginPath();
            ctx.arc(n.x, n.y, n.radius + 7 + pulse * 6, 0, Math.PI * 2);
            ctx.strokeStyle = n.hasContradiction
              ? `rgba(244, 63, 94, ${0.35 + pulse * 0.45})`
              : `rgba(251, 191, 36, ${0.28 + pulse * 0.35})`;
            ctx.lineWidth = 2;
            ctx.stroke();
          }

          // Ambient glow
          const grad = ctx.createRadialGradient(n.x, n.y, 1, n.x, n.y, n.radius * 2.4);
          grad.addColorStop(0, dimmed ? "rgba(129,140,248,0.05)" : `${color}44`);
          grad.addColorStop(1, "rgba(0,0,0,0)");
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(n.x, n.y, n.radius * 2.4, 0, Math.PI * 2);
          ctx.fill();

          // Core circle
          ctx.beginPath();
          ctx.arc(n.x, n.y, isHovered ? n.radius + 2 : n.radius, 0, Math.PI * 2);
          ctx.fillStyle = dimmed ? "rgba(63,63,70,0.45)" : color;
          ctx.fill();
          ctx.lineWidth = isHovered ? 2.5 : 1.5;
          ctx.strokeStyle = isHovered ? "#ffffff" : "rgba(9,9,11,0.85)";
          ctx.stroke();

          // Label
          ctx.font = `${isHovered ? "600 12px" : "500 11px"} -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
          ctx.textAlign = "center";
          ctx.fillStyle = dimmed ? "rgba(161,161,170,0.28)" : isHovered ? "#ffffff" : "rgba(228,228,231,0.88)";
          const shortTitle = n.title.length > 26 ? n.title.slice(0, 24) + "…" : n.title;
          ctx.fillText(shortTitle, n.x, n.y + n.radius + 16);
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
        if (dx * dx + dy * dy <= (n.radius + 8) * (n.radius + 8)) return n;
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

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden bg-[#09090b]">
      <canvas ref={canvasRef} className="block h-full w-full" />

      {/* Top-Left Floating HUD */}
      <div className="pointer-events-none absolute top-4 left-4 flex flex-wrap items-center gap-2">
        <div className="pointer-events-auto flex items-center gap-3 rounded-xl border border-white/10 bg-zinc-950/85 px-3.5 py-2 text-xs backdrop-blur-md">
          <span className="flex items-center gap-1.5 font-medium text-zinc-200">
            <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
            {graph.stats.pageCount} Nodes
          </span>
          <span className="text-zinc-700">|</span>
          <span className="text-zinc-400">{graph.stats.edgeCount} Wikilinks</span>
          <span className="text-zinc-700">|</span>
          <span className="text-zinc-400">{graph.stats.citationCount} Citations</span>
        </div>

        {graph.stats.contradictionCount > 0 && (
          <button
            onClick={onOpenInbox}
            className="pointer-events-auto flex items-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/15 px-3 py-2 text-xs font-medium text-rose-300 backdrop-blur-md transition hover:bg-rose-500/25"
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            {graph.stats.contradictionCount} Contradiction Alert · Review Diff
          </button>
        )}
      </div>

      {/* Bottom-Left Category Legend */}
      <div className="pointer-events-none absolute bottom-4 left-4 flex flex-wrap gap-2">
        {categories.map((cat) => (
          <div
            key={cat}
            className="flex items-center gap-1.5 rounded-lg border border-white/8 bg-zinc-950/80 px-2.5 py-1 text-[11px] text-zinc-400 backdrop-blur-sm"
          >
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: colorFor(cat) }} />
            {cat}
          </div>
        ))}
      </div>

      {/* Right Selected Node Inspector */}
      {selected && (
        <div className="absolute right-5 bottom-5 w-80 rounded-2xl border border-white/12 bg-zinc-950/92 p-4 shadow-2xl backdrop-blur-xl">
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
              Pending contradiction detected on this node.
            </div>
          )}

          <div className="mt-3 flex flex-wrap gap-1.5">
            {selected.tags.map((t) => (
              <span key={t} className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                #{t}
              </span>
            ))}
          </div>

          <div className="mt-4 flex gap-2">
            <button
              onClick={() => onSelectPage(selected.slug)}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-indigo-400"
            >
              Open Wiki Entry
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
            {selected.hasPendingProposal && (
              <button
                onClick={onOpenInbox}
                className="flex items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-500/20"
              >
                <GitPullRequest className="h-3.5 w-3.5" />
                Diff
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
