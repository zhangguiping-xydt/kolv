import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { KolvVault, syncHarnessRules } from "@kolv/core";
import { startKolvServer } from "./server.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cliEntry = path.resolve(__dirname, "index.js");

test("CLI and HTTP recall explain evidence, reviews and history", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-recall-"));
  const root = path.join(dir, "vault");
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const run = (...args: string[]) =>
    execFileSync(process.execPath, [cliEntry, ...args, "--vault", root], { encoding: "utf8", stdio: "pipe" });
  run("init", root, "--no-git");
  const file = path.join(dir, "policy.md");
  fs.writeFileSync(file, "Current cache: Redis");
  run("compile", file, "--auto-accept", "--provider", "local-heuristic");
  const { id } = JSON.parse(
    run(
      "remember",
      "cache",
      "--solution",
      "clear queue",
      "--verification",
      "test passed",
      "--evidence",
      "policy"
    )
  );
  assert.equal(JSON.parse(run("recall", "cache")).lessons.length, 0);
  run("review", "--accept", id);
  assert.match(run("pack", "cache", "--mode", "brief"), /clear queue/);
  const { server, url } = await startKolvServer({ port: 0, host: "127.0.0.1", vaultDir: root });
  t.after(() => {
    server.close();
  });
  // Synchronous CLI runs can block this test server past the keep-alive
  // timeout. Avoid racing an idle socket when switching back to HTTP.
  const headers = { "Content-Type": "application/json", Connection: "close" };
  const ask = (task: string) =>
    fetch(new URL("/api/memory/recall?vault=workspace", url), {
      method: "POST",
      headers,
      body: JSON.stringify({ task }),
    });
  assert.match(await (await ask("cache")).text(), /clear queue/);
  assert.equal((await ask(" ")).status, 400);
  fs.writeFileSync(file, "Current cache: Memory");
  run("compile", file, "--auto-accept", "--provider", "local-heuristic");
  const response = await (await ask("cache")).text();
  assert.doesNotMatch(response, /clear queue/);
  assert.equal(JSON.parse(response).topics[0].status, "review");
  fs.writeFileSync(path.join(dir,"stable.md"),"Stable supporting document");
  run("compile",path.join(dir,"stable.md"),"--auto-accept","--provider","local-heuristic");
  const when = { market: "US" };
  const scoped = JSON.parse(run("remember", "customer credit", "--solution", "use retail schedule",
    "--verification", "verified hourly", "--when", JSON.stringify(when), "--evidence", "stable"));
  run("review", "--accept", scoped.id);
  assert.throws(() => run("recall", "customer credit", "--when", "bad"));
  assert.throws(() => run("recall", "customer credit", "--when", "{}", "--when", JSON.stringify(when)));
  assert.doesNotMatch(run("recall", "customer credit", "--details"), /use retail schedule/);
  const matched = ["customer credit", "--when", JSON.stringify(when)];
  assert.doesNotMatch(run("recall", ...matched), /verified hourly/);
  assert.match(run("recall", ...matched, "--details"), /verified hourly/);
  assert.match(run("pack", ...matched), /use retail schedule/);
  assert.doesNotMatch(run("pack", "customer credit"), /use retail schedule/);
  const send = (data: object) => fetch(new URL("/api/memory/recall?vault=workspace", url), {
    method:"POST", headers,
    body:JSON.stringify({task:"customer credit",...data}),
  });
  assert.equal((await send({when:{market:0}})).status,400);
  assert.equal((await send({details:"false"})).status,400);
  assert.doesNotMatch(await (await send({when:{market:"EU"},details:true})).text(), /use retail schedule/);
  assert.match(await (await send({when,details:true})).text(),/verified hourly/);
  assert.doesNotMatch(await (await send({when})).text(),/verified hourly/);
  const start = JSON.parse(run("study", "start"));
  assert.equal(start.observations, 0);
  const observed = (await (await ask("cache")).json()) as { observationId: string };
  const vote = (rating: string) =>
    fetch(new URL("/api/memory/rate?vault=workspace", url), {
      method: "POST",
      headers,
      body: JSON.stringify({ id: observed.observationId, rating }),
    });
  assert.equal((await vote("other")).status, 400);
  assert.equal((await vote("useful")).status, 200);
  assert.equal((await vote("stale")).status, 409);
  const { observationId } = JSON.parse(run("recall", "none"));
  const report = JSON.parse(run("study", "rate", observationId, "miss"));
  assert.equal(report.observations, 2);
  assert.equal(report.ratings.useful, 1);
  assert.equal(report.ratings.miss, 1);
  assert.equal(JSON.parse(run("study", "stop")).status, "stopped");
  assert.doesNotMatch(await (await ask("cache")).text(), /observationId/);
});

test("CLI and HTTP can expand short hints on demand without adding source to the initial response", async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-brief-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const project = path.join(dir, "sample");
  const root = path.join(dir, "vault");
  fs.mkdirSync(project);
  fs.writeFileSync(path.join(project, "work.py"), "def fetch_invoice():\n    return 987654\n");
  fs.writeFileSync(path.join(project, "entry.py"), "from work import fetch_invoice\ndef bill(): return fetch_invoice()\n");
  const vault = new KolvVault(root);
  vault.init({ schema: "codebase", autoGitCommit: false });
  try {
    await vault.compile([{ kind: "codebase", value: project }], { autoMergeClean: true, runtime: { provider: "local-heuristic" } });
  } finally { vault.close(); }
  const cli = (...args: string[]) => execFileSync(process.execPath, [cliEntry, ...args, "--vault", root], {
    encoding: "utf8", stdio: "pipe",
  });
  const hint = cli("pack", "fetch_invoice", "--budget", "400");
  assert.match(hint, /work\.py:1/);
  assert.doesNotMatch(hint, /987654/);
  assert.match(cli("pack", "如何取回账单", "--intent", "Retrieve a bill", "--symbols", "fetch_invoice"), /work\.py:1/);
  assert.throws(() => cli("pack", "test", "--symbols", "fetch_invoice"));
  assert.match(cli("excerpt", "work.py:1"), /987654/);
  assert.equal(JSON.parse(cli("trace", "work.py:1", "--depth", "1")).edges[0].caller, "entry.py:2");
  assert.throws(() => cli("trace","work.py:1","--depth","0"));
  const impact = JSON.parse(cli("impact", "fetch_invoice"));
  assert.deepEqual(impact.checks, [{location:"entry.py:2",symbol:"bill",reason:"caller",at:2}]);
  assert.doesNotMatch(JSON.stringify(impact),/987654/);
  assert.throws(() => cli("impact"));
  const lines = execFileSync(process.execPath, [cliEntry, "pack-stream", "--vault", root], {
    encoding: "utf8", stdio: "pipe", input: "oops\n" + "x".repeat(10000) + '\n{"task":"fetch_invoice"}\n',
  }).trim().split("\n").map(line => JSON.parse(line));
  assert.ok(lines[0].error && lines[1].error);
  assert.match(lines[2].content, /work\.py:1/);
  assert.match(cli("pack", "fetch_invoice", "--mode", "full"), /Compiled Context Pack/);
  assert.throws(() => cli("pack", "fetch_invoice", "--mode", "other"));
  const { server, url } = await startKolvServer({ port: 0, host: "127.0.0.1", vaultDir: root });
  try {
    const search = (symbols: string[]) => fetch(new URL("/api/memory/context-pack?vault=workspace", url), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ task: "如何取回账单", intent: { description: "Retrieve a bill", symbols } }),
    });
    assert.match(await (await search(["fetch_invoice"])).text(), /work\.py:1/);
    assert.equal((await search(["../bad"])).status, 400);
    const trace = (depth: number) => fetch(new URL("/api/memory/call-chain?vault=workspace", url), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ location: "work.py:1", depth }),
    });
    assert.match(await (await trace(2)).text(), /entry\.py:2/);
    assert.equal((await trace(5)).status, 400);
    const scope = (body: object) => fetch(new URL("/api/memory/impact?vault=workspace", url), {
      method:"POST", headers:{"Content-Type":"application/json"},body:JSON.stringify(body),
    });
    assert.deepEqual(await (await scope({task:"work.py:1",useHistory:true})).json(),impact);
    assert.equal((await scope({task:" "})).status,400);
    assert.equal((await scope({task:"work.py:1",useHistory:1})).status,400);
    assert.equal((await scope({task:"work.py:1",when:{region:0}})).status,400);
    const result = await fetch(new URL("/api/citation-preview?vault=workspace", url), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ indexed: true, location: "work.py:1" }),
    });
    assert.match(await result.text(), /987654/);
    const { id } = JSON.parse(cli("remember", "Invoice lookup", "--code", "work.py",
      "--aliases", "查账单,账单查询", "--solution", "verify paid amount", "--verification", "checked locally"));
    cli("review", "--accept", id);
    const recall = async () => (await (await fetch(new URL("/api/memory/recall?vault=workspace", url), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ task: "如何查账单" }),
    })).json()) as { lessons: { code: string[] }[]; stale: unknown[] };
    assert.deepEqual((await recall()).lessons[0].code, ["work.py"]);
    fs.writeFileSync(path.join(project, "work.py"), "def fetch_invoice():\n    return 42\n");
    assert.equal((await recall()).stale.length, 1);
    assert.doesNotMatch(cli("recall", "账单查询"), /verify paid amount/);
  } finally { server.close(); }
});

function rawHttpRequest(options: {
  port: number;
  method?: string;
  path: string;
  headers?: Record<string, string>;
  body?: string;
  allowEarlyClose?: boolean;
}): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      req.destroy();
      reject(new Error(`rawHttpRequest timed out on ${options.method ?? "GET"} ${options.path}`));
    }, 5000);
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port: options.port,
        method: options.method ?? "GET",
        path: options.path,
        headers: options.headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          done(() =>
            resolve({
              status: res.statusCode ?? 0,
              headers: res.headers,
              body: Buffer.concat(chunks).toString("utf8"),
            })
          );
        });
      }
    );
    req.on("error", (err: NodeJS.ErrnoException) => {
      if (settled || (options.allowEarlyClose && (err.code === "EPIPE" || err.code === "ECONNRESET"))) {
        return;
      }
      done(() => reject(err));
    });
    if (options.body) req.write(options.body);
    req.end();
  });
}

test("CLI HTTP/SSE server security, validation, 413 flush, 409 stale recovery & SSE compile", async () => {
  const tmpVault = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-cli-srv-test-"));
  const { server, url } = await startKolvServer({ port: 0, host: "127.0.0.1", vaultDir: tmpVault });
  const port = Number(new URL(url).port);

  try {
    // 1. DNS-rebinding Host header guard
    const evilHost = await rawHttpRequest({
      port,
      path: "/api/vaults",
      headers: { Host: "evil.attacker.com:4789" },
    });
    assert.equal(evilHost.status, 403);
    assert.match(evilHost.body, /Forbidden Host header/);

    // 2. Cross-origin Origin & Sec-Fetch-Site guards
    const evilOrigin = await rawHttpRequest({
      port,
      path: "/api/vaults",
      headers: { Host: `127.0.0.1:${port}`, Origin: "https://evil.example" },
    });
    assert.equal(evilOrigin.status, 403);

    const crossSite = await rawHttpRequest({
      port,
      path: "/api/vaults",
      headers: { Host: `127.0.0.1:${port}`, "Sec-Fetch-Site": "cross-site" },
    });
    assert.equal(crossSite.status, 403);

    // 2b. Another loopback port is a different application: refused, and no CORS grant
    const decoyDir = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-cli-decoy-"));
    const otherLocalPort = await rawHttpRequest({
      port,
      method: "POST",
      path: "/api/attach-project",
      headers: { Host: `127.0.0.1:${port}`, Origin: "http://localhost:3000", "Sec-Fetch-Site": "same-site" },
      body: JSON.stringify({ targetDir: decoyDir }),
    });
    const decoyWritten = fs.existsSync(path.join(decoyDir, ".mcp.json")) || fs.existsSync(path.join(decoyDir, "CLAUDE.md"));
    fs.rmSync(decoyDir, { recursive: true, force: true });
    assert.equal(otherLocalPort.status, 403);
    assert.equal(decoyWritten, false, "A page on another localhost port must never write into a project");
    assert.equal(otherLocalPort.headers["access-control-allow-origin"], undefined);

    const preflight = await rawHttpRequest({
      port,
      method: "OPTIONS",
      path: "/api/vaults",
      headers: { Host: `127.0.0.1:${port}`, Origin: "http://localhost:3000", "Access-Control-Request-Method": "POST" },
    });
    assert.equal(preflight.status, 403);
    assert.equal(preflight.headers["access-control-allow-origin"], undefined);

    // An embedded load carries Sec-Fetch-Site but no Origin
    const embeddedNoOrigin = await rawHttpRequest({
      port,
      path: "/api/vaults?lang=zh",
      headers: { Host: `127.0.0.1:${port}`, "Sec-Fetch-Site": "same-site" },
    });
    assert.equal(embeddedNoOrigin.status, 403);

    // 2c. The UI's own origin and a same-origin development proxy still work
    const ownOrigin = await rawHttpRequest({
      port,
      path: "/api/vaults",
      headers: { Host: `127.0.0.1:${port}`, Origin: `http://127.0.0.1:${port}`, "Sec-Fetch-Site": "same-origin" },
    });
    assert.equal(ownOrigin.status, 200);
    assert.equal(ownOrigin.headers["access-control-allow-origin"], undefined);

    const devProxy = await rawHttpRequest({
      port,
      path: "/api/vaults",
      headers: { Host: `127.0.0.1:${port}`, Origin: "http://localhost:5173", "Sec-Fetch-Site": "same-origin" },
    });
    assert.equal(devProxy.status, 200);

    // 3. Unknown vault returns 404 (not silent fallback)
    const missingVault = await fetch(`${url}/api/state?vault=does-not-exist`);
    assert.equal(missingVault.status, 404);

    // 3b. /api/env-status returns provider detection without ever exposing API keys
    const envStatusRes = await fetch(`${url}/api/env-status`);
    assert.equal(envStatusRes.status, 200);
    const envStatusText = await envStatusRes.text();
    const envStatusJson = JSON.parse(envStatusText) as { detected: unknown[]; recommended: { provider: string } };
    assert.ok(Array.isArray(envStatusJson.detected));
    assert.ok(typeof envStatusJson.recommended?.provider === "string");

    // 3c. /api/discover returns metadata-only local candidates
    const discoverRes = await fetch(`${url}/api/discover`);
    assert.equal(discoverRes.status, 200);
    const discoverJson = (await discoverRes.json()) as { candidates: unknown[]; privacyNote: string };
    assert.ok(Array.isArray(discoverJson.candidates));
    assert.match(discoverJson.privacyNote, /Metadata-only/i);

    // 4. PATCH /api/config blocks apiKeyEnv mutation & rejects invalid types
    const blockApiKeyEnv = await fetch(`${url}/api/config?vault=workspace`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ apiKeyEnv: "AWS_SECRET_ACCESS_KEY" }),
    });
    assert.equal(blockApiKeyEnv.status, 400);

    const badProtocol = await fetch(`${url}/api/config?vault=workspace`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ baseUrl: "file:///etc/passwd" }),
    });
    assert.equal(badProtocol.status, 400);

    // 5. POST /api/ask rejects malformed runtime types with 400 (never 500)
    const badRuntime = await fetch(`${url}/api/ask?vault=workspace`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "hello", runtime: { model: 12345 } }),
    });
    assert.equal(badRuntime.status, 400);

    const badEmbedRuntime = await fetch(`${url}/api/ask?vault=workspace`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question: "hello",
        runtime: { embedding: { provider: "openai", baseUrl: "javascript:alert(1)" } },
      }),
    });
    assert.equal(badEmbedRuntime.status, 400);

    // 6. Oversized payload (> 2 MB on /api/ask) flushes clean HTTP 413 JSON immediately without ECONNRESET
    const hugeBody = JSON.stringify({ question: "x".repeat(64 * 1024) });
    const tooLarge = await rawHttpRequest({
      port,
      method: "POST",
      path: "/api/ask?vault=workspace",
      headers: {
        Host: `127.0.0.1:${port}`,
        "Content-Type": "application/json",
        "Content-Length": String(2_300_000),
      },
      body: hugeBody,
      allowEarlyClose: true,
    });
    assert.equal(tooLarge.status, 413);
    assert.match(tooLarge.body, /exceeds limit/i);

    // 7. Static path traversal blocked & nosniff header set
    const traversal = await rawHttpRequest({
      port,
      path: "/..%2f..%2fpackage.json",
      headers: { Host: `127.0.0.1:${port}` },
    });
    assert.equal(traversal.headers["x-content-type-options"], "nosniff");
    assert.equal(traversal.headers["content-security-policy"], "frame-ancestors 'self'");
    assert.equal(traversal.headers["x-frame-options"], "SAMEORIGIN");
    assert.ok(!traversal.body.includes('"kolv-monorepo"'), "Path traversal must never expose repository package.json");

    // 8. Real-time SSE compile stream -> stages proposal -> stale 409 check -> force overwrite recovery
    const sseRes = await fetch(`${url}/api/compile/stream?vault=workspace`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        autoMergeClean: false,
        force: true,
        inputs: [
          {
            kind: "text",
            title: "Alpha Architecture",
            value: "# Alpha Architecture\n\nAlpha runs on SQLite WAL mode with zero external services.",
          },
        ],
      }),
    });
    assert.equal(sseRes.status, 200);
    assert.match(sseRes.headers.get("content-type") ?? "", /text\/event-stream/);
    const sseText = await sseRes.text();
    assert.match(sseText, /event: progress/);
    assert.match(sseText, /event: complete/);

    const stateRes = await fetch(`${url}/api/state?vault=workspace`);
    assert.equal(stateRes.status, 200);
    const stateData = (await stateRes.json()) as {
      proposals: Array<{ id: string; targetSlug: string }>;
    };
    assert.ok(stateData.proposals.length >= 1, "SSE compile with autoMergeClean:false must stage a proposal");
    const prop = stateData.proposals[0];
    assert.equal(prop.targetSlug, "alpha-architecture");

    // Simulate concurrent manual creation of target page to trigger 409 stale proposal protection
    const saveRes = await fetch(`${url}/api/pages/${encodeURIComponent(prop.targetSlug)}?vault=workspace`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        rawMarkdown: "---\ntitle: Manual Override\ncategory: Notes\ntags: [manual]\nsummary: Manual edit\n---\n\n# Manual Override\n\nManual content.\n",
      }),
    });
    assert.equal(saveRes.status, 200);

    const staleAccept = await fetch(`${url}/api/proposals/${encodeURIComponent(prop.id)}/accept?vault=workspace`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(staleAccept.status, 409, "Accepting stale proposal without force must return 409");

    const forcedAccept = await fetch(`${url}/api/proposals/${encodeURIComponent(prop.id)}/accept?vault=workspace`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ force: true }),
    });
    assert.equal(forcedAccept.status, 200, "Accepting stale proposal with force:true must succeed");
  } finally {
    await new Promise<void>((resolve) => {
      server.closeAllConnections?.();
      server.close(() => resolve());
    });
    fs.rmSync(tmpVault, { recursive: true, force: true });
  }
});

test("compile reports Chinese coverage in the CLI, CI report and wiki even on a repeated scan", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-coverage-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const root = path.join(dir, "vault");
  const repo = path.join(dir, "shop");
  const report = path.join(dir, "report.md");
  fs.mkdirSync(repo);
  fs.writeFileSync(path.join(repo, "package.json"), '{"name":"shop"}');
  fs.writeFileSync(path.join(repo, "app.test.ts"), "export function ignored() {}");
  for (let i = 0; i < 121; i++) fs.writeFileSync(path.join(repo, i + ".ts"), "export function run() {}");
  const run = (...args: string[]) => execFileSync(process.execPath, [cliEntry, ...args], { encoding: "utf8", stdio: "pipe" });
  run("init", root, "--schema", "codebase", "--no-git");
  const compile = () => run("compile", repo, "--vault", root, "--provider", "local-heuristic", "--auto-accept",
    "--lang", "zh", "--ci-report", report);
  const coverage = /架构分析覆盖：120 \/ 121 .*99\.1%.*跳过 1 个/;
  assert.match(compile(), coverage);
  assert.match(fs.readFileSync(path.join(root, "wiki", "shop-architecture.md"), "utf8"), coverage);
  fs.unlinkSync(report);
  assert.match(compile(), coverage);
  assert.match(fs.readFileSync(report, "utf8"), coverage);
});

test("CLI init --no-git & compile --provider validation", () => {
  const tmpVault = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-cli-cmd-test-"));
  try {
    execFileSync(process.execPath, [cliEntry, "init", tmpVault, "--schema", "codebase", "--no-git"], {
      stdio: "pipe",
    });
    assert.equal(fs.existsSync(path.join(tmpVault, ".git")), false, "--no-git must not create nested .git");
    const cfg = JSON.parse(fs.readFileSync(path.join(tmpVault, ".kolv", "config.json"), "utf8")) as {
      autoGitCommit: boolean;
      schema: string;
    };
    assert.equal(cfg.autoGitCommit, false);
    assert.equal(cfg.schema, "codebase");

    assert.throws(
      () =>
        execFileSync(
          process.execPath,
          [cliEntry, "compile", ".", "--vault", tmpVault, "--provider", "invalid-provider"],
          { stdio: "pipe" }
        ),
      /Invalid --provider/
    );
  } finally {
    fs.rmSync(tmpVault, { recursive: true, force: true });
  }
});

test("CLI compile never turns a folder into a vault on its own or nests a repository inside a project", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-cli-nested-"));
  const run = (cwd: string, ...args: string[]) =>
    execFileSync(process.execPath, [cliEntry, ...args], { cwd, stdio: "pipe" });
  try {
    // Inside a project, with or without --vault, the vault belongs to that project's repository
    const project = path.join(root, "project");
    const sub = path.join(project, "sub");
    fs.mkdirSync(sub, { recursive: true });
    fs.writeFileSync(path.join(sub, "notes.md"), "# Notes\n\nThe scheduler retries failed tasks three times.\n");
    execFileSync("git", ["init", "-q"], { cwd: project, stdio: "pipe" });
    run(sub, "compile", "notes.md", "--provider", "local-heuristic");
    assert.equal(fs.existsSync(path.join(sub, "wiki")), false, "A project subdirectory must not become a vault");
    assert.equal(fs.existsSync(path.join(sub, ".git")), false, "A nested repository must never be created");
    assert.equal(fs.existsSync(path.join(project, ".wiki", "wiki")), true, "The default vault sits next to the repository root");
    assert.equal(fs.existsSync(path.join(project, ".wiki", ".git")), false, "A vault inside a project stays part of that project");

    run(sub, "compile", "notes.md", "--provider", "local-heuristic", "--vault", path.join(project, "vault-beside"));
    assert.equal(fs.existsSync(path.join(project, "vault-beside", ".git")), false);

    // A leftover empty .git directory in the temp parent isn't a work tree.
    fs.mkdirSync(path.join(root, ".git"));
    // A standalone folder still gets its own repository when it is named explicitly
    const standalone = path.join(root, "standalone-vault");
    run(root, "compile", path.join(sub, "notes.md"), "--provider", "local-heuristic", "--vault", standalone);
    assert.equal(fs.existsSync(path.join(standalone, ".git")), true);

    // Outside every repository the command asks for --vault instead of initialising the current directory
    const loose = path.join(root, "loose");
    fs.mkdirSync(loose);
    fs.writeFileSync(path.join(loose, "a.md"), "# A\n\nAlpha retries failed tasks three times.\n");
    assert.throws(() => run(loose, "compile", "a.md", "--provider", "local-heuristic"), /Pass --vault/);
    assert.equal(fs.existsSync(path.join(loose, "wiki")), false);
    assert.equal(fs.existsSync(path.join(loose, ".git")), false);
    assert.equal(fs.existsSync(path.join(root, ".wiki")), false);

    // A gitdir file still identifies a project, even before its first commit.
    execFileSync("git", ["init", "-q", "--separate-git-dir", path.join(root, "metadata")], { cwd: loose });
    run(loose, "compile", "a.md", "--provider", "local-heuristic");
    assert.ok(fs.existsSync(path.join(loose, ".wiki", "wiki")));
    assert.equal(fs.existsSync(path.join(loose, ".wiki", ".git")), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("CLI --auto-accept leaves contradictory changes in the inbox", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-cli-review-"));
  const vault = new KolvVault(path.join(root, "vault"));
  const source = path.join(root, "policy.md");
  try {
    vault.init({ autoGitCommit: false });
    const compile = (text: string) => {
      fs.writeFileSync(source, text);
      execFileSync(process.execPath, [cliEntry, "compile", source, "--vault", vault.rootDir, "--auto-accept"]);
      vault.refreshIfStale();
    };
    compile("Production database migrations require manual approval from engineering.");
    compile("Production database migrations no longer require manual approval from engineering.");
    assert.equal(vault.listProposals("accepted").length, 1);
    assert.ok(vault.listProposals("pending")[0].contradictions.length > 0);
    assert.doesNotMatch(vault.getPage("policy")!.body, /no longer/);
  } finally {
    vault.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("CLI attach wires local MCP, defaults to local inference and shares the managed block with Studio", () => {
  const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-cli-attach-test-"));
  try {
    fs.mkdirSync(path.join(tmpRepo, "src", "core"), { recursive: true });
    fs.writeFileSync(path.join(tmpRepo, "package.json"), JSON.stringify({ name: "sample-app" }), "utf8");
    fs.writeFileSync(path.join(tmpRepo, "CLAUDE.md"), "# Existing Project Rules\n\nKeep tests green.\n", "utf8");
    fs.writeFileSync(path.join(tmpRepo, "src", "core", "app.ts"), "export function bootApp() { return true; }\n", "utf8");
    const handler = path.join(tmpRepo, "src", "core", "invoice.js");
    fs.writeFileSync(handler, "function settle() { return 1; }\nmodule.exports = settle;\n");
    execFileSync("git", ["-C", tmpRepo, "init"], { stdio: "ignore" });
    execFileSync("git", ["-C", tmpRepo, "-c", "user.name=Test", "-c", "user.email=t@local", "add", "-A"], { stdio: "ignore" });
    execFileSync("git", ["-C", tmpRepo, "-c", "user.name=Test", "-c", "user.email=t@local", "commit", "--no-verify", "-m", "init"], { stdio: "ignore" });

    const mockFetch = `globalThis.fetch = async url => {
      if (new URL(url).hostname !== '127.0.0.1') process.exit(2);
      return Response.json({models:[]});
    };`;
    const output = execFileSync(process.execPath, ["--import", `data:text/javascript,${encodeURIComponent(mockFetch)}`, cliEntry, "attach", tmpRepo], {
      env: { ...process.env, OPENAI_API_KEY: "synthetic-test-key" }, encoding: "utf8",
    });
    assert.match(output, /Architecture coverage: 2 \/ 2/);
    assert.match(output, /Engine:\s+local-heuristic/);
    assert.ok(fs.existsSync(path.join(tmpRepo, ".mcp.json")));
    const entry = JSON.parse(fs.readFileSync(path.join(tmpRepo, ".mcp.json"), "utf8")).mcpServers.kolv;
    assert.deepEqual(entry, { command: process.execPath, args: [cliEntry, "mcp", path.join(tmpRepo, ".wiki")] });
    assert.ok(fs.existsSync(path.join(tmpRepo, ".cursor", "mcp.json")));
    const claudeMd = fs.readFileSync(path.join(tmpRepo, "CLAUDE.md"), "utf8");
    assert.ok(claudeMd.includes("# Existing Project Rules"), "Existing CLAUDE.md prose must be preserved");
    assert.ok(claudeMd.includes("<!-- KOLV-MEMORY:START -->"), "Managed Kolv section must be inserted");
    assert.doesNotMatch(claudeMd, /kolv learn TEST/);
    assert.ok(!fs.existsSync(path.join(tmpRepo, "AGENTS.md")));
    fs.writeFileSync(path.join(tmpRepo, "AGENTS.md"), "Retain local notes.\n");
    syncHarnessRules(tmpRepo, "claude", "Studio content");
    fs.appendFileSync(path.join(tmpRepo, "CLAUDE.md"), "\nKeep this text.\n<!-- kolv:start -->\nLegacy setup\n<!-- kolv:end -->\n");

    // Re-running attach must update in-place without duplicating markers
    execFileSync(process.execPath, [cliEntry, "attach", tmpRepo, "--provider", "local-heuristic", "--learn-tests"], { stdio: "pipe" });
    const claudeMd2 = fs.readFileSync(path.join(tmpRepo, "CLAUDE.md"), "utf8");
    assert.equal(claudeMd2.split("<!-- KOLV-MEMORY:START -->").length - 1, 1, "Managed section must not duplicate");
    assert.doesNotMatch(claudeMd2, /Studio content|<!-- kolv:start -->/);
    assert.match(claudeMd2, /Keep this text\./);
    assert.match(claudeMd2, /kolv learn TEST/);
    assert.match(fs.readFileSync(path.join(tmpRepo, "AGENTS.md"), "utf8"), /Retain local notes\.[\s\S]+kolv learn TEST/);
    fs.writeFileSync(handler, "function settle() { return 2; }\nmodule.exports = settle;\n");
    fs.writeFileSync(path.join(tmpRepo, "invoice.test.cjs"),
      'require("node:test")("two postings", () => require("node:assert").equal(require("./src/core/invoice")(), 2));');
    const kb = path.join(tmpRepo, ".wiki");
    const learned = JSON.parse(execFileSync(process.execPath, [cliEntry, "learn", "invoice.test.cjs", "--vault", kb],
      { cwd: tmpRepo, encoding: "utf8", stdio: "pipe" }));
    assert.ok(learned.staged);
    const proposal = JSON.parse(fs.readFileSync(path.join(kb, ".kolv/proposals", learned.id + ".json"), "utf8"));
    assert.match(proposal.newContent, /Code: src\/core\/invoice\.js#settle @/);

    // Modify file and run `kolv drift`
    fs.appendFileSync(path.join(tmpRepo, "src", "core", "app.ts"), "\nexport const VERSION = 2;\n", "utf8");
    const driftOut = execFileSync(process.execPath, [cliEntry, "drift", tmpRepo], { encoding: "utf8" });
    assert.match(driftOut, /src\/core/);
    assert.match(driftOut, /may be stale/);
  } finally {
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  }
});

test("Per-vault write lock serializes concurrent mutations in FIFO order without interleaving", async () => {
  const { withVaultWriteLock } = await import("./server.js");
  const events: string[] = [];
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  await Promise.all([
    withVaultWriteLock("vault-A", async () => {
      events.push("A1-start");
      await wait(25);
      events.push("A1-end");
    }),
    withVaultWriteLock("vault-A", async () => {
      events.push("A2-start");
      await wait(10);
      events.push("A2-end");
    }),
    withVaultWriteLock("vault-A", async () => {
      events.push("A3-start");
      events.push("A3-end");
    }),
  ]);

  assert.deepEqual(events, ["A1-start", "A1-end", "A2-start", "A2-end", "A3-start", "A3-end"]);
});

test("HTTP /api/attach-project safely writes MCP & managed AI rules and blocks home root", async () => {
  const { startKolvServer } = await import("./server.js");
  const tmpVault = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-attach-api-vault-"));
  const tmpProject = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-attach-api-proj-"));
  const { url, server } = await startKolvServer({ port: 0, vaultDir: tmpVault });
  try {
    // 1. Refuse home directory root
    const blocked = await fetch(`${url}/api/attach-project`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targetDir: os.homedir(), targets: ["claude"] }),
    });
    assert.equal(blocked.status, 400);

    const configPath = path.join(tmpProject, ".mcp.json");
    const malformed = JSON.stringify({ mcpServers: ["preserve-me"] });
    fs.writeFileSync(configPath, malformed);
    const refused = await fetch(`${url}/api/attach-project`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targetDir: tmpProject, targets: ["claude"] }),
    });
    assert.equal(refused.status, 400);
    assert.equal(fs.readFileSync(configPath, "utf8"), malformed);

    // 2. Preserve existing user prose & other MCP servers in target project
    fs.writeFileSync(
      path.join(tmpProject, ".mcp.json"),
      JSON.stringify({ mcpServers: { existing: { command: "echo", args: ["hi"] } } }, null, 2),
      "utf8"
    );
    fs.writeFileSync(path.join(tmpProject, "CLAUDE.md"), "# User Rules\nKeep it simple.\n", "utf8");

    const ok = await fetch(`${url}/api/attach-project`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targetDir: tmpProject, targets: ["claude", "cursor", "agents"], language: "zh" }),
    });
    assert.equal(ok.status, 200);
    const data = (await ok.json()) as { ok: boolean; writtenFiles: string[] };
    assert.equal(data.ok, true);
    assert.ok(data.writtenFiles.includes(".mcp.json"));
    assert.ok(data.writtenFiles.includes("CLAUDE.md"));
    assert.ok(data.writtenFiles.includes("AGENTS.md"));

    const mcpJson = JSON.parse(fs.readFileSync(path.join(tmpProject, ".mcp.json"), "utf8")) as {
      mcpServers: Record<string, unknown>;
    };
    assert.ok(mcpJson.mcpServers.existing, "Existing MCP servers must be preserved");
    assert.deepEqual(mcpJson.mcpServers.kolv, { command: process.execPath, args: [cliEntry, "mcp", tmpVault] });
    const snippet = await fetch(`${url}/api/mcp-config`);
    const setup = await snippet.json() as { jsonConfig: string };
    assert.deepEqual(JSON.parse(setup.jsonConfig).mcpServers.kolv, mcpJson.mcpServers.kolv);
    const claudeMd = fs.readFileSync(path.join(tmpProject, "CLAUDE.md"), "utf8");
    assert.ok(claudeMd.includes("# User Rules"), "User prose must be preserved");
    assert.ok(claudeMd.includes("<!-- KOLV-MEMORY:START -->"), "Managed block must be inserted");

    // Verify /api/compile/subsystem and /api/memory/distill-git return HTTP 400 (not 500) on invalid/traversal paths
    const badSub = await fetch(`${url}/api/compile/subsystem`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ repoDir: tmpProject, subsystem: "../etc" }),
    });
    assert.equal(badSub.status, 400);

    const badGit = await fetch(`${url}/api/memory/distill-git`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ repoDir: tmpProject }),
    });
    assert.equal(badGit.status, 400);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpVault, { recursive: true, force: true });
    fs.rmSync(tmpProject, { recursive: true, force: true });
  }
});

test("learn runs one trusted regression, deduplicates reviews, and does not publish in bulk", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-learn-"));
  const project = path.join(dir, "billing"),
    root = path.join(dir, "kb");
  fs.mkdirSync(project);
  t.after(() => fs.rmSync(dir, { force: true, recursive: true }));
  fs.writeFileSync(
    path.join(project, "ledger.js"),
    "function settle() { return 42; }\nmodule.exports = settle;\n",
  );
  const testFile = path.join(project, "ledger.test.cjs");
  const passed =
    'require("node:test")("invoice sent once", () => {console.log("opaque-test-output"); require("node:assert").equal(require("./ledger")(),42);});\n';
  fs.writeFileSync(testFile, passed);
  const vault = new KolvVault(root);
  vault.init({ schema: "codebase", autoGitCommit: false });
  t.after(() => vault.close());
  await vault.compile([{ kind: "codebase", value: project }], {
    autoMergeClean: true,
    runtime: { provider: "local-heuristic" },
  });
  vault.savePage("terms", "# Billing\nsettle（结算去重）");
  const cli = (...args: string[]) =>
    execFileSync(process.execPath, [cliEntry, ...args, "--vault", root], {
      cwd: project,
      encoding: "utf8",
      stdio: "pipe",
    });
  const learn = (...args: string[]) =>
    JSON.parse(cli("learn", "ledger.test.cjs", "--code", "ledger.js#settle", ...args));
  assert.throws(() => learn("--auto-accept"));
  const first = learn();
  assert.equal(first.staged, true);
  assert.equal(first.status, "pending");
  const proposal = vault.getProposal(first.id)!;
  assert.doesNotMatch(JSON.stringify(proposal), /opaque-test-output/);
  assert.match(proposal.newContent, /invoice sent once/);
  assert.match(proposal.newContent, /node --test ledger.test.cjs passed/);
  assert.throws(() => vault.acceptProposal(first.id, proposal.newContent.replace("ledger.test.cjs", "other.test.cjs"), { force: true }), /verification record/);
  assert.equal(learn().staged, false);
  const { server, url } = await startKolvServer({ port: 0, host: "127.0.0.1", vaultDir: root });
  t.after(() => {
    server.close();
  });
  const result = await fetch(new URL("/api/proposals/accept-all?vault=workspace", url), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: '{"onlySafe":false}',
  });
  assert.equal(result.status, 200);
  assert.equal(((await result.json()) as { acceptedCount: number }).acceptedCount, 0);
  const recall = () => JSON.parse(cli("recall", "结算去重", "--details"));
  assert.equal(recall().lessons.length, 0);
  cli("review", "--accept", first.id);
  assert.equal(recall().lessons[0].learnedAliases[0].slug, "terms");
  assert.equal(learn().status, "accepted");
  const when = ["--when", '{"tier":"gold","market":"CN"}'];
  const scoped = learn(...when);
  assert.notEqual(scoped.id,first.id);
  assert.equal(learn("--when", '{"market":"CN","tier":"gold"}').id,scoped.id);
  cli("review","--accept",scoped.id);
  assert.equal(recall().lessons.length, 0);
  assert.equal(JSON.parse(cli("recall","结算去重",...when)).lessons.length,1);
  const task = "ledger.js#settle";
  assert.deepEqual(JSON.parse(cli("recall",task)).sourceHint, { file:"ledger.js", line:1, symbol:"settle" });
  assert.equal(JSON.parse(cli("recall",task+" market=CN tier=gold")).lessons.length, 1);
  const query = await fetch(new URL("/api/memory/recall?vault=workspace", url), {
    method:"POST", headers:{"Content-Type":"application/json"},
    body:JSON.stringify({task:task+" market=CN tier=silver"}),
  });
  assert.equal(query.status,200);
  const held = await query.json() as {lessons: unknown[]; sourceHint?: {symbol:string}};
  assert.deepEqual(held.lessons,[]);
  assert.equal(held.sourceHint?.symbol,"settle");
  const second = learn("--solution", "Check invoice keys first");
  assert.ok(second.staged);
  vault.rejectProposal(second.id);
  const replay = learn("--solution", "Check invoice keys first");
  assert.equal(replay.status, "rejected");
  assert.equal(replay.staged, false);
  assert.equal(vault.listProposals("pending").length, 0);
});

test("learn declines empty, skipped, failing or moving test evidence", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kolv-learn-negative-"));
  const project = path.join(dir, "project");
  fs.mkdirSync(project);
  const root = path.join(dir, "vault");
  const file = path.join(project, "calc.js");
  fs.writeFileSync(file, "function add() {return 2;}\n");
  const vault = new KolvVault(root);
  vault.init({ schema: "codebase", autoGitCommit: false });
  t.after(() => {
    vault.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  await vault.compile([{ kind: "codebase", value: project }], {
    autoMergeClean: true,
    runtime: { provider: "local-heuristic" },
  });
  const run = (file: string) =>
    execFileSync(process.execPath, [cliEntry, "learn", file, "--code", "calc.js#add", "--vault", root], {
      cwd: project,
      stdio: "pipe",
    });
  const testFile = path.join(project, "math.test.cjs");
  for (const sample of [
    "",
    'require("node:test").skip("skipped",()=>{});',
    'require("node:test")("failure",()=>{throw Error("private")});',
    'require("node:test")("one",()=>{}); require("node:test")("two",()=>{});',
    'require("node:test")("rewrite",()=>require("node:fs").appendFileSync(__filename,"// changed"));',
    'require("node:test")("rewrite",()=>require("node:fs").appendFileSync("calc.js","// changed"));',
  ]) {
    fs.writeFileSync(testFile, sample);
    assert.throws(() => run("math.test.cjs"));
  }
  assert.throws(() => run("../math.test.cjs"));
  assert.equal(vault.listProposals("pending").length, 0);
});
