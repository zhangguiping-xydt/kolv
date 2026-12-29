import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const demo = path.join(root, "scripts", "lesson-demo.mjs");

for (const zh of [false, true]) {
  const readme = zh ? "README_zh.md" : "README.md";
  test(readme + " reproduces the documented lesson lifecycle outside the user's project", t => {
    const doc = fs.readFileSync(path.join(root, readme), "utf8").replace(/\r\n/g, "\n");
    const args = zh ? ["--zh"] : [];
    const command = ["pnpm", "demo", ...args].join(" ");
    const quickStart = doc.match(/```bash\n([\s\S]*?)\n```/)?.[1].split("\n") ?? [];
    assert.deepEqual(quickStart.slice(-2), ["pnpm build", command]);
    const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
    assert.equal(pkg.scripts.demo, "node scripts/lesson-demo.mjs");

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kolv demo "));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const sentinel = path.join(dir, ".wiki", "existing.md");
    fs.mkdirSync(path.dirname(sentinel));
    fs.writeFileSync(sentinel, "Keep this vault intact.");
    const output = execFileSync(process.execPath, [demo, ...args], {
      cwd: dir,
      env: { ...process.env, TMPDIR: dir, TEMP: dir, TMP: dir, HOME: dir, USERPROFILE: dir },
      encoding: "utf8", timeout: 90_000,
    });
    const actual = [...output.matchAll(/^\d +.* = (\d+)$/gm)].map(m => Number(m[1]));
    const expected = [...doc.matchAll(/^\| .* \| (\d+) \|$/gm)].slice(0, 6).map(m => Number(m[1]));
    assert.deepEqual(actual, [0, 1, 0, 0, 0, 1]);
    assert.deepEqual(expected, actual);
    assert.match(output, zh ? /复审通过/ : /approved again/);
    assert.deepEqual(fs.readdirSync(dir), [".wiki"]);
    assert.deepEqual(fs.readdirSync(path.dirname(sentinel)), ["existing.md"]);
    assert.equal(fs.readFileSync(sentinel, "utf8"), "Keep this vault intact.");
  });
}
