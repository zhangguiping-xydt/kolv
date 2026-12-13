import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { redactSecrets } from "./memory-distiller.js";
import { loadDeclarationFile } from "./source-excerpt.js";
import {
  documentationSummary,
  isLocationSource,
  LOCATION_TAG,
  matchSourceLocations,
} from "./source-locations.js";
import { queryTerms, terms } from "./source-terms.js";
import type { WikiPage } from "./types.js";
import type { KolvVault } from "./vault.js";

const DIM = 384;
const MAX_ROWS = 8192;
const VERSION = "paraphrase-multilingual-MiniLM-L12-v2-2c4055b-q8-v1";
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
function home() {
  const dir = process.env.KOLV_MODEL_HOME || path.join(os.homedir(), ".kolv", "minilm");
  if (!path.isAbsolute(dir)) throw new Error("KOLV_MODEL_HOME must be an absolute path");
  return path.resolve(dir);
}
const indexPath = (vault: KolvVault) => path.join(home(), "indexes", hash(vault.rootDir) + ".bin");

type Declaration = {
  page: WikiPage;
  location: string;
  symbol: string;
  file: string;
  line: number;
  row: string;
};

export function snapshot(pages: WikiPage[]) {
  const rows: Declaration[] = [];
  const digest = createHash("sha256").update(VERSION);
  for (const page of pages
    .filter((p) => p.tags.includes(LOCATION_TAG))
    .sort((a, b) => a.slug.localeCompare(b.slug, "en"))) {
    digest.update(JSON.stringify([page.slug, page.sources, page.body]));
    for (const row of page.body.slice(0, 2_000_000).split("\n", 2056)) {
      const m = /^- \x60([^:\x60]+):([1-9]\d{0,6})\x60 · \x60([\w$#.]+)\x60(?: · |$)/.exec(row);
      if (!m || !isLocationSource(m[1]) || path.isAbsolute(m[1])) continue;
      if (rows.length >= MAX_ROWS) throw new Error("Source embedding index exceeds 8,192 declarations");
      rows.push({ page, location: m[1] + ":" + m[2], symbol: m[3], file: m[1], line: Number(m[2]), row });
    }
  }
  return { rows, fingerprint: digest.digest("hex") };
}

function describe(entry: Declaration, lines: string[]) {
  const name = entry.symbol
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replace(/[_.$]+/g, " ")
    .trim();
  const summary = documentationSummary(lines, entry.line - 1, path.extname(entry.file).toLowerCase());
  return (name + ". " + redactSecrets(summary)).slice(0, 208);
}

export function describeSources(vault: KolvVault, rows: Declaration[]): string[] {
  const roots = new Set(vault.getCompiledSourceRoots());
  const docs = new Array<string>(rows.length);
  const groups = new Map<string, number[]>();
  rows.forEach((entry, i) => {
    const key = JSON.stringify([entry.page.slug, entry.file]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(i);
  });
  for (const indices of groups.values()) {
    const { page, file } = rows[indices[0]];
    const matches = page.sources.filter((root) => roots.has(root));
    if (matches.length !== 1) throw new Error("Missing or ambiguous project root. Recompile first.");
    const current = loadDeclarationFile(matches[0], file);
    const declarations = new Set(current.rows.map((row) => row.split(" · ", 2).join(" · ")));
    const lines = current.text.split(/\r?\n/);
    for (const i of indices) {
      if (!declarations.has(rows[i].row.split(" · ", 2).join(" · ")))
        throw new Error("Stale declaration. Recompile first.");
      docs[i] = describe(rows[i], lines);
    }
  }
  return docs;
}

// No network, shell or project-supplied Python module. The interpreter and model
// are explicitly installed in the user's model directory, outside the vault.
function startEncoder(dir: string) {
  const python = path.join(dir, "env", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
  const script = fileURLToPath(new URL("../semantic/encoder.py", import.meta.url));
  const child = spawn(python, ["-I", script, dir], {
    cwd: dir,
    env: {
      PATH: process.env.PATH,
      SYSTEMROOT: process.env.SYSTEMROOT,
      TOKENIZERS_PARALLELISM: "false",
      OPENBLAS_NUM_THREADS: "1",
    },
    stdio: ["pipe", "pipe", "ignore"],
  });
  // Servers reuse the CPU model. Idle subprocesses never keep a CLI alive.
  let idle: NodeJS.Timeout | undefined;
  let failed: ((error: Error) => void) | undefined;
  const stop = () => {
    clearTimeout(idle);
    if (worker?.child === child) worker = undefined;
    child.kill();
    failed?.(new Error("Local MiniLM encoder failed. Check the installation."));
  };
  child.on("error", stop);
  child.once("close", stop);
  child.stdin.on("error", stop);
  child.stdout.on("error", stop);
  function keepAlive(active: boolean) {
    if (active) child.ref();
    else child.unref();
    for (const stream of [child.stdin, child.stdout]) {
      const pipe = stream as { ref?: () => void; unref?: () => void };
      if (active) pipe.ref?.();
      else pipe.unref?.();
    }
  }
  const run = (texts: string[], query?: string) =>
    new Promise<Float32Array>((resolve, reject) => {
      keepAlive(true);
      clearTimeout(idle);
      const buffer = Buffer.alloc(texts.length * (query ? 1 : DIM) * 4);
      let offset = 0;
      const deadline = setTimeout(stop, query ? 45_000 : texts.length <= 2 ? 15_000 : 600_000);
      failed = (error) => {
        clearTimeout(deadline);
        reject(error);
      };
      const receive = (part: Buffer) => {
        if (offset + part.length > buffer.length) return stop();
        part.copy(buffer, offset);
        offset += part.length;
        if (offset !== buffer.length) return;
        child.stdout.off("data", receive);
        clearTimeout(deadline);
        if (os.endianness() === "BE") buffer.swap32();
        const vectors = new Float32Array(buffer.buffer, buffer.byteOffset, buffer.length / 4);
        if (!vectors.every(Number.isFinite)) return stop();
        failed = undefined;
        if (!leases) idle = setTimeout(stop, 30_000).unref();
        keepAlive(false);
        resolve(vectors);
      };
      child.stdout.on("data", receive);
      child.stdin.write(JSON.stringify(query ? { query, texts } : texts) + "\n");
    });
  return { dir, child, run, stop };
}

let worker: ReturnType<typeof startEncoder> | undefined;
let queue = Promise.resolve();
export function encodeLocal(texts: string[], query?: string): Promise<Float32Array> {
  if (!texts.length) return Promise.resolve(new Float32Array());
  const dir = home();
  const result = queue.then(() => {
    if (worker && worker.dir !== dir) worker.stop();
    worker ??= startEncoder(dir);
    return worker.run(texts, query);
  });
  queue = result.then(
    () => {},
    () => {},
  );
  return result;
}

// A server holds a lease across idle periods. Unref'd pipes still allow a
// terminating parent to close stdin and take the child down with it.
let leases = 0;
export async function warmSourceEncoder(options: { rerank?: boolean } = {}) {
  leases++;
  let active = true;
  const close = () => {
    if (!active) return;
    active = false;
    leases--;
    void queue.then(() => {
      if (!leases) worker?.stop();
    });
  };
  try {
    await encodeLocal(["warm up"]);
    if (options.rerank) await encodeLocal(["warm up"], "warm up");
    return close;
  } catch (error) {
    close();
    throw error;
  }
}

const magic = Buffer.from("KOLVIDX2");
const header = magic.length + 64 + 32;
const stride = DIM * 4;

// Legacy indexes still support search. Only v2 stores a content key per row,
// allowing reuse across moved declarations and changes to the accepted graph.
function readIndex(file: string, expected?: string, count?: number) {
  if (!fs.existsSync(file)) return;
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.size < 96 || stat.size > header + MAX_ROWS * (32 + stride)) return;
  const bytes = fs.readFileSync(file);
  if (bytes.length !== stat.size) return;
  const v2 = bytes.subarray(0, magic.length).equals(magic);
  const start = v2 ? magic.length : 0;
  const fingerprint = bytes.toString("utf8", start, start + 64);
  if (expected && fingerprint !== expected) return;
  const payload = bytes.subarray(start + 96);
  const size = payload.length / (stride + (v2 ? 32 : 0));
  if (!Number.isInteger(size) || size > MAX_ROWS || (count !== undefined && size !== count)) return;
  const checksum = createHash("sha256").update(fingerprint).update(payload).digest();
  if (!checksum.equals(bytes.subarray(start + 64, start + 96))) return;
  const keys = v2 ? Array.from({ length: size }, (_, i) => payload.toString("hex", i * 32, i * 32 + 32)) : [];
  const data = payload.subarray(keys.length * 32);
  if (v2 && os.endianness() === "BE") data.swap32();
  const vectors = new Float32Array(data.buffer, data.byteOffset, size * DIM);
  for (let offset = 0; offset < vectors.length; offset += DIM) {
    let norm = 0;
    for (let j = 0; j < DIM; j++) norm += vectors[offset + j] ** 2;
    if (!(norm > 0.999 && norm < 1.001)) return;
  }
  return { keys, vectors, fingerprint };
}

export async function indexSourceSemantics(vault: KolvVault) {
  vault.refreshIfStale();
  const pages = vault.listPages();
  const { rows, fingerprint } = snapshot(pages);
  const target = indexPath(vault);
  if (!rows.length) {
    if (pages.some((p) => p.tags.includes(LOCATION_TAG))) fs.rmSync(target, { force: true });
    throw new Error("Compile and accept source locations first.");
  }
  // A docstring can change without changing the accepted vocabulary or line.
  // Always verify live declarations and hash the exact, redacted model input.
  const docs = describeSources(vault, rows);
  const keys = docs.map((text) => hash(VERSION + "\0" + text));
  const previous = readIndex(target);
  const existing = new Map(previous?.keys.map((key, i) => [key, i]));
  const missing = new Map<string, number>();
  const fresh: string[] = [];
  keys.forEach((key, i) => {
    if (!existing.has(key) && !missing.has(key)) {
      missing.set(key, fresh.length);
      fresh.push(docs[i]);
    }
  });
  const stats = {
    model: VERSION,
    declarations: rows.length,
    encoded: fresh.length,
    reused: keys.filter((key) => existing.has(key)).length,
    removed: 0,
  };
  const current = new Set(keys);
  stats.removed = [...existing.keys()].filter((k) => !current.has(k)).length;
  if (
    previous?.fingerprint === fingerprint &&
    previous.keys.length === keys.length &&
    keys.every((k, i) => k === previous.keys[i])
  )
    return stats;
  const encoded = await encodeLocal(fresh);
  const vectors = new Float32Array(rows.length * DIM);
  keys.forEach((key, i) => {
    const old = existing.get(key);
    const src = old === undefined ? encoded : previous!.vectors;
    const offset = (old ?? missing.get(key)!) * DIM;
    vectors.set(src.subarray(offset, offset + DIM), i * DIM);
  });
  vault.refreshIfStale();
  if (snapshot(vault.listPages()).fingerprint !== fingerprint)
    throw new Error("Snapshot changed. Retry indexing.");
  const temp = target + "." + randomUUID();
  fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
  try {
    const data = Buffer.from(vectors.buffer);
    if (os.endianness() === "BE") data.swap32();
    const payload = Buffer.concat([Buffer.from(keys.join(""), "hex"), data]);
    const checksum = createHash("sha256").update(fingerprint).update(payload).digest();
    fs.writeFileSync(temp, Buffer.concat([magic, Buffer.from(fingerprint), checksum, payload]), {
      mode: 0o600,
      flag: "wx",
    });
    fs.renameSync(temp, target);
  } finally {
    fs.rmSync(temp, { force: true });
  }
  return stats;
}

export interface SourceIntent {
  description: string;
  symbols?: string[];
}

export function parseSourceIntent(input: unknown): SourceIntent | undefined {
  if (input === undefined) return;
  const item = input as SourceIntent;
  if (
    !item ||
    typeof item.description !== "string" ||
    !item.description.trim() ||
    item.description.length > 512 ||
    (item.symbols !== undefined &&
      (!Array.isArray(item.symbols) ||
        item.symbols.length > 3 ||
        item.symbols.some((s) => typeof s !== "string" || !/^[\w$#.]{1,160}$/.test(s))))
  ) {
    throw new TypeError("Expected an intent description (1–512 characters) and up to three identifiers");
  }
  return { description: item.description.trim(), symbols: item.symbols ?? [] };
}

function cosine(data: Float32Array, row: number, query: Float32Array, offset: number) {
  let score = 0;
  for (let j = 0; j < DIM; j++) score += data[row * DIM + j] * query[offset + j];
  return score;
}

// Calibrated on the behavior development set. Confidence is a decision to
// surface evidence, not an estimated probability. A guessed name must actually
// exist in the accepted index. Never echo a proposed identifier or description.
function candidatesFor(
  rows: Declaration[],
  task: string,
  intent: SourceIntent | undefined,
  similarities: number[],
  lexical: WikiPage[],
) {
  const lexicalRows = lexical.flatMap((p) =>
    p.body.split("\n").map((line) => p.slug + "\n" + line.split(" · ", 2).join(" · ")),
  );
  const words = queryTerms(intent?.description ?? task);
  const proposed = (intent?.symbols ?? []).map((s) => s.toLowerCase());
  const ranked = rows
    .map((r, i) => {
      const sim = similarities[i] ?? 0;
      const full = r.symbol.toLowerCase();
      const name = full.split(".").pop()!;
      const rank = proposed.findIndex((s) => s.split(".").pop() === name);
      const declaration = r.row.split(" · ", 2).join(" · ");
      const lex = lexicalRows.indexOf(r.page.slug + "\n" + declaration);
      const overlap = terms(r.symbol).filter((word) => words.has(word)).length;
      const exact = rank >= 0 && proposed[rank] === full;
      const support = lex < 0 ? 0 : 0.07 - lex * 0.014;
      const score =
        sim +
        support +
        Math.min(0.1, 0.035 * overlap) +
        (rank < 0 ? 0 : 1.2 - 0.35 * rank + Number(exact) * 0.2);
      return { r, declaration, rank, score, sim, overlap, lex };
    })
    .sort(
      (a, b) =>
        b.score - a.score || a.r.file.length - b.r.file.length || a.r.file.localeCompare(b.r.file, "en"),
    );
  return ranked;
}

type Candidate = ReturnType<typeof candidatesFor>[number];
function asHint({ r, declaration }: Candidate) {
  return { ...r.page, summary: "", body: declaration };
}

function rankSources(ranked: Candidate[]) {
  const best = ranked[0];
  if (!best) return [];
  // Without a verified symbol require independent agreement, or a large
  // separation from the runner-up. Similarity alone often matches a topic.
  if (best.rank < 0) {
    const margin = best.score - (ranked[1]?.score ?? 0);
    const agreement = best.lex >= 0 && best.overlap > 0 && best.sim >= 0.56;
    const separated = best.sim >= 0.59 && margin >= 0.075;
    if (!agreement && !separated) return [];
  } else if (best.rank > 0 && best.sim < 0.48 && !best.overlap && best.lex < 0) {
    return [];
  }
  return ranked
    .filter((h) => (best.rank >= 0 ? h.rank >= 0 : h.score >= best.score - 0.16))
    .slice(0, 3)
    .map(asHint);
}

async function rerankSources(vault: KolvVault, ranked: Candidate[], query: string) {
  // Only an explicit rerank request can reopen files for cross-encoder scoring.
  const selected = [...new Set([...ranked.filter((r) => r.lex >= 0), ...ranked.slice(0, 20)])].slice(0, 20);
  const docs = describeSources(
    vault,
    selected.map((c) => c.r),
  );
  const logits = await encodeLocal(docs, query.slice(0, 512));
  const hits = selected.map((c, i) => ({ c, logit: logits[i] })).sort((a, b) => b.logit - a.logit);
  const [first, second] = hits;
  if (!first || first.logit < -2.5 || (first.logit < 0 && second && first.logit - second.logit < 0.8))
    return [];
  return hits.slice(0, 3).map((hit) => asHint(hit.c));
}

export async function semanticLocations(
  vault: KolvVault,
  pages: WikiPage[],
  task: string,
  intent?: SourceIntent,
  policy = "auto",
) {
  const locations = pages.filter((p) => p.tags.includes(LOCATION_TAG));
  if (!locations.length || (!intent && !fs.existsSync(indexPath(vault)))) return;
  // A literal code identifier is more reliable than an inferred one.
  const lexical = matchSourceLocations(locations, task, true);
  // The multilingual model often abstains on detailed bug reports even when
  // a lexical match is reliable. Auto mode only fills gaps unless given intent.
  if (policy === "auto" && lexical.length && !intent) return;
  const first = lexical[0]?.body.split(" · ")[1]?.split("`")[1]?.split(".").pop();
  if (first && /[_$]|[a-z][A-Z]/.test(first) && task.match(/[\w$]+/g)?.includes(first)) return;
  const { rows, fingerprint } = snapshot(locations);
  if (!rows.length) return;
  const candidates = intent ? matchSourceLocations(locations, intent.description, true) : lexical;
  const vectors = readIndex(indexPath(vault), fingerprint, rows.length)?.vectors;
  if (!vectors && !intent) return;
  let similarity: number[] = [];
  if (vectors) {
    const original = task.slice(0, 512);
    const q = await encodeLocal(intent ? [original, intent.description] : [original]);
    similarity = rows.map((_, i) =>
      intent ? 0.3 * cosine(vectors, i, q, 0) + 0.7 * cosine(vectors, i, q, DIM) : cosine(vectors, i, q, 0),
    );
  }
  const ranked = candidatesFor(rows, task, intent, similarity, candidates);
  if (policy === "rerank" && vectors && fs.existsSync(path.join(home(), "rank", "model_quantized.onnx"))) {
    const hits = await rerankSources(vault, ranked, intent?.description ?? task);
    return { fingerprint, hits, neural: true, reranked: true };
  }
  const hits = rankSources(ranked);
  return { fingerprint, hits: !vectors && !hits.length ? candidates : hits, neural: !!vectors };
}
