#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  KolvVault,
  appendTelemetryEvent,
  buildContextPack,
  estimateTokens,
  estimateVaultRawTokens,
} from "@kolv/core";

const MAX_NEIGHBORS = 50;
const MAX_EDGES = 200;

function mcpError(err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  return {
    content: [{ type: "text" as const, text: `Error: ${msg}` }],
    isError: true,
  };
}

export function createKolvMcpServer(vaultDir: string): McpServer {
  const vault = new KolvVault(vaultDir);
  vault.init();

  let vaultClosed = false;
  const closeVault = () => {
    if (vaultClosed) return;
    vaultClosed = true;
    try {
      vault.close();
    } catch {
      // ignore close failure
    }
  };

  const server = new McpServer({
    name: "kolv",
    version: "0.1.0",
  });

  // Ensure SQLite handle is always closed when transport closes or server.close() is called
  const origClose = server.close.bind(server);
  server.close = async () => {
    try {
      await origClose();
    } finally {
      closeVault();
    }
  };
  const prevOnClose = server.server.onclose;
  server.server.onclose = () => {
    closeVault();
    prevOnClose?.();
  };

  const READ_ONLY_ANNOTATIONS = {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  } as const;
  const STAGE_PROPOSAL_ANNOTATIONS = {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  } as const;

  server.registerTool(
    "kolv_search",
    {
      description: "Search the compiled Kolv Markdown knowledge vault using SQLite FTS5 BM25 + semantic hybrid ranking.",
      inputSchema: {
        query: z.string().max(1000).describe("Search query or keywords"),
        limit: z.number().int().min(1).max(20).optional().describe("Maximum results to return (default 8)"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ query, limit }) => {
      try {
        vault.refreshIfStale();
        const hits = vault.search(query, limit ?? 8);
        const text = JSON.stringify({ vault: vault.getConfig().vaultName, hits }, null, 2);
        const { estimatedRawTokens } = estimateVaultRawTokens(vault);
        appendTelemetryEvent(vault.rootDir, {
          source: "mcp",
          tool: "kolv_search",
          query,
          returnedTokens: estimateTokens(text),
          baselineTokens: estimatedRawTokens,
          hitSlugs: hits.map((h) => h.slug),
        });
        return {
          content: [{ type: "text", text }],
        };
      } catch (err) {
        return mcpError(err);
      }
    }
  );

  server.registerTool(
    "kolv_read_page",
    {
      description: "Read the full Markdown content, citations, outgoing wikilinks, and backlinks for a wiki page.",
      inputSchema: {
        slug: z.string().trim().min(1).max(200).describe("Page slug (e.g. 'system-architecture')"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ slug }) => {
      try {
        vault.refreshIfStale();
        const page = vault.getPage(slug);
        if (!page) {
          return {
            content: [{ type: "text", text: `Page not found: ${slug}` }],
            isError: true,
          };
        }
        const payloadText = JSON.stringify(
          {
            slug: page.slug,
            title: page.title,
            category: page.category,
            tags: page.tags,
            links: page.links,
            backlinks: page.backlinks,
            citations: page.citations,
            content: page.body,
          },
          null,
          2
        );
        const { estimatedRawTokens } = estimateVaultRawTokens(vault);
        appendTelemetryEvent(vault.rootDir, {
          source: "mcp",
          tool: "kolv_read_page",
          query: page.slug,
          returnedTokens: estimateTokens(payloadText),
          baselineTokens: estimatedRawTokens,
          hitSlugs: [page.slug],
        });
        return {
          content: [{ type: "text", text: payloadText }],
        };
      } catch (err) {
        return mcpError(err);
      }
    }
  );

  server.registerTool(
    "kolv_graph_neighbors",
    {
      description: "Traverse the Kolv knowledge graph 1 or 2 hops out from a given page slug.",
      inputSchema: {
        slug: z.string().trim().min(1).max(200).describe("Starting page slug"),
        depth: z.number().int().min(1).max(2).optional().describe("Traversal depth (1 or 2)"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ slug, depth }) => {
      try {
        vault.refreshIfStale();
        const center = vault.getPage(slug);
        if (!center) {
          return {
            content: [{ type: "text", text: `Page not found: ${slug}` }],
            isError: true,
          };
        }
        const { pages, edges } = vault.getNeighbors(center.slug, depth ?? 1);
        const truncated = pages.length > MAX_NEIGHBORS || edges.length > MAX_EDGES;
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  center: center.slug,
                  truncated,
                  neighbors: pages.slice(0, MAX_NEIGHBORS).map((p) => ({
                    slug: p.slug,
                    title: p.title,
                    category: p.category,
                    summary: p.summary,
                  })),
                  edges: edges.slice(0, MAX_EDGES),
                },
                null,
                2
              ),
            },
          ],
        };
      } catch (err) {
        return mcpError(err);
      }
    }
  );

  server.registerTool(
    "kolv_list_contradictions",
    {
      description: "List pending Review Inbox proposals and any active contradiction alerts in the vault.",
      inputSchema: {},
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async () => {
      try {
        const pending = vault.listProposals("pending");
        const summary = pending.map((p) => ({
          id: p.id,
          targetSlug: p.targetSlug,
          title: p.title,
          action: p.action,
          reason: p.reason,
          contradictions: p.contradictions,
        }));
        return {
          content: [{ type: "text", text: JSON.stringify(summary, null, 2) }],
        };
      } catch (err) {
        return mcpError(err);
      }
    }
  );

  server.registerTool(
    "kolv_propose_knowledge",
    {
      description: "Stage a new or updated Markdown wiki page into Kolv's Git-style Review Inbox for human approval (never silently overwrites notes).",
      inputSchema: {
        slug: z.string().trim().min(1).max(200).describe("Target page slug (e.g. 'auth-token-gotchas')"),
        title: z.string().trim().min(1).max(200).describe("Human-readable page title"),
        category: z.string().trim().min(1).max(80).optional().describe("Category (e.g. Architecture, Gotchas, Concepts)"),
        tags: z.array(z.string().trim().min(1).max(64)).max(32).optional().describe("Tags for discovery"),
        body: z.string().trim().min(1).max(200_000).describe("Markdown content with [[wikilinks]] and '## Sources & Citations'"),
        reason: z.string().trim().min(1).max(1000).describe("Why this knowledge update is proposed"),
        agentName: z.string().trim().min(1).max(80).optional().describe("Calling agent identifier (e.g. Claude Code, Cursor, Codex)"),
      },
      annotations: STAGE_PROPOSAL_ANNOTATIONS,
    },
    async (args) => {
      try {
        const proposal = vault.proposeFromAgent(args);
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  staged: true,
                  proposalId: proposal.id,
                  targetSlug: proposal.targetSlug,
                  action: proposal.action,
                  stats: proposal.stats,
                  contradictions: proposal.contradictions,
                  message: "Staged in Kolv Review Inbox for human diff approval.",
                },
                null,
                2
              ),
            },
          ],
        };
      } catch (err) {
        return mcpError(err);
      }
    }
  );

  server.registerTool(
    "kolv_get_context_pack",
    {
      description: "Compile a token-budgeted, task-scoped Context Pack containing top relevant pages, mandatory Gotchas/ADRs, and active contradiction warnings.",
      inputSchema: {
        task: z.string().trim().min(1).max(1000).describe("Current engineering or research task description"),
        maxTokens: z.number().int().min(600).max(16000).optional().describe("Maximum token budget (default 3000)"),
        language: z.enum(["en", "zh"]).optional().describe("Output framing language ('en' or 'zh')"),
        format: z.enum(["markdown", "claude", "cursor", "agents"]).optional().describe("Target agent format"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ task, maxTokens, language, format }) => {
      try {
        const pack = buildContextPack(vault, {
          task,
          maxTokens,
          language,
          format,
          source: "mcp",
        });
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  packTokens: pack.packTokens,
                  baselineTokens: pack.baselineTokens,
                  tokensSaved: pack.tokensSaved,
                  compressionPercent: pack.compressionPercent,
                  includedPages: pack.includedPages,
                  activeWarnings: pack.activeWarnings,
                  content: pack.content,
                },
                null,
                2
              ),
            },
          ],
        };
      } catch (err) {
        return mcpError(err);
      }
    }
  );

  return server;
}

export async function startKolvMcpStdio(vaultDir: string): Promise<void> {
  const server = createKolvMcpServer(vaultDir);
  const transport = new StdioServerTransport();

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      await server.close();
    } catch {
      // ignore close errors during shutdown
    }
  };

  process.once("SIGINT", () => {
    void shutdown().finally(() => process.exit(0));
  });
  process.once("SIGTERM", () => {
    void shutdown().finally(() => process.exit(0));
  });
  process.stdin.once("end", () => {
    void shutdown();
  });
  process.stdin.once("close", () => {
    void shutdown();
  });

  try {
    await server.connect(transport);
  } catch (err) {
    await shutdown();
    throw err;
  }
}

function parseMcpCliArgs(argv: string[]): { help?: boolean; vaultDir: string } {
  let vaultFromFlag: string | undefined;
  let positional: string | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      return { help: true, vaultDir: process.cwd() };
    }
    if (arg === "--vault") {
      const next = argv[i + 1];
      if (!next || next.startsWith("-")) {
        throw new Error("Flag --vault requires a directory path");
      }
      vaultFromFlag = next;
      i++;
      continue;
    }
    if (arg.startsWith("--vault=")) {
      const val = arg.slice("--vault=".length).trim();
      if (!val) throw new Error("Flag --vault requires a non-empty directory path");
      vaultFromFlag = val;
      continue;
    }
    if (arg.startsWith("-")) {
      throw new Error(`Unknown flag: ${arg}`);
    }
    if (!positional) positional = arg;
  }

  return {
    vaultDir: path.resolve(vaultFromFlag || positional || process.env.KOLV_VAULT || process.cwd()),
  };
}

function isExecutedDirectly(): boolean {
  if (!process.argv[1]) return false;
  try {
    const selfPath = fs.realpathSync(fileURLToPath(import.meta.url));
    const entryPath = fs.realpathSync(path.resolve(process.argv[1]));
    return selfPath === entryPath;
  } catch {
    return false;
  }
}

if (isExecutedDirectly()) {
  try {
    const parsed = parseMcpCliArgs(process.argv.slice(2));
    if (parsed.help) {
      console.error("Usage: kolv-mcp [vaultDir] [--vault <dir>]");
      process.exit(0);
    }
    startKolvMcpStdio(parsed.vaultDir).catch((err) => {
      console.error("[kolv-mcp] fatal:", err instanceof Error ? err.message : err);
      process.exit(1);
    });
  } catch (err) {
    console.error("[kolv-mcp] Error:", err instanceof Error ? err.message : err);
    process.exit(1);
  }
}
