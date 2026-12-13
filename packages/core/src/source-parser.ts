import { createRequire } from "node:module";
import type { Parser } from "@lezer/common";

// Keep the parsers out of the startup path for normal lookups and file bindings.
const load = createRequire(import.meta.url);
export function sourceParser(extension: string): Parser {
  if (extension === ".py") return load("@lezer/python").parser;
  if (extension === ".go") return load("@lezer/go").parser;
  if (extension === ".rs") return load("@lezer/rust").parser;
  const dialect = [/^\.[mc]?tsx?$/.test(extension) && "ts", extension.endsWith("x") && "jsx"]
    .filter(Boolean)
    .join(" ");
  return load("@lezer/javascript").parser.configure({ dialect });
}
