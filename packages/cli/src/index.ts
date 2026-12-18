#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import {
  KolvVault,
  learnFromTest,
  watchTestLessons,
  recheckLesson,
  proposeLesson,
  parseConditions,
  recallKnowledge,
  usageStudy,
  analyzeCodebaseDeep,
  analyzeGitDiffDrift,
  buildContextPackAsync,
  indexSourceSemantics,
  warmSourceEncoder,
  learnProjectHistory,
  refreshProjectHistory,
  forgetProjectHistory,
  relatedProjectFiles,
  compileSubsystemDeepPage,
  detectLocalEnvironmentProviders,
  discoverAgentSessions,
  distillAgentSessions,
  distillGitHistory,
  estimateCodebaseCompileCost,
  loadSavedCredentials,
  readIndexedSource,
  traceSourceCalls,
  predictImpact,
  resolveEffectiveRepoRoot,
  syncHarnessRules,
  workTreeRoot,
  type CompileInput,
  type HarnessFormat,
  type KolvConfig,
  type LLMProvider,
  type LLMRuntimeOptions,
  type VaultSchema,
} from "@kolv/core";
import { startKolvMcpStdio } from "@kolv/mcp";
import { getMcpEntry, startKolvServer } from "./server.js";

const VALID_SCHEMAS = new Set<VaultSchema>(["personal", "codebase", "team-sop"]);
const VALID_PROVIDERS = new Set(["local-heuristic", "openai", "anthropic", "gemini", "ollama"]);
const VALUE_FLAGS = new Set([
  "--vault",
  "--port",
  "--depth",
  "--solution",
  "--when",
  "--topic",
  "--verification",
  "--evidence",
  "--code",
  "--aliases",
  "--agent",
  "--slug",
  "--schema",
  "--ci-report",
  "--accept",
  "--reject",
  "--provider",
  "--base",
  "--commits",
  "--budget",
  "--mode",
  "--intent",
  "--retrieval",
  "--symbols",
  "--format",
  "--lang",
]);
const BOOL_FLAGS = new Set(["--auto-refresh", "--details", "--history", "--warm", "--force", "--auto-accept", "--no-git", "--no-claude-md", "--learn-tests", "--sessions", "--help", "-h"]);

// Keep stdin bounded even if a client never sends a newline.
async function* requestLines() {
  process.stdin.setEncoding("utf8");
  let pending = "";
  for await (const chunk of process.stdin) {
    const lines = (pending + chunk).split("\n");
    pending = lines.pop()!.slice(0, 8193);
    yield* lines;
  }
  if (pending) yield pending;
}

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
      if (flag === "--when" && values.has(flag)) throw new Error("Provide one --when JSON object");
      values.set(flag, val);
      continue;
    }
    if (VALUE_FLAGS.has(arg)) {
      const next = rawArgs[i + 1];
      if (next === undefined || next.startsWith("--")) {
        throw new Error(`Flag ${arg} requires a value`);
      }
      if (arg === "--when" && values.has(arg)) throw new Error("Provide one --when JSON object");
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

function conditions(args: ParsedCliArgs) {
  const text = args.values.get("--when");
  if (text === undefined) return;
  try {
    return parseConditions(JSON.parse(text));
  } catch {
    throw new Error('Expected --when with a JSON object of short string conditions, e.g. \'{"region":"EU"}\'');
  }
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

function agentGuide(filePath: string, projectName: string, vaultDir: string, learn: boolean): string {
  const relVault = path.relative(path.dirname(filePath), vaultDir).replace(/\\/g, "/") || ".wiki";
  return [
    `## Kolv Compiled Knowledge Brain (\`${projectName}\`)`,
    "",
    `This repository has a locally compiled living architecture wiki at \`${relVault}/wiki/\` exposed via the \`kolv\` MCP server.`,
    "",
    "- **Before scanning large directories**: call \`kolv_get_context_pack\`, \`kolv_search\`, or \`kolv_mine_hotspots\` to read the architecture map, high-churn hotspots, and co-change contracts.",
    "- To check the scope of a change, use mode=impact with the task or path:line. Verify callers and related declarations before editing. Treat these as candidates only.",
    "- For reviewed lessons, use mode=memory with confirmed when fields. Add details=true only when you need verification. If conditions differ or are unknown, check current source.",
    "- **Drill into a subsystem on demand**: call \`kolv_inspect_subsystem\` for file:line invariants and local test entrypoints.",
    "- **Trace dependencies**: call \`kolv_graph_neighbors\` to inspect cross-module links.",
    "- **Check open conflicts**: call \`kolv_list_contradictions\` to avoid repeating deprecated patterns.",
    "- **Save discoveries**: when you uncover a non-obvious gotcha or architectural decision, call \`kolv_propose_knowledge\` to stage a reviewable Markdown diff (never silently overwrite docs).",
    ...(learn ? [
      "- When watch --learn-tests already covers the assertion, let watch verify the result. Do not duplicate its proposal.",
      "- For an authorized fix in a trusted project, use 'kolv learn TEST --vault PATH' as the final regression check. Use this project's vault and a pytest file::test_name or a Node test file with one named test.",
      "- Supply --solution with a short, non-sensitive description of the fix. If behavior depends on inputs, add --when with a JSON object of confirmed string conditions. For changes across files, list the relevant file#function bindings in --code, separated by commas. Report the proposal ID and leave approval to the user.",
    ] : []),
  ].join("\n");
}

function defaultVaultDir(cwd: string): string {
  const root = workTreeRoot(cwd);
  if (!root) {
    throw new Error("No Git repository contains this directory. Pass --vault <dir> to choose where the vault is created.");
  }
  return path.join(root, ".wiki");
}

// Keys saved in Studio serve the command line only for the provider the vault
// already uses. A --provider flag still wins, and this never switches provider.
function savedRuntime(vault: KolvVault): LLMRuntimeOptions | undefined {
  const saved = loadSavedCredentials();
  if (!saved?.apiKey || saved.provider !== vault.getConfig().provider) return undefined;
  return { provider: saved.provider, model: saved.model, apiKey: saved.apiKey, baseUrl: saved.baseUrl };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const command = args[0] ?? "serve";

  if (command === "-h" || command === "--help" || command === "help") {
    printHelp(args.slice(1).includes("--all") || args.slice(1).includes("-a"));
    return;
  }

  if (args.slice(1).includes("--help") || args.slice(1).includes("-h")) {
    printHelp(args.slice(1).includes("--all") || args.slice(1).includes("-a"));
    return;
  }

  const parsed = parseCommandArgs(args.slice(1));

  if (parsed.values.has("--when") && !["learn", "remember", "recall", "pack", "impact"].includes(command))
    throw new Error("Use --when with learn, remember, recall, pack or impact");
  if (parsed.booleans.has("--details") && !["recall", "pack"].includes(command))
    throw new Error("Use --details with recall or pack");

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

  if (command === "study") {
    const root = path.resolve(parsed.values.get("--vault") ?? process.cwd());
    assertExistingVault(root);
    const [action = "report", id, rating] = parsed.positionals;
    console.log(JSON.stringify(usageStudy(root, action, id, rating), null, 2));
    return;
  }

  if (command === "compile") {
    const target = parsed.positionals[0];
    if (!target) {
      console.error("Usage: kolv compile <path|url|repo> [--vault <dir>] [--force] [--auto-accept] [--ci-report <file>]");
      process.exit(1);
    }
    // Without --vault, a project keeps its vault next to its repository root.
    // The current directory is never made into a vault: that would nest one
    // Git repository inside another.
    const vaultDir = parsed.values.get("--vault") ?? defaultVaultDir(process.cwd());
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
        autoMergeClean: autoAccept,
        runtime: rawProvider ? { provider: rawProvider as KolvConfig["provider"] } : savedRuntime(vault),
        onEvent: (ev) => {
          console.log(`[${String(ev.progress).padStart(3, " ")}%] (${ev.stage}) ${ev.message}`);
        },
      });

      console.log(
        `\n✓ Staged ${result.heldForReview.length} proposal(s) in Review Inbox (${result.skippedSources} unchanged skipped).`
      );
      for (const failed of result.failedSources) {
        console.log(`  ⚠ Not compiled: ${failed.source} — ${failed.reason}. It is retried on the next run.`);
      }
      const reportLines: string[] = [
        "## Kolv Living Wiki Update",
        "",
        `- **Processed sources**: ${result.processedSources} (${result.skippedSources} unchanged skipped)`,
        `- **Proposals generated**: ${result.proposals.length}`,
        `- **Not compiled (model call failed)**: ${result.failedSources.length}`,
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
      }
      if (autoAccept) {
        console.log(`✓ Auto-accepted ${result.autoMerged.length} clean proposal(s) into wiki/`);
        reportLines.push("", `Auto-accepted: ${result.autoMerged.length}. Held for review: ${result.heldForReview.length}.`);
      }
      for (const failed of result.failedSources) {
        reportLines.push(`- **NOT COMPILED** \`${failed.source}\` — the model call failed: ${failed.reason}`);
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
    const verifyTests = parsed.booleans.has("--learn-tests")
      ? watchTestLessons(vault, target, parsed.positionals.slice(1))
      : undefined;
    vault.init({ schema: verifyTests || fs.existsSync(path.join(target, ".git")) ? "codebase" : "personal" });

    console.log(`\n👁  Kolv Watch started (Smart Auto-Merge ON)`);
    console.log(`   Watching: ${target}`);
    console.log(`   Vault:    ${vaultDir}`);
    console.log(`   Clean updates auto-merge into wiki/; only contradictions pause for review.\n`);

    let timer: ReturnType<typeof setTimeout> | null = null;
    let historyTimer: ReturnType<typeof setTimeout> | undefined;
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
          const res = await vault.compile([{ kind: verifyTests ? "codebase" : "path", value: target }], {
            force: false,
            autoMergeClean: true,
            runtime: savedRuntime(vault),
          });
          if (verifyTests && !res.failedSources.length) {
            console.log("[kolv watch] tests " + JSON.stringify(verifyTests()));
          }
          if (res.autoMerged.length > 0 || res.heldForReview.length > 0 || res.failedSources.length > 0) {
            const notCompiled = res.failedSources.length
              ? ` · ✗ ${res.failedSources.length} not compiled (model call failed, retried)`
              : "";
            console.log(
              `[${new Date().toLocaleTimeString()}] (${reason}) ✓ ${res.autoMerged.length} auto-merged · ⚠ ${res.heldForReview.length} contradiction(s) held for review${notCompiled}`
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

    const ignoredSegments = new Set([".git", ".wiki", ".kolv", "node_modules", "dist", "build", ".next", "target", ".pytest_cache", "__pycache__"]);
    const watcher = fs.watch(target, { recursive: true }, (_event, filename) => {
      if (shuttingDown || !filename) return;
      const fullChanged = path.resolve(target, filename.toString());
      // Always ignore changes inside the active vaultDir (prevents infinite loops with custom --vault paths)
      if (fullChanged === vaultDir || fullChanged.startsWith(vaultDir + path.sep)) {
        return;
      }
      const norm = filename.toString().replace(/\\/g, "/");
      // A commit can arrive after the debounce for the last source edit.
      // Never trigger compilation or test execution on a Git metadata event.
      if (/^\.git\/(?:HEAD|packed-refs|refs\/heads\/.+)$/.test(norm) && !norm.endsWith(".lock")) {
        clearTimeout(historyTimer);
        historyTimer = setTimeout(() => void refreshProjectHistory(vault, [target]), 500);
        return;
      }
      const segments = norm.split("/").filter(Boolean);
      if (segments.some((seg) => ignoredSegments.has(seg))) {
        return;
      }
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void trigger(norm), 1800);
    });

    void trigger("initial sync");
    watcher.on("error", (err) => {
      console.error(`[kolv watch] watcher error:`, err instanceof Error ? err.message : err);
    });

    await new Promise<void>((resolve) => {
      const shutdown = () => {
        if (shuttingDown) return;
        shuttingDown = true;
        pendingReason = null;
        if (timer) clearTimeout(timer);
        clearTimeout(historyTimer);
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

    const localModel = explicitProvider ? undefined :
      (await detectLocalEnvironmentProviders()).detected.find((entry) => entry.source === "ollama");
    const chosenProvider = (explicitProvider as LLMProvider | undefined) ?? localModel?.provider ?? "local-heuristic";
    const chosenModel = localModel?.model;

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
          : localModel ? " [auto-detected local Ollama]" : " [zero-key local]"
      }`
    );

    if (isCodebase && chosenProvider !== "local-heuristic") {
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
          ...(localModel ? { model: localModel.model, baseUrl: "http://127.0.0.1:11434" } : {}),
        },
        onEvent: (ev) => {
          console.log(`   [${String(ev.progress).padStart(3, " ")}%] (${ev.stage}) ${ev.message}`);
        },
      });
    } finally {
      vault.close();
    }

    const mcpEntry = getMcpEntry(vaultDir);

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
      syncHarnessRules(projectDir, "claude", agentGuide(claudeMdPath, path.basename(projectDir), vaultDir, parsed.booleans.has("--learn-tests")));
    }
    if (parsed.booleans.has("--learn-tests")) {
      const agents = path.join(projectDir, "AGENTS.md");
      if (fs.lstatSync(agents, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error("Refusing to replace linked AGENTS.md");
      syncHarnessRules(projectDir, "agents", agentGuide(agents, path.basename(projectDir), vaultDir, true));
      console.log("  • Test handoff enabled in " + agents);
    }

    console.log(`\n✓ Kolv attached to "${path.basename(projectDir)}"`);
    console.log(`  • Compiled wiki:  ${vaultDir}/wiki (${compiled.autoMerged.length} auto-merged, ${compiled.heldForReview.length} conflicts${compiled.failedSources.length ? `, ${compiled.failedSources.length} not compiled because the model call failed` : ""})`);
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

  if (
    [
      "index-semantic",
      "excerpt",
      "trace",
      "impact",
      "learn-history",
      "forget-history",
      "related",
      "recall",
      "remember",
      "learn",
      "recheck",
    ].includes(command)
  ) {
    const dir = path.resolve(parsed.values.get("--vault") ?? process.cwd());
    if (command === "forget-history") {
      const [project] = parsed.positionals;
      if (!project || parsed.positionals.length !== 1) throw new Error("Specify the compiled Git root");
      // Compute the external cache key without opening or recreating a removed vault.
      forgetProjectHistory(new KolvVault(dir), project);
      return;
    }
    assertExistingVault(dir);
    const vault = new KolvVault(dir);
    try {
      vault.init();
      if (command === "index-semantic") {
        console.log(JSON.stringify(await indexSourceSemantics(vault)));
        return;
      }
      if (command === "recheck") {
        if (parsed.positionals.length !== 2 || parsed.booleans.size ||
            [...parsed.values.keys()].some((k) => k !== "--vault"))
          throw new Error("Use recheck <lesson-slug> <original-test> [--vault dir]");
        const [slug, test] = parsed.positionals;
        const { staged, proposal: { id, targetSlug, status } } = recheckLesson(vault, process.cwd(), slug, test);
        console.log(JSON.stringify({ staged, id, targetSlug, status }));
        return;
      }
      if (command === "learn") {
        if (parsed.positionals.length !== 1 || parsed.booleans.size ||
            [...parsed.values.keys()].some((k) => !["--code", "--topic", "--solution", "--agent", "--vault", "--when"].includes(k)))
          throw new Error("Use learn <test> [--code file#function] [--topic title] [--solution text] [--agent name] [--vault dir]");
        const { staged, proposal: { id, targetSlug, status } } = learnFromTest(vault, {
          root: process.cwd(),
          test: parsed.positionals[0],
          when: conditions(parsed),
          topic: parsed.values.get("--topic"),
          solution: parsed.values.get("--solution"),
          code: parsed.values.get("--code")?.split(",").map((s) => s.trim()),
          agentName: parsed.values.get("--agent"),
        });
        console.log(JSON.stringify({ staged, id, targetSlug, status }));
        return;
      }
      if (command === "recall" || command === "remember") {
        const topic = parsed.positionals.join(" ").trim();
        if (!topic || topic.length > 1000) throw new Error("Provide a topic or question");
        const when = conditions(parsed);
        if (command === "recall") {
          const details = parsed.booleans.has("--details");
          console.log(JSON.stringify(recallKnowledge(vault, topic, "cli", { when, details }), null, details ? 2 : 0));
        } else {
          const { id, targetSlug, status } = proposeLesson(vault, {
            topic,
            when,
            solution: parsed.values.get("--solution") ?? "",
            verification: parsed.values.get("--verification") ?? "",
            evidence:
              parsed.values
                .get("--evidence")
                ?.split(",")
                .map((s) => s.trim()) ?? [],
            code: parsed.values.get("--code")?.split(",").map((s) => s.trim()),
            aliases: parsed.values.get("--aliases")?.split(",").map((s) => s.trim()),
            agentName: parsed.values.get("--agent"),
            slug: parsed.values.get("--slug"),
          });
          console.log(JSON.stringify({ id, targetSlug, status }));
        }
        return;
      }
      if (command === "learn-history") {
        const [project] = parsed.positionals;
        if (!project || parsed.positionals.length !== 1) throw new Error("Specify the compiled Git root");
        const depth = Number(parsed.values.get("--commits") ?? 500);
        const autoRefresh = parsed.booleans.has("--auto-refresh");
        console.log(JSON.stringify(learnProjectHistory(vault, project, depth, { autoRefresh })));
        return;
      }
      if (command === "related") {
        console.log(JSON.stringify(relatedProjectFiles(vault, parsed.positionals.join(" "))));
        return;
      }
      if (command === "impact") {
        const result = predictImpact(vault, parsed.positionals.join(" "), {
          when: conditions(parsed), useHistory: parsed.booleans.has("--history"),
        });
        console.log(JSON.stringify(result));
        return;
      }
      if (command === "trace") {
        const depth = Number(parsed.values.get("--depth") ?? 2);
        console.log(
          JSON.stringify(
            traceSourceCalls(vault, parsed.positionals.join(" "), depth, parsed.booleans.has("--history")),
            null,
            2,
          ),
        );
        return;
      }
      const excerpt = readIndexedSource(vault, parsed.positionals.join(" "));
      for (const { line, text } of excerpt.lines) console.log(`${line}  ${text}`);
    } finally {
      vault.close();
    }
    return;
  }

  if (command === "pack-stream") {
    const dir = path.resolve(parsed.values.get("--vault") ?? process.cwd());
    assertExistingVault(dir);
    const vault = new KolvVault(dir);
    let release: (() => void) | undefined;
    try {
      vault.init();
      if (parsed.booleans.has("--warm")) release = await warmSourceEncoder();
      for await (const line of requestLines()) {
        try {
          if (line.length > 8192) throw new Error();
          const { task, retrieval = "auto", language = "en", intent, when, details } = JSON.parse(line);
          if (
            typeof task !== "string" ||
            !task.trim() ||
            task.length > 1000 ||
            (details !== undefined && typeof details !== "boolean") ||
            !["auto", "semantic", "lexical"].includes(retrieval) ||
            !["zh", "en"].includes(language)
          )
            throw new Error();
          const {
            content,
            packTokens,
            retrieval: used,
          } = await buildContextPackAsync(vault, {
            task,
            intent,
            when: parseConditions(when),
            details,
            retrieval,
            language,
            mode: "brief",
            source: "cli",
            useHistory: parsed.booleans.has("--history"),
          });
          console.log(JSON.stringify({ content, packTokens, retrieval: used }));
        } catch {
          console.log(
            JSON.stringify({ error: "Brief request failed. Check task, intent, language and retrieval." }),
          );
        }
      }
    } finally {
      release?.();
      vault.close();
    }
    return;
  }

  if (command === "pack") {
    const task = parsed.positionals.join(" ").trim();
    if (!task) {
      throw new Error('Usage: kolv pack "<task description>" [--vault <dir>] [--mode brief|full] [--budget N] [--format claude|cursor|agents|markdown]');
    }
    const vaultDir = path.resolve(parsed.values.get("--vault") ?? process.cwd());
    assertExistingVault(vaultDir);
    const budget = parsed.values.has("--budget") ? Number(parsed.values.get("--budget")) : undefined;
    const mode = parsed.values.get("--mode");
    if (mode !== undefined && mode !== "brief" && mode !== "full") throw new Error("Expected --mode brief or full");
    if (budget !== undefined && (!Number.isInteger(budget) || budget < 300 || budget > 16000)) throw new Error("Expected --budget 300..16000");
    const fmt = (parsed.values.get("--format") ?? "markdown") as HarnessFormat;
    const lang = parsed.values.get("--lang") === "zh" ? "zh" : "en";
    const vault = new KolvVault(vaultDir);
    vault.init();
    try {
      const description = parsed.values.get("--intent");
      const retrieval = parsed.values.get("--retrieval") ?? "auto";
      if (retrieval !== "auto" && retrieval !== "semantic" && retrieval !== "lexical" && retrieval !== "rerank") throw new Error("Expected --retrieval auto, semantic, rerank or lexical");
      const symbols = parsed.values.get("--symbols")?.split(",").map(s => s.trim());
      if (symbols && !description) throw new Error("--symbols requires --intent");
      const pack = await buildContextPackAsync(vault, {
        retrieval,
        intent: description ? { description, symbols } : undefined,
        when: conditions(parsed),
        details: parsed.booleans.has("--details"),
        useHistory: parsed.booleans.has("--history"),
        task,
        maxTokens: budget,
        mode,
        format: ["markdown", "claude", "cursor", "agents"].includes(fmt) ? fmt : "markdown",
        language: lang,
        source: "cli",
      });
      process.stderr.write(
        `[kolv] ${pack.mode} pack: ~${pack.packTokens} tokens (local estimate, not model usage), retrieval=${pack.retrieval}\n`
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
    const release = parsed.booleans.has("--warm") ? await warmSourceEncoder() : undefined;
    if (release) process.stdin.once("close", release);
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
    const release = parsed.booleans.has("--warm") ? await warmSourceEncoder() : undefined;
    const { url, server } = await startKolvServer({ port, vaultDir });
    if (release) server.once("close", release);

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

function printHelp(showAll = false): void {
  const coreHelp = `
Kolv — Local-First AI Knowledge Compiler & Shared MCP Brain

Core Commands:
  Studio & AI Connections
    kolv serve [--port 4789] [--vault <dir>] [--warm]        Start local Web Studio & API (127.0.0.1)
    kolv attach [dir] [--vault <dir>] [--provider <p>]       Compile repo, wire MCP & managed CLAUDE.md
    kolv mcp [vaultDir | --vault <dir>] [--warm]             Start stdio MCP server (8 tools)

  Compile, Search, Review & Export
    kolv init [dir] [--schema personal|codebase] [--no-git]  Initialize a local Markdown vault
    kolv compile <path|url|repo> [--vault <dir>] [--provider <p>] [--auto-accept] [--force]
    kolv pack "<task>" [--vault <dir>] [--mode brief|full] [--budget N] [--format claude|cursor|agents]
    kolv search <query> [--vault <dir>]                      Hybrid SQLite FTS5 + vector RRF search
    kolv review [--accept <id> [--force] | --reject <id>]    Inspect or approve pending diff proposals
    kolv watch [dir] [--vault <dir>]                         Auto-merge clean updates, hold conflicts
    kolv watch <dir> --learn-tests <test> [...]              Run named trusted tests on evidence changes

  Codebase Maintenance & Mining
    kolv drift [dir] [--vault <dir>] [--base <git-ref>]      Detect wiki pages drifted after git changes
    kolv distill [dir] [--vault <dir>] [--commits 200] [--sessions]  Mine Git hotspots or AI sessions (redacted)
    kolv deep <dir> <subsystem> [--vault <dir>] [--auto-accept]      Deep-compile one subsystem`;

  if (!showAll) {
    console.log(`${coreHelp}

Advanced Code-Memory & Analysis Commands:
  learn, recheck, remember, recall, study, excerpt, impact, trace, related,
  learn-history, forget-history, pack-stream, index-semantic

Run \`kolv --help --all\` to list all advanced commands and flags.
`);
    return;
  }

  console.log(`${coreHelp}

Advanced Code-Memory & Analysis Commands:
  Code-Bound Lessons & Conditional Memory
    kolv learn <test.py::test_name|case.test.js> [--code file#fn] [--topic <t>] [--solution <s>] [--when <JSON>]
                                                             Run one trusted test and stage a code-bound lesson
    kolv recheck <lesson-slug> <original-test> [--vault <dir>]  Rerun unchanged test after dependency changes
    kolv remember "<topic>" --solution "<fix>" --verification "<test>" [--evidence a,b] [--code file[#fn],…]
                  [--aliases x,y] [--when <JSON>] [--agent <name>] [--slug <slug>]
    kolv recall "<task>" [--when <JSON>] [--details] [--vault <dir>]  Match approved lessons and evidence
    kolv study start|report|stop [--vault <dir>]             Opt in to a local 30-day recall log
    kolv study rate <ID> useful|wrong|stale|miss             Rate a recall observation

  Fine-Grained Code Context & History
    kolv excerpt <relative-path:line> [--vault <dir>]        Read up to 16 live lines of an accepted declaration
    kolv impact "<task or path:line>" [--history] [--when <JSON>] [--vault <dir>]
                                                             Suggest up to 3 related locations to inspect
    kolv trace <relative-path:line> [--depth 1..3] [--history] [--vault <dir>]  Trace static calls
    kolv related "<task>" [--vault <dir>]                    List up to 3 files from local Git history
    kolv learn-history <repo> [--commits 500] [--auto-refresh] [--vault <dir>]  Index once or refresh on compile and approval
    kolv forget-history <repo> [--vault <dir>]               Revoke refresh and delete local history
    kolv pack-stream [--vault <dir>] [--warm]                Read brief JSONL tasks from stdin
    kolv index-semantic [--vault <dir>]                      Build optional local MiniLM vector index

  Additional Pack Flags
    --when '{"region":"EU"}'        Exact conditions for learn, remember, recall, pack and impact
    --details                       Include verification in pack or full evidence in recall
    --intent "<text>" [--symbols "A.m,other"]  Optional search hints for pack
    --retrieval auto|semantic|lexical|rerank   Retrieval mode for pack
    --history                       Include co-change history in pack, impact or trace
    --learn-tests / --no-claude-md  Optional attach flags
`);
}

main().catch((err) => {
  console.error("[kolv] Error:", err instanceof Error ? err.message : err);
  process.exit(1);
});
