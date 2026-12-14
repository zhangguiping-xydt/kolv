import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, api, toRuntimePayload, type RuntimeConfig } from "./api";

const base: RuntimeConfig = {
  provider: "openai",
  model: " gpt-x ",
  apiKey: " secret ",
  baseUrl: " https://api.example.com/v1 ",
  embeddingProvider: "openai",
  embeddingModel: " emb ",
};

function response(status: number, body: string): Response {
  return { ok: status >= 200 && status < 300, status, text: async () => body } as unknown as Response;
}

describe("toRuntimePayload", () => {
  afterEach(() => {
    document.documentElement.lang = "";
  });

  it("trims fields and lets the same provider use the embedding credentials", () => {
    expect(toRuntimePayload(base)).toEqual({
      provider: "openai",
      model: "gpt-x",
      apiKey: "secret",
      baseUrl: "https://api.example.com/v1",
      language: "en",
      embedding: {
        provider: "openai",
        model: "emb",
        apiKey: "secret",
        baseUrl: "https://api.example.com/v1",
      },
    });
  });

  it("drops blank fields", () => {
    const blank = toRuntimePayload({ ...base, model: " ", apiKey: "", baseUrl: "\t", embeddingModel: " " });
    expect(blank).toMatchObject({ model: undefined, apiKey: undefined, baseUrl: undefined });
    expect(blank.embedding).toEqual({
      provider: "openai",
      model: undefined,
      apiKey: undefined,
      baseUrl: undefined,
    });
  });

  it("prefers an explicit language, then the document language", () => {
    expect(toRuntimePayload(base, "zh").language).toBe("zh");
    document.documentElement.lang = "zh-CN";
    expect(toRuntimePayload(base).language).toBe("zh");
    expect(toRuntimePayload(base, "en").language).toBe("en");
  });

  it("sends embedding credentials only to the provider that already has them", () => {
    const local = toRuntimePayload({ ...base, embeddingProvider: "local-hybrid" });
    expect(local.embedding).toMatchObject({ provider: "local-hybrid", apiKey: undefined, baseUrl: undefined });

    const mixed = toRuntimePayload({ ...base, provider: "anthropic", baseUrl: "https://api.anthropic.com" });
    expect(mixed.embedding.apiKey).toBeUndefined();
    expect(mixed.embedding.baseUrl).toBeUndefined();

    const offline = toRuntimePayload({ ...base, provider: "local-heuristic" });
    expect(offline.embedding).toMatchObject({ apiKey: "secret", baseUrl: "https://api.example.com/v1" });
  });
});

describe("api client", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubFetch(...replies: Response[]) {
    const fetchMock = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>(
      async () => replies.shift()!,
    );
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  it("reads JSON and passes the language and abort signal", async () => {
    const fetchMock = stubFetch(response(200, JSON.stringify({ defaultVaultId: "v1", vaults: [] })));
    const signal = new AbortController().signal;

    await expect(api.listVaults("zh", signal)).resolves.toEqual({ defaultVaultId: "v1", vaults: [] });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/vaults?lang=zh");
    expect(init).toMatchObject({ headers: { "Content-Type": "application/json" }, signal });
  });

  it("encodes vault ids, slugs and queries in the URL", async () => {
    const fetchMock = stubFetch(response(200, "{}"), response(200, "{}"));
    await api.getPage("va ult/1", "sl ug?x");
    await api.search("v", "a&b c");
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/pages/sl%20ug%3Fx?vault=va%20ult%2F1",
      "/api/search?vault=v&q=a%26b%20c",
    ]);
  });

  it("sends JSON bodies with the right method", async () => {
    const fetchMock = stubFetch(response(200, "{}"));
    await api.savePage("v1", "notes", "# hi");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/pages/notes?vault=v1");
    expect(init).toMatchObject({ method: "PUT", body: JSON.stringify({ rawMarkdown: "# hi" }) });
  });

  it("throws ApiError with the message the server returned", async () => {
    stubFetch(
      response(409, JSON.stringify({ error: "stale proposal" })),
      response(400, JSON.stringify({ message: "bad request" })),
      response(500, "boom"),
      response(503, ""),
    );
    await expect(api.listVaults()).rejects.toMatchObject({ status: 409, message: "stale proposal" });
    await expect(api.listVaults()).rejects.toMatchObject({ status: 400, message: "bad request" });
    const failure = api.listVaults();
    await expect(failure).rejects.toMatchObject({ status: 500, message: "HTTP 500: boom" });
    await expect(failure).rejects.toBeInstanceOf(ApiError);
    await expect(api.listVaults()).rejects.toMatchObject({ status: 503, message: "HTTP 503" });
  });

  it("rejects a successful response that is not JSON and accepts an empty one", async () => {
    stubFetch(response(200, "not json"), response(204, ""));
    await expect(api.listVaults()).rejects.toMatchObject({
      status: 200,
      message: "Invalid JSON response from server",
    });
    await expect(api.listVaults()).resolves.toEqual({});
  });
});
