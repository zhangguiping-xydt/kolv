#!/usr/bin/env node
/**
 * Reproducible Kolv local codebase compilation & hybrid retrieval benchmark.
 * Usage: node scripts/benchmark.mjs [repoPath1] [repoPath2 ...]
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { KolvVault, analyzeCodebaseDeep } from "../packages/core/dist/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const kolvRoot = path.resolve(__dirname, "..");

const targets = process.argv.slice(2).length
  ? process.argv.slice(2).map((p) => ({ name: path.basename(path.resolve(p)), dir: path.resolve(p) }))
  : [{ name: "kolv", dir: kolvRoot }];

async function benchRepo(name, dir) {
  const tmpVault = fs.mkdtempSync(path.join(os.tmpdir(), `kolv-bench-${name}-`));
  try {
    const tAnalyze0 = performance.now();
    const analysis = analyzeCodebaseDeep(dir, name);
    const analyzeMs = performance.now() - tAnalyze0;

    // Estimate raw scanned source size (chars) from LOC * avg 38 chars/line
    const rawApproxChars = analysis.totalLines * 38;

    const vault = new KolvVault(tmpVault);
    vault.init({ schema: "codebase", autoGitCommit: false });

    const tCompile0 = performance.now();
    const res = await vault.compile([{ kind: "codebase", title: name, value: dir }], {
      autoMergeClean: true,
      force: true,
    });
    const compileMs = performance.now() - tCompile0;

    const pages = vault.listPages();
    const wikiChars = pages.reduce((acc, p) => acc + p.rawMarkdown.length, 0);
    const compressionRatio = rawApproxChars > 0 ? rawApproxChars / Math.max(1, wikiChars) : 0;

    const queries = [
      `how to start ${name}`,
      `${name} architecture modules`,
      `sqlite storage index`,
      `entrypoint configuration`,
      `dependencies graph`,
    ];
    const tSearch0 = performance.now();
    const iters = 20;
    for (let i = 0; i < iters; i++) {
      vault.search(queries[i % queries.length], 8);
    }
    const avgSearchMs = (performance.now() - tSearch0) / iters;

    vault.close();

    return {
      repo: name,
      files: analysis.totalFiles,
      loc: analysis.totalLines,
      eligibleFiles: analysis.coverage.eligibleFiles,
      coveragePercent: analysis.coverage.percent,
      discoveryComplete: analysis.coverage.discoveryComplete,
      truncatedFiles: analysis.coverage.truncatedFiles,
      modules: analysis.coverage.analyzedModules,
      edges: analysis.moduleEdges.length,
      wikiPages: pages.length,
      analyzeMs: Math.round(analyzeMs),
      compileMs: Math.round(compileMs),
      rawApproxKb: Math.round(rawApproxChars / 1024),
      wikiKb: Math.round(wikiChars / 1024),
      compression: `${compressionRatio.toFixed(1)}x`,
      avgSearchMs: Number(avgSearchMs.toFixed(2)),
      autoMerged: res.autoMerged.length,
    };
  } finally {
    fs.rmSync(tmpVault, { recursive: true, force: true });
  }
}

const rows = [];
for (const t of targets) {
  if (!fs.existsSync(t.dir)) {
    console.error(`Skipping missing path: ${t.dir}`);
    continue;
  }
  rows.push(await benchRepo(t.name, t.dir));
}

console.table(rows);
console.log(JSON.stringify(rows, null, 2));
