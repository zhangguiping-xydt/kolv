import { useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowUpRight, GitPullRequest, MousePointerClick, Sparkles } from "lucide-react";
import type { GraphNode, KnowledgeGraph } from "../api";
import { localizeCategory, useI18n } from "../i18n";

interface SimNode extends GraphNode {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
}

const CATEGORY_COLORS: Record<string, string> = {
  Paradigms: "#818cf8",
  范式演进: "#818cf8",
  Architecture: "#818cf8",
  架构总览: "#818cf8",
  Critique: "#fb7185",
  痛点剖析: "#fb7185",
  Infrastructure: "#34d399",
  基础设施: "#34d399",
  Modules: "#38bdf8",
  核心模块: "#38bdf8",
  "Agent Infra": "#c084fc",
  "Agent 协议": "#c084fc",
  "UX & Trust": "#fbbf24",
  交互与信任: "#fbbf24",
  Verification: "#f97316",
  矛盾验证: "#f97316",
  Principles: "#2dd4bf",
  设计原则: "#2dd4bf",
  ADR: "#f59e0b",
  "架构决策 (ADR)": "#f59e0b",
  Gotchas: "#fb7185",
  踩坑记录: "#fb7185",
  Optimization: "#a78bfa",
  性能优化: "#a78bfa",
  Concepts: "#60a5fa",
  核心概念: "#60a5fa",
  Onboarding: "#34d399",
  快速上手: "#34d399",
  知识词条: "#60a5fa",
};

function colorFor(cat: string): string {
  return CATEGORY_COLORS[cat] ?? "#818cf8";
}

function charDisplayWidth(ch: string): number {
  return /[\u3000-\u9fff\uff00-\uffef]/.test(ch) ? 2 : 1;
}

function truncateDisplay(s: string, maxUnits: number): string {
  let out = "";
  let units = 0;
  for (const ch of s) {
    const w = charDisplayWidth(ch);
    if (units + w > maxUnits - 1) return out + "…";
    out += ch;
    units += w;
  }
  return out;
}

/**
 * Wraps labels up to 2 lines, handling both whitespace-separated English words
 * and unbroken CJK / long camelCase strings without overflowing node spacing.
 */
function wrapLabel(title: string, maxUnitsPerLine = 22): string[] {
  const lines: string[] = [];
  let current = "";
  let currentUnits = 0;

  const pushCharByChar = (token: string) => {
    for (const ch of token) {
      const w = charDisplayWidth(ch);
      if (currentUnits + w > maxUnitsPerLine && current) {
        lines.push(current);
        if (lines.length >= 2) {
          lines[1] = truncateDisplay(lines[1], maxUnitsPerLine);
          return false;
        }
        current = ch;
        currentUnits = w;
      } else {
        current += ch;
        currentUnits += w;
      }
    }
    return true;
  };

  // Prefer breaking at whitespace, Chinese colon, or hyphen boundaries before character-level splits
  const tokens = title.split(/(\s+|(?<=：)|(?<=-))/).filter(Boolean);
  for (const tok of tokens) {
    if (/^\s+$/.test(tok)) {
      if (current && currentUnits + 1 <= maxUnitsPerLine) {
        current += " ";
        currentUnits += 1;
      }
      continue;
    }
    let tokUnits = 0;
    for (const ch of tok) tokUnits += charDisplayWidth(ch);

    if (!current && tokUnits > maxUnitsPerLine) {
      if (!pushCharByChar(tok)) return lines.slice(0, 2);
      continue;
    }
    if (currentUnits + tokUnits <= maxUnitsPerLine) {
      current += tok;
      currentUnits += tokUnits;
    } else if (lines.length === 0) {
      if (current.trim()) lines.push(current.trim());
      current = "";
      currentUnits = 0;
      if (tokUnits > maxUnitsPerLine) {
        if (!pushCharByChar(tok)) return lines.slice(0, 2);
      } else {
        current = tok;
        currentUnits = tokUnits;
      }
    } else {
      current = truncateDisplay(current.trim() + " " + tok, maxUnitsPerLine);
      lines.push(current);
      return lines.slice(0, 2);
    }
  }
  if (current.trim() && lines.length < 2) {
    lines.push(current.trim());
  }
  return lines.slice(0, 2);
}

export function GraphView({
  graph,
  recentSlugs = [],
  liveCompileStatus,
  onSelectPage,
  onOpenInbox,
}: {
  graph: KnowledgeGraph;
  recentSlugs?: string[];
  liveCompileStatus?: { message: string; progress: number } | null;
  onSelectPage: (slug: string) => void;
  onOpenInbox: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const simRef = useRef<SimNode[]>([]);
  const dragRef = useRef<{ node: SimNode | null; moved: boolean; startX: number; startY: number }>({
    node: null,
    moved: false,
    startX: 0,
    startY: 0,
  });
  const hoverRef = useRef<SimNode | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { t, locale } = useI18n();

  // Derive selected node live from current graph so Inspector never shows stale/deleted/wrong-vault metadata
  const selected = selectedId ? graph.nodes.find((n) => n.id === selectedId) ?? null : null;

  const recentKey = recentSlugs.join(",");
  useEffect(() => {
    if (recentSlugs.length > 0 && graph.nodes.some((n) => n.id === recentSlugs[0])) {
      setSelectedId(recentSlugs[0]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recentKey]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const recentSet = new Set(recentSlugs);

    // Reset interaction refs on graph updates so detached SimNodes are never referenced
    hoverRef.current = null;
    dragRef.current = { node: null, moved: false, startX: 0, startY: 0 };

    let dpr = window.devicePixelRatio || 1;
    let width = Math.max(1, container.clientWidth);
    let height = Math.max(1, container.clientHeight);
    let bgCache: HTMLCanvasElement | null = null;

    const rebuildBgCache = () => {
      const off = document.createElement("canvas");
      off.width = Math.max(1, Math.round(width * dpr));
      off.height = Math.max(1, Math.round(height * dpr));
      const bctx = off.getContext("2d");
      if (bctx) {
        bctx.scale(dpr, dpr);
        const bgGrad = bctx.createRadialGradient(
          width / 2,
          height / 2,
          40,
          width / 2,
          height / 2,
          Math.max(width, height) * 0.55
        );
        bgGrad.addColorStop(0, "rgba(99, 102, 241, 0.045)");
        bgGrad.addColorStop(1, "rgba(9, 9, 11, 0)");
        bctx.fillStyle = bgGrad;
        bctx.fillRect(0, 0, width, height);

        bctx.fillStyle = "rgba(255,255,255,0.045)";
        const gridStep = 32;
        for (let gx = 16; gx < width; gx += gridStep) {
          for (let gy = 16; gy < height; gy += gridStep) {
            bctx.fillRect(gx, gy, 1, 1);
          }
        }
      }
      bgCache = off;
    };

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
    const hasPulsingNodes = nodes.some((n) => n.hasContradiction || n.hasPendingProposal || recentSet.has(n.id));

    let animId = 0;
    let running = false;
    let tick = 0;
    let idleFrames = 0;

    const clampCoord = (x: number, y: number) => {
      const padX = Math.min(105, Math.max(24, width * 0.2));
      const padTop = Math.min(92, Math.max(24, height * 0.18));
      const padBot = Math.min(128, Math.max(36, height * 0.22));
      return {
        x: Math.max(padX, Math.min(Math.max(padX, width - padX), x)),
        y: Math.max(padTop, Math.min(Math.max(padTop, height - padBot), y)),
      };
    };

    const wake = () => {
      idleFrames = 0;
      if (!running) {
        running = true;
        animId = requestAnimationFrame(step);
      }
    };

    const resize = () => {
      dpr = window.devicePixelRatio || 1;
      width = Math.max(1, container.clientWidth);
      height = Math.max(1, container.clientHeight);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      rebuildBgCache();
      wake();
    };

    const step = () => {
      tick++;
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        a.vx += (width / 2 - a.x) * 0.0012;
        a.vy += (height / 2 - a.y) * 0.0014;

        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          let dx = b.x - a.x;
          let dy = b.y - a.y;
          // Deterministic separation on exact overlap so nodes never fuse permanently
          if (dx === 0 && dy === 0) {
            const angle = ((i * 31 + j * 17) % 360) * (Math.PI / 180);
            dx = Math.cos(angle) * 2;
            dy = Math.sin(angle) * 2;
          }
          // Floor distSq at 400 (20px) to prevent velocity explosion on near-overlap
          const rawDistSq = dx * dx + dy * dy;
          const distSq = Math.max(rawDistSq, 400);
          const dist = Math.sqrt(distSq);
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

      let kineticEnergy = 0;
      const maxSpeed = 16;
      for (const n of nodes) {
        if (dragRef.current.node === n) {
          n.vx = 0;
          n.vy = 0;
          continue;
        }
        n.vx = Math.max(-maxSpeed, Math.min(maxSpeed, n.vx * 0.84));
        n.vy = Math.max(-maxSpeed, Math.min(maxSpeed, n.vy * 0.84));
        kineticEnergy += n.vx * n.vx + n.vy * n.vy;
        const clamped = clampCoord(n.x + n.vx, n.y + n.vy);
        n.x = clamped.x;
        n.y = clamped.y;
      }

      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        if (bgCache) {
          ctx.drawImage(bgCache, 0, 0);
        }
        ctx.scale(dpr, dpr);

        const hovered = hoverRef.current;
        const connectedToHover = new Set<string>();
        if (hovered) {
          connectedToHover.add(hovered.id);
          for (const e of graph.edges) {
            if (e.source === hovered.id) connectedToHover.add(e.target);
            if (e.target === hovered.id) connectedToHover.add(e.source);
          }
        }

        for (const e of graph.edges) {
          const a = nodeMap.get(e.source);
          const b = nodeMap.get(e.target);
          if (!a || !b) continue;
          const isHot = hovered && (e.source === hovered.id || e.target === hovered.id);
          const isRecentEdge = recentSet.has(e.source) || recentSet.has(e.target);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          const mx = (a.x + b.x) / 2 + (b.y - a.y) * 0.07;
          const my = (a.y + b.y) / 2 - (b.x - a.x) * 0.07;
          ctx.quadraticCurveTo(mx, my, b.x, b.y);
          ctx.strokeStyle = isHot
            ? "rgba(129, 140, 248, 0.85)"
            : isRecentEdge
              ? "rgba(52, 211, 153, 0.65)"
              : hovered
                ? "rgba(255, 255, 255, 0.05)"
                : "rgba(161, 161, 170, 0.26)";
          ctx.lineWidth = isHot || isRecentEdge ? 2 : 1.15;
          ctx.stroke();
        }

        const pulse = (Math.sin(tick * 0.07) + 1) / 2;
        for (const n of nodes) {
          const color = colorFor(n.category);
          const dimmed = hovered && !connectedToHover.has(n.id);
          const isHovered = hovered?.id === n.id;
          const isRecent = recentSet.has(n.id);

          if (n.hasContradiction || n.hasPendingProposal || isRecent) {
            ctx.beginPath();
            ctx.arc(n.x, n.y, n.radius + 7 + pulse * 7, 0, Math.PI * 2);
            ctx.strokeStyle = n.hasContradiction
              ? `rgba(244, 63, 94, ${0.4 + pulse * 0.48})`
              : isRecent
                ? `rgba(52, 211, 153, ${0.45 + pulse * 0.48})`
                : `rgba(251, 191, 36, ${0.3 + pulse * 0.38})`;
            ctx.lineWidth = isRecent ? 2.4 : 2;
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

      // Pause RAF when settled and no pulsing alerts/active drag to avoid idle CPU/GPU drain
      if (!dragRef.current.node && !hasPulsingNodes && kineticEnergy < 0.04) {
        idleFrames++;
        if (idleFrames > 45) {
          running = false;
          return;
        }
      } else {
        idleFrames = 0;
      }

      animId = requestAnimationFrame(step);
    };

    // Call resize() AFTER `step` is initialized to avoid TDZ ReferenceError
    resize();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    ro?.observe(container);
    window.addEventListener("resize", resize);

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
      // Ignore right-click / middle-click so context menus never leave a stuck drag
      if (e.button !== 0) return;
      const hit = findNodeAt(e.clientX, e.clientY);
      dragRef.current = { node: hit, moved: false, startX: e.clientX, startY: e.clientY };
      if (hit) wake();
    };
    const onMove = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      if (dragRef.current.node) {
        const dx = e.clientX - dragRef.current.startX;
        const dy = e.clientY - dragRef.current.startY;
        if (!dragRef.current.moved && dx * dx + dy * dy >= 25) {
          dragRef.current.moved = true;
        }
        if (dragRef.current.moved) {
          const clamped = clampCoord(e.clientX - rect.left, e.clientY - rect.top);
          dragRef.current.node.x = clamped.x;
          dragRef.current.node.y = clamped.y;
          wake();
        }
      } else {
        const hit = findNodeAt(e.clientX, e.clientY);
        if (hit !== hoverRef.current) {
          hoverRef.current = hit;
          canvas.style.cursor = hit ? "pointer" : "default";
          wake();
        }
      }
    };
    const onUp = () => {
      if (dragRef.current.node && !dragRef.current.moved) {
        setSelectedId(dragRef.current.node.id);
      }
      dragRef.current = { node: null, moved: false, startX: 0, startY: 0 };
    };
    const onBlur = () => {
      dragRef.current = { node: null, moved: false, startX: 0, startY: 0 };
      hoverRef.current = null;
    };

    canvas.addEventListener("mousedown", onDown);
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    window.addEventListener("blur", onBlur);

    return () => {
      running = false;
      cancelAnimationFrame(animId);
      ro?.disconnect();
      window.removeEventListener("resize", resize);
      canvas.removeEventListener("mousedown", onDown);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      window.removeEventListener("blur", onBlur);
      hoverRef.current = null;
      dragRef.current = { node: null, moved: false, startX: 0, startY: 0 };
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph, recentKey]);

  const categories = Array.from(new Set(graph.nodes.map((n) => n.category)));
  const contraLabel =
    graph.stats.contradictionCount === 1
      ? t("contradictionAlertSingular")
      : t("contradictionAlertPlural", { n: graph.stats.contradictionCount });

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden bg-[#09090b]">
      <canvas ref={canvasRef} className="block h-full w-full" />

      {graph.nodes.length === 0 && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
          <Sparkles className="mb-3 h-9 w-9 text-indigo-400/50" />
          <div className="text-sm font-semibold text-zinc-200">{t("graphEmptyTitle")}</div>
          <p className="mt-1 max-w-md text-xs text-zinc-500">{t("graphEmptyDesc")}</p>
        </div>
      )}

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

        {liveCompileStatus && (
          <div className="pointer-events-auto flex items-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-200 backdrop-blur-md">
            <span className="h-2 w-2 animate-ping rounded-full bg-emerald-400" />
            <span className="max-w-[260px] truncate">{liveCompileStatus.message}</span>
            <span className="font-mono text-[11px] text-emerald-300">{liveCompileStatus.progress}%</span>
          </div>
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
            {localizeCategory(cat, locale)}
          </div>
        ))}
      </div>

      {/* Bottom-Right Subtle Discovery Hint */}
      {graph.nodes.length > 0 && (
        <div className="pointer-events-none absolute right-4 bottom-4 hidden items-center gap-1.5 rounded-lg border border-white/8 bg-zinc-950/80 px-2.5 py-1 text-[11px] text-zinc-500 backdrop-blur-sm sm:flex">
          <MousePointerClick className="h-3 w-3 text-indigo-400" />
          {t("graphHint")}
        </div>
      )}

      {/* Top-Right Selected Node Inspector */}
      {selected && (
        <div className="absolute top-4 right-5 w-80 rounded-2xl border border-white/12 bg-zinc-950/94 p-4 shadow-2xl backdrop-blur-xl">
          <div className="flex items-start justify-between gap-2">
            <div>
              <span
                className="inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-medium"
                style={{ backgroundColor: `${colorFor(selected.category)}22`, color: colorFor(selected.category) }}
              >
                {localizeCategory(selected.category, locale)}
              </span>
              <h3 className="mt-2 text-sm font-semibold text-zinc-100">{selected.title}</h3>
            </div>
            <button
              onClick={() => setSelectedId(null)}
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
            {selected.tags.map((tag, idx) => (
              <span key={`${tag}-${idx}`} className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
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
