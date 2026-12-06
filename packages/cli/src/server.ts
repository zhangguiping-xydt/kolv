import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  KolvVault,
  seedDemoVault,
  testLLMConnection,
  type CompileInput,
  type KolvConfig,
  type LLMRuntimeOptions,
} from "@kolv/core";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

interface VaultRegistryEntry {
  id: string;
  label: string;
  kind: "demo-research" | "demo-codebase" | "workspace";
  dir: string;
  vault: KolvVault;
}

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

export interface ServerOptions {
  port?: number;
  host?: string;
  vaultDir?: string;
}

export function startKolvServer(options: ServerOptions = {}): Promise<{ url: string; server: http.Server }> {
  const port = options.port ?? 4789;
  const host = options.host ?? "127.0.0.1";

  const demoRoot = path.join(os.homedir(), ".kolv", "demo-vaults");
  const researchDir = path.join(demoRoot, "ai-research");
  const codebaseDir = path.join(demoRoot, "codebase-wiki");

  const registry = new Map<string, VaultRegistryEntry>();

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

  const defaultVaultId = options.vaultDir ? "workspace" : "demo-research";

  const getVault = (reqUrl: URL): VaultRegistryEntry => {
    const id = reqUrl.searchParams.get("vault") || defaultVaultId;
    return registry.get(id) ?? registry.get(defaultVaultId)!;
  };

  // Locate prebuilt @kolv/web/dist
  const webDistCandidates = [
    path.resolve(__dirname, "../../web/dist"),
    path.resolve(__dirname, "../web-dist"),
  ];
  const webDistDir = webDistCandidates.find((d) => fs.existsSync(path.join(d, "index.html"))) ?? null;

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url ?? "/", `http://${host}:${port}`);
    const pathname = reqUrl.pathname;

    // CORS headers for local Vite dev mode
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");

    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    try {
      if (pathname.startsWith("/api/")) {
        await handleApi(req, res, pathname, reqUrl, registry, defaultVaultId, getVault);
        return;
      }

      if (webDistDir) {
        serveStatic(webDistDir, pathname, res);
        return;
      }

      sendJson(res, 200, {
        name: "Kolv API Server",
        status: "running",
        hint: "Run `pnpm build` in packages/web or `pnpm dev` for the Web UI.",
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      sendJson(res, 500, { error: message });
    }
  });

  return new Promise((resolve) => {
    server.listen(port, host, () => {
      resolve({ url: `http://${host}:${port}`, server });
    });
  });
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
  // List vaults
  if (req.method === "GET" && pathname === "/api/vaults") {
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
    const body = (await readJsonBody(req)) as { dir?: string; schema?: KolvConfig["schema"]; vaultName?: string };
    if (!body.dir?.trim()) {
      sendJson(res, 400, { error: "Missing `dir` path" });
      return;
    }
    const resolved = path.resolve(body.dir.trim());
    const vault = new KolvVault(resolved);
    const cfg = vault.init({ schema: body.schema ?? "personal", vaultName: body.vaultName });
    const id = `local-${Buffer.from(resolved).toString("base64url").slice(0, 10)}`;
    registry.set(id, { id, label: cfg.vaultName, kind: "workspace", dir: resolved, vault });
    sendJson(res, 200, { id, label: cfg.vaultName, dir: resolved, schema: cfg.schema });
    return;
  }

  const active = getVault(reqUrl);
  const vault = active.vault;

  // Overview + Graph + Pages + Proposals
  if (req.method === "GET" && pathname === "/api/state") {
    vault.reindex();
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
    const slug = decodeURIComponent(pathname.slice("/api/pages/".length));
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
    const slug = decodeURIComponent(pathname.slice("/api/pages/".length));
    const body = (await readJsonBody(req)) as { rawMarkdown?: string };
    if (typeof body.rawMarkdown !== "string") {
      sendJson(res, 400, { error: "Missing rawMarkdown" });
      return;
    }
    const page = vault.savePage(slug, body.rawMarkdown, `kolv(edit): update ${slug}`);
    sendJson(res, 200, { page, graph: vault.getGraph() });
    return;
  }

  // Search
  if (req.method === "GET" && pathname === "/api/search") {
    const q = reqUrl.searchParams.get("q") ?? "";
    const hits = vault.search(q, 15);
    sendJson(res, 200, { query: q, hits });
    return;
  }

  // Config update
  if (req.method === "PATCH" && pathname === "/api/config") {
    const patch = (await readJsonBody(req)) as Partial<KolvConfig>;
    const updated = vault.updateConfig(patch);
    sendJson(res, 200, { config: updated });
    return;
  }

  // Compile (returns full progress log + staged proposals)
  if (req.method === "POST" && pathname === "/api/compile") {
    const body = (await readJsonBody(req)) as {
      inputs?: CompileInput[];
      force?: boolean;
      autoMergeClean?: boolean;
      runtime?: LLMRuntimeOptions;
    };
    if (!Array.isArray(body.inputs) || body.inputs.length === 0) {
      sendJson(res, 400, { error: "Provide at least one compile input" });
      return;
    }
    const events: unknown[] = [];
    const result = await vault.compile(body.inputs, {
      force: body.force ?? true,
      autoMergeClean: body.autoMergeClean ?? true,
      runtime: body.runtime,
      onEvent: (ev) => events.push(ev),
    });
    sendJson(res, 200, { result, events, graph: vault.getGraph() });
    return;
  }

  // Real-Time SSE Streaming Compile
  if (req.method === "POST" && pathname === "/api/compile/stream") {
    const body = (await readJsonBody(req)) as {
      inputs?: CompileInput[];
      force?: boolean;
      autoMergeClean?: boolean;
      runtime?: LLMRuntimeOptions;
    };
    if (!Array.isArray(body.inputs) || body.inputs.length === 0) {
      sendJson(res, 400, { error: "Provide at least one compile input" });
      return;
    }

    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "Access-Control-Allow-Origin": "*",
    });

    const writeSse = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const result = await vault.compile(body.inputs, {
        force: body.force ?? true,
        autoMergeClean: body.autoMergeClean ?? true,
        runtime: body.runtime,
        onEvent: (ev) => {
          writeSse("progress", { ...ev, timestamp: new Date().toISOString() });
        },
      });
      writeSse("complete", { result, graph: vault.getGraph() });
    } catch (err) {
      writeSse("error", { error: err instanceof Error ? err.message : String(err) });
    } finally {
      res.end();
    }
    return;
  }

  // Batch Accept Proposals (all pending or only safe non-contradiction ones)
  if (req.method === "POST" && pathname === "/api/proposals/accept-all") {
    const body = (await readJsonBody(req)) as { onlySafe?: boolean };
    const pending = vault.listProposals("pending");
    const targets = body.onlySafe ? pending.filter((p) => p.contradictions.length === 0) : pending;
    const acceptedSlugs: string[] = [];
    for (const prop of targets) {
      const { page } = vault.acceptProposal(prop.id);
      acceptedSlugs.push(page.slug);
    }
    sendJson(res, 200, {
      acceptedCount: acceptedSlugs.length,
      acceptedSlugs,
      graph: vault.getGraph(),
      gitHistory: vault.getGitHistory(8),
    });
    return;
  }

  // Accept Proposal
  if (req.method === "POST" && pathname.match(/^\/api\/proposals\/[^/]+\/accept$/)) {
    const id = decodeURIComponent(pathname.split("/")[3]);
    const body = (await readJsonBody(req)) as { editedContent?: string };
    const outcome = vault.acceptProposal(id, body.editedContent);
    sendJson(res, 200, { ...outcome, graph: vault.getGraph(), gitHistory: vault.getGitHistory(8) });
    return;
  }

  // Reject Proposal
  if (req.method === "POST" && pathname.match(/^\/api\/proposals\/[^/]+\/reject$/)) {
    const id = decodeURIComponent(pathname.split("/")[3]);
    const proposal = vault.rejectProposal(id);
    sendJson(res, 200, { proposal, graph: vault.getGraph() });
    return;
  }

  // Test LLM model connection
  if (req.method === "POST" && pathname === "/api/test-connection") {
    const body = (await readJsonBody(req)) as { runtime?: LLMRuntimeOptions };
    const result = await testLLMConnection(vault.getConfig(), body.runtime);
    sendJson(res, 200, result);
    return;
  }

  // Grounded Q&A
  if (req.method === "POST" && pathname === "/api/ask") {
    const body = (await readJsonBody(req)) as { question?: string; runtime?: LLMRuntimeOptions };
    if (!body.question?.trim()) {
      sendJson(res, 400, { error: "Missing question" });
      return;
    }
    const answer = await vault.ask(body.question.trim(), body.runtime);
    sendJson(res, 200, answer);
    return;
  }

  // MCP config snippet generator
  if (req.method === "GET" && pathname === "/api/mcp-config") {
    const mcpSnippet = {
      mcpServers: {
        kolv: {
          command: "npx",
          args: ["-y", "kolv", "mcp", active.dir],
        },
      },
    };
    sendJson(res, 200, {
      vaultDir: active.dir,
      claudeCodeCmd: `claude mcp add kolv -- npx -y kolv mcp "${active.dir}"`,
      jsonConfig: JSON.stringify(mcpSnippet, null, 2),
    });
    return;
  }

  sendJson(res, 404, { error: `Unknown API route: ${pathname}` });
}

function serveStatic(rootDir: string, pathname: string, res: http.ServerResponse): void {
  const safePath = pathname === "/" ? "/index.html" : pathname;
  let target = path.join(rootDir, safePath);
  if (!target.startsWith(rootDir) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    target = path.join(rootDir, "index.html");
  }
  const ext = path.extname(target).toLowerCase();
  res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
  fs.createReadStream(target).pipe(res);
}

function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(new Error(`Invalid JSON body: ${err instanceof Error ? err.message : String(err)}`));
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}
