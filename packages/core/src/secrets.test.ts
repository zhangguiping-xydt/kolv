import test from "node:test";
import assert from "node:assert/strict";
import { redactSecrets } from "./secrets.js";

test("redactSecrets removes the secret formats that reach a vault or a model", () => {
  const cases: Array<[string, RegExp]> = [
    ["password: hunter2fake", /^password: \[REDACTED\]$/],
    ['{"password": "hunter2fake", "host": "db"}', /^\{"password": "\[REDACTED\]", "host": "db"\}$/],
    ['password = "correct horse battery staple"', /^password = "\[REDACTED\]"$/],
    ["  db_password: correct horse battery staple", /^  db_password: \[REDACTED\]$/],
    ["export AWS_SECRET_ACCESS_KEY=wJalnFAKEFAKEFAKEfakekey00", /^export AWS_SECRET_ACCESS_KEY=\[REDACTED\]$/],
    ["SECRET_KEY=dj8s0fake-fake-fake-fake-key", /^SECRET_KEY=\[REDACTED\]$/],
    ["DATABASE_URL=postgres://admin:fakepass@10.0.0.5/app", /^DATABASE_URL=postgres:\/\/\[REDACTED\]@10\.0\.0\.5\/app$/],
    ["The token is github_pat_11ABCDEFG0fakefakefakefake12", /^The token is \[REDACTED\]$/],
    ["GL_TOKEN=glpat-fakefakefakefakefake", /^GL_TOKEN=\[REDACTED\]$/],
    ["aws_access_key_id = AKIAFAKEFAKEFAKE12AB", /^aws_access_key_id = \[REDACTED\]$/],
    ["//registry.npmjs.org/:_authToken=npm_fakefakefakefakefake", /_authToken=\[REDACTED\]$/],
    ["STRIPE_KEY=sk_live_fakefakefakefakefake", /^STRIPE_KEY=\[REDACTED_API_KEY\]$/],
    ["OPENAI_API_KEY=sk-abcdefghijklmnopqrstuvwxyz0123", /^OPENAI_API_KEY=\[REDACTED\]$/],
    ["Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.fakefakefake", /^Authorization: Bearer \[REDACTED_JWT\]$/],
    ["ssh root@203.0.113.7 -p 22", /^ssh root@\[REDACTED_IP\] -p 22$/],
    ["密码：fakePass123", /^密码：\[REDACTED\]$/],
  ];
  for (const [input, expected] of cases) {
    const once = redactSecrets(input);
    assert.match(once, expected, input);
    assert.equal(redactSecrets(once), once, "Redaction must be idempotent: " + input);
    for (const secret of ["hunter2fake", "correct horse", "wJalnFAKE", "dj8s0fake", "fakepass", "github_pat_", "glpat-", "AKIAFAKE", "npm_fake", "sk_live_", "sk-abcdef", "eyJhbGci", "203.0.113.7", "fakePass123"]) {
      assert.ok(!once.includes(secret), `"${secret}" must not survive in: ${input}`);
    }
  }
});

test("redactSecrets leaves ordinary text and look-alike identifiers alone", () => {
  const unchanged = [
    'tokenizer: "abc def"',
    "The scheduler retries failed tasks three times.",
    "Use the OPENAI_API_KEY environment variable to choose the provider.",
    "POSTGRES_HOST=db",
    "ssh://git@github.com/owner/repo.git",
    "export PATH=/usr/local/bin:$PATH",
    "tokens are refreshed every hour",
    "The secret to good retries is backoff",
  ];
  for (const text of unchanged) assert.equal(redactSecrets(text), text);
});

test("redactSecrets keeps structured documents parsable", () => {
  const config = JSON.stringify(
    { database: { password: "hunter2fake", host: "db" }, tokens: ["a", "b"], mode: "safe-password" },
    null,
    2
  );
  const redacted = JSON.parse(redactSecrets(config));
  assert.equal(redacted.database.password, "[REDACTED]");
  assert.equal(redacted.database.host, "db");
  assert.deepEqual(redacted.tokens, ["a", "b"]);
  assert.equal(redacted.mode, "safe-password");
});
