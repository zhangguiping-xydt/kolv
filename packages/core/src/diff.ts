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

  // Fast-path empty cases without allocating DP table
  if (m === 0) {
    return {
      lines: newLines.map((content, idx) => ({ type: "added", newLine: idx + 1, content })),
      additions: n,
      deletions: 0,
    };
  }
  if (n === 0) {
    return {
      lines: oldLines.map((content, idx) => ({ type: "removed", oldLine: idx + 1, content })),
      additions: 0,
      deletions: m,
    };
  }

  // Trim identical leading prefix and trailing suffix so large files with small edits stay O(delta^2)
  let prefix = 0;
  while (prefix < m && prefix < n && oldLines[prefix] === newLines[prefix]) {
    prefix++;
  }

  let suffix = 0;
  while (
    suffix < m - prefix &&
    suffix < n - prefix &&
    oldLines[m - 1 - suffix] === newLines[n - 1 - suffix]
  ) {
    suffix++;
  }

  const result: DiffLine[] = [];
  for (let p = 0; p < prefix; p++) {
    result.push({ type: "context", oldLine: p + 1, newLine: p + 1, content: oldLines[p] });
  }

  const mMid = m - prefix - suffix;
  const nMid = n - prefix - suffix;
  let additions = 0;
  let deletions = 0;

  if (mMid === 0) {
    for (let j = 0; j < nMid; j++) {
      result.push({ type: "added", newLine: prefix + j + 1, content: newLines[prefix + j] });
      additions++;
    }
  } else if (nMid === 0) {
    for (let i = 0; i < mMid; i++) {
      result.push({ type: "removed", oldLine: prefix + i + 1, content: oldLines[prefix + i] });
      deletions++;
    }
  } else if (mMid * nMid > 250_000) {
    // Fallback only on the changed middle slice
    for (let i = 0; i < mMid; i++) {
      result.push({ type: "removed", oldLine: prefix + i + 1, content: oldLines[prefix + i] });
      deletions++;
    }
    for (let j = 0; j < nMid; j++) {
      result.push({ type: "added", newLine: prefix + j + 1, content: newLines[prefix + j] });
      additions++;
    }
  } else {
    const dp: Uint32Array[] = Array.from({ length: mMid + 1 }, () => new Uint32Array(nMid + 1));
    for (let i = mMid - 1; i >= 0; i--) {
      for (let j = nMid - 1; j >= 0; j--) {
        if (oldLines[prefix + i] === newLines[prefix + j]) {
          dp[i][j] = dp[i + 1][j + 1] + 1;
        } else {
          dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < mMid && j < nMid) {
      if (oldLines[prefix + i] === newLines[prefix + j]) {
        result.push({
          type: "context",
          oldLine: prefix + i + 1,
          newLine: prefix + j + 1,
          content: oldLines[prefix + i],
        });
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        result.push({ type: "removed", oldLine: prefix + i + 1, content: oldLines[prefix + i] });
        deletions++;
        i++;
      } else {
        result.push({ type: "added", newLine: prefix + j + 1, content: newLines[prefix + j] });
        additions++;
        j++;
      }
    }

    while (i < mMid) {
      result.push({ type: "removed", oldLine: prefix + i + 1, content: oldLines[prefix + i] });
      deletions++;
      i++;
    }
    while (j < nMid) {
      result.push({ type: "added", newLine: prefix + j + 1, content: newLines[prefix + j] });
      additions++;
      j++;
    }
  }

  for (let s = 0; s < suffix; s++) {
    const oldIdx = m - suffix + s;
    const newIdx = n - suffix + s;
    result.push({
      type: "context",
      oldLine: oldIdx + 1,
      newLine: newIdx + 1,
      content: oldLines[oldIdx],
    });
  }

  return { lines: result, additions, deletions };
}
