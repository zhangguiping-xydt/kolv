import type { DiffLine } from "./types.js";

export interface DiffSummary {
  lines: DiffLine[];
  additions: number;
  deletions: number;
}

/**
 * Computes a clean line-level diff using Myers/LCS dynamic programming.
 */
export function computeLineDiff(oldText: string, newText: string): DiffSummary {
  const oldLines = oldText === "" ? [] : oldText.replace(/\r\n/g, "\n").split("\n");
  const newLines = newText === "" ? [] : newText.replace(/\r\n/g, "\n").split("\n");

  const m = oldLines.length;
  const n = newLines.length;

  // Guard against huge files by falling back to simple replacement diff
  if (m * n > 250_000) {
    const lines: DiffLine[] = [
      ...oldLines.map((content, i) => ({ type: "removed" as const, oldLine: i + 1, content })),
      ...newLines.map((content, i) => ({ type: "added" as const, newLine: i + 1, content })),
    ];
    return { lines, additions: n, deletions: m };
  }

  const dp: Uint32Array[] = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (oldLines[i] === newLines[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const result: DiffLine[] = [];
  let i = 0;
  let j = 0;
  let additions = 0;
  let deletions = 0;

  while (i < m && j < n) {
    if (oldLines[i] === newLines[j]) {
      result.push({
        type: "context",
        oldLine: i + 1,
        newLine: j + 1,
        content: oldLines[i],
      });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      result.push({
        type: "removed",
        oldLine: i + 1,
        content: oldLines[i],
      });
      deletions++;
      i++;
    } else {
      result.push({
        type: "added",
        newLine: j + 1,
        content: newLines[j],
      });
      additions++;
      j++;
    }
  }

  while (i < m) {
    result.push({ type: "removed", oldLine: i + 1, content: oldLines[i] });
    deletions++;
    i++;
  }
  while (j < n) {
    result.push({ type: "added", newLine: j + 1, content: newLines[j] });
    additions++;
    j++;
  }

  return { lines: result, additions, deletions };
}
