import type { DeepCodebaseAnalysis } from "./codebase-analyzer.js";

export function codebaseMetricsMarker(analysis: DeepCodebaseAnalysis): string {
  return `<!-- kolv-metrics: files=${analysis.totalFiles} modules=${analysis.coverage.analyzedModules} loc=${analysis.totalLines} -->`;
}

// The marker is independent of the display locale and of any README or model
// commentary. Old compilers stored LOC only in the generated snapshot line.
export function readCodebaseMetrics(body: string): { files: number; loc?: number } | undefined {
  const marker = /<!--\s*kolv-metrics:\s*files=(\d+)\s+modules=\d+(?:\s+loc=(\d+))?\s*-->/i.exec(body);
  if (marker?.[2]) return { files: Number(marker[1]), loc: Number(marker[2]) };

  const snapshot = /^(?:Repository snapshot: |代码库快照：共索引 )\*\*(\d+) (?:source files|个源码文件)\*\* ?[(（]\*\*(\d[\d,.\u00a0\u202f ]{0,20}) (?:LOC|行代码)\*\*/m.exec(body);
  const files = marker?.[1] ?? snapshot?.[1] ?? /\*\*(\d+)\s+source files\*\*/i.exec(body)?.[1];
  if (!files) return;
  const loc = snapshot && snapshot[1] === files ? Number(snapshot[2].replace(/\D/g, "")) : undefined;
  return { files: Number(files), loc };
}
