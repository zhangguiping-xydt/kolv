import fs from "node:fs";
import path from "node:path";
import type { SyntaxNode } from "@lezer/common";
import { fingerprint } from "./function-revision.js";
import { sourceParser } from "./source-parser.js";
import { targets } from "./source-calls.js";
import type { ImportBinding } from "./source-imports.js";
import { isLocationSource } from "./source-locations.js";

// A function digest covers its body, but not the values it closes over.
// Walk references from that body only. A sibling's mere presence should
// not cause every lesson in the module to expire.
export function moduleValues(source: string, ext: string, imports: Map<string, ImportBinding | null>) {
  const tree = sourceParser(ext).parse(source);
  const text = (n: SyntaxNode) => source.slice(n.from, n.to);
  const declarations = new Map<string, SyntaxNode[]>();
  const record = (id: SyntaxNode, node: SyntaxNode) => {
    const name = text(id);
    if (!declarations.has(name)) declarations.set(name, []);
    declarations.get(name)!.push(node);
  };
  for (let top = tree.topNode.firstChild; top; top = top.nextSibling) {
    const node = top.name === "ExportDeclaration" || top.name === "DecoratedStatement" ? top.lastChild : top;
    if (!node) continue;
    if (node.name === "VariableDeclaration") {
      for (const id of node.getChildren("VariableDefinition")) record(id, top);
    } else if (/^(FunctionDeclaration|ClassDeclaration|FunctionDefinition|ClassDefinition|AssignStatement)$/.test(node.name)) {
      const id = node.getChild("VariableDefinition") ?? node.getChild("VariableName");
      if (id) record(id, top);
    }
  }

  return (scope: { from: number; to: number } | undefined, resolved: Set<string>) => {
    const values = new Map<number, string>();
    const modules = new Set<string>();
    const bindings = new Set<string>();
    const pending = [scope ?? tree.topNode];
    for (const span of pending) {
      tree.iterate({
        from: span.from, to: span.to,
        enter(ref) {
          if (ref.from < span.from || ref.to > span.to) return;
          if (ref.name === "CallExpression" && ref.node.firstChild?.name === "VariableName" &&
              text(ref.node.firstChild) === "require") {
            const literal = ref.node.getChild("ArgList")?.getChild("String");
            if (literal) modules.add(text(literal).slice(1, -1));
          }
          if (ref.name !== "VariableName" && ref.name !== "PropertyDefinition") return;
          const node = ref.node;
          // In { key: value } only value is a reference. In { key } both are.
          if (node.name === "PropertyDefinition" &&
              (node.parent?.name !== "Property" || node.nextSibling)) return;
          const name = text(node);
          const imported = imports.get(name);
          if (imported) {
            // Preserve the more precise function binding for calls already
            // covered by the call graph. A value read on the same import
            // still needs the exporting module.
            const member = node.parent?.name === "MemberExpression" ? node.parent : undefined;
            const prop = member?.getChild("PropertyName");
            const used = member ?? node;
            const called = used.parent?.name === "CallExpression" && used.parent.firstChild?.from === used.from;
            const target = imported.name === "*" ? (prop ? text(prop) : "default")
              : prop ? imported.name + "." + text(prop) : imported.name;
            if (!called || (member && !prop) || !resolved.has(imported.module + ":" + target)) {
              modules.add(imported.module);
              bindings.add(JSON.stringify([name, imported.module, imported.name]));
            }
            return;
          }
          if (!scope) return; // The explicit whole-file binding covers local definitions.
          for (const decl of declarations.get(name) ?? []) {
            if (values.has(decl.from) || (decl.from <= scope.from && decl.to >= scope.to)) continue;
            if (values.size >= 128) throw new Error("Too many local definitions");
            values.set(decl.from, fingerprint(source, decl, ""));
            pending.push(decl);
          }
        },
      });
    }
    const digests = [...values].sort(([a], [b]) => a - b).map(([, digest]) => digest);
    return { modules, digests: [...digests, ...bindings] };
  };
}

// Data-only modules often have no indexed declarations. Follow only project
// source and JSON, without executing any import or persisting its contents.
export function valueFiles(root: string, visited: Set<string>) {
  const files = new Set<string>();
  const checked = new Set<string>();
  function include(file: string, specifier: string) {
    if (!file.endsWith(".py") && !/^\.{1,2}\//.test(specifier)) return;
    const base = path.posix.join(path.posix.dirname(file), specifier);
    const paths = specifier.endsWith(".json") ? [base] : targets(file, specifier);
    if (!file.endsWith(".py") && !path.posix.extname(specifier)) paths.push(base + ".json");
    for (const target of paths) {
      if (checked.has(target)) continue;
      checked.add(target);
      if (checked.size > 1024) throw new Error("Too many import candidates");
      if (path.isAbsolute(target) || /(^|\/)(?:\.|node_modules\/)/.test(target)) continue;
      if (!isLocationSource(target) && !/^[\w@+./ -]{1,175}\.json$/.test(target)) continue;
      if (!fs.lstatSync(path.join(root, target), { throwIfNoEntry: false })) continue;
      files.add(target);
      visited.add(target);
      if (visited.size > 32) throw new Error("Too many dependencies");
    }
  }
  return { files, include };
}
