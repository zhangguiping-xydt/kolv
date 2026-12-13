import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import type { Parser, SyntaxNode } from "@lezer/common";

// Keep the parsers out of the startup path for normal lookups and file bindings.
const load = createRequire(import.meta.url);
function parser(extension: string): Parser {
  if (extension === ".py") return load("@lezer/python").parser;
  if (extension === ".go") return load("@lezer/go").parser;
  if (extension === ".rs") return load("@lezer/rust").parser;
  const dialect = [extension.startsWith(".ts") && "ts", extension.endsWith("x") && "jsx"]
    .filter(Boolean)
    .join(" ");
  return load("@lezer/javascript").parser.configure({ dialect });
}

const names: Record<string, string> = {
  FunctionDefinition: "VariableName",
  FunctionDeclaration: "VariableDefinition",
  MethodDeclaration: "PropertyDefinition",
  VariableDeclaration: "VariableDefinition",
  FunctionDecl: "DefName",
  MethodDecl: "FieldName",
  FunctionItem: "BoundIdentifier",
};
function enclosing(node: SyntaxNode) {
  while (node.parent && /^(ExportDeclaration|DecoratedStatement|AttributeItem)$/.test(node.parent.name))
    node = node.parent;
  return node;
}

// Keep function boundaries, operators, literal text and syntax structure. For
// example, Python indentation and JS automatic semicolon insertion can change
// the tree without changing a single non-whitespace token.
function fingerprint(source: string, node: SyntaxNode, owner: string) {
  const digest = createHash("sha256").update(JSON.stringify(owner));
  let at = node.from;
  function gap(end: number) {
    const text = source.slice(at, end).trim();
    if (text) digest.update(JSON.stringify(text));
    at = end;
  }
  node.cursor().iterate(
    (n) => {
      gap(n.from);
      if (/Comment$/.test(n.name)) {
        at = n.to;
        return false;
      }
      digest.update("(" + n.name + ":");
      // Interpolated strings can contain significant whitespace *between*
      // child nodes. Keep these entire literals including embedded expressions.
      if (/String|Template|RegExp|JSXText|CharLiteral/.test(n.name)) {
        digest.update(JSON.stringify(source.slice(n.from, n.to)) + ")");
        at = n.to;
        return false;
      }
    },
    (n) => {
      gap(n.to);
      digest.update(")");
    },
  );
  return digest.digest("hex");
}

type Functions = Map<string, { digest: string; from: number; to: number; line: number } | null>;
// Key by verified content, never by path or timestamps. Do not retain source or trees.
const cache = new Map<string, Functions>();
export function functionRevisions(extension: string, bytes: Buffer, fileHash: string): Functions {
  const hit = cache.get(fileHash);
  if (hit) return hit;
  const source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  const tree = parser(extension).parse(source);
  const result: Functions = new Map();
  const overloads = new Map<string, string[]>();
  const text = (n: SyntaxNode) => source.slice(n.from, n.to);
  // Definitions are visited in source order. Keep only the live line number,
  // even when a decorator starts earlier or the indexed line has moved.
  let offset = 0,
    line = 1;
  tree.iterate({
    enter(ref) {
      if (ref.type.isError) {
        // Lezer expects an expression even though Python permits a bare
        // yield. Accept just this zero-width marker on a complete statement.
        const parent = ref.node.parent;
        if (
          extension === ".py" &&
          ref.from === ref.to &&
          parent?.name === "YieldStatement" &&
          /^yield[ \t]*(?:#[^\r\n]*)?$/.test(text(parent)) &&
          /^[ \t]*(?:\r?\n|$)/.test(source.slice(parent.to))
        )
          return;
        throw new Error("Uncertain syntax");
      }
      if (!Object.hasOwn(names, ref.name)) return;
      const n = ref.node;
      const id = n.getChild(names[n.name]) ?? n.getChild("PrivatePropertyDefinition");
      if (!id) return;
      if (
        n.name === "VariableDeclaration" &&
        (n.getChildren("VariableDefinition").length !== 1 ||
          !(n.getChild("ArrowFunction") || n.getChild("FunctionExpression")))
      )
        return;
      const declaration = enclosing(n);
      const parent = declaration.parent;
      let symbol = text(id),
        header = "";
      if (!parent?.type.isTop) {
        const owner = parent?.parent;
        if (!owner) return;
        const outer = enclosing(owner);
        if (!outer.parent?.type.isTop) return;
        if (owner.name === "ClassDefinition" || owner.name === "ClassDeclaration") {
          const name = owner.getChild("VariableName") ?? owner.getChild("VariableDefinition");
          if (!name) return;
          symbol = text(name) + "." + symbol;
        } else if (owner.name !== "ImplItem" || n.name !== "FunctionItem") return;
        header = source.slice(outer.from, parent!.from);
      }
      if (result.size + overloads.size >= 2048) throw new Error("Too many declarations");
      // Keep overload signatures in the digest, but require exactly one
      // concrete implementation. Match only an explicit ellipsis stub.
      if (
        n.name === "FunctionDefinition" &&
        declaration.name === "DecoratedStatement" &&
        declaration.getChildren("Decorator").some((d) => /^@(?:\w+\.)?overload$/.test(text(d).trim())) &&
        /^:\s*\.\.\.\s*$/.test(text(n.getChild("Body")!))
      ) {
        if (result.has(symbol)) result.set(symbol, null);
        if (!overloads.has(symbol)) overloads.set(symbol, []);
        overloads.get(symbol)!.push(fingerprint(source, declaration, header));
        return;
      }
      header = JSON.stringify([header, overloads.get(symbol)]);
      while (offset < id.from) if (source[offset++] === "\n") line++;
      result.set(
        symbol,
        result.has(symbol)
          ? null
          : {
              digest: fingerprint(source, declaration, header),
              from: declaration.from,
              to: declaration.to,
              line,
            },
      );
    },
  });
  if (cache.size >= 64) cache.delete(cache.keys().next().value!);
  cache.set(fileHash, result);
  return result;
}
