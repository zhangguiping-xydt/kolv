#!/usr/bin/env node
import path from "node:path";
import { KolvVault, type CompileInput, type VaultSchema } from "@kolv/core";
import { startKolvMcpStdio } from "@kolv/mcp";
import { startKolvServer } from "./server.js";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const command = args[0] ?? "serve";

  if (command === "-h" || command === "--help" || command === "help") {
    printHelp();
    return;
  }

  if (command === "init") {
    const dir = args[1] && !args[1].startsWith("--") ? args[1] : process.cwd();
    const schemaIdx = args.indexOf("--schema");
    const schema = (schemaIdx !== -1 ? args[schemaIdx + 1] : "personal") as VaultSchema;
    const vault = new KolvVault(dir);
    const cfg = vault.init({ schema });
    console.log(`\n✓ Initialized Kolv vault "${cfg.vaultName}" at ${vault.rootDir}`);
    console.log(`  Schema: ${cfg.schema} | Storage: wiki/*.md + Git + SQLite FTS5`);
    console.log(`\nNext:\n  kolv compile <file|url|repo>\n  kolv serve --vault "${vault.rootDir}"\n`);
    return;
  }

  if (command === "compile") {
    const target = args[1];
    if (!target) {
      console.error("Usage: kolv compile <path|url|repo> [--vault <dir>] [--force] [--auto-accept] [--ci-report <file>]");
      process.exit(1);
    }
    const vaultDir = getFlag(args, "--vault") ?? process.cwd();
    const autoAccept = args.includes("--auto-accept");
    const ciReportPath = getFlag(args, "--ci-report");
    const vault = new KolvVault(vaultDir);
    vault.init({ schema: target === "." ? "codebase" : undefined });

    const input: CompileInput = /^https?:\/\//i.test(target)
      ? { kind: "url", value: target }
      : { kind: "path", value: target };

    const result = await vault.compile([input], {
      force: args.includes("--force"),
      onEvent: (ev) => {
        console.log(`[${String(ev.progress).padStart(3, " ")}%] (${ev.stage}) ${ev.message}`);
      },
    });

    console.log(
      `\n✓ Staged ${result.proposals.length} proposal(s) in Review Inbox (${result.skippedSources} unchanged skipped).`
    );
    const reportLines: string[] = [
      "## Kolv Living Wiki Update",
      "",
      `- **Processed sources**: ${result.processedSources} (${result.skippedSources} unchanged skipped)`,
      `- **Proposals generated**: ${result.proposals.length}`,
      "",
      "### Changes",
    ];
    for (const p of result.proposals) {
      const alert = p.contradictions.length > 0 ? ` ⚠ ${p.contradictions.length} CONTRADICTION(S)` : "";
      console.log(`  - [${p.id}] ${p.action.toUpperCase()} wiki/${p.targetSlug}.md (+${p.stats.additions}/-${p.stats.deletions})${alert}`);
      reportLines.push(
        `- **${p.action.toUpperCase()}** \`wiki/${p.targetSlug}.md\` (\`+${p.stats.additions}/-${p.stats.deletions}\`) — ${p.reason}${alert}`
      );
      if (p.contradictions.length > 0) {
        for (const c of p.contradictions) {
          reportLines.push(`  > [!WARNING]\n  > **Contradiction (${c.severity})**: ${c.explanation}`);
        }
      }
      if (autoAccept) {
        vault.acceptProposal(p.id);
      }
    }
    if (autoAccept && result.proposals.length > 0) {
      console.log(`✓ Auto-accepted ${result.proposals.length} proposal(s) into wiki/`);
    }
    if (ciReportPath) {
      const fs = await import("node:fs");
      fs.writeFileSync(ciReportPath, reportLines.join("\n") + "\n", "utf8");
      console.log(`✓ Wrote CI PR report to ${ciReportPath}`);
    }
    vault.close();
    return;
  }

  if (command === "search") {
    const query = args.slice(1).filter((a) => !a.startsWith("--")).join(" ");
    const vaultDir = getFlag(args, "--vault") ?? process.cwd();
    const vault = new KolvVault(vaultDir);
    vault.init();
    const hits = vault.search(query, 10);
    if (hits.length === 0) {
      console.log("No matching wiki pages found.");
    } else {
      for (const h of hits) {
        console.log(`• ${h.title} ([[${h.slug}]]) [${h.category}]`);
        console.log(`  ${h.summary}`);
      }
    }
    vault.close();
    return;
  }

  if (command === "review") {
    const vaultDir = getFlag(args, "--vault") ?? process.cwd();
    const vault = new KolvVault(vaultDir);
    vault.init();
    const acceptId = getFlag(args, "--accept");
    const rejectId = getFlag(args, "--reject");

    if (acceptId) {
      const { page } = vault.acceptProposal(acceptId);
      console.log(`✓ Accepted & committed wiki/${page.slug}.md`);
      vault.close();
      return;
    }
    if (rejectId) {
      vault.rejectProposal(rejectId);
      console.log(`✕ Rejected proposal ${rejectId}`);
      vault.close();
      return;
    }

    const pending = vault.listProposals("pending");
    console.log(`Pending Review Inbox (${pending.length}):`);
    for (const p of pending) {
      const alert = p.contradictions.length ? ` ⚠ ${p.contradictions.length} contradiction(s)` : "";
      console.log(`  [${p.id}] ${p.action.toUpperCase()} ${p.title} (+${p.stats.additions}/-${p.stats.deletions})${alert}`);
      console.log(`    Reason: ${p.reason}`);
    }
    vault.close();
    return;
  }

  if (command === "mcp") {
    const vaultDir = args[1] && !args[1].startsWith("--") ? path.resolve(args[1]) : process.cwd();
    await startKolvMcpStdio(vaultDir);
    return;
  }

  if (command === "serve") {
    const port = Number(getFlag(args, "--port") ?? process.env.PORT ?? 4789);
    const vaultDir = getFlag(args, "--vault");
    const { url } = await startKolvServer({ port, vaultDir });
    console.log(`
  ██╗  ██╗ ██████╗ ██╗    ██╗   ██╗
  ██║ ██╔╝██╔═══██╗██║    ██║   ██║
  █████╔╝ ██║   ██║██║    ██║   ██║
  ██╔═██╗ ██║   ██║██║    ╚██╗ ██╔╝
  ██║  ██╗╚██████╔╝███████╗╚████╔╝
  ╚═╝  ╚═╝ ╚═════╝ ╚══════╝ ╚═══╝

  Local-First AI Knowledge Compiler · v0.1.0
  ➜ Local UI:  ${url}
  ➜ Vaults:    Built-in Demo Vaults (zero API key required)${vaultDir ? ` + ${path.resolve(vaultDir)}` : ""}
  ➜ Press Ctrl+C to stop
`);
    return;
  }

  console.error(`Unknown command: ${command}`);
  printHelp();
  process.exit(1);
}

function getFlag(args: string[], name: string): string | undefined {
  const idx = args.indexOf(name);
  return idx !== -1 ? args[idx + 1] : undefined;
}

function printHelp(): void {
  console.log(`
Kolv — The Local-First AI Knowledge Compiler

Usage:
  kolv serve [--port 4789] [--vault <dir>]   Start the flagship Web UI & API server
  kolv init [dir] [--schema personal|codebase] Initialize a new local Markdown vault
  kolv compile <path|url|repo> [--vault <dir>] Compile sources into Review Inbox proposals
  kolv review [--accept <id> | --reject <id>]  Inspect or approve pending diff proposals
  kolv search <query> [--vault <dir>]          Search compiled wiki pages via SQLite FTS5
  kolv mcp [vaultDir]                          Start stdio MCP server for AI coding agents
`);
}

main().catch((err) => {
  console.error("[kolv] Error:", err instanceof Error ? err.message : err);
  process.exit(1);
});
