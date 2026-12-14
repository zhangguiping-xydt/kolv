import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { gzipSync } from "node:zlib";
import test, { type TestContext } from "node:test";
import { ingestInput } from "./ingestors.js";
import { pinnedFetch, type PinnedFetchOptions } from "./pinned-http.js";

type Received = { url: string; headers: http.IncomingHttpHeaders; port: number | undefined };

function listen(context: TestContext, handler: (request: Received, response: http.ServerResponse) => void) {
  const received: Received[] = [];
  const server = http.createServer((request, response) => {
    const entry = { url: request.url ?? "", headers: request.headers, port: request.socket.remotePort };
    received.push(entry);
    handler(entry, response);
  });
  return new Promise<{ origin: string; received: Received[] }>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      resolve({ origin: `http://127.0.0.1:${port}`, received });
    });
    context.after(() => {
      server.closeAllConnections();
      server.close();
    });
  });
}

const loopback: PinnedFetchOptions["resolve"] = async () => ["127.0.0.1"];
const text = (bytes: Uint8Array) => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("utf8");

test("the pinned client returns status, type and bytes and names the host it was asked for", async (context) => {
  const site = await listen(context, (_request, response) => {
    response.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
    response.end("hello");
  });
  const result = await pinnedFetch(`${site.origin}/page?q=1`, { resolve: loopback });
  assert.equal(result.status, 200);
  assert.equal(result.ok, true);
  assert.equal(result.contentType, "text/plain; charset=utf-8");
  assert.equal(text(result.bytes), "hello");
  assert.equal(result.finalUrl, `${site.origin}/page?q=1`);
  assert.equal(site.received[0].headers.host, new URL(site.origin).host);
});

test("the byte limit counts decoded bytes", async (context) => {
  const site = await listen(context, (_request, response) => {
    response.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" });
    response.end(gzipSync(Buffer.alloc(4000, 0x61)));
  });
  const decoded = await pinnedFetch(site.origin, { resolve: loopback });
  assert.equal(decoded.bytes.byteLength, 4000);
  // The same body is far smaller on the wire, so only the decoded count can trip the limit.
  await assert.rejects(() => pinnedFetch(site.origin, { resolve: loopback, maxBytes: 1000 }), /exceeded 1 KB limit/);
});

test("caller headers stay on their origin and are dropped for good once a redirect leaves it", async (context) => {
  let firstOrigin = "";
  const second = await listen(context, (_request, response) =>
    response.writeHead(302, { location: `${firstOrigin}/end` }).end()
  );
  const first = await listen(context, (request, response) => {
    if (request.url === "/start") response.writeHead(302, { location: `${second.origin}/middle` }).end();
    else if (request.url === "/keep") response.writeHead(302, { location: "/kept" }).end();
    else response.end("done");
  });
  firstOrigin = first.origin;
  const credentials = { Authorization: "Bearer fake-token-0123456789", Accept: "text/plain" };
  const byUrl = (site: { received: Received[] }, url: string) => site.received.find((request) => request.url === url)!;

  // Away to another origin and back.
  const away = await pinnedFetch(`${first.origin}/start`, { resolve: loopback, headers: credentials });
  assert.equal(text(away.bytes), "done");
  assert.equal(byUrl(first, "/start").headers.authorization, credentials.Authorization);
  assert.equal(byUrl(first, "/start").headers.accept, credentials.Accept);
  assert.equal(byUrl(second, "/middle").headers.authorization, undefined, "Another origin never sees the credential");
  assert.notEqual(byUrl(second, "/middle").headers.accept, credentials.Accept);
  assert.equal(byUrl(first, "/end").headers.authorization, undefined, "Coming back does not restore the credential");
  assert.notEqual(byUrl(first, "/end").headers.accept, credentials.Accept);

  // A redirect that stays in the origin.
  await pinnedFetch(`${first.origin}/keep`, { resolve: loopback, headers: credentials });
  assert.equal(byUrl(first, "/keep").headers.authorization, credentials.Authorization);
  assert.equal(byUrl(first, "/kept").headers.authorization, credentials.Authorization);
});

test("every hop is approved by the caller and a refused hop is never contacted", async (context) => {
  const site = await listen(context, (request, response) => {
    if (request.url === "/go") response.writeHead(302, { location: "/blocked" }).end();
    else response.end("should not be reached");
  });
  const asked: string[] = [];
  const resolve: PinnedFetchOptions["resolve"] = async (url) => {
    asked.push(url.pathname);
    if (url.pathname === "/blocked") throw new Error("Blocked private address");
    return ["127.0.0.1"];
  };
  await assert.rejects(() => pinnedFetch(`${site.origin}/go`, { resolve }), /Blocked private address/);
  assert.deepEqual(asked, ["/go", "/blocked"]);
  assert.deepEqual(site.received.map((request) => request.url), ["/go"]);
});

test("the client connects only to the addresses it was given, trying the next one on failure", async (context) => {
  const site = await listen(context, (_request, response) => response.end("reached"));
  // Nothing listens on the IPv6 loopback for this port, so the second address is used.
  const result = await pinnedFetch(site.origin, { resolve: async () => ["::1", "127.0.0.1"] });
  assert.equal(text(result.bytes), "reached");
  await assert.rejects(() => pinnedFetch(site.origin, { resolve: async () => ["::1"], timeoutMs: 3000 }));
  await assert.rejects(() => pinnedFetch(site.origin, { resolve: async () => [] }), /No address to reach/);
});

test("a connection is reused for one host and never shared between two names on the same address", async (context) => {
  const site = await listen(context, (_request, response) => response.end("ok"));
  const port = new URL(site.origin).port;
  for (const host of ["alpha.test", "beta.test", "alpha.test", "beta.test"]) {
    const result = await pinnedFetch(`http://${host}:${port}/`, { resolve: loopback });
    assert.equal(text(result.bytes), "ok");
  }
  const requestsPerConnection = new Map<number, string[]>();
  for (const request of site.received) {
    requestsPerConnection.set(request.port!, [...(requestsPerConnection.get(request.port!) ?? []), request.headers.host!]);
  }
  // Two connections, one per name, each carrying that name's two requests.
  assert.equal(requestsPerConnection.size, 2);
  for (const hosts of requestsPerConnection.values()) {
    assert.equal(hosts.length, 2);
    assert.equal(new Set(hosts).size, 1);
  }
});

test("a request lost on a pooled connection is sent again on a new one", async (context) => {
  const site = await listen(context, (_request, response) => response.end("served"));
  // The relay passes everything through, except the second request on each
  // connection, which it drops the way a server that has just closed an idle
  // connection does.
  const sockets = new Set<net.Socket>();
  const relay = net.createServer((client) => {
    sockets.add(client);
    const upstream = net.connect(Number(new URL(site.origin).port), "127.0.0.1");
    sockets.add(upstream);
    let requests = 0;
    client.on("data", (chunk) => {
      requests += chunk.toString().split("\r\n\r\n").length - 1;
      if (requests === 2) {
        client.destroy();
        upstream.destroy();
      } else {
        upstream.write(chunk);
      }
    });
    upstream.on("data", (chunk) => client.write(chunk));
    client.on("error", () => {});
    upstream.on("error", () => {});
  });
  await new Promise<void>((resolve) => relay.listen(0, "127.0.0.1", resolve));
  context.after(() => {
    for (const socket of sockets) socket.destroy();
    relay.close();
  });
  const through = `http://127.0.0.1:${(relay.address() as AddressInfo).port}`;

  const first = await pinnedFetch(through, { resolve: loopback });
  const second = await pinnedFetch(through, { resolve: loopback });
  assert.equal(text(first.bytes), "served");
  assert.equal(text(second.bytes), "served");
  // The first connection carried the request that was dropped; a second one carried the one that answered.
  assert.equal(site.received.length, 2);
  assert.notEqual(site.received[0].port, site.received[1].port);
});

test("an idle pooled connection does not keep a finished process running", async () => {
  // The accepted connection is unref'ed and the listener is closed after the
  // response, so only the client's pooled socket could hold the process open.
  const script = `
import http from "node:http";
const { pinnedFetch } = await import(${JSON.stringify(new URL("./pinned-http.js", import.meta.url).href)});
const server = http.createServer((request, response) => {
  request.socket.unref();
  response.end("kept alive");
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const response = await pinnedFetch("http://127.0.0.1:" + server.address().port + "/", { resolve: async () => ["127.0.0.1"] });
server.close();
console.log(response.status);
`;
  const child = await promisify(execFile)(process.execPath, ["--input-type=module", "--eval", script], { timeout: 10_000 });
  assert.equal(child.stdout.trim(), "200");
});

test(
  "a TLS certificate is checked against the URL's host name, not the address the request was pinned to",
  { skip: spawnSync("openssl", ["version"]).status !== 0 && "openssl is not installed" },
  async (context) => {
    const run = promisify(execFile);
    const certs = await fs.promises.mkdtemp(path.join(os.tmpdir(), "kolv-pinned-tls-"));
    context.after(() => fs.rmSync(certs, { recursive: true, force: true }));
    const issue = (name: string) =>
      run("openssl", [
        "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2",
        "-subj", `/CN=${name}`, "-addext", `subjectAltName=DNS:${name}`,
        "-keyout", path.join(certs, `${name}.key`), "-out", path.join(certs, `${name}.crt`),
      ]);
    await issue("localhost");
    await issue("unrelated.example");

    const serve = async (name: string) => {
      const server = https.createServer(
        { key: fs.readFileSync(path.join(certs, `${name}.key`)), cert: fs.readFileSync(path.join(certs, `${name}.crt`)) },
        (_request, response) => response.end("secure")
      );
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      context.after(() => {
        server.closeAllConnections();
        server.close();
      });
      return String((server.address() as AddressInfo).port);
    };

    // Node reads its extra trust store at start-up only, so each check runs in a fresh process.
    const fetchThrough = (port: string, trusted: string) =>
      run(
        process.execPath,
        [
          "--input-type=module",
          "--eval",
          `const { pinnedFetch } = await import(${JSON.stringify(new URL("./pinned-http.js", import.meta.url).href)});
try {
  const response = await pinnedFetch("https://localhost:${port}/", { resolve: async () => ["127.0.0.1"] });
  console.log("ok " + response.status);
} catch (error) {
  console.log("error " + (error.code ?? error.message));
}`,
        ],
        { env: { ...process.env, NODE_EXTRA_CA_CERTS: trusted } }
      );

    const matching = path.join(certs, "localhost.crt");
    const matchingPort = await serve("localhost");
    assert.equal((await fetchThrough(matchingPort, matching)).stdout.trim(), "ok 200");

    const unrelated = path.join(certs, "unrelated.example.crt");
    const unrelatedPort = await serve("unrelated.example");
    assert.equal((await fetchThrough(unrelatedPort, unrelated)).stdout.trim(), "error ERR_TLS_CERT_ALTNAME_INVALID");
  }
);

test("redirect loops, silent servers and unknown encodings end in errors", async (context) => {
  const loop = await listen(context, (_request, response) => response.writeHead(302, { location: "/next" }).end());
  await assert.rejects(() => pinnedFetch(loop.origin, { resolve: loopback, maxRedirects: 3 }), /Too many redirects/);

  const silent = await listen(context, () => {});
  await assert.rejects(() => pinnedFetch(silent.origin, { resolve: loopback, timeoutMs: 300 }));

  const odd = await listen(context, (_request, response) => {
    response.writeHead(200, { "content-encoding": "zstd" });
    response.end(Buffer.from([0x28, 0xb5, 0x2f, 0xfd]));
  });
  await assert.rejects(() => pinnedFetch(odd.origin, { resolve: loopback }), /Unsupported Content-Encoding "zstd"/);

  const missing = await listen(context, (_request, response) => response.writeHead(404, { "content-type": "text/html" }).end());
  const notFound = await pinnedFetch(`${missing.origin}/absent`, { resolve: loopback });
  assert.equal(notFound.ok, false);
  assert.equal(notFound.status, 404);
  assert.equal(notFound.bytes.byteLength, 0);
});

test("the URL guard still refuses a loopback address before anything is sent", async (context) => {
  const site = await listen(context, (_request, response) => response.end("internal"));
  await assert.rejects(() => ingestInput({ kind: "url", value: `${site.origin}/secret` }), /Blocked/);
  await assert.rejects(() => ingestInput({ kind: "url", value: "http://[::1]/secret" }), /Blocked/);
  assert.equal(site.received.length, 0);
});
