import { createHash } from "node:crypto";
import path from "node:path";
import type { AnalyzedFile, AnalyzedModule } from "./codebase-graph.js";

export const MAX_TOPOLOGY_MODULES = 10;

function safeMermaidId(prefix: string, raw: string): string {
  const slug = raw.replace(/[^A-Za-z0-9]/g, "_").slice(0, 28) || "node";
  const hash = createHash("sha256").update(raw).digest("hex").slice(0, 6);
  return `${prefix}_${slug}_${hash}`;
}

function escapeMermaidLabel(raw: string): string {
  return raw
    .replace(/\r?\n/g, " ")
    .replace(/"/g, "'")
    .replace(/[`#;<>]/g, "")
    .trim();
}

function escapeMermaidParticipant(raw: string): string {
  return raw
    .replace(/\r?\n/g, " ")
    .replace(/(?:-->|->>|;|#|:|")/g, " ")
    .replace(/\s+/g, " ")
    .trim() || "Module";
}

export function buildArchitectureMermaid(
  repoName: string,
  modules: AnalyzedModule[],
  edges: Array<{ from: string; to: string; weight: number }>,
  isZh = false
): string {
  const topMods = modules.slice(0, MAX_TOPOLOGY_MODULES);
  const modSet = new Set(topMods.map((m) => m.key));
  const lines = [
    "flowchart TD",
    `  subgraph Repo["${escapeMermaidLabel(repoName)} ${isZh ? "架构拓扑" : "Architecture"}"]`,
  ];

  if (topMods.length === 0) {
    lines.push(isZh ? '    Empty["未识别到源码模块"]' : '    Empty["No recognized source modules"]');
  } else {
    for (const m of topMods) {
      const id = safeMermaidId("mod", m.key);
      const fileLabel = isZh ? `${m.fileCount} 个文件` : m.fileCount === 1 ? "1 file" : `${m.fileCount} files`;
      const label = m.packageName
        ? `${m.key} (${m.packageName}) · ${fileLabel}`
        : `${m.key} · ${fileLabel}`;
      lines.push(`    ${id}["${escapeMermaidLabel(label)}"]`);
    }
  }
  lines.push("  end");

  const validEdges = edges.filter((e) => modSet.has(e.from) && modSet.has(e.to));
  for (const e of validEdges.slice(0, 18)) {
    const label = e.weight > 1 ? (isZh ? `|${e.weight} 次引用|` : `|${e.weight} imports|`) : "";
    lines.push(`  ${safeMermaidId("mod", e.from)} -->${label} ${safeMermaidId("mod", e.to)}`);
  }
  return lines.join("\n");
}

export interface ModuleCall {
  from: string;
  to: string;
  file: string;
  line: number;
}

export function buildExecutionSequenceMermaid(modules: AnalyzedModule[], calls: ModuleCall[], isZh: boolean): string {
  if (!modules.length) return "";
  const lines = ["sequenceDiagram"];
  for (const m of modules) {
    lines.push(`  participant ${safeMermaidId("mod", m.key)} as ${escapeMermaidParticipant(m.packageName || m.key)}`);
  }
  const note = calls.length
    ? isZh ? "静态调用点，排列顺序不代表执行顺序" : "Static call sites, no runtime order inferred"
    : isZh ? "未在所示模块之间解析到跨模块调用" : "No cross-module calls resolved among the displayed modules";
  const first = safeMermaidId("mod", modules[0].key);
  const last = safeMermaidId("mod", modules[modules.length - 1].key);
  lines.push(`  Note over ${first === last ? first : first + "," + last}: ${note}`);
  for (const { from, to, file, line } of calls.slice(0, 6)) {
    const site = escapeMermaidLabel(file).replace(/:/g, " ");
    lines.push(`  ${safeMermaidId("mod", from)}->>${safeMermaidId("mod", to)}: ${site}:${line}`);
  }
  return lines.join("\n");
}

export function buildModuleMermaid(
  modKey: string,
  topFiles: AnalyzedFile[],
  dependsOn: string[],
  dependedBy: string[],
  isZh = false
): string {
  const lines = ["flowchart LR"];
  const centerId = safeMermaidId("mod", modKey);
  lines.push(`  ${centerId}["${isZh ? "模块" : "Module"}: ${escapeMermaidLabel(modKey)}"]`);

  for (const caller of dependedBy.slice(0, 4)) {
    lines.push(`  ${safeMermaidId("in", caller)}["${escapeMermaidLabel(caller)}"] --> ${centerId}`);
  }
  for (const dep of dependsOn.slice(0, 4)) {
    lines.push(`  ${centerId} --> ${safeMermaidId("out", dep)}["${escapeMermaidLabel(dep)}"]`);
  }
  for (const f of topFiles.slice(0, 4)) {
    const base = path.posix.basename(f.relPath);
    const unit = isZh ? `${f.lines}行` : `${f.lines}L`;
    lines.push(`  ${centerId} -.-> ${safeMermaidId("file", f.relPath)}["${escapeMermaidLabel(base)} (${unit})"]`);
  }
  return lines.join("\n");
}
