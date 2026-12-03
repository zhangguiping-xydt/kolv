import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const webDist = path.join(rootDir, "packages/web/dist");
const cliDir = path.join(rootDir, "packages/cli");
const targetWebDist = path.join(cliDir, "web-dist");

if (!fs.existsSync(path.join(webDist, "index.html"))) {
  console.error("[kolv] Error: packages/web/dist not found. Run `pnpm build` first.");
  process.exit(1);
}

fs.rmSync(targetWebDist, { recursive: true, force: true });
fs.cpSync(webDist, targetWebDist, { recursive: true });
fs.copyFileSync(path.join(rootDir, "README.md"), path.join(cliDir, "README.md"));
fs.copyFileSync(path.join(rootDir, "LICENSE"), path.join(cliDir, "LICENSE"));

const cliEntry = path.join(cliDir, "dist/index.js");
if (fs.existsSync(cliEntry)) {
  fs.chmodSync(cliEntry, 0o755);
}

console.log("[kolv] Staged web-dist, README.md, and LICENSE into packages/cli for npm packaging.");
