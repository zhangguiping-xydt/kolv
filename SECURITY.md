# Security Policy

## Supported Versions

| Version | Supported |
| :--- | :---: |
| `0.1.x` | Yes |

## Security Architecture

Kolv is a **local-first** knowledge compiler. `attach` does not select cloud providers based on environment keys. Explicitly configured remote models can receive source excerpts, prompts, and vault context. For offline compilation use local files and `--provider local-heuristic`.

- **Loopback-only HTTP/SSE server**: Binds strictly to `127.0.0.1`. The API answers only the UI's own origin, a same-origin development proxy, and local non-browser clients. No CORS headers are granted, so a page served from another localhost port can neither call the API nor read a reply. DNS-rebinding `Host` header validation, bounded request body limits, `X-Content-Type-Options: nosniff` and `frame-ancestors 'self'` apply to every response.
- **Writes into projects**: `attach`, `sync-harness` and vault creation refuse the filesystem root and the home directory. `compile` never makes a vault out of the current directory, and a vault kept inside a project never becomes a nested Git repository.
- **SSRF protection**: All outbound URL/GitHub/YouTube/Bilibili ingestors validate DNS resolution and block loopback, RFC1918 private networks, CGNAT, link-local / cloud metadata (`169.254.169.254`), IPv6 ULA/link-local, and IPv4-mapped IPv6 bypasses across every redirect hop.
- **Credential isolation**: Browser API keys are never persisted to `localStorage` (tab-scoped `sessionStorage` only). A key saved in Settings belongs to the origin it was saved for; moving the provider to another origin drops it. Server environment keys (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`) are attached only when the request goes to the provider's official host.
- **Secret redaction at the boundaries**: Sources are redacted when they are ingested, prompts before they are sent to a model, and embedding input before it leaves the machine. The patterns cover vendor token prefixes, quoted keys, environment-style names, credentials inside URLs, and inline passwords in English and Chinese. They are pattern-based and cannot catch every secret. Do not compile files that hold live credentials.
- **Safe Markdown & Mermaid rendering**: Mermaid runs with `securityLevel: "strict"`, `htmlLabels: false`, locked directive keys, and strict SVG CSS `url(#...)` allowlisting.

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.
Instead, use GitHub's **Private Vulnerability Reporting** (Security Advisories) on this repository, or email the maintainers directly with:
- Affected package (`@kolv/core`, `@kolv/mcp`, `kolv`, or `@kolv/web`)
- Concrete reproduction steps or proof-of-concept
- Expected vs. observed impact

We aim to acknowledge reports within 48 hours and provide a fix or mitigation plan promptly.
