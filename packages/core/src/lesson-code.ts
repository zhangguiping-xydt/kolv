import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { parseDeclaration } from "./source-calls.js";
import { LOCATION_TAG, isLocationSource } from "./source-locations.js";
import type { WikiPage } from "./types.js";

// A lesson refers to a file, not the whole architecture snapshot. Resolve a
// relative name only through an accepted declaration and a known local origin.
function indexedRoots(pages: WikiPage[], origins: Set<string>) {
  const result = new Map<string, Set<string>>();
  for (const page of pages) {
    if (!page.tags.includes(LOCATION_TAG)) continue;
    const roots = page.sources.filter((root) => path.isAbsolute(root) && origins.has(root));
    for (const line of page.body.split("\n")) {
      const d = parseDeclaration(line);
      if (!d) continue;
      let set = result.get(d.file);
      if (!set) result.set(d.file, (set = new Set()));
      for (const root of roots) set.add(root);
    }
  }
  return result;
}

function fileDigest(root: string, file: string) {
  const target = path.join(root, file);
  const realRoot = fs.realpathSync(root);
  if (
    fs.lstatSync(root).isSymbolicLink() ||
    fs.realpathSync(target) !== path.join(realRoot, file) ||
    !fs.lstatSync(target).isFile()
  )
    return;
  const fd = fs.openSync(
    target,
    fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0),
  );
  try {
    const before = fs.fstatSync(fd);
    // Refuse oversized inputs instead of binding an unchecked suffix.
    if (!before.isFile() || before.size < 1 || before.size > 1024 * 1024) return;
    const data = Buffer.alloc(before.size);
    if (fs.readSync(fd, data) !== before.size) return;
    const after = fs.fstatSync(fd);
    if (
      after.size !== before.size ||
      after.ctimeMs !== before.ctimeMs ||
      fs.lstatSync(target).ino !== after.ino
    )
      return;
    return createHash("sha256")
      .update(JSON.stringify([realRoot, file]))
      .update("\0")
      .update(data)
      .digest("hex");
  } finally {
    fs.closeSync(fd);
  }
}

// Cache only within this call to knowledge(), never across edits or requests.
export function codeRevisions(pages: WikiPage[], origins: Set<string>) {
  let indexed: ReturnType<typeof indexedRoots> | undefined;
  const seen = new Map<string, string | undefined>();
  return (file: string): string | undefined => {
    if (seen.has(file)) return seen.get(file);
    if (!isLocationSource(file) || path.isAbsolute(file) || path.posix.normalize(file) !== file) return;
    indexed ??= indexedRoots(pages, origins);
    const roots = indexed.get(file);
    if (roots?.size !== 1) return;
    let digest: string | undefined;
    try {
      digest = fileDigest([...roots][0], file);
    } catch {
      /* unreadable or removed */
    }
    seen.set(file, digest);
    return digest;
  };
}
export type CodeRevision = ReturnType<typeof codeRevisions>;
