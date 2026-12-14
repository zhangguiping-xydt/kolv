import { createHash } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  KolvVault,
  recallKnowledge,
  parseConditions,
  usageStudy,
  buildContextPack,
  buildContextPackAsync,
  parseSourceIntent,
  compileSubsystemDeepPage,
  computeMemoryHealth,
  detectLocalEnvironmentProviders,
  discoverAgentSessions,
  discoverLocalSources,
  distillAgentSessions,
  distillGitHistory,
  loadSavedCredentials,
  readIndexedSource,
  traceSourceCalls,
  predictImpact,
  redactSecrets,
  resolveEffectiveRepoRoot,
  saveUserCredentials,
  seedDemoVault,
  syncDemoVaultLanguage,
  syncHarnessRules,
  testLLMConnection,
  toPublicSavedCredentials,
  type CompileInput,
  type DemoVaultLang,
  type HarnessFormat,
  type SavedEmbeddingProvider,
  type KolvConfig,
  type LLMProvider,
  type LLMRuntimeOptions,
  type VaultSchema,
} from "@kolv/core";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function recallOptions(body: Record<string, unknown>) {
  if (body.details !== undefined && typeof body.details !== "boolean")
    throw new HttpError(400, "Expected Boolean details");
  try {
    return { when: parseConditions(body.when), details: body.details === true };
  } catch {
    throw new HttpError(400, "Expected short string conditions in when");
  }
}

export function getMcpEntry(vaultDir: string) {
  if (path.basename(path.resolve(__dirname, "..")) === "cli" && fs.existsSync(path.resolve(__dirname, "../../../pnpm-workspace.yaml"))) {
    return { command: process.execPath, args: [path.join(__dirname, "index.js"), "mcp", vaultDir] };
  }
  return { command: "npx", args: ["-y", "kolv", "mcp", vaultDir] };
}

interface VaultRegistryEntry {
  id: string;
  label: string;
  kind: "demo-research" | "demo-codebase" | "workspace";
  dir: string;
  vault: KolvVault;
}

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".wasm": "application/wasm",
};

const VALID_SCHEMAS = new Set<VaultSchema>(["personal", "codebase", "team-sop"]);
const VALID_PROVIDERS = new Set<LLMProvider>(["local-heuristic", "openai", "anthropic", "gemini", "ollama"]);
const VALID_EMBEDDING_PROVIDERS = new Set(["local-hybrid", "openai", "gemini", "ollama"]);
const VALID_INPUT_KINDS = new Set<CompileInput["kind"]>(["path", "url", "text", "codebase", "file-base64"]);

const DEFAULT_MAX_BODY_BYTES = 2 * 1024 * 1024; // 2 MB
const COMPILE_MAX_BODY_BYTES = 40 * 1024 * 1024; // 40 MB (for base64 PDFs up to 25 MB)
const MAX_COMPILE_INPUTS = 50;

export interface ServerOptions {
  port?: number;
  host?: string;
  vaultDir?: string;
}

function formatHostForUrl(host: string): string {
  return host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
}

function isLoopbackHostHeader(hostHeader: string | undefined, boundHost: string, boundPort: number): boolean {
  if (!hostHeader) return true; // non-browser CLI / HTTP/1.0 clients may omit
  const trimmed = hostHeader.trim().toLowerCase();
  const allowedHosts = new Set(["127.0.0.1", "localhost", "[::1]", formatHostForUrl(boundHost).toLowerCase()]);
  // Match bare host or host:port
  const match = trimmed.match(/^(\[[^\]]+\]|[^:]+)(?::(\d+))?$/);
  if (!match) return false;
  const hostname = match[1];
  const portStr = match[2];
  if (!allowedHosts.has(hostname)) return false;
  if (portStr !== undefined && Number(portStr) !== boundPort) return false;
  return true;
}

function isAllowedOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    const h = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    return h === "localhost" || h === "127.0.0.1" || h === "::1";
  } catch {
    return false;
  }
}

// The API answers the UI served from this origin, a same-origin development
// proxy that only rewrote Host, and local non-browser clients that send no
// browser headers. Another loopback port is a different web application.
function isUiCaller(origin: string | undefined, secFetchSite: string, boundPort: number): boolean {
  if (origin === undefined) {
    return secFetchSite === "" || secFetchSite === "none" || secFetchSite === "same-origin";
  }
  if (!isAllowedOrigin(origin)) return false;
  return Number(new URL(origin).port || 80) === boundPort || secFetchSite === "same-origin";
}

function decodePathSegment(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new HttpError(400, "Invalid URL percent-encoding");
  }
}

function shellSingleQuote(s: string): string {
  return `'${s.replace(/'/g, "'\\''")}'`;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

// Writes into a project need a specific directory. The filesystem root and
// the home directory are never a project.
function refuseRootOrHome(dir: string): string {
  const real = fs.existsSync(dir) ? fs.realpathSync(dir) : path.resolve(dir);
  if (real === path.parse(real).root || real === fs.realpathSync(os.homedir())) {
    throw new HttpError(400, "Please choose a specific project or workspace folder (not filesystem root or home directory).");
  }
  return real;
}

function resolveProjectDir(raw: string): string {
  const resolved = path.resolve(raw.trim());
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new HttpError(400, `Target directory not found: ${resolved}`);
  }
  return refuseRootOrHome(resolved);
}

function validateCompileInputs(raw: unknown): CompileInput[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new HttpError(400, "Provide at least one compile input");
  }
  if (raw.length > MAX_COMPILE_INPUTS) {
    throw new HttpError(400, `Too many compile inputs (max ${MAX_COMPILE_INPUTS})`);
  }
  const validated: CompileInput[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!isPlainObject(item)) {
      throw new HttpError(400, `Compile input at index ${i} must be an object`);
    }
    const kind = item.kind;
    if (typeof kind !== "string" || !VALID_INPUT_KINDS.has(kind as CompileInput["kind"])) {
      throw new HttpError(400, `Invalid compile input kind at index ${i}: ${String(kind)}`);
    }
    if (typeof item.value !== "string" || item.value.trim().length === 0) {
      throw new HttpError(400, `Compile input at index ${i} requires a non-empty string value`);
    }
    if (item.title !== undefined && typeof item.title !== "string") {
      throw new HttpError(400, `Compile input title at index ${i} must be a string`);
    }
    if (item.filename !== undefined && typeof item.filename !== "string") {
      throw new HttpError(400, `Compile input filename at index ${i} must be a string`);
    }
    validated.push({
      kind: kind as CompileInput["kind"],
      value: item.value,
      title: item.title,
      filename: item.filename,
    });
  }
  return validated;
}

function sanitizeConfigPatch(raw: Record<string, unknown>): Partial<KolvConfig> {
  const patch: Partial<KolvConfig> = {};

  if (raw.vaultName !== undefined) {
    if (typeof raw.vaultName !== "string" || !raw.vaultName.trim()) {
      throw new HttpError(400, "vaultName must be a non-empty string");
    }
    patch.vaultName = raw.vaultName.trim().slice(0, 120);
  }
  if (raw.schema !== undefined) {
    if (typeof raw.schema !== "string" || !VALID_SCHEMAS.has(raw.schema as VaultSchema)) {
      throw new HttpError(400, `Invalid schema: ${String(raw.schema)}`);
    }
    patch.schema = raw.schema as VaultSchema;
  }
  if (raw.provider !== undefined) {
    if (typeof raw.provider !== "string" || !VALID_PROVIDERS.has(raw.provider as LLMProvider)) {
      throw new HttpError(400, `Invalid provider: ${String(raw.provider)}`);
    }
    patch.provider = raw.provider as LLMProvider;
  }
  if (raw.model !== undefined) {
    if (typeof raw.model !== "string") {
      throw new HttpError(400, "model must be a string");
    }
    patch.model = raw.model.trim().slice(0, 120);
  }
  if (raw.embeddingProvider !== undefined) {
    if (typeof raw.embeddingProvider !== "string" || !VALID_EMBEDDING_PROVIDERS.has(raw.embeddingProvider)) {
      throw new HttpError(400, `Invalid embeddingProvider: ${String(raw.embeddingProvider)}`);
    }
    patch.embeddingProvider = raw.embeddingProvider as KolvConfig["embeddingProvider"];
  }
  if (raw.embeddingModel !== undefined) {
    if (typeof raw.embeddingModel !== "string") {
      throw new HttpError(400, "embeddingModel must be a string");
    }
    patch.embeddingModel = raw.embeddingModel.trim().slice(0, 120);
  }
  if (raw.baseUrl !== undefined) {
    if (typeof raw.baseUrl !== "string") {
      throw new HttpError(400, "baseUrl must be a string");
    }
    const trimmed = raw.baseUrl.trim();
    if (trimmed) {
      let parsed: URL;
      try {
        parsed = new URL(trimmed);
      } catch {
        throw new HttpError(400, `Invalid baseUrl: ${trimmed}`);
      }
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new HttpError(400, `Unsupported baseUrl protocol: ${parsed.protocol}`);
      }
      patch.baseUrl = trimmed;
    } else {
      patch.baseUrl = "";
    }
  }
  if (raw.autoGitCommit !== undefined) {
    if (typeof raw.autoGitCommit !== "boolean") {
      throw new HttpError(400, "autoGitCommit must be a boolean");
    }
    patch.autoGitCommit = raw.autoGitCommit;
  }
  // Explicitly disallow mutating apiKeyEnv over HTTP to prevent server env var exfiltration
  if (raw.apiKeyEnv !== undefined) {
    throw new HttpError(400, "Mutating apiKeyEnv over HTTP is not permitted");
  }

  return patch;
}

function sanitizeRuntimeOptions(raw: unknown): LLMRuntimeOptions | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!isPlainObject(raw)) {
    throw new HttpError(400, "runtime must be a JSON object");
  }
  const out: LLMRuntimeOptions = {};
  if (raw.provider !== undefined) {
    if (typeof raw.provider !== "string" || !VALID_PROVIDERS.has(raw.provider as LLMProvider)) {
      throw new HttpError(400, `Invalid runtime.provider: ${String(raw.provider)}`);
    }
    out.provider = raw.provider as LLMProvider;
  }
  if (raw.model !== undefined) {
    if (typeof raw.model !== "string") throw new HttpError(400, "runtime.model must be a string");
    if (raw.model.trim()) out.model = raw.model.trim().slice(0, 120);
  }
  if (raw.apiKey !== undefined) {
    if (typeof raw.apiKey !== "string") throw new HttpError(400, "runtime.apiKey must be a string");
    if (raw.apiKey.trim()) out.apiKey = raw.apiKey.trim().slice(0, 512);
  }
  if (raw.language !== undefined) {
    if (raw.language !== "zh" && raw.language !== "en") {
      throw new HttpError(400, `Invalid runtime.language: ${String(raw.language)}`);
    }
    out.language = raw.language;
  }
  if (raw.baseUrl !== undefined) {
    if (typeof raw.baseUrl !== "string") throw new HttpError(400, "runtime.baseUrl must be a string");
    const trimmed = raw.baseUrl.trim();
    if (trimmed) {
      let parsed: URL;
      try {
        parsed = new URL(trimmed);
      } catch {
        throw new HttpError(400, `Invalid runtime.baseUrl: ${trimmed}`);
      }
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new HttpError(400, `Unsupported runtime.baseUrl protocol: ${parsed.protocol}`);
      }
      out.baseUrl = trimmed;
    }
  }
  if (raw.embedding !== undefined) {
    if (!isPlainObject(raw.embedding)) {
      throw new HttpError(400, "runtime.embedding must be a JSON object");
    }
    const emb: NonNullable<LLMRuntimeOptions["embedding"]> = {};
    if (raw.embedding.provider !== undefined) {
      if (
        typeof raw.embedding.provider !== "string" ||
        !VALID_EMBEDDING_PROVIDERS.has(raw.embedding.provider)
      ) {
        throw new HttpError(400, `Invalid runtime.embedding.provider: ${String(raw.embedding.provider)}`);
      }
      emb.provider = raw.embedding.provider as NonNullable<LLMRuntimeOptions["embedding"]>["provider"];
    }
    if (raw.embedding.model !== undefined) {
      if (typeof raw.embedding.model !== "string") {
        throw new HttpError(400, "runtime.embedding.model must be a string");
      }
      if (raw.embedding.model.trim()) emb.model = raw.embedding.model.trim().slice(0, 120);
    }
    if (raw.embedding.apiKey !== undefined) {
      if (typeof raw.embedding.apiKey !== "string") {
        throw new HttpError(400, "runtime.embedding.apiKey must be a string");
      }
      if (raw.embedding.apiKey.trim()) emb.apiKey = raw.embedding.apiKey.trim().slice(0, 512);
    }
    if (raw.embedding.baseUrl !== undefined) {
      if (typeof raw.embedding.baseUrl !== "string") {
        throw new HttpError(400, "runtime.embedding.baseUrl must be a string");
      }
      const trimmed = raw.embedding.baseUrl.trim();
      if (trimmed) {
        let parsed: URL;
        try {
          parsed = new URL(trimmed);
        } catch {
          throw new HttpError(400, `Invalid runtime.embedding.baseUrl: ${trimmed}`);
        }
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          throw new HttpError(400, `Unsupported runtime.embedding.baseUrl protocol: ${parsed.protocol}`);
        }
        emb.baseUrl = trimmed;
      }
    }
    out.embedding = emb;
  }

  // Server-side merge of locally persisted 0600 credentials (~/.kolv/credentials.json)
  // Never exposes saved keys to the browser; only injects when provider + baseUrl origin match.
  const saved = loadSavedCredentials();
  if (saved) {
    const sameOrigin = (a?: string, b?: string): boolean => {
      if (!a && !b) return true;
      if (!a || !b) return false;
      try {
        return new URL(a).origin === new URL(b).origin;
      } catch {
        return false;
      }
    };
    const effectiveProvider = out.provider ?? saved.provider;
    if (!out.provider) out.provider = saved.provider;
    if (effectiveProvider === saved.provider) {
      if (!out.model && saved.model) out.model = saved.model;
      if (!out.baseUrl && saved.baseUrl) out.baseUrl = saved.baseUrl;
      if (!out.apiKey && saved.apiKey && sameOrigin(out.baseUrl, saved.baseUrl)) {
        out.apiKey = saved.apiKey;
      }
    }
    if (out.embedding && out.embedding.provider === saved.provider) {
      if (!out.embedding.baseUrl && saved.baseUrl) out.embedding.baseUrl = saved.baseUrl;
      if (!out.embedding.apiKey && saved.apiKey && sameOrigin(out.embedding.baseUrl, saved.baseUrl)) {
        out.embedding.apiKey = saved.apiKey;
      }
    }
  }

  return out;
}

function mapProposalError(err: unknown): HttpError {
  if (err instanceof HttpError) return err;
  const msg = err instanceof Error ? err.message : String(err);
  if (/Invalid proposal (id|path)/i.test(msg)) return new HttpError(400, msg);
  if (/Proposal not found/i.test(msg)) return new HttpError(404, msg);
  if (/already (accepted|rejected)|Stale proposal|Stale or malformed lesson/i.test(msg))
    return new HttpError(409, msg);
  return new HttpError(500, msg);
}

export function startKolvServer(options: ServerOptions = {}): Promise<{ url: string; server: http.Server }> {
  const port = options.port ?? 4789;
  const host = (options.host ?? "127.0.0.1").trim() || "127.0.0.1";

  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    return Promise.reject(new Error(`Invalid port number: ${String(options.port)} (expected integer 0..65535)`));
  }

  const demoRoot = path.join(os.homedir(), ".kolv", "demo-vaults");
  const researchDir = path.join(demoRoot, "ai-research");
  const codebaseDir = path.join(demoRoot, "codebase-wiki");

  const registry = new Map<string, VaultRegistryEntry>();
  const closeAllVaults = () => {
    for (const entry of registry.values()) {
      try {
        entry.vault.close();
      } catch {
        // ignore close failure
      }
    }
    registry.clear();
  };

  try {
    if (options.vaultDir) {
      const userVault = new KolvVault(options.vaultDir);
      userVault.init();
      registry.set("workspace", {
        id: "workspace",
        label: userVault.getConfig().vaultName,
        kind: "workspace",
        dir: userVault.rootDir,
        vault: userVault,
      });
    }

    const researchVault = seedDemoVault(researchDir, "ai-research");
    registry.set("demo-research", {
      id: "demo-research",
      label: "AI Systems Research (Demo)",
      kind: "demo-research",
      dir: researchDir,
      vault: researchVault,
    });

    const codebaseVault = seedDemoVault(codebaseDir, "codebase-wiki");
    registry.set("demo-codebase", {
      id: "demo-codebase",
      label: "Kolv Codebase Wiki (Demo)",
      kind: "demo-codebase",
      dir: codebaseDir,
      vault: codebaseVault,
    });
  } catch (err) {
    closeAllVaults();
    return Promise.reject(err);
  }

  const defaultVaultId = options.vaultDir ? "workspace" : "demo-research";

  const getVault = (reqUrl: URL): VaultRegistryEntry => {
    const requested = reqUrl.searchParams.get("vault");
    if (requested) {
      const entry = registry.get(requested);
      if (!entry) {
        throw new HttpError(404, `Vault not found: ${requested}`);
      }
      return entry;
    }
    const def = registry.get(defaultVaultId);
    if (!def) throw new HttpError(500, "Default vault unavailable");
    return def;
  };

  // Locate prebuilt @kolv/web/dist
  const webDistCandidates = [
    path.resolve(__dirname, "../../web/dist"),
    path.resolve(__dirname, "../web-dist"),
  ];
  const webDistDir = webDistCandidates.find((d) => fs.existsSync(path.join(d, "index.html"))) ?? null;
  let boundPort = port;
  const hostForUrl = formatHostForUrl(host);

  const server = http.createServer(async (req, res) => {
    try {
      res.setHeader("X-Content-Type-Options", "nosniff");
      // Another page must never overlay clicks on the UI.
      res.setHeader("Content-Security-Policy", "frame-ancestors 'self'");
      res.setHeader("X-Frame-Options", "SAMEORIGIN");

      // DNS-rebinding protection: strictly enforce loopback Host header
      if (!isLoopbackHostHeader(req.headers.host, host, boundPort)) {
        sendJson(res, 403, { error: "Forbidden Host header" });
        return;
      }

      let reqUrl: URL;
      try {
        reqUrl = new URL(req.url ?? "/", `http://${hostForUrl}:${boundPort}`);
      } catch {
        sendJson(res, 400, { error: "Malformed request URL" });
        return;
      }
      const pathname = reqUrl.pathname;

      // The API trusts one browser origin: this server's own. A page served
      // from another localhost port is a different application. No CORS
      // headers are granted, so no other origin can read a reply.
      const origin = req.headers.origin;
      const secFetchSite = String(req.headers["sec-fetch-site"] || "").toLowerCase();
      if (pathname.startsWith("/api/")) {
        if (!isUiCaller(origin, secFetchSite, boundPort)) {
          sendJson(res, 403, { error: "API requests are accepted only from the Kolv UI and local clients" });
          return;
        }
      } else if (origin && !isAllowedOrigin(origin)) {
        sendJson(res, 403, { error: "Cross-origin requests from untrusted origins are forbidden" });
        return;
      }

      if (req.method === "OPTIONS") {
        res.writeHead(204);
        res.end();
        return;
      }

      if (pathname.startsWith("/api/")) {
        await handleApi(req, res, pathname, reqUrl, registry, defaultVaultId, getVault);
        return;
      }

      if (webDistDir) {
        serveStatic(webDistDir, req.method ?? "GET", pathname, res);
        return;
      }

      sendJson(res, 200, {
        name: "Kolv API Server",
        status: "running",
        hint: "Run `pnpm build` in packages/web or `pnpm dev` for the Web UI.",
      });
    } catch (err) {
      if (res.writableEnded || res.destroyed) return;
      const status = err instanceof HttpError ? err.status : 500;
      const message = err instanceof Error ? err.message : String(err);
      if (res.headersSent) {
        res.end();
      } else if (status === 413) {
        res.setHeader("Connection", "close");
        res.writeHead(413, {
          "Content-Type": "application/json; charset=utf-8",
          "X-Content-Type-Options": "nosniff",
        });
        res.end(JSON.stringify({ error: message }), () => {
          setTimeout(() => {
            if (!req.destroyed) req.destroy();
          }, 50).unref();
        });
      } else {
        sendJson(res, status, { error: message });
      }
    }
  });

  server.on("close", closeAllVaults);

  return new Promise((resolve, reject) => {
    const onListenError = (err: Error) => {
      closeAllVaults();
      reject(err);
    };
    server.once("error", onListenError);
    server.listen(port, host, () => {
      server.off("error", onListenError);
      const addr = server.address() as AddressInfo | null;
      boundPort = addr?.port ?? port;
      resolve({ url: `http://${hostForUrl}:${boundPort}`, server });
    });
  });
}

const SENSITIVE_PREVIEW_RE = /(?:^|[\\/])(?:\.env(?:\.[^\\/]*)?|credentials\.json|\.ssh|\.aws|\.gnupg|id_rsa|id_ed25519|\.npmrc|\.netrc)(?:$|[\\/])/i;
const BINARY_EXTS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".pdf", ".zip", ".gz", ".tar", ".wasm", ".sqlite", ".db", ".mp4", ".mp3", ".exe", ".dmg"]);

function resolveSafeCitationFile(
  vaultDir: string,
  source: string,
  location: string,
  extraRoots: string[] = []
): { filePath: string; line?: number } | null {
  const candidates: Array<{ raw: string; line?: number }> = [];
  for (const field of [location, source]) {
    const trimmed = field.trim();
    if (!trimmed || /^https?:\/\//i.test(trimmed)) continue;
    // Match `path/to/file.ts:42` or `path/to/file.ts:42-60` or `path/to/file.ts#L42`
    const lineMatch = trimmed.match(/^(.+?)(?::(\d+)(?:-\d+)?|#L(\d+)(?:-L?\d+)?)$/);
    if (lineMatch) {
      candidates.push({ raw: lineMatch[1].trim(), line: Number(lineMatch[2] || lineMatch[3]) });
    } else {
      candidates.push({ raw: trimmed });
    }
  }

  const allowedRoots: string[] = [];
  const pushRoot = (dir: string) => {
    try {
      if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
        allowedRoots.push(fs.realpathSync(dir));
      }
    } catch {
      // ignore
    }
  };
  pushRoot(vaultDir);
  const base = path.basename(vaultDir);
  if (base === ".wiki" || base === ".kolv-wiki") {
    pushRoot(path.dirname(vaultDir));
  }
  for (const extra of extraRoots) {
    pushRoot(extra);
  }
  // The server's own working directory is not a root: starting the server
  // from a home directory must not expose it.

  for (const cand of candidates) {
    if (!cand.raw || SENSITIVE_PREVIEW_RE.test(cand.raw)) continue;
    const probePaths = path.isAbsolute(cand.raw)
      ? [cand.raw]
      : allowedRoots.map((root) => path.resolve(root, cand.raw));

    for (const probe of probePaths) {
      try {
        if (!fs.existsSync(probe) || !fs.statSync(probe).isFile()) continue;
        const real = fs.realpathSync(probe);
        if (SENSITIVE_PREVIEW_RE.test(real)) continue;
        const inAllowedRoot = allowedRoots.some((root) => real === root || real.startsWith(root + path.sep));
        if (!inAllowedRoot) continue;
        return { filePath: real, line: cand.line };
      } catch {
        // try next
      }
    }
  }
  return null;
}

// Per-vault async FIFO write lock to serialize concurrent mutations (compile, accept/reject, save, distill)
// so simultaneous HTTP requests or SSE streams never race on Git commits or SQLite updates.
const vaultWriteLocks = new Map<string, Promise<void>>();

export async function withVaultWriteLock<T>(vaultKey: string, task: () => Promise<T> | T): Promise<T> {
  const prev = vaultWriteLocks.get(vaultKey) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => current);
  vaultWriteLocks.set(vaultKey, chained);

  await prev;
  try {
    return await task();
  } finally {
    release();
    if (vaultWriteLocks.get(vaultKey) === chained) {
      vaultWriteLocks.delete(vaultKey);
    }
  }
}

async function handleApi(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  reqUrl: URL,
  registry: Map<string, VaultRegistryEntry>,
  defaultVaultId: string,
  getVault: (url: URL) => VaultRegistryEntry
): Promise<void> {
  // Environment provider detection (booleans & model names only — never returns API keys)
  if (req.method === "GET" && pathname === "/api/env-status") {
    const status = await detectLocalEnvironmentProviders();
    sendJson(res, 200, status);
    return;
  }

  // Persisted local credentials metadata (~/.kolv/credentials.json, 0600 — NEVER returns plaintext API key)
  if (req.method === "GET" && pathname === "/api/credentials") {
    sendJson(res, 200, toPublicSavedCredentials(loadSavedCredentials()));
    return;
  }

  if (req.method === "PUT" && pathname === "/api/credentials") {
    const body = await readJsonObject(req, DEFAULT_MAX_BODY_BYTES);
    if (typeof body.provider !== "string" || !VALID_PROVIDERS.has(body.provider as LLMProvider)) {
      throw new HttpError(400, `Invalid provider: ${String(body.provider)}`);
    }
    let cleanBaseUrl: string | undefined;
    if (body.baseUrl !== undefined) {
      if (typeof body.baseUrl !== "string") throw new HttpError(400, "baseUrl must be a string");
      const trimmed = body.baseUrl.trim();
      if (trimmed) {
        let parsed: URL;
        try {
          parsed = new URL(trimmed);
        } catch {
          throw new HttpError(400, `Invalid baseUrl: ${trimmed}`);
        }
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          throw new HttpError(400, `Unsupported baseUrl protocol: ${parsed.protocol}`);
        }
        cleanBaseUrl = trimmed;
      }
    }
    if (body.model !== undefined && typeof body.model !== "string") {
      throw new HttpError(400, "model must be a string");
    }
    if (body.apiKey !== undefined && typeof body.apiKey !== "string") {
      throw new HttpError(400, "apiKey must be a string");
    }
    if (body.embeddingProvider !== undefined) {
      if (
        typeof body.embeddingProvider !== "string" ||
        !VALID_EMBEDDING_PROVIDERS.has(body.embeddingProvider)
      ) {
        throw new HttpError(400, `Invalid embeddingProvider: ${String(body.embeddingProvider)}`);
      }
    }
    if (body.embeddingModel !== undefined && typeof body.embeddingModel !== "string") {
      throw new HttpError(400, "embeddingModel must be a string");
    }

    const saved = saveUserCredentials({
      provider: body.provider as LLMProvider,
      model: typeof body.model === "string" ? body.model : undefined,
      baseUrl: body.baseUrl === undefined ? undefined : (cleanBaseUrl ?? ""),
      apiKey: typeof body.apiKey === "string" ? body.apiKey : undefined,
      clearApiKey: body.clearApiKey === true,
      embeddingProvider: body.embeddingProvider as SavedEmbeddingProvider | undefined,
      embeddingModel: typeof body.embeddingModel === "string" ? body.embeddingModel : undefined,
    });
    sendJson(res, 200, toPublicSavedCredentials(saved));
    return;
  }

  // Opt-in local source discovery (metadata-only: registered Obsidian vaults + common Git repos; never reads contents)
  if (req.method === "GET" && pathname === "/api/discover") {
    const includeUserFolders = reqUrl.searchParams.get("includeUserFolders") === "1";
    const result = discoverLocalSources({ cwd: process.cwd(), includeUserFolders });
    sendJson(res, 200, result);
    return;
  }

  // Discover local Claude Code & Codex CLI sessions (metadata-only, opt-in)
  if (req.method === "GET" && pathname === "/api/memory/sessions") {
    const sessions = discoverAgentSessions(30);
    sendJson(res, 200, { sessions });
    return;
  }

  // Native OS folder picker (macOS Finder / Windows Explorer / Linux zenity/kdialog)
  if (req.method === "POST" && pathname === "/api/pick-folder") {
    const picked = await pickNativeFolder();
    if (!picked) {
      sendJson(res, 200, { path: null, cancelled: true });
      return;
    }
    const cleanPath = picked.length > 1 ? picked.replace(/[\\/]+$/, "") : picked;
    const effective = resolveEffectiveRepoRoot(cleanPath);
    const isCodebase = [".git", "package.json", "Cargo.toml", "go.mod", "pyproject.toml"].some((m) =>
      fs.existsSync(path.join(effective, m))
    );
    sendJson(res, 200, {
      path: cleanPath,
      name: path.basename(cleanPath) || cleanPath,
      suggestedSchema: isCodebase ? "codebase" : "personal",
      cancelled: false,
    });
    return;
  }

  // List vaults
  if (req.method === "GET" && pathname === "/api/vaults") {
    const langParam = reqUrl.searchParams.get("lang");
    const requestedLang: DemoVaultLang | null = langParam === "zh" || langParam === "en" ? langParam : null;
    if (requestedLang) {
      for (const entry of registry.values()) {
        if (entry.kind === "demo-research") {
          syncDemoVaultLanguage(entry.vault, "ai-research", requestedLang);
          entry.label = requestedLang === "zh" ? "AI 系统研究知识库（演示）" : "AI Systems Research (Demo)";
        } else if (entry.kind === "demo-codebase") {
          syncDemoVaultLanguage(entry.vault, "codebase-wiki", requestedLang);
          entry.label = requestedLang === "zh" ? "Kolv 代码库活百科（演示）" : "Kolv Codebase Wiki (Demo)";
        }
      }
    }
    const vaults = Array.from(registry.values()).map((entry) => {
      const graph = entry.vault.getGraph();
      const cfg = entry.vault.getConfig();
      return {
        id: entry.id,
        label: entry.label,
        kind: entry.kind,
        dir: entry.dir,
        schema: cfg.schema,
        stats: graph.stats,
      };
    });
    sendJson(res, 200, { defaultVaultId, vaults });
    return;
  }

  // Open or create a local vault by directory path
  if (req.method === "POST" && pathname === "/api/vaults/open") {
    const body = await readJsonObject(req, DEFAULT_MAX_BODY_BYTES);
    if (typeof body.dir !== "string" || !body.dir.trim()) {
      throw new HttpError(400, "Missing `dir` path");
    }
    if (body.schema !== undefined && (typeof body.schema !== "string" || !VALID_SCHEMAS.has(body.schema as VaultSchema))) {
      throw new HttpError(400, `Invalid schema: ${String(body.schema)}`);
    }
    if (body.vaultName !== undefined && typeof body.vaultName !== "string") {
      throw new HttpError(400, "vaultName must be a string");
    }

    const resolved = path.resolve(body.dir.trim());
    if (fs.existsSync(resolved) && !fs.statSync(resolved).isDirectory()) {
      throw new HttpError(400, `Path is not a directory: ${resolved}`);
    }
    refuseRootOrHome(resolved);

    // Reuse already-open vault for the same resolved directory (avoids SQLite handle leaks)
    for (const existing of registry.values()) {
      if (existing.dir === resolved) {
        const cfg = existing.vault.getConfig();
        sendJson(res, 200, { id: existing.id, label: cfg.vaultName, dir: resolved, schema: cfg.schema });
        return;
      }
    }

    const id = `local-${createHash("sha256").update(resolved).digest("hex").slice(0, 12)}`;
    const vault = new KolvVault(resolved);
    try {
      const cfg = vault.init({
        schema: (body.schema as VaultSchema | undefined) ?? "personal",
        vaultName: typeof body.vaultName === "string" && body.vaultName.trim() ? body.vaultName.trim() : undefined,
      });
      const prev = registry.get(id);
      if (prev) {
        try {
          prev.vault.close();
        } catch {
          // ignore
        }
      }
      registry.set(id, { id, label: cfg.vaultName, kind: "workspace", dir: resolved, vault });
      sendJson(res, 200, { id, label: cfg.vaultName, dir: resolved, schema: cfg.schema });
    } catch (err) {
      try {
        vault.close();
      } catch {
        // ignore
      }
      throw err;
    }
    return;
  }

  const active = getVault(reqUrl);
  const vault = active.vault;

  // Overview + Graph + Pages + Proposals
  if (req.method === "GET" && pathname === "/api/state") {
    const langParam = reqUrl.searchParams.get("lang");
    const requestedLang: DemoVaultLang | null = langParam === "zh" || langParam === "en" ? langParam : null;
    if (requestedLang) {
      if (active.kind === "demo-research") {
        syncDemoVaultLanguage(vault, "ai-research", requestedLang);
        active.label = requestedLang === "zh" ? "AI 系统研究知识库（演示）" : "AI Systems Research (Demo)";
      } else if (active.kind === "demo-codebase") {
        syncDemoVaultLanguage(vault, "codebase-wiki", requestedLang);
        active.label = requestedLang === "zh" ? "Kolv 代码库活百科（演示）" : "Kolv Codebase Wiki (Demo)";
      }
    }
    vault.refreshIfStale();
    sendJson(res, 200, {
      vaultId: active.id,
      dir: active.dir,
      config: vault.getConfig(),
      graph: vault.getGraph(),
      pages: vault.listPages().map((p) => ({
        slug: p.slug,
        title: p.title,
        category: p.category,
        tags: p.tags,
        summary: p.summary,
        updatedAt: p.updatedAt,
        linkCount: p.links.length,
        backlinkCount: p.backlinks.length,
        citationCount: p.citations.length,
      })),
      proposals: vault.listProposals(),
      gitHistory: vault.getGitHistory(8),
    });
    return;
  }

  // Single Page
  if (req.method === "GET" && pathname.startsWith("/api/pages/")) {
    const slug = decodePathSegment(pathname.slice("/api/pages/".length)).trim();
    if (!slug) throw new HttpError(400, "Missing page slug");
    vault.refreshIfStale();
    const page = vault.getPage(slug);
    if (!page) {
      sendJson(res, 404, { error: `Page not found: ${slug}` });
      return;
    }
    sendJson(res, 200, { page });
    return;
  }

  // Save/Edit Page
  if (req.method === "PUT" && pathname.startsWith("/api/pages/")) {
    const slug = decodePathSegment(pathname.slice("/api/pages/".length)).trim();
    if (!slug) throw new HttpError(400, "Missing page slug");
    const body = await readJsonObject(req, DEFAULT_MAX_BODY_BYTES);
    if (typeof body.rawMarkdown !== "string") {
      throw new HttpError(400, "Missing rawMarkdown");
    }
    const payload = await withVaultWriteLock(active.dir, () => {
      const page = vault.savePage(slug, body.rawMarkdown as string, `kolv(edit): update ${slug}`);
      return { page, graph: vault.getGraph() };
    });
    sendJson(res, 200, payload);
    return;
  }

  // Search
  if (req.method === "GET" && pathname === "/api/search") {
    const q = reqUrl.searchParams.get("q") ?? "";
    vault.refreshIfStale();
    const hits = vault.search(q, 15);
    sendJson(res, 200, { query: q, hits });
    return;
  }

  // Config update (allowlisted & type-checked)
  if (req.method === "PATCH" && pathname === "/api/config") {
    const raw = await readJsonObject(req, DEFAULT_MAX_BODY_BYTES);
    const patch = sanitizeConfigPatch(raw);
    const updated = await withVaultWriteLock(active.dir, () => vault.updateConfig(patch));
    sendJson(res, 200, { config: updated });
    return;
  }

  // Compile (returns full progress log + staged proposals)
  if (req.method === "POST" && pathname === "/api/compile") {
    const body = await readJsonObject(req, COMPILE_MAX_BODY_BYTES);
    const inputs = validateCompileInputs(body.inputs);
    const runtime = sanitizeRuntimeOptions(body.runtime);
    const events: unknown[] = [];
    const payload = await withVaultWriteLock(active.dir, async () => {
      try {
        const result = await vault.compile(inputs, {
          force: typeof body.force === "boolean" ? body.force : true,
          autoMergeClean: typeof body.autoMergeClean === "boolean" ? body.autoMergeClean : true,
          runtime,
          onEvent: (ev) => events.push(ev),
        });
        return { result, events, graph: vault.getGraph() };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/Blocked (?:private|loopback|local|non-HTTP)|Unsupported (?:URL|protocol)|Invalid URL/i.test(msg)) {
          throw new HttpError(400, msg);
        }
        throw err;
      }
    });
    sendJson(res, 200, payload);
    return;
  }

  // Real-Time SSE Streaming Compile
  if (req.method === "POST" && pathname === "/api/compile/stream") {
    const body = await readJsonObject(req, COMPILE_MAX_BODY_BYTES);
    const inputs = validateCompileInputs(body.inputs);
    const runtime = sanitizeRuntimeOptions(body.runtime);

    let closed = false;
    res.on("close", () => {
      closed = true;
    });

    const sseHeaders: Record<string, string> = {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Content-Type-Options": "nosniff",
    };
    const reqOrigin = req.headers.origin;
    if (reqOrigin && isAllowedOrigin(reqOrigin)) {
      sseHeaders["Access-Control-Allow-Origin"] = reqOrigin;
      sseHeaders["Vary"] = "Origin";
    }
    res.writeHead(200, sseHeaders);

    const writeSse = (event: string, data: unknown) => {
      if (closed || res.writableEnded || res.destroyed) return;
      try {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      } catch {
        closed = true;
      }
    };

    try {
      const payload = await withVaultWriteLock(active.dir, async () => {
        const result = await vault.compile(inputs, {
          force: typeof body.force === "boolean" ? body.force : true,
          autoMergeClean: typeof body.autoMergeClean === "boolean" ? body.autoMergeClean : true,
          runtime,
          onEvent: (ev) => {
            writeSse("progress", { ...ev, timestamp: new Date().toISOString() });
          },
        });
        return { result, graph: vault.getGraph() };
      });
      writeSse("complete", payload);
    } catch (err) {
      writeSse("error", { error: err instanceof Error ? err.message : String(err) });
    } finally {
      if (!res.writableEnded && !res.destroyed) {
        res.end();
      }
    }
    return;
  }

  // Batch Accept Proposals (all pending or only safe non-contradiction ones; resilient to partial failures)
  if (req.method === "POST" && pathname === "/api/proposals/accept-all") {
    const body = await readJsonObject(req, DEFAULT_MAX_BODY_BYTES);
    const onlySafe = Boolean(body.onlySafe);
    const payload = await withVaultWriteLock(active.dir, () => {
      const pending = vault.listProposals("pending");
      // A reviewer needs to check the scope and explanation inferred from each test.
      const targets = pending.filter((p) => !p.id.startsWith("learn-") && (!onlySafe || p.contradictions.length === 0));
      const acceptedSlugs: string[] = [];
      const failed: Array<{ id: string; targetSlug: string; error: string }> = [];

      for (const prop of targets) {
        try {
          const { page } = vault.acceptProposal(prop.id, undefined, { onlySafe });
          acceptedSlugs.push(page.slug);
        } catch (err) {
          failed.push({
            id: prop.id,
            targetSlug: prop.targetSlug,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
      return {
        acceptedCount: acceptedSlugs.length,
        acceptedSlugs,
        failed,
        graph: vault.getGraph(),
        gitHistory: vault.getGitHistory(8),
      };
    });
    sendJson(res, 200, payload);
    return;
  }

  // Accept Proposal
  if (req.method === "POST" && /^\/api\/proposals\/[^/]+\/accept$/.test(pathname)) {
    const id = decodePathSegment(pathname.split("/")[3]);
    const body = await readJsonObject(req, DEFAULT_MAX_BODY_BYTES);
    if (body.editedContent !== undefined && typeof body.editedContent !== "string") {
      throw new HttpError(400, "editedContent must be a string");
    }
    try {
      const payload = await withVaultWriteLock(active.dir, () => {
        const outcome = vault.acceptProposal(id, body.editedContent as string | undefined, {
          force: Boolean(body.force),
        });
        return { ...outcome, graph: vault.getGraph(), gitHistory: vault.getGitHistory(8) };
      });
      sendJson(res, 200, payload);
    } catch (err) {
      throw mapProposalError(err);
    }
    return;
  }

  // Reject Proposal
  if (req.method === "POST" && /^\/api\/proposals\/[^/]+\/reject$/.test(pathname)) {
    const id = decodePathSegment(pathname.split("/")[3]);
    try {
      const payload = await withVaultWriteLock(active.dir, () => {
        const proposal = vault.rejectProposal(id);
        return { proposal, graph: vault.getGraph() };
      });
      sendJson(res, 200, payload);
    } catch (err) {
      throw mapProposalError(err);
    }
    return;
  }

  // Test LLM model connection
  if (req.method === "POST" && pathname === "/api/test-connection") {
    const body = await readJsonObject(req, DEFAULT_MAX_BODY_BYTES);
    const runtime = sanitizeRuntimeOptions(body.runtime);
    const result = await testLLMConnection(vault.getConfig(), runtime);
    sendJson(res, 200, result);
    return;
  }

  // Grounded Q&A
  if (req.method === "POST" && pathname === "/api/ask") {
    const body = await readJsonObject(req, DEFAULT_MAX_BODY_BYTES);
    if (typeof body.question !== "string" || !body.question.trim()) {
      throw new HttpError(400, "Missing question");
    }
    const runtime = sanitizeRuntimeOptions(body.runtime);
    const answer = await vault.ask(body.question.trim(), runtime);
    sendJson(res, 200, answer);
    return;
  }

  // Agent Memory Health, Telemetry & Live Code Drift Check
  if (req.method === "GET" && pathname === "/api/memory/health") {
    const checkDrift = reqUrl.searchParams.get("drift") === "1";
    const repoDir = reqUrl.searchParams.get("repo") ?? undefined;
    const report = computeMemoryHealth(vault, { checkDrift, repoDir });
    sendJson(res, 200, report);
    return;
  }

  // Task-Scoped Token-Budgeted Context Pack Compiler
  if (req.method === "POST" && pathname === "/api/memory/rate") {
    const { id, rating } = await readJsonObject(req, DEFAULT_MAX_BODY_BYTES);
    if (typeof id !== "string" || typeof rating !== "string") throw new HttpError(400, "Missing rating or ID");
    try {
      await withVaultWriteLock(active.dir, async () => {
        usageStudy(active.dir, "rate", id, rating);
      });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "EEXIST") throw new HttpError(409, "Already rated");
      throw new HttpError(400, "Invalid rating or observation");
    }
    sendJson(res, 200, { saved: true });
    return;
  }

  if (req.method === "POST" && pathname === "/api/memory/recall") {
    const body = await readJsonObject(req, DEFAULT_MAX_BODY_BYTES);
    const { task } = body;
    if (typeof task !== "string" || !task.trim() || task.length > 1000) {
      throw new HttpError(400, "Expected a topic or question of up to 1000 characters");
    }
    sendJson(res, 200, recallKnowledge(vault, task, "web", recallOptions(body)));
    return;
  }

  if (req.method === "POST" && pathname === "/api/memory/impact") {
    const body = await readJsonObject(req, DEFAULT_MAX_BODY_BYTES);
    const { task, useHistory = false } = body;
    if (typeof task !== "string" || !task.trim() || task.length > 1000 || typeof useHistory !== "boolean")
      throw new HttpError(400, "Expected a task or declaration and optional Boolean useHistory");
    sendJson(res, 200, predictImpact(vault, task, { when: recallOptions(body).when, useHistory }));
    return;
  }

  if (req.method === "POST" && pathname === "/api/memory/call-chain") {
    const { location, depth = 2, useHistory = false } = await readJsonObject(req, DEFAULT_MAX_BODY_BYTES);
    if (typeof location !== "string" || location.length > 190 || typeof useHistory !== "boolean" || typeof depth !== "number") {
      throw new HttpError(400, "Expected a declaration location and numeric depth");
    }
    try {
      sendJson(res, 200, traceSourceCalls(vault, location, depth, useHistory));
    } catch {
      throw new HttpError(400, "Expected a unique accepted declaration and depth 1..3");
    }
    return;
  }

  if (req.method === "POST" && pathname === "/api/memory/context-pack") {
    const body = await readJsonObject(req, DEFAULT_MAX_BODY_BYTES);
    const task = typeof body.task === "string" ? body.task.trim() : "";
    const maxTokens = typeof body.maxTokens === "number" ? body.maxTokens : undefined;
    if (body.mode !== undefined && body.mode !== "brief" && body.mode !== "full") {
      throw new HttpError(400, "Expected mode brief or full");
    }
    if (maxTokens !== undefined && (!Number.isInteger(maxTokens) || maxTokens < (body.mode === "full" ? 600 : 300) || maxTokens > 16000)) {
      throw new HttpError(400, "Invalid context pack budget");
    }
    const language = body.language === "zh" ? "zh" : "en";
    const validFormats = new Set<HarnessFormat>(["markdown", "claude", "cursor", "agents"]);
    const format: HarnessFormat =
      typeof body.format === "string" && validFormats.has(body.format as HarnessFormat)
        ? (body.format as HarnessFormat)
        : "markdown";
    const retrieval = body.retrieval ?? "auto";
    if (body.useHistory !== undefined && typeof body.useHistory !== "boolean") {
      throw new HttpError(400, "Invalid history option");
    }
    if (retrieval !== "auto" && retrieval !== "semantic" && retrieval !== "lexical") {
      throw new HttpError(400, "Invalid retrieval policy");
    }
    let intent;
    try {
      intent = parseSourceIntent(body.intent);
    } catch {
      throw new HttpError(400, "Invalid search intent");
    }
    const pack = await buildContextPackAsync(vault, {
      ...recallOptions(body),
      intent,
      useHistory: body.useHistory === true,
      retrieval,
      task: task || (language === "zh" ? "项目架构与核心踩坑规范" : "project architecture & gotchas"),
      mode: body.mode === "brief" || body.mode === "full" ? body.mode : undefined,
      maxTokens,
      language,
      format,
      source: "context-pack",
    });
    sendJson(res, 200, pack);
    return;
  }

  // Sync compiled Agent Memory into CLAUDE.md / .cursor/rules/kolv-memory.mdc / AGENTS.md
  if (req.method === "POST" && pathname === "/api/memory/sync-harness") {
    const body = await readJsonObject(req, DEFAULT_MAX_BODY_BYTES);
    if (typeof body.targetDir !== "string" || !body.targetDir.trim()) {
      throw new HttpError(400, "Missing `targetDir`");
    }
    if (body.harness !== "claude" && body.harness !== "cursor" && body.harness !== "agents") {
      throw new HttpError(400, `Invalid harness: ${String(body.harness)}`);
    }
    if (typeof body.content !== "string" || !body.content.trim()) {
      throw new HttpError(400, "Missing compiled `content`");
    }
    const result = syncHarnessRules(resolveProjectDir(body.targetDir), body.harness, body.content);
    sendJson(res, 200, result);
    return;
  }

  // Distill Git fix/security/refactor history & bug-pattern hotspots into Review Inbox Gotchas proposal
  if (req.method === "POST" && pathname === "/api/memory/distill-git") {
    const body = await readJsonObject(req, DEFAULT_MAX_BODY_BYTES);
    if (typeof body.repoDir !== "string" || !body.repoDir.trim()) {
      throw new HttpError(400, "Missing `repoDir`");
    }
    const maxCommits = typeof body.maxCommits === "number" ? body.maxCommits : 200;
    const autoMergeClean = body.autoMergeClean === true;
    const runtime = sanitizeRuntimeOptions(body.runtime);
    const payload = await withVaultWriteLock(active.dir, async () => {
      try {
        const result = await distillGitHistory(vault, (body.repoDir as string).trim(), {
          maxCommits,
          autoMergeClean,
          runtime,
        });
        return { ...result, graph: vault.getGraph() };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/Not a Git repository|ENOENT|not found|Invalid/i.test(msg)) {
          throw new HttpError(400, msg);
        }
        throw err;
      }
    });
    sendJson(res, 200, payload);
    return;
  }

  // Deep-compile a specific repository subsystem into an engineering invariant & audit dossier
  if (req.method === "POST" && pathname === "/api/compile/subsystem") {
    const body = await readJsonObject(req, DEFAULT_MAX_BODY_BYTES);
    if (typeof body.repoDir !== "string" || !body.repoDir.trim()) {
      throw new HttpError(400, "Missing `repoDir`");
    }
    if (typeof body.subsystem !== "string" || !body.subsystem.trim()) {
      throw new HttpError(400, "Missing `subsystem`");
    }
    const maxCommits = typeof body.maxCommits === "number" ? body.maxCommits : 160;
    const autoMergeClean = body.autoMergeClean === true;
    const runtime = sanitizeRuntimeOptions(body.runtime);
    const payload = await withVaultWriteLock(active.dir, async () => {
      try {
        const result = await compileSubsystemDeepPage(
          vault,
          (body.repoDir as string).trim(),
          (body.subsystem as string).trim(),
          { maxCommits, autoMergeClean, runtime }
        );
        return { ...result, graph: vault.getGraph() };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/Invalid subsystem path|not found|escapes repository root|ENOENT|Not a Git repository/i.test(msg)) {
          throw new HttpError(400, msg);
        }
        throw err;
      }
    });
    sendJson(res, 200, payload);
    return;
  }

  // Distill user-selected local Claude Code / Codex sessions into Review Inbox Rules proposal
  if (req.method === "POST" && pathname === "/api/memory/distill-sessions") {
    const body = await readJsonObject(req, DEFAULT_MAX_BODY_BYTES);
    if (!Array.isArray(body.sessionPaths) || body.sessionPaths.some((p) => typeof p !== "string")) {
      throw new HttpError(400, "`sessionPaths` must be a string array");
    }
    const autoMergeClean = body.autoMergeClean === true;
    const runtime = sanitizeRuntimeOptions(body.runtime);
    const payload = await withVaultWriteLock(active.dir, async () => {
      const result = await distillAgentSessions(vault, body.sessionPaths as string[], {
        autoMergeClean,
        runtime,
      });
      return { ...result, graph: vault.getGraph() };
    });
    sendJson(res, 200, payload);
    return;
  }

  // Citation Pinning: Live bounded line-numbered preview of a verified local source file
  if (req.method === "POST" && pathname === "/api/citation-preview") {
    const body = await readJsonObject(req, DEFAULT_MAX_BODY_BYTES);
    const source = typeof body.source === "string" ? body.source : "";
    const location = typeof body.location === "string" ? body.location : "";
    if (body.indexed === true) {
      try {
        sendJson(res, 200, { found: true, ...readIndexedSource(vault, location) });
      } catch {
        sendJson(res, 200, { found: false });
      }
      return;
    }
    const excerpt = typeof body.excerpt === "string" ? body.excerpt : "";
    const resolved = resolveSafeCitationFile(active.dir, source, location, vault.getCompiledSourceRoots());
    if (!resolved) {
      sendJson(res, 200, { found: false });
      return;
    }
    const ext = path.extname(resolved.filePath).toLowerCase();
    if (BINARY_EXTS.has(ext)) {
      sendJson(res, 200, { found: true, binary: true, filePath: resolved.filePath, lines: [] });
      return;
    }
    const stat = fs.statSync(resolved.filePath);
    const raw =
      stat.size > 512 * 1024
        ? fs.readFileSync(resolved.filePath, "utf8").slice(0, 512 * 1024)
        : fs.readFileSync(resolved.filePath, "utf8");
    const allLines = raw.split(/\r?\n/);

    let targetLine = resolved.line && resolved.line >= 1 ? Math.min(resolved.line, allLines.length) : 1;
    if (!resolved.line && excerpt.trim().length >= 8) {
      const needle = excerpt.trim().slice(0, 32).toLowerCase();
      const hitIdx = allLines.findIndex((l) => l.toLowerCase().includes(needle));
      if (hitIdx >= 0) targetLine = hitIdx + 1;
    }

    const startLine = Math.max(1, targetLine - 4);
    const endLine = Math.min(allLines.length, startLine + 14);
    const lines = allLines.slice(startLine - 1, endLine).map((text, idx) => ({
      line: startLine + idx,
      text: redactSecrets(text.slice(0, 260)),
      highlight: startLine + idx === targetLine,
    }));
    sendJson(res, 200, {
      found: true,
      binary: false,
      filePath: resolved.filePath,
      targetLine,
      totalLines: allLines.length,
      lines,
    });
    return;
  }

  // Citation Pinning: Reveal local source file in Finder / Explorer (safe execFile, no shell)
  if (req.method === "POST" && pathname === "/api/reveal-source") {
    const body = await readJsonObject(req, DEFAULT_MAX_BODY_BYTES);
    const source = typeof body.source === "string" ? body.source : "";
    const location = typeof body.location === "string" ? body.location : "";
    const resolved = resolveSafeCitationFile(active.dir, source, location, vault.getCompiledSourceRoots());
    if (!resolved) {
      sendJson(res, 404, { ok: false, error: "Source file not found in local workspace" });
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : "xdg-open";
      const args =
        process.platform === "darwin"
          ? ["-R", resolved.filePath]
          : process.platform === "win32"
            ? [`/select,${resolved.filePath}`]
            : [path.dirname(resolved.filePath)];
      execFile(cmd, args, { timeout: 5000 }, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
    sendJson(res, 200, { ok: true, filePath: resolved.filePath });
    return;
  }

  // One-Click Project Auto-Attach: writes MCP config (.mcp.json / .cursor/mcp.json) + managed AI rule files
  if (req.method === "POST" && pathname === "/api/attach-project") {
    const body = await readJsonObject(req, DEFAULT_MAX_BODY_BYTES);
    if (typeof body.targetDir !== "string" || !body.targetDir.trim()) {
      throw new HttpError(400, "Missing `targetDir`");
    }
    const realTarget = resolveProjectDir(body.targetDir);

    type AttachHarness = "claude" | "cursor" | "agents";
    const validTargets = new Set<AttachHarness>(["claude", "cursor", "agents"]);
    const requestedTargets: AttachHarness[] =
      Array.isArray(body.targets) && body.targets.length > 0
        ? body.targets.filter((x): x is AttachHarness => typeof x === "string" && validTargets.has(x as AttachHarness))
        : ["claude", "cursor", "agents"];
    if (requestedTargets.length === 0) {
      throw new HttpError(400, "At least one target harness (`claude`, `cursor`, `agents`) is required.");
    }
    const language = body.language === "zh" ? "zh" : "en";

    const mcpEntry = getMcpEntry(active.dir);

    const writtenFiles: string[] = [];
    const upsertMcpJson = (cfgPath: string) => {
      fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
      let existing: Record<string, unknown> = {};
      if (fs.existsSync(cfgPath)) {
        const raw = fs.readFileSync(cfgPath, "utf8");
        let parsedCfg: unknown;
        try {
          parsedCfg = JSON.parse(raw);
        } catch (err) {
          throw new HttpError(
            400,
            `Refusing to overwrite malformed JSON in ${path.basename(cfgPath)}: ${err instanceof Error ? err.message : String(err)}`
          );
        }
        if (!parsedCfg || typeof parsedCfg !== "object" || Array.isArray(parsedCfg)) {
          throw new HttpError(400, `Refusing to overwrite ${path.basename(cfgPath)}: root JSON must be an object`);
        }
        existing = parsedCfg as Record<string, unknown>;
        if (existing.mcpServers !== undefined && !isPlainObject(existing.mcpServers)) {
          throw new HttpError(400, `Refusing to overwrite ${path.basename(cfgPath)}: mcpServers must be an object`);
        }
      }
      const prevServers = isPlainObject(existing.mcpServers) ? existing.mcpServers : {};
      existing.mcpServers = { ...prevServers, kolv: mcpEntry };
      fs.writeFileSync(cfgPath, JSON.stringify(existing, null, 2) + "\n", "utf8");
      writtenFiles.push(path.relative(realTarget, cfgPath));
    };

    if (requestedTargets.includes("claude")) {
      upsertMcpJson(path.join(realTarget, ".mcp.json"));
    }
    if (requestedTargets.includes("cursor")) {
      upsertMcpJson(path.join(realTarget, ".cursor", "mcp.json"));
    }

    // Generate concise managed rules block pointing agents to Kolv's live MCP brain
    const pack = buildContextPack(vault, {
      task: language === "zh" ? "项目架构、核心模块与历史避坑规范" : "project architecture, core modules & gotchas",
      maxTokens: 1600,
      language,
      format: "claude",
      source: "context-pack",
    });

    for (const harness of requestedTargets) {
      const synced = syncHarnessRules(realTarget, harness, pack.content);
      writtenFiles.push(path.relative(realTarget, synced.targetFile));
    }

    sendJson(res, 200, {
      ok: true,
      targetDir: realTarget,
      vaultDir: active.dir,
      writtenFiles: Array.from(new Set(writtenFiles)),
      includedPages: pack.includedPages.length,
    });
    return;
  }

  // MCP config snippet generator
  if (req.method === "GET" && pathname === "/api/mcp-config") {
    const entry = getMcpEntry(active.dir);
    const mcpSnippet = { mcpServers: { kolv: entry } };
    const command = [entry.command, ...entry.args].map(shellSingleQuote).join(" ");
    sendJson(res, 200, {
      vaultDir: active.dir,
      claudeCodeCmd: `claude mcp add kolv -- ${command}`,
      codexCliCmd: `codex mcp add kolv -- ${command}`,
      jsonConfig: JSON.stringify(mcpSnippet, null, 2),
    });
    return;
  }

  sendJson(res, 404, { error: `Unknown API route: ${pathname}` });
}

function serveStatic(rootDir: string, method: string, pathname: string, res: http.ServerResponse): void {
  if (method !== "GET" && method !== "HEAD") {
    sendJson(res, 405, { error: "Method Not Allowed" });
    return;
  }

  const decoded = decodePathSegment(pathname);
  if (decoded.includes("\0")) {
    throw new HttpError(400, "Invalid path");
  }

  const resolvedRoot = fs.realpathSync(path.resolve(rootDir));
  const relPath = decoded === "/" ? "index.html" : decoded.replace(/^\/+/, "");
  let target = path.resolve(resolvedRoot, relPath);

  const isInsideRoot = (candidate: string): boolean => {
    if (candidate !== resolvedRoot && !candidate.startsWith(resolvedRoot + path.sep)) return false;
    try {
      const real = fs.realpathSync(candidate);
      return real === resolvedRoot || real.startsWith(resolvedRoot + path.sep);
    } catch {
      return false;
    }
  };

  if (!isInsideRoot(target) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    target = path.join(resolvedRoot, "index.html");
  }

  if (!fs.existsSync(target)) {
    sendJson(res, 404, { error: "Static asset not found" });
    return;
  }

  const ext = path.extname(target).toLowerCase();
  res.writeHead(200, {
    "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
    "X-Content-Type-Options": "nosniff",
  });

  if (method === "HEAD") {
    res.end();
    return;
  }

  const stream = fs.createReadStream(target);
  stream.on("error", () => {
    if (!res.headersSent) {
      sendJson(res, 404, { error: "Failed to read static asset" });
    } else if (!res.writableEnded && !res.destroyed) {
      res.destroy();
    }
  });
  res.on("close", () => {
    stream.destroy();
  });
  stream.pipe(res);
}

function readJsonObject(req: http.IncomingMessage, maxBytes: number): Promise<Record<string, unknown>> {
  const declaredLen = Number(req.headers["content-length"]);
  if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
    req.pause();
    return Promise.reject(
      new HttpError(413, `Request body exceeds limit (${Math.round(maxBytes / (1024 * 1024))} MB)`)
    );
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    const finishReject = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };
    const finishResolve = (obj: Record<string, unknown>) => {
      if (settled) return;
      settled = true;
      resolve(obj);
    };

    req.on("data", (chunk: Buffer) => {
      if (settled) return;
      totalBytes += chunk.byteLength;
      if (totalBytes > maxBytes) {
        req.pause();
        finishReject(new HttpError(413, `Request body exceeds limit (${Math.round(maxBytes / (1024 * 1024))} MB)`));
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      if (settled) return;
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) {
        finishResolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw) as unknown;
        if (!isPlainObject(parsed)) {
          finishReject(new HttpError(400, "JSON request body must be an object"));
          return;
        }
        finishResolve(parsed);
      } catch (err) {
        finishReject(new HttpError(400, `Invalid JSON body: ${err instanceof Error ? err.message : String(err)}`));
      }
    });

    req.on("aborted", () => {
      finishReject(new HttpError(400, "Request aborted by client"));
    });

    req.on("close", () => {
      if (!settled && !req.complete) {
        finishReject(new HttpError(400, "Connection closed before request completed"));
      }
    });

    req.on("error", (err) => {
      finishReject(err instanceof Error ? err : new Error(String(err)));
    });
  });
}

function pickNativeFolder(): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const run = (cmd: string, args: string[], onMissing?: () => void) => {
      execFile(cmd, args, { timeout: 120_000, encoding: "utf8" }, (err, stdout, stderr) => {
        if (err) {
          const code = (err as NodeJS.ErrnoException).code;
          if (code === "ENOENT" && onMissing) {
            onMissing();
            return;
          }
          const combined = `${err.message || ""} ${stderr || ""}`;
          // User pressed Cancel in OS dialog (macOS -128, zenity exit 1, kdialog exit 1)
          if (/-128|User canceled|cancelled/i.test(combined) || (err as { code?: number }).code === 1) {
            resolve(null);
            return;
          }
          reject(new HttpError(500, `Folder picker unavailable: ${err.message}`));
          return;
        }
        const selected = stdout.trim();
        resolve(selected || null);
      });
    };

    if (process.platform === "darwin") {
      run("osascript", ["-e", 'POSIX path of (choose folder with prompt "Select a local folder for Kolv")']);
      return;
    }
    if (process.platform === "win32") {
      const ps = [
        "Add-Type -AssemblyName System.Windows.Forms;",
        "$d = New-Object System.Windows.Forms.FolderBrowserDialog;",
        "$d.Description = 'Select a local folder for Kolv';",
        "if ($d.ShowDialog() -eq 'OK') { Write-Output $d.SelectedPath }",
      ].join(" ");
      run("powershell", ["-NoProfile", "-STA", "-Command", ps]);
      return;
    }
    // Linux: try zenity, fallback to kdialog
    run("zenity", ["--file-selection", "--directory", "--title=Select a local folder for Kolv"], () => {
      run("kdialog", ["--getexistingdirectory", os.homedir()]);
    });
  });
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  if (res.writableEnded || res.destroyed) return;
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(JSON.stringify(payload));
}
