#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  KolvVault,
  proposeLesson,
  recallKnowledge,
  appendTelemetryEvent,
  buildContextPackAsync,
  detectLinkedGitRepos,
  estimateTokens,
  estimateVaultRawTokens,
  inspectSubsystemDeep,
  mineGitHotspots,
  readIndexedSource,
  traceSourceCalls,
  predictImpact,
  workTreeRoot,
} from "@kolv/core";

const conditions = z.record(z.string(), z.string()).optional()
  .describe("Exact verified conditions as short string values. Never guess missing inputs.");
const MAX_NEIGHBORS = 50;
const MAX_EDGES = 200;

function mcpError(err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  return {
    content: [{ type: "text" as const, text: `Error: ${msg}` }],
    isError: true,
  };
}

const inside = (dir: string, root: string) => dir === root || dir.startsWith(root + path.sep);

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
            ...(vault.knowledge().blocked.has(page.slug)
              ? { warning: "Evidence changed or disputed. Do not rely on this page as current." }
              : {}),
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
        const { blocked } = vault.knowledge();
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
                    summary: blocked.has(p.slug)
                      ? "Evidence changed or disputed. Recheck before use."
                      : p.summary,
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
      description:
        "Stage a page or reusable lesson for human review. Include verification and 1–8 evidence slugs or indexed paths (file or file#function), omit body. Approved terminology matching the title or bound function supplies business aliases automatically.",
      inputSchema: {
        slug: z.string().trim().min(1).max(200).describe("Target page slug (e.g. 'auth-token-gotchas')"),
        title: z.string().trim().min(1).max(200).describe("Human-readable page title"),
        category: z.string().trim().min(1).max(80).optional().describe("Category (e.g. Architecture, Gotchas, Concepts)"),
        tags: z.array(z.string().trim().min(1).max(64)).max(32).optional().describe("Tags for discovery"),
        body: z
          .string()
          .trim()
          .min(1)
          .max(200_000)
          .describe(
            "Markdown content starting with '# Title', using [[wikilinks]] and inline [^1] footnotes backed by '## Sources & Citations' lines in format: - [^1] path/to/file | L12 | \"Exact quote\""
          )
          .optional(),
        lesson: z
          .object({
            solution: z.string().trim().min(1).max(400),
            verification: z.string().trim().min(1).max(240),
            when: conditions,
            evidence: z.array(z.string().trim().min(1).max(180)).max(8).optional(),
            code: z.array(z.string().trim().min(1).max(326)).max(8).optional(),
            aliases: z.array(z.string().trim().min(3).max(80)).max(6).optional(),
          })
          .optional(),
        reason: z.string().trim().min(1).max(1000).describe("Why this knowledge update is proposed"),
        agentName: z.string().trim().min(1).max(80).optional().describe("Calling agent identifier (e.g. Claude Code, Cursor, Codex)"),
      },
      annotations: STAGE_PROPOSAL_ANNOTATIONS,
    },
    async (args) => {
      try {
        if (!!args.lesson === !!args.body) throw new Error("Supply exactly one of body or lesson");
        const proposal = args.lesson
          ? proposeLesson(vault, {
              ...args.lesson,
              slug: args.slug,
              topic: args.title,
              agentName: args.agentName,
              reason: args.reason,
            })
          : vault.proposeFromAgent({ ...args, body: args.body! });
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
      description:
        "Get source hints. Use mode=memory with the original task. A sourceHint is for navigation only. Provide known when fields for scoped lessons. Add details=true for verification and prior claims. Pass a returned path:line with mode=trace for static calls or mode=source for current lines. Use mode=impact with a task or path:line to check up to three related locations before editing. Use mode=full for architecture.",
      inputSchema: {
        task: z.string().trim().min(1).max(1000).describe("Current engineering or research task description"),
        intent: z.object({
          description: z.string().trim().min(1).max(512),
          symbols: z.array(z.string().regex(/^[\w$#.]{1,160}$/)).max(3).optional(),
        }).optional().describe("For non-English brief tasks, supply an English behavioral paraphrase and up to three likely identifiers in order of confidence. Omit uncertain names. No paths or code."),
        mode: z.enum(["brief", "full", "source", "trace", "memory", "impact"]).optional(),
        when: conditions,
        details: z.boolean().optional(),
        useHistory: z.boolean().optional().describe("Include learned file hints in brief mode or coChanges in trace and impact modes."),
        depth: z.number().int().min(1).max(3).optional(),
        retrieval: z.enum(["auto", "semantic", "lexical"]).optional().describe("Auto preserves existing source hits. Semantic prioritizes local vectors when indexed."),
        maxTokens: z.number().int().min(300).max(16000).optional().describe("Estimated tokens. Brief defaults to 400, full to 3000."),
        language: z.enum(["en", "zh"]).optional().describe("Output framing language ('en' or 'zh')"),
        format: z.enum(["markdown", "claude", "cursor", "agents"]).optional().describe("Target agent format"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ task, maxTokens, language, format, mode, intent, retrieval, depth, useHistory, when, details }) => {
      try {
        if (mode === "memory") {
          return { content: [{ type: "text", text: JSON.stringify(recallKnowledge(vault, task, "mcp", { when, details })) }] };
        }
        if (mode === "impact") {
          return { content: [{ type: "text", text: JSON.stringify(predictImpact(vault, task, { when, useHistory })) }] };
        }
        if (mode === "trace") {
          return { content: [{ type: "text", text: JSON.stringify(traceSourceCalls(vault, task, depth, useHistory)) }] };
        }
        if (mode === "source") {
          return { content: [{ type: "text", text: JSON.stringify(readIndexedSource(vault, task)) }] };
        }
        const pack = await buildContextPackAsync(vault, {
          when,
          details,
          intent,
          useHistory,
          retrieval,
          task,
          mode,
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
                pack.mode === "brief" ? { mode: pack.mode, content: pack.content, packTokens: pack.packTokens } : {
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

  // A repository the caller names has to be one this vault was compiled from,
  // or a directory inside it. When what was compiled is a folder of a larger
  // repository, that repository is the one these Git tools can read. Nothing
  // else on the disk is reachable through them.
  const repositoriesInVault = (): Array<{ dir: string; real: string }> => {
    vault.refreshIfStale();
    const pages = vault.listPages();
    const candidates = [
      ...detectLinkedGitRepos(vault, pages),
      ...pages.flatMap((page) => page.sources),
      ...vault.getCompiledSourceRoots(),
    ];
    const held = new Map<string, string>();
    for (const candidate of candidates) {
      // A relative source is a location inside a repository, not a directory of its own.
      if (!path.isAbsolute(candidate)) continue;
      try {
        const dir = fs.statSync(candidate).isDirectory() ? candidate : path.dirname(candidate);
        const real = fs.realpathSync.native(dir);
        if (!held.has(real)) held.set(real, dir);
      } catch {
        // gone since the vault was compiled
      }
    }
    return [...held].map(([real, dir]) => ({ dir, real }));
  };

  const resolveVaultRepoDir = (explicitRepoDir?: string): string => {
    const held = repositoriesInVault();
    const wanted = explicitRepoDir?.trim();
    if (wanted) {
      const dir = path.resolve(wanted);
      let real: string;
      try {
        real = fs.realpathSync.native(dir);
      } catch {
        throw new Error(`repoDir does not exist: ${dir}`);
      }
      // Compared through real paths, so neither a symlink nor a different spelling gets past this.
      const known = held.some((root) => inside(real, root.real) || workTreeRoot(root.real) === real);
      if (!known) {
        throw new Error(
          `repoDir must be a repository this vault was compiled from, or a directory inside it. Not known to this vault: ${dir}. ` +
            "Compile that repository into the vault first, or omit repoDir to use the one detected from the vault."
        );
      }
      return dir;
    }
    const first = held[0];
    if (!first) throw new Error("No repository found in this Kolv vault. Compile a codebase into this vault first.");
    // These tools read Git history, so a folder compiled out of a larger repository resolves to that repository.
    return workTreeRoot(first.dir) ?? first.dir;
  };

  const repoDirSchema = () =>
    z
      .string()
      .trim()
      .min(1)
      .max(500)
      .optional()
      .describe("Repository this vault was compiled from, or a directory inside it (auto-detected from vault if omitted)");

  server.registerTool(
    "kolv_mine_hotspots",
    {
      description:
        "Mine large-scale Git fix/security commit history (default 200 commits) to return quantitative fragile module hotspots, repeatedly-patched production files, and recurring root-cause bug-pattern clusters.",
      inputSchema: {
        repoDir: repoDirSchema(),
        maxCommits: z.number().int().min(10).max(300).optional().describe("How many recent non-merge commits to mine (default 200)"),
        pathPrefix: z.string().trim().min(1).max(200).optional().describe("Optional subsystem path filter (e.g. 'src/cli' or 'src/gateway')"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ repoDir, maxCommits, pathPrefix }) => {
      try {
        const targetRepo = resolveVaultRepoDir(repoDir);
        const report = mineGitHotspots(targetRepo, {
          maxCommits: maxCommits ?? 200,
          pathPrefix,
        });
        const payload = JSON.stringify(
          {
            repoName: report.repoName,
            repoDir: report.repoDir,
            scannedCommits: report.scannedCommits,
            matchedLessons: report.matchedLessons,
            areaHotspots: report.areaHotspots.slice(0, 8).map((h) => ({
              area: h.area,
              fixCount: h.fixCount,
              topProdFiles: h.topProdFiles.slice(0, 3),
            })),
            fileHotspots: report.fileHotspots.slice(0, 10),
            coChangePairs: report.coChangePairs.slice(0, 6),
            patternClusters: report.patternClusters.slice(0, 5).map((cl) => ({
              id: cl.id,
              label: cl.labelEn,
              count: cl.count,
              areas: cl.areas.slice(0, 4),
              sampleCommits: cl.commits.slice(0, 3),
            })),
          }
        );
        const { estimatedRawTokens } = estimateVaultRawTokens(vault);
        appendTelemetryEvent(vault.rootDir, {
          source: "mcp",
          tool: "kolv_mine_hotspots",
          query: pathPrefix ? `hotspots:${pathPrefix}` : `hotspots:${report.repoName}`,
          returnedTokens: estimateTokens(payload),
          baselineTokens: estimatedRawTokens,
          hitSlugs: [],
        });
        return {
          content: [{ type: "text", text: payload }],
        };
      } catch (err) {
        return mcpError(err);
      }
    }
  );

  server.registerTool(
    "kolv_inspect_subsystem",
    {
      description:
        "On-demand engineering deep inspection of a specific subsystem (e.g. 'src/cli', 'src/config', 'src/gateway'). Returns fix-churn ranking, recent subsystem bug commits, line-numbered boundary/error guards, key exports, core excerpts, and local test files.",
      inputSchema: {
        subsystem: z.string().trim().min(1).max(200).describe("Relative subsystem directory or file path inside the repo (e.g. 'src/cli', 'src/config')"),
        repoDir: repoDirSchema(),
        maxCommits: z.number().int().min(20).max(250).optional().describe("Subsystem Git commits to analyze (default 160)"),
        maxFiles: z.number().int().min(3).max(12).optional().describe("Top high-churn/core production files to inspect (default 8)"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ subsystem, repoDir, maxCommits, maxFiles }) => {
      try {
        const targetRepo = resolveVaultRepoDir(repoDir);
        const dossier = inspectSubsystemDeep(targetRepo, subsystem, {
          maxCommits: maxCommits ?? 140,
          maxFiles: Math.min(maxFiles ?? 5, 6),
        });
        const payload = JSON.stringify({
          repoName: dossier.repoName,
          subsystem: dossier.subsystem,
          totalProdFiles: dossier.totalProdFiles,
          totalProdLines: dossier.totalProdLines,
          testFiles: dossier.testFiles.slice(0, 10),
          recentFixes: (dossier.hotspots?.commits ?? []).slice(0, 8).map((c) => ({
            sha: c.sha,
            date: c.date,
            kind: c.kind,
            subject: c.subject,
            files: (c.prodFiles.length > 0 ? c.prodFiles : c.files).slice(0, 3),
          })),
          patternClusters: (dossier.hotspots?.patternClusters ?? []).slice(0, 4).map((cl) => ({
            id: cl.id,
            label: cl.labelEn,
            count: cl.count,
          })),
          topFiles: dossier.topFiles.map((f) => ({
            relPath: f.relPath,
            lines: f.lines,
            churnTouches: f.churnTouches,
            exports: f.exports.slice(0, 8),
            boundaryLines: f.boundaryLines.slice(0, 5),
            excerpt: f.excerpt.split("\n").slice(0, 18).join("\n"),
          })),
        });
        const { estimatedRawTokens } = estimateVaultRawTokens(vault);
        appendTelemetryEvent(vault.rootDir, {
          source: "mcp",
          tool: "kolv_inspect_subsystem",
          query: subsystem,
          returnedTokens: estimateTokens(payload),
          baselineTokens: estimatedRawTokens,
          hitSlugs: [],
        });
        return {
          content: [{ type: "text", text: payload }],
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
