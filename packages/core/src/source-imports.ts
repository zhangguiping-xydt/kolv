import { createRequire } from "node:module";
import type { SyntaxNode, Tree } from "@lezer/common";
import type * as TS from "typescript";
import { sourceParser } from "./source-parser.js";

const load = createRequire(import.meta.url);
export interface ImportBinding {
  module: string;
  name: string;
}

// Dependencies include type-only references. Calls require a unique runtime
// binding in file scope, and JS call resolution only supports local paths.
export function scanImports(source: string, ext: string) {
  const modules = new Set<string>();
  const bindings = new Map<string, ImportBinding | null>();
  function bind(local: string, module: string, name: string) {
    if (ext !== ".py" && !module.startsWith(".")) return;
    if (!/^[A-Za-z_$][\w$]*$/.test(local) || module.length > 180 || !/^[\w./@-]+$/.test(module)) return;
    bindings.set(local, bindings.has(local) ? null : { module, name });
  }

  let python: Tree | undefined;
  let script: ReturnType<typeof scriptImports> | undefined;
  if (/^\.(?:[jt]sx?|[mc][jt]s)$/.test(ext)) {
    if (/import|export|require/.test(source)) script = scriptImports(source, ext, modules, bind);
  } else if (ext === ".py" || ext === ".go" || ext === ".rs") {
    const text = (node: SyntaxNode) => source.slice(node.from, node.to);
    const tree = sourceParser(ext).parse(source);
    if (ext === ".py") python = tree;
    tree.iterate({
      enter(ref) {
        if (ref.name === "ImportStatement") {
          pythonImportNames(ref.node, text, modules, bind);
          return false;
        }
        if (ref.name === "ImportSpec") {
          const path = ref.node.getChild("String");
          if (path) modules.add(text(path).slice(1, -1));
          return false;
        }
        if (ref.name === "UseDeclaration") {
          rustImports(ref.node, text, modules);
          return false;
        }
      },
    });
  }
  return { modules: [...modules], bindings, script, python };
}

type Bind = (local: string, module: string, name: string) => void;

function scriptImports(source: string, ext: string, modules: Set<string>, add: Bind) {
  // Load only for JS/TS analysis. Parsing never resolves or executes an import.
  const ts: typeof TS = load("typescript");
  const file = ts.createSourceFile("input" + ext, source, ts.ScriptTarget.Latest, true);
  const declarations = new Map<string, TS.Identifier>();
  function bind(id: TS.Identifier, module: string, name: string) {
    if (!module.startsWith(".")) return;
    declarations.set(id.text, id);
    add(id.text, module, name);
  }
  const literal = (n?: TS.Node) => n && ts.isStringLiteralLike(n) ? n.text : undefined;
  function required(n: TS.CallExpression) {
    return ts.isIdentifier(n.expression) && n.expression.text === "require" && n.arguments.length === 1;
  }
  function visit(n: TS.Node, top = false) {
    if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) {
      const module = literal(n.moduleSpecifier);
      if (module) modules.add(module);
      if (!module || !top || !ts.isImportDeclaration(n)) return;
      const clause = n.importClause;
      if (!clause || clause.isTypeOnly) return;
      if (clause.name) bind(clause.name, module, "default");
      const group = clause.namedBindings;
      if (!group) return;
      if (ts.isNamespaceImport(group)) bind(group.name, module, "*");
      else for (const item of group.elements) {
        if (!item.isTypeOnly) bind(item.name, module, (item.propertyName ?? item.name).text);
      }
    } else if (ts.isImportEqualsDeclaration(n) && ts.isExternalModuleReference(n.moduleReference)) {
      const module = literal(n.moduleReference.expression);
      if (module) {
        modules.add(module);
        if (top && !n.isTypeOnly) bind(n.name, module, "*");
      }
    } else if (ts.isCallExpression(n) && (n.expression.kind === ts.SyntaxKind.ImportKeyword || required(n))) {
      const module = literal(n.arguments[0]);
      if (module) modules.add(module);
    } else if (ts.isImportTypeNode(n) && ts.isLiteralTypeNode(n.argument)) {
      const module = literal(n.argument.literal);
      if (module) modules.add(module);
    }
    ts.forEachChild(n, visit);
  }
  for (const statement of file.statements) {
    visit(statement, true);
    if (!ts.isVariableStatement(statement)) continue;
    for (const { name, initializer } of statement.declarationList.declarations) {
      if (!initializer || !ts.isCallExpression(initializer) || !required(initializer)) continue;
      const module = literal(initializer.arguments[0]);
      if (!module) continue;
      if (ts.isIdentifier(name)) bind(name, module, "*");
      if (ts.isObjectBindingPattern(name)) {
        for (const item of name.elements) {
          const key = item.propertyName ?? item.name;
          if (!item.dotDotDotToken && ts.isIdentifier(item.name) && ts.isIdentifier(key))
            bind(item.name, module, key.text);
        }
      }
    }
  }
  return { ts, file, declarations };
}

type Text = (node: SyntaxNode) => string;
// A local import shadows only the names it actually binds. Reuse the same
// parser for the module graph and for imports inside functions and branches.
export function pythonImportNames(node: SyntaxNode, text: Text, modules?: Set<string>, bind?: Bind) {
  const names: string[] = [];
  const from = node.getChild("from");
  let module = "", name = "", alias = "", naming = false, importing = false;
  function finish() {
    if (name) names.push(alias || name.split(".")[0]);
    if (name && !from) modules?.add(name);
    if (name && from && /^\.+$/.test(module)) modules?.add(module + name);
    if (name && bind && node.parent?.type.isTop) {
      if (from) bind(alias || name, module, name);
      else if (alias || !name.includes(".")) bind(alias || name, name, "*");
    }
    name = alias = "";
    naming = false;
  }
  for (let c = node.firstChild; c; c = c.nextSibling) {
    if (c.name === "import") {
      importing = true;
      if (module) modules?.add(module);
    } else if (c.name === ",") finish();
    else if (c.name === "as") naming = true;
    else if (c.name === "VariableName" || c.name === ".") {
      if (!importing) module += text(c);
      else if (naming) alias = text(c);
      else name += text(c);
    }
  }
  finish();
  return names;
}

function rustImports(node: SyntaxNode, text: Text, modules: Set<string>) {
  // Each nested use group inherits its enclosing path. A rename is local.
  function walk(item: SyntaxNode, prefix: string) {
    let path = prefix;
    for (let c = item.firstChild; c; c = c.nextSibling) {
      if (c.name === "as") break;
      if (c.name === "UseList") {
        for (let child = c.firstChild; child; child = child.nextSibling) {
          if (child.name === "BoundIdentifier" && path.startsWith("crate::")) modules.add(path + text(child));
          else if (child.name === "self" && path.startsWith("crate::")) modules.add(path.slice(0, -2));
          else if (/^(ScopedIdentifier|ScopedUseList|UseAsClause|UseWildcard)$/.test(child.name))
            walk(child, path);
        }
        return;
      }
      if (/^(ScopedIdentifier|ScopedUseList|UseAsClause|UseWildcard)$/.test(c.name)) {
        walk(c, path);
        return;
      }
      if (/^(crate|::|Identifier|ScopeIdentifier|BoundIdentifier)$/.test(c.name)) path += text(c);
    }
    if (path.startsWith("crate::")) modules.add(path.replace(/::$/, ""));
  }
  walk(node, "");
}
