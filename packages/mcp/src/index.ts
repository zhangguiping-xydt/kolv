#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { KolvVault } from "@kolv/core";

export function createKolvMcpServer(vaultDir: string): McpServer {
  const vault = new KolvVault(vaultDir);
  vault.init();

  const server = new McpServer({
    name: "kolv",
    version: "0.1.0",
  });

  server.tool(
    "kolv_search",
    "Search the compiled Kolv Markdown knowledge vault using SQLite FTS5 BM25 ranking.",
    {
      query: z.string().describe("Search query or keywords"),
      limit: z.number().int().min(1).max(20).optional().describe("Maximum results to return (default 8)"),
    },
    async ({ query, limit }) => {
      vault.reindex();
      const hits = vault.search(query, limit ?? 8);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({ vault: vault.getConfig().vaultName, hits }, null, 2),
          },
        ],
      };
    }
  );

  server.tool(
    "kolv_read_page",
    "Read the full Markdown content, citations, outgoing wikilinks, and backlinks for a wiki page.",
    {
      slug: z.string().describe("Page slug (e.g. 'system-architecture')"),
    },
    async ({ slug }) => {
      vault.reindex();
      const page = vault.getPage(slug);
      if (!page) {
        return {
          content: [{ type: "text", text: `Page not found: ${slug}` }],
          isError: true,
        };
      }
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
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
            ),
          },
        ],
      };
    }
  );

  server.tool(
    "kolv_graph_neighbors",
    "Traverse the Kolv knowledge graph 1 or 2 hops out from a given page slug.",
    {
      slug: z.string().describe("Starting page slug"),
      depth: z.number().int().min(1).max(2).optional().describe("Traversal depth (1 or 2)"),
    },
    async ({ slug, depth }) => {
      vault.reindex();
      const { pages, edges } = vault.getNeighbors(slug, depth ?? 1);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                center: slug,
                neighbors: pages.map((p) => ({
                  slug: p.slug,
                  title: p.title,
                  category: p.category,
                  summary: p.summary,
                })),
                edges,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  server.tool(
    "kolv_list_contradictions",
    "List pending Review Inbox proposals and any active contradiction alerts in the vault.",
    {},
    async () => {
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
    }
  );

  server.tool(
    "kolv_propose_knowledge",
    "Stage a new or updated Markdown wiki page into Kolv's Git-style Review Inbox for human approval (never silently overwrites notes).",
    {
      slug: z.string().describe("Target page slug (e.g. 'auth-token-gotchas')"),
      title: z.string().describe("Human-readable page title"),
      category: z.string().optional().describe("Category (e.g. Architecture, Gotchas, Concepts)"),
      tags: z.array(z.string()).optional().describe("Tags for discovery"),
      body: z.string().describe("Markdown content with [[wikilinks]] and '## Sources & Citations'"),
      reason: z.string().describe("Why this knowledge update is proposed"),
      agentName: z.string().optional().describe("Calling agent identifier (e.g. Claude Code, Cursor)"),
    },
    async (args) => {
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
                stats: proposal.stats,
                message: "Staged in Kolv Review Inbox for human diff approval.",
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  return server;
}

export async function startKolvMcpStdio(vaultDir: string): Promise<void> {
  const server = createKolvMcpServer(vaultDir);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

// Run directly when executed as binary
const isMain = process.argv[1] && (process.argv[1].endsWith("mcp/dist/index.js") || process.argv[1].endsWith("kolv-mcp"));
if (isMain) {
  const vaultArg = process.argv[2] || process.env.KOLV_VAULT || process.cwd();
  startKolvMcpStdio(vaultArg).catch((err) => {
    console.error("[kolv-mcp] fatal:", err);
    process.exit(1);
  });
}
