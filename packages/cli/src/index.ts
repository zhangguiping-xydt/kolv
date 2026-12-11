#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import {
  KolvVault,
  analyzeCodebaseDeep,
  analyzeGitDiffDrift,
  buildContextPack,
  compileSubsystemDeepPage,
  detectLocalEnvironmentProviders,
  discoverAgentSessions,
  distillAgentSessions,
  distillGitHistory,
  estimateCodebaseCompileCost,
  loadSavedCredentials,
  resolveEffectiveRepoRoot,
  type CompileInput,
  type HarnessFormat,
  type KolvConfig,
  type LLMProvider,
  type LLMRuntimeOptions,
  type VaultSchema,
} from "@kolv/core";
import { startKolvMcpStdio } from "@kolv/mcp";
import { startKolvServer } from "./server.js";

const VALID_SCHEMAS = new Set<VaultSchema>(["personal", "codebase", "team-sop"]);
const VALID_PROVIDERS = new Set(["local-heuristic", "openai", "anthropic", "gemini", "ollama"]);
const VALUE_FLAGS = new Set([
  "--vault",
  "--port",
  "--schema",
  "--ci-report",
  "--accept",
  "--reject",
  "--provider",
  "--base",
  "--commits",
  "--budget",
  "--format",
  "--lang",
]);
const BOOL_FLAGS = new Set(["--force", "--auto-accept", "--no-git", "--no-claude-md", "--sessions", "--help", "-h"]);

interface ParsedCliArgs {
  positionals: string[];
  values: Map<string, string>;
  booleans: Set<string>;
}

function parseCommandArgs(rawArgs: string[]): ParsedCliArgs {
  const positionals: string[] = [];
  const values = new Map<string, string>();
  const booleans = new Set<string>();

  for (let i = 0; i < rawArgs.length; i++) {
    const arg = rawArgs[i];
    if (arg === "--") {
      positionals.push(...rawArgs.slice(i + 1));
      break;
    }
    if (arg.startsWith("--") && arg.includes("=")) {
      const eq = arg.indexOf("=");
      const flag = arg.slice(0, eq);
      const val = arg.slice(eq + 1);
      if (!VALUE_FLAGS.has(flag)) {
        throw new Error(`Unknown flag: ${flag}`);
      }
      if (!val.trim()) {
        throw new Error(`Flag ${flag} requires a non-empty value`);
      }
      values.set(flag, val);
      continue;
    }
    if (VALUE_FLAGS.has(arg)) {
      const next = rawArgs[i + 1];
      if (next === undefined || next.startsWith("--")) {
        throw new Error(`Flag ${arg} requires a value`);
      }
      values.set(arg, next);
      i++;
      continue;
    }
    if (BOOL_FLAGS.has(arg)) {
      booleans.add(arg);
      continue;
    }
    if (arg.startsWith("-")) {
      throw new Error(`Unknown flag: ${arg}`);
    }
    positionals.push(arg);
  }

  return { positionals, values, booleans };
}

function assertExistingVault(vaultDir: string): void {
  const resolved = path.resolve(vaultDir);
  if (!fs.existsSync(path.join(resolved, ".kolv", "config.json")) && !fs.existsSync(path.join(resolved, "wiki"))) {
    throw new Error(`No Kolv vault found at "${resolved}". Run \`kolv init "${resolved}"\` first.`);
  }
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

function upsertManagedClaudeMd(filePath: string, projectName: string, vaultDir: string): void {
  const startMarker = "<!-- kolv:start -->";
  const endMarker = "<!-- kolv:end -->";
  const relVault = path.relative(path.dirname(filePath), vaultDir).replace(/\\/g, "/") || ".wiki";
  const block = [
    startMarker,
    `## Kolv Compiled Knowledge Brain (\`${projectName}\`)`,
    "",
    `This repository has a locally compiled living architecture wiki at \`${relVault}/wiki/\` exposed via the \`kolv\` MCP server.`,
    "",
    "- **Before scanning large directories**: call \`kolv_get_context_pack\`, \`kolv_search\`, or \`kolv_mine_hotspots\` to read the architecture map, high-churn hotspots, and co-change contracts.",
    "- **Drill into a subsystem on demand**: call \`kolv_inspect_subsystem\` for file:line invariants and local test entrypoints.",
    "- **Trace dependencies**: call \`kolv_graph_neighbors\` to inspect cross-module links.",
    "- **Check open conflicts**: call \`kolv_list_contradictions\` to avoid repeating deprecated patterns.",
    "- **Save discoveries**: when you uncover a non-obvious gotcha or architectural decision, call \`kolv_propose_knowledge\` to stage a reviewable Markdown diff (never silently overwrite docs).",
    endMarker,
  ].join("\n");

  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, `# ${projectName}\n\n${block}\n`, "utf8");
    return;
  }

  const current = fs.readFileSync(filePath, "utf8");
  const startIdx = current.indexOf(startMarker);
  const endIdx = current.indexOf(endMarker);
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const updated = current.slice(0, startIdx) + block + current.slice(endIdx + endMarker.length);
    fs.writeFileSync(filePath, updated, "utf8");
  } else {
    const sep = current.endsWith("\n") ? "\n" : "\n\n";
    fs.writeFileSync(filePath, `${current}${sep}${block}\n`, "utf8");
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const command = args[0] ?? "serve";

  if (command === "-h" || command === "--help" || command === "help") {
    printHelp();
    return;
  }

  const parsed = parseCommandArgs(args.slice(1));
  if (parsed.booleans.has("--help") || parsed.booleans.has("-h")) {
    printHelp();
    return;
  }

  if (command === "init") {
    const dir = parsed.positionals[0] ?? process.cwd();
    const rawSchema = parsed.values.get("--schema") ?? "personal";
    if (!VALID_SCHEMAS.has(rawSchema as VaultSchema)) {
      throw new Error(`Invalid --schema "${rawSchema}". Allowed: personal, codebase, team-sop`);
    }
    const vault = new KolvVault(dir);
    try {
      const cfg = vault.init({
        schema: rawSchema as VaultSchema,
        autoGitCommit: parsed.booleans.has("--no-git") ? false : undefined,
      });
      console.log(`\n✓ Initialized Kolv vault "${cfg.vaultName}" at ${vault.rootDir}`);
      console.log(`  Schema: ${cfg.schema} | Storage: wiki/*.md + Git + SQLite FTS5`);
      console.log(`\nNext:\n  kolv compile <file|url|repo>\n  kolv serve --vault "${vault.rootDir}"\n`);
    } finally {
      vault.close();
    }
    return;
  }

  if (command === "compile") {
    const target = parsed.positionals[0];
    if (!target) {
      console.error("Usage: kolv compile <path|url|repo> [--vault <dir>] [--force] [--auto-accept] [--ci-report <file>]");
      process.exit(1);
    }
    const vaultDir = parsed.values.get("--vault") ?? process.cwd();
    const autoAccept = parsed.booleans.has("--auto-accept");
    const ciReportPath = parsed.values.get("--ci-report");
    const rawProvider = parsed.values.get("--provider");
    if (rawProvider && !VALID_PROVIDERS.has(rawProvider)) {
      throw new Error(`Invalid --provider "${rawProvider}". Allowed: local-heuristic, openai, anthropic, gemini, ollama`);
    }
    const vault = new KolvVault(vaultDir);

    try {
      vault.init({ schema: target === "." ? "codebase" : undefined });

      const input: CompileInput = /^https?:\/\//i.test(target)
        ? { kind: "url", value: target }
        : { kind: "path", value: target };

      const result = await vault.compile([input], {
        force: parsed.booleans.has("--force"),
        runtime: rawProvider ? { provider: rawProvider as KolvConfig["provider"] } : undefined,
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

      let autoAcceptedCount = 0;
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
          try {
            vault.acceptProposal(p.id);
            autoAcceptedCount++;
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            console.error(`  ! Skipped auto-accept for [${p.id}]: ${msg}`);
            reportLines.push(`  - ⚠ Auto-accept skipped for \`${p.id}\`: ${msg}`);
          }
        }
      }
      if (autoAccept && autoAcceptedCount > 0) {
        console.log(`✓ Auto-accepted ${autoAcceptedCount} proposal(s) into wiki/`);
      }
      if (ciReportPath) {
        const resolvedReport = path.resolve(ciReportPath);
        fs.mkdirSync(path.dirname(resolvedReport), { recursive: true });
        fs.writeFileSync(resolvedReport, reportLines.join("\n") + "\n", "utf8");
        console.log(`✓ Wrote CI PR report to ${ciReportPath}`);
      }
    } finally {
      vault.close();
    }
    return;
  }

  if (command === "search") {
    const query = parsed.positionals.join(" ").trim();
    const vaultDir = parsed.values.get("--vault") ?? process.cwd();
    assertExistingVault(vaultDir);
    const vault = new KolvVault(vaultDir);
    try {
      const hits = vault.search(query, 10);
      if (hits.length === 0) {
        console.log("No matching wiki pages found.");
      } else {
        for (const h of hits) {
          console.log(`• ${h.title} ([[${h.slug}]]) [${h.category}]`);
          console.log(`  ${h.summary}`);
        }
      }
    } finally {
      vault.close();
    }
    return;
  }

  if (command === "review") {
    const vaultDir = parsed.values.get("--vault") ?? process.cwd();
    const acceptId = parsed.values.get("--accept");
    const rejectId = parsed.values.get("--reject");
    if (acceptId && rejectId) {
      throw new Error("Cannot pass both --accept and --reject in the same command");
    }
    assertExistingVault(vaultDir);
    const vault = new KolvVault(vaultDir);
    try {
      if (acceptId) {
        const { page } = vault.acceptProposal(acceptId, undefined, { force: parsed.booleans.has("--force") });
        console.log(`✓ Accepted & committed wiki/${page.slug}.md`);
        return;
      }
      if (rejectId) {
        vault.rejectProposal(rejectId);
        console.log(`✕ Rejected proposal ${rejectId}`);
        return;
      }

      const pending = vault.listProposals("pending");
      console.log(`Pending Review Inbox (${pending.length}):`);
      for (const p of pending) {
        const alert = p.contradictions.length ? ` ⚠ ${p.contradictions.length} contradiction(s)` : "";
        console.log(`  [${p.id}] ${p.action.toUpperCase()} ${p.title} (+${p.stats.additions}/-${p.stats.deletions})${alert}`);
        console.log(`    Reason: ${p.reason}`);
      }
    } finally {
      vault.close();
    }
    return;
  }

  if (command === "watch") {
    const target = path.resolve(parsed.positionals[0] ?? process.cwd());
    if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) {
      throw new Error(`Watch target directory not found: ${target}`);
    }
    const vaultDir = path.resolve(parsed.values.get("--vault") ?? path.join(target, ".wiki"));
    const vault = new KolvVault(vaultDir);
    vault.init({ schema: fs.existsSync(path.join(target, ".git")) ? "codebase" : "personal" });

    console.log(`\n👁  Kolv Watch started (Smart Auto-Merge ON)`);
    console.log(`   Watching: ${target}`);
    console.log(`   Vault:    ${vaultDir}`);
    console.log(`   Clean updates auto-merge into wiki/; only contradictions pause for review.\n`);

    let timer: ReturnType<typeof setTimeout> | null = null;
    let running = false;
    let shuttingDown = false;
    let pendingReason: string | null = null;
    let activeCompilePromise: Promise<void> | null = null;

    const trigger = async (reason: string) => {
      if (shuttingDown) return;
      if (running) {
        pendingReason = reason;
        return;
      }
      running = true;
      const runPromise = (async () => {
        try {
          const res = await vault.compile([{ kind: "path", value: target }], {
            force: false,
            autoMergeClean: true,
          });
          if (res.autoMerged.length > 0 || res.heldForReview.length > 0) {
            console.log(
              `[${new Date().toLocaleTimeString()}] (${reason}) ✓ ${res.autoMerged.length} auto-merged · ⚠ ${res.heldForReview.length} contradiction(s) held for review`
            );
          }
        } catch (err) {
          console.error(`[kolv watch] compile error:`, err instanceof Error ? err.message : err);
        } finally {
          running = false;
          activeCompilePromise = null;
          if (!shuttingDown && pendingReason) {
            const next = pendingReason;
            pendingReason = null;
            void trigger(next);
          }
        }
      })();
      activeCompilePromise = runPromise;
      await runPromise;
    };

    await trigger("initial sync");

    const ignoredSegments = new Set([".git", ".wiki", ".kolv", "node_modules", "dist", "build", ".next", "target"]);
    const watcher = fs.watch(target, { recursive: true }, (_event, filename) => {
      if (shuttingDown || !filename) return;
      const fullChanged = path.resolve(target, filename.toString());
      // Always ignore changes inside the active vaultDir (prevents infinite loops with custom --vault paths)
      if (fullChanged === vaultDir || fullChanged.startsWith(vaultDir + path.sep)) {
        return;
      }
      const norm = filename.toString().replace(/\\/g, "/");
      const segments = norm.split("/").filter(Boolean);
      if (segments.some((seg) => ignoredSegments.has(seg))) {
        return;
      }
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void trigger(norm), 1800);
    });

    watcher.on("error", (err) => {
      console.error(`[kolv watch] watcher error:`, err instanceof Error ? err.message : err);
    });

    await new Promise<void>((resolve) => {
      const shutdown = () => {
        if (shuttingDown) return;
        shuttingDown = true;
        pendingReason = null;
        if (timer) clearTimeout(timer);
        try {
          watcher.close();
        } catch {
          // ignore
        }
        const finish = () => {
          try {
            vault.close();
          } catch {
            // ignore
          }
          resolve();
        };
        if (activeCompilePromise) {
          void activeCompilePromise.finally(finish);
        } else {
          finish();
        }
      };
      process.once("SIGINT", shutdown);
      process.once("SIGTERM", shutdown);
    });
    return;
  }

  if (command === "attach") {
    const projectDir = path.resolve(parsed.positionals[0] ?? process.cwd());
    if (!fs.existsSync(projectDir) || !fs.statSync(projectDir).isDirectory()) {
      throw new Error(`Project directory not found: ${projectDir}`);
    }
    const vaultDir = path.resolve(parsed.values.get("--vault") ?? path.join(projectDir, ".wiki"));
    const explicitProvider = parsed.values.get("--provider");
    if (explicitProvider && !VALID_PROVIDERS.has(explicitProvider)) {
      throw new Error(`Invalid --provider "${explicitProvider}". Allowed: local-heuristic, openai, anthropic, gemini, ollama`);
    }

    const envStatus = await detectLocalEnvironmentProviders();
    const chosenProvider = (explicitProvider as KolvConfig["provider"] | undefined) ?? envStatus.recommended.provider;
    const chosenModel =
      !explicitProvider && envStatus.recommended.provider === chosenProvider
        ? envStatus.recommended.model
        : undefined;

    const effectiveDir = resolveEffectiveRepoRoot(projectDir);
    const isCodebase =
      fs.existsSync(path.join(effectiveDir, ".git")) ||
      fs.existsSync(path.join(effectiveDir, "package.json")) ||
      fs.existsSync(path.join(effectiveDir, "Cargo.toml")) ||
      fs.existsSync(path.join(effectiveDir, "go.mod")) ||
      fs.existsSync(path.join(effectiveDir, "pyproject.toml"));

    console.log(`\n⚡ Kolv Attach — "${path.basename(projectDir)}"`);
    console.log(
      `   Engine:   ${chosenProvider}${chosenModel && chosenModel !== chosenProvider ? ` (${chosenModel})` : ""}${
        explicitProvider
          ? " [explicit --provider]"
          : envStatus.recommended.source === "env"
            ? ` [auto-detected via ${envStatus.recommended.envVar}]`
            : envStatus.recommended.source === "ollama"
              ? " [auto-detected local Ollama]"
              : " [zero-key local]"
      }`
    );

    if (isCodebase) {
      try {
        const preview = analyzeCodebaseDeep(projectDir);
        const est = estimateCodebaseCompileCost(preview, chosenProvider);
        console.log(
          `   Scope:    ${preview.totalFiles} files (${preview.totalLines.toLocaleString()} LOC) across ${preview.modules.length} modules`
        );
        console.log(
          `   Estimate: ${est.llmCalls} LLM call(s) · ~${est.estimatedInputTokens.toLocaleString()} in / ~${est.estimatedOutputTokens.toLocaleString()} out tokens · ~$${est.estimatedUsd.toFixed(4)}`
        );
      } catch {
        // non-fatal preview error; proceed to compile
      }
    }

    const vault = new KolvVault(vaultDir);
    let compiled;
    try {
      vault.init({ schema: isCodebase ? "codebase" : "personal", vaultName: `${path.basename(projectDir)} Brain` });

      compiled = await vault.compile([{ kind: "path", value: projectDir }], {
        force: parsed.booleans.has("--force"),
        autoMergeClean: true,
        runtime: {
          provider: chosenProvider,
          ...(chosenModel && chosenModel !== "local-heuristic" ? { model: chosenModel } : {}),
        },
        onEvent: (ev) => {
          console.log(`   [${String(ev.progress).padStart(3, " ")}%] (${ev.stage}) ${ev.message}`);
        },
      });
    } finally {
      vault.close();
    }

    const mcpEntry = {
      command: "npx",
      args: ["-y", "kolv", "mcp", vaultDir],
    };

    // Safely merge .mcp.json for Claude Code & .cursor/mcp.json for Cursor without wiping malformed files
    const targets = [
      path.join(projectDir, ".mcp.json"),
      path.join(projectDir, ".cursor", "mcp.json"),
    ];
    for (const cfgPath of targets) {
      fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
      let existing: Record<string, unknown> = {};
      if (fs.existsSync(cfgPath)) {
        const raw = fs.readFileSync(cfgPath, "utf8");
        let parsedCfg: unknown;
        try {
          parsedCfg = JSON.parse(raw);
        } catch (err) {
          throw new Error(
            `Refusing to overwrite malformed JSON in ${cfgPath}: ${err instanceof Error ? err.message : String(err)}`
          );
        }
        if (!isPlainObject(parsedCfg)) {
          throw new Error(`Refusing to overwrite ${cfgPath}: root JSON value must be an object`);
        }
        if (parsedCfg.mcpServers !== undefined && !isPlainObject(parsedCfg.mcpServers)) {
          throw new Error(`Refusing to overwrite ${cfgPath}: "mcpServers" must be an object`);
        }
        existing = parsedCfg;
      }
      const prevServers = isPlainObject(existing.mcpServers) ? existing.mcpServers : {};
      existing.mcpServers = { ...prevServers, kolv: mcpEntry };
      fs.writeFileSync(cfgPath, JSON.stringify(existing, null, 2) + "\n", "utf8");
    }

    // Upsert managed Kolv instruction block into CLAUDE.md unless --no-claude-md is passed
    let claudeMdPath: string | null = null;
    if (!parsed.booleans.has("--no-claude-md")) {
      claudeMdPath = path.join(projectDir, "CLAUDE.md");
      upsertManagedClaudeMd(claudeMdPath, path.basename(projectDir), vaultDir);
    }

    console.log(`\n✓ Kolv attached to "${path.basename(projectDir)}"`);
    console.log(`  • Compiled wiki:  ${vaultDir}/wiki (${compiled.autoMerged.length} auto-merged, ${compiled.heldForReview.length} conflicts)`);
    console.log(`  • Claude Code:    wrote ${path.join(projectDir, ".mcp.json")}`);
    console.log(`  • Cursor / IDE:   wrote ${path.join(projectDir, ".cursor/mcp.json")}`);
    if (claudeMdPath) {
      console.log(`  • Agent Guide:    updated ${claudeMdPath}`);
    }
    console.log(`\nNext:\n  kolv serve --vault "${vaultDir}"   # Inspect Knowledge Graph & Diff Inbox\n  kolv drift . --vault "${vaultDir}" # Check which wiki pages drifted after git changes\n  kolv watch . --vault "${vaultDir}" # Silent background auto-sync\n`);
    return;
  }

  if (command === "drift") {
    const repoDir = path.resolve(parsed.positionals[0] ?? process.cwd());
    const vaultDir = path.resolve(parsed.values.get("--vault") ?? path.join(repoDir, ".wiki"));
    assertExistingVault(vaultDir);
    const baseRef = parsed.values.get("--base");
    const vault = new KolvVault(vaultDir);
    try {
      const pages = vault.listPages();
      const report = analyzeGitDiffDrift(repoDir, pages, baseRef);
      console.log(`\n🔍 Kolv Drift Check (${report.diffScope})`);
      console.log(`   Repo:    ${report.repoPath}`);
      console.log(`   Vault:   ${vaultDir}`);
      if (report.changedFiles.length === 0) {
        console.log(`\n✓ No source changes detected in ${report.diffScope}. Compiled wiki is up to date.\n`);
        return;
      }
      console.log(`   Changed: ${report.changedFiles.length} file(s) across ${report.impactedModules.length} module(s)`);
      for (const im of report.impactedModules.slice(0, 10)) {
        console.log(`     • ${im.moduleKey} (${im.files.length} file${im.files.length > 1 ? "s" : ""})`);
      }
      if (report.impactedPages.length === 0) {
        console.log(`\n✓ No compiled wiki pages appear impacted.\n`);
      } else {
        console.log(`\n⚠ ${report.impactedPages.length} compiled wiki page(s) may be stale:`);
        for (const ip of report.impactedPages) {
          console.log(`   - wiki/${ip.slug}.md (${ip.title}) ← [${ip.matchedModules.join(", ")}]`);
        }
        console.log(`\nRun \`kolv compile "${repoDir}" --vault "${vaultDir}" --force\` to refresh.\n`);
      }
    } finally {
      vault.close();
    }
    return;
  }

  if (command === "distill") {
    const useSessions = parsed.booleans.has("--sessions");
    const autoMergeClean = parsed.booleans.has("--auto-accept");
    const repoDir = path.resolve(parsed.positionals[0] ?? process.cwd());
    const vaultDir = path.resolve(parsed.values.get("--vault") ?? path.join(repoDir, ".wiki"));
    const lang = parsed.values.get("--lang") === "zh" ? "zh" : "en";
    const explicitProvider = parsed.values.get("--provider");
    const saved = loadSavedCredentials();
    const runtime: LLMRuntimeOptions = {
      language: lang,
      ...(explicitProvider
        ? { provider: explicitProvider as LLMProvider }
        : saved?.provider && saved.provider !== "local-heuristic"
          ? { provider: saved.provider, model: saved.model, apiKey: saved.apiKey, baseUrl: saved.baseUrl }
          : {}),
    };
    const vault = new KolvVault(vaultDir);
    vault.init();
    try {
      if (useSessions) {
        const discovered = discoverAgentSessions(5);
        if (discovered.length === 0) {
          console.log("[kolv] No local Claude Code or Codex sessions found.");
          return;
        }
        const res = await distillAgentSessions(
          vault,
          discovered.map((s) => s.path),
          { autoMergeClean, runtime }
        );
        console.log(`[kolv] ${res.message}`);
        if (res.proposal) console.log(`  Proposal: ${res.proposal.id} (${res.proposal.title})`);
      } else {
        const commits = Number(parsed.values.get("--commits") ?? 200);
        const res = await distillGitHistory(vault, repoDir, {
          maxCommits: Number.isFinite(commits) ? commits : 200,
          autoMergeClean,
          runtime,
        });
        console.log(`[kolv] ${res.message}`);
        if (res.proposal) console.log(`  Proposal: ${res.proposal.id} (${res.proposal.title})`);
      }
    } finally {
      vault.close();
    }
    return;
  }

  if (command === "deep") {
    const repoDir = path.resolve(parsed.positionals[0] ?? process.cwd());
    const subsystem = parsed.positionals[1]?.trim();
    if (!subsystem) {
      throw new Error(
        "Usage: kolv deep <repoDir> <subsystemRelPath> [--vault <dir>] [--commits 160] [--lang zh|en] [--auto-accept]"
      );
    }
    const vaultDir = path.resolve(parsed.values.get("--vault") ?? path.join(repoDir, ".wiki"));
    const lang = parsed.values.get("--lang") === "zh" ? "zh" : "en";
    const commits = Number(parsed.values.get("--commits") ?? 160);
    const autoMergeClean = parsed.booleans.has("--auto-accept");
    const explicitProvider = parsed.values.get("--provider");
    const saved = loadSavedCredentials();
    const runtime: LLMRuntimeOptions = {
      language: lang,
      ...(explicitProvider
        ? { provider: explicitProvider as LLMProvider }
        : saved?.provider && saved.provider !== "local-heuristic"
          ? { provider: saved.provider, model: saved.model, apiKey: saved.apiKey, baseUrl: saved.baseUrl }
          : {}),
    };
    const vault = new KolvVault(vaultDir);
    vault.init({ schema: "codebase" });
    try {
      const res = await compileSubsystemDeepPage(vault, repoDir, subsystem, {
        maxCommits: Number.isFinite(commits) ? commits : 160,
        autoMergeClean,
        runtime,
      });
      console.log(`[kolv] ${res.message}`);
      console.log(
        `  Analyzed ${res.analyzedFiles} core/high-churn file(s) · ${res.subsystemFixes} subsystem fix(es) · provider=${res.providerUsed}${res.modelUsed ? `:${res.modelUsed}` : ""}`
      );
      if (res.llmWarning) console.log(`  Warning: ${res.llmWarning}`);
      console.log(`  Proposal: ${res.proposal.id} (${res.slug})`);
    } finally {
      vault.close();
    }
    return;
  }

  if (command === "pack") {
    const task = parsed.positionals.join(" ").trim();
    if (!task) {
      throw new Error('Usage: kolv pack "<task description>" [--vault <dir>] [--budget 3000] [--format claude|cursor|agents|markdown]');
    }
    const vaultDir = path.resolve(parsed.values.get("--vault") ?? process.cwd());
    assertExistingVault(vaultDir);
    const budget = Number(parsed.values.get("--budget") ?? 3000);
    const fmt = (parsed.values.get("--format") ?? "markdown") as HarnessFormat;
    const lang = parsed.values.get("--lang") === "zh" ? "zh" : "en";
    const vault = new KolvVault(vaultDir);
    vault.init();
    try {
      const pack = buildContextPack(vault, {
        task,
        maxTokens: Number.isFinite(budget) ? budget : 3000,
        format: ["markdown", "claude", "cursor", "agents"].includes(fmt) ? fmt : "markdown",
        language: lang,
        source: "cli",
      });
      process.stderr.write(
        `[kolv] Context Pack: ${pack.packTokens.toLocaleString()} tokens (baseline ${pack.baselineTokens.toLocaleString()}, saved ${pack.compressionPercent}%)\n`
      );
      process.stdout.write(pack.content);
    } finally {
      vault.close();
    }
    return;
  }

  if (command === "mcp") {
    const vaultDir = path.resolve(
      parsed.values.get("--vault") ?? parsed.positionals[0] ?? process.env.KOLV_VAULT ?? process.cwd()
    );
    await startKolvMcpStdio(vaultDir);
    return;
  }

  if (command === "serve") {
    const rawPort = parsed.values.get("--port") ?? process.env.PORT;
    let port = 4789;
    if (rawPort !== undefined) {
      if (!/^\d+$/.test(rawPort.trim())) {
        throw new Error(`Invalid port "${rawPort}". Expected an integer between 0 and 65535.`);
      }
      port = Number(rawPort.trim());
      if (!Number.isInteger(port) || port < 0 || port > 65535) {
        throw new Error(`Invalid port "${rawPort}". Expected an integer between 0 and 65535.`);
      }
    }
    const vaultDir = parsed.values.get("--vault");
    const { url, server } = await startKolvServer({ port, vaultDir });

    const shutdown = () => {
      server.close(() => process.exit(0));
      if (typeof server.closeAllConnections === "function") {
        server.closeAllConnections();
      }
      setTimeout(() => process.exit(0), 2000).unref();
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);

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

function printHelp(): void {
  console.log(`
Kolv — The Local-First AI Knowledge Compiler

Usage:
  kolv serve [--port 4789] [--vault <dir>]            Start the flagship Web UI & API server
  kolv attach [dir] [--vault <dir>] [--no-claude-md]  1-command setup: auto-detect LLM, compile repo, wire MCP & CLAUDE.md
  kolv drift [dir] [--vault <dir>] [--base <git-ref>] Check which compiled wiki pages drifted after git changes
  kolv distill [dir] [--vault <dir>] [--commits 200] [--sessions] Mine Git bug-pattern hotspots or AI sessions into Review Inbox
  kolv deep <dir> <subsystem> [--vault <dir>] [--auto-accept] Deep-compile a specific subsystem (invariants, churn & audit checklist)
  kolv pack "<task>" [--vault <dir>] [--budget 3000] [--format claude|cursor|agents] Compile a token-budgeted Context Pack
  kolv watch [dir] [--vault <dir>]                    Silently watch files & auto-merge clean updates (halt only on conflicts)
  kolv init [dir] [--schema personal|codebase] [--no-git] Initialize a new local Markdown vault
  kolv compile <path|url|repo> [--vault <dir>] [--provider <p>] Compile sources into Review Inbox proposals
  kolv review [--accept <id> [--force] | --reject <id>] Inspect or approve pending diff proposals
  kolv search <query> [--vault <dir>]                 Search compiled wiki pages via SQLite FTS5
  kolv mcp [vaultDir | --vault <dir>]                 Start stdio MCP server for AI coding agents
`);
}

main().catch((err) => {
  console.error("[kolv] Error:", err instanceof Error ? err.message : err);
  process.exit(1);
});
