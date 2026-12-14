// An HTTP client that connects to addresses its caller has already checked.
// DNS is resolved once, by the caller, so a second answer cannot send the
// connection to another host.
import http from "node:http";
import https from "node:https";
import net from "node:net";
import type { Readable } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";

type Decoder = ReturnType<typeof createGunzip | typeof createInflate | typeof createBrotliDecompress>;

export interface PinnedResponse {
  status: number;
  ok: boolean;
  contentType: string;
  bytes: Uint8Array;
  finalUrl: string;
}

export interface PinnedFetchOptions {
  /** The addresses a URL may be reached on. It throws for a URL that must not be fetched. */
  resolve: (url: URL) => Promise<string[]>;
  /** Written for the first URL's origin. A redirect that leaves it drops them for good. */
  headers?: Record<string, string>;
  maxBytes?: number;
  timeoutMs?: number;
  maxRedirects?: number;
}

const USER_AGENT = "Kolv-Knowledge-Compiler/0.1";
const POOL_LIMIT = 64;

// Connections are reused per scheme, host, port and address, and nothing
// else: every socket in a pool was opened to that address and had its
// certificate checked for that host, so it cannot carry a request meant for
// another.
const pools = new Map<string, http.Agent>();

function poolFor(secure: boolean, hostname: string, port: number, address: string): http.Agent | false {
  const key = JSON.stringify([secure, hostname, port, address]);
  let pool = pools.get(key);
  if (!pool) {
    // Beyond the limit, further hosts get one connection per request.
    if (pools.size >= POOL_LIMIT) return false;
    pool = new (secure ? https.Agent : http.Agent)({ keepAlive: true, keepAliveMsecs: 1000, maxSockets: 8 });
    pools.set(key, pool);
  }
  return pool;
}

function requestOn(
  addresses: string[],
  url: URL,
  headers: Record<string, string>,
  signal: AbortSignal
): Promise<http.IncomingMessage> {
  const secure = url.protocol === "https:";
  const port = Number(url.port || (secure ? 443 : 80));
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  return new Promise((resolve, reject) => {
    if (addresses.length === 0) {
      reject(new Error(`No address to reach ${url.hostname}`));
      return;
    }
    let next = 0;
    const attempt = (address: string, fresh: boolean) => {
      const request = (secure ? https : http).request(
        {
          host: address,
          port,
          // The certificate is checked against this name, never against the address.
          servername: secure && !net.isIP(hostname) ? hostname : undefined,
          path: `${url.pathname}${url.search}`,
          method: "GET",
          headers: {
            "User-Agent": USER_AGENT,
            Accept: "*/*",
            "Accept-Encoding": "gzip, deflate, br",
            ...headers,
            Host: url.host,
          },
          agent: fresh ? false : poolFor(secure, hostname, port, address),
          signal,
        },
        resolve
      );
      request.on("error", (error) => {
        if (signal.aborted) {
          reject(error);
          return;
        }
        // A pooled connection that the server closed in the meantime fails
        // before it answers. A GET is simply sent once more on a new one.
        if (!fresh && request.reusedSocket && ["ECONNRESET", "EPIPE"].includes((error as NodeJS.ErrnoException).code ?? "")) {
          attempt(address, true);
          return;
        }
        // The next address gets its turn only while nothing has answered yet.
        if (next < addresses.length) attempt(addresses[next++], false);
        else reject(error);
      });
      request.end();
    };
    attempt(addresses[next++], false);
  });
}

// The byte limit applies to what the server meant to send, not to its encoding.
function decodeBody(response: http.IncomingMessage): Readable {
  const encoding = String(response.headers["content-encoding"] ?? "").trim().toLowerCase();
  const decoders = new Map<string, () => Decoder>([
    ["gzip", createGunzip],
    ["x-gzip", createGunzip],
    ["deflate", createInflate],
    ["br", createBrotliDecompress],
  ]);
  const create = decoders.get(encoding);
  if (!create) {
    if (encoding === "" || encoding === "identity") return response;
    throw new Error(`Unsupported Content-Encoding "${encoding}"`);
  }
  const stream = create();
  response.on("error", (error) => stream.destroy(error));
  stream.on("error", () => response.destroy());
  return response.pipe(stream);
}

const sizeLabel = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${Math.round(bytes / (1024 * 1024))} MB` : `${Math.round(bytes / 1024)} KB`;

/**
 * GET with a byte limit and one deadline for the whole exchange. Every hop is
 * approved by `resolve` and reached on the addresses it returned.
 */
export async function pinnedFetch(rawUrl: string | URL, options: PinnedFetchOptions): Promise<PinnedResponse> {
  const maxBytes = options.maxBytes ?? 5 * 1024 * 1024;
  const timeoutMs = options.timeoutMs ?? 12_000;
  const maxRedirects = options.maxRedirects ?? 5;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let current = rawUrl instanceof URL ? rawUrl : new URL(rawUrl);
    const origin = current.origin;
    let onOrigin = true;
    for (let hop = 0; hop <= maxRedirects; hop++) {
      const addresses = await options.resolve(current);
      const response = await requestOn(
        addresses,
        current,
        onOrigin ? { ...(options.headers ?? {}) } : {},
        controller.signal
      );
      const status = response.statusCode ?? 0;

      if (status >= 300 && status < 400) {
        const location = response.headers.location;
        response.destroy();
        if (!location) throw new Error(`HTTP ${status} redirect without Location header`);
        if (hop === maxRedirects) throw new Error(`Too many redirects (>${maxRedirects}) fetching ${rawUrl}`);
        const target = new URL(location, current);
        if (target.origin !== origin) onOrigin = false;
        current = target;
        continue;
      }

      const contentType = String(response.headers["content-type"] ?? "").toLowerCase();
      if (status < 200 || status >= 300) {
        response.destroy();
        return { status, ok: false, contentType, bytes: new Uint8Array(0), finalUrl: current.toString() };
      }
      const declared = Number(response.headers["content-length"]);
      if (Number.isFinite(declared) && declared > maxBytes) {
        response.destroy();
        throw new Error(`Response from ${current.hostname} exceeds max size limit (${sizeLabel(maxBytes)})`);
      }

      let body: Readable;
      try {
        body = decodeBody(response);
      } catch (error) {
        response.destroy();
        throw error;
      }
      const chunks: Buffer[] = [];
      let total = 0;
      try {
        for await (const chunk of body) {
          const piece = chunk as Buffer;
          total += piece.byteLength;
          if (total > maxBytes) {
            throw new Error(`Response stream from ${current.hostname} exceeded ${sizeLabel(maxBytes)} limit`);
          }
          chunks.push(piece);
        }
      } finally {
        body.destroy();
        response.destroy();
      }
      return { status, ok: true, contentType, bytes: Buffer.concat(chunks, total), finalUrl: current.toString() };
    }
    throw new Error(`Too many redirects fetching ${rawUrl}`);
  } finally {
    clearTimeout(timer);
  }
}
