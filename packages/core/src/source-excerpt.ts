import fs from "node:fs";
import path from "node:path";
import { stripCommentsPreserveLines } from "./codebase-analyzer.js";
import { redactSecrets } from "./memory-distiller.js";
import { collectSourceLocations, isLocationSource, LOCATION_TAG } from "./source-locations.js";
import type { KolvVault } from "./vault.js";

/** Explicit local read only. Never use a path from the query or wiki as a repository root. */
export function readIndexedSource(vault: KolvVault, location: string) {
  const match = /^([^:\r\n]+):([1-9]\d{0,6})$/.exec(location);
  if (!match || !isLocationSource(match[1]) || path.isAbsolute(match[1]) || match[1].split("/").includes("..")) {
    throw new Error("Expected an indexed relative path and declaration line");
  }
  vault.refreshIfStale();
  const file = match[1];
  const line = Number(match[2]);
  const prefix = "- " + "\x60" + location + "\x60 · ";
  const origins = new Set(vault.getCompiledSourceRoots());
  const entries = vault.listPages().filter(p => p.tags.includes(LOCATION_TAG)).flatMap(page => {
    const row = page.body.split("\n").find(s => s.startsWith(prefix));
    if (!row) return [];
    return page.sources.filter(root => origins.has(root)).map(root => ({ root, symbol: row.split(" · ")[1] }));
  });
  if (entries.length !== 1) throw new Error("Missing or ambiguous location in accepted snapshots");
  const [{ root, symbol }] = entries;
  const { rows, text } = loadDeclarationFile(root, file);
  if (!rows.some(row => row.startsWith(prefix) && row.split(" · ")[1] === symbol)) {
    throw new Error("Declaration moved or changed. Recompile the project.");
  }
  return previewLines(text, line, location);
}

export function loadDeclarationFile(root: string, file: string) {
  if (!isLocationSource(file) || path.isAbsolute(file)) throw new Error("Expected a relative source file");
  const target = path.join(root, file);
  if (fs.realpathSync(target) !== path.join(fs.realpathSync(root), file) || !fs.lstatSync(target).isFile()) {
    throw new Error("Expected a regular source file without symlinks");
  }
  const fd = fs.openSync(target, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  let text: string;
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) throw new Error("Not a regular source file");
    const buffer = Buffer.alloc(Math.min(stat.size, 256 * 1024));
    text = buffer.subarray(0, fs.readSync(fd, buffer)).toString("utf8");
  } finally {
    fs.closeSync(fd);
  }
  const ext = path.extname(file).toLowerCase();
  const rows: string[] = [];
  collectSourceLocations(rows, file, ext, stripCommentsPreserveLines(text, ext, true));
  return { rows, text };
}

function previewLines(text: string, line: number, location: string) {
  // Redact before slicing. A key block can cross either edge of the preview.
  const safe = text.replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g,
    block => block.replace(/[^\r\n]+/g, "[REDACTED_PRIVATE_KEY]"));
  const lines = safe.split(/\r?\n/).slice(line - 1, line + 15);
  return { location, lines: lines.map((value, i) => ({
    line: line + i, text: redactSecrets(value).replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "").slice(0, 260), highlight: i === 0,
  })) };
}
