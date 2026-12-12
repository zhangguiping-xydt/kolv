# Security Policy

## Supported Versions

| Version | Supported |
| :--- | :---: |
| `0.1.x` | Yes |

## Security Architecture

Kolv is a **local-first** knowledge compiler. `attach` does not select cloud providers based on environment keys. Explicitly configured remote models can receive source excerpts, prompts, and vault context. For offline compilation use local files and `--provider local-heuristic`.

- **Loopback-only HTTP/SSE server**: Binds strictly to `127.0.0.1` with DNS-rebinding `Host` header validation, loopback-only `Origin` / `Sec-Fetch-Site` enforcement, bounded request body limits, and `X-Content-Type-Options: nosniff`.
- **SSRF protection**: All outbound URL/GitHub/YouTube/Bilibili ingestors validate DNS resolution and block loopback, RFC1918 private networks, CGNAT, link-local / cloud metadata (`169.254.169.254`), IPv6 ULA/link-local, and IPv4-mapped IPv6 bypasses across every redirect hop.
- **Credential isolation**: Browser API keys are never persisted to `localStorage` (tab-scoped `sessionStorage` only). Server environment keys (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`) are never attached when a runtime `baseUrl` points to an untrusted or cleartext-downgraded origin.
- **Safe Markdown & Mermaid rendering**: Mermaid runs with `securityLevel: "strict"`, `htmlLabels: false`, locked directive keys, and strict SVG CSS `url(#...)` allowlisting.

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.
Instead, use GitHub's **Private Vulnerability Reporting** (Security Advisories) on this repository, or email the maintainers directly with:
- Affected package (`@kolv/core`, `@kolv/mcp`, `kolv`, or `@kolv/web`)
- Concrete reproduction steps or proof-of-concept
- Expected vs. observed impact

We aim to acknowledge reports within 48 hours and provide a fix or mitigation plan promptly.
