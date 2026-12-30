import type { SyntaxNode, Tree } from "@lezer/common";
import type { EmitCall } from "./source-calls.js";
import { pythonImportNames, type ImportBinding } from "./source-imports.js";

interface Scope {
  parent?: Scope;
  kind: string;
  names: Set<string>;
  globals?: Set<string>;
  firstIterable?: SyntaxNode;
  from?: number;
}

// Collect references before resolving them. Python assigns a name to the
// whole function even if its first assignment occurs after the call.
export function pythonCalls(tree: Tree, source: string, imports: Map<string, ImportBinding | null>, emit: EmitCall) {
  const local: number[] = [];
  const sites: { scope: Scope; id: string; offset: number; line: number; member?: string }[] = [];
  const stack: Scope[] = [];
  let functionDepth = 0;
  const moduleScope: Scope = { kind: "Script", names: new Set() };
  let scope = moduleScope;
  const text = (node: SyntaxNode) => source.slice(node.from, node.to);
  let line = 1, offset = 0;
  function bind(target: SyntaxNode | null, destination = scope) {
    if (!target) return;
    if (target.name === "VariableName") destination.names.add(text(target));
    else if (/^(Tuple|Array|Parenthesized)Expression$/.test(target.name)) {
      for (let c = target.firstChild; c; c = c.nextSibling) bind(c, destination);
    }
  }
  const nested = /^(FunctionDefinition|ClassDefinition|LambdaExpression|.*ComprehensionExpression)$/;
  const opensScope = (node: SyntaxNode) =>
    nested.test(node.name) || (node.name === "ArgList" && !!node.getChild("for"));
  function enter(node: SyntaxNode) {
    const kind = node.name;
    if (opensScope(node)) {
      if (kind.endsWith("Definition")) bind(node.getChild("VariableName"));
      const isClass = kind === "ClassDefinition";
      const isDef = kind === "FunctionDefinition";
      if (isDef) {
        if (functionDepth > 0) local.push(line);
        functionDepth++;
      }
      stack.push(scope);
      // Methods close over enclosing functions, never the class namespace.
      scope = { kind, parent: scope.kind === "ClassDefinition" ? scope.parent : scope,
        names: new Set(), from: isDef ? line : isClass ? undefined : scope.from };
      if (kind.endsWith("ComprehensionExpression") || kind === "ArgList") {
        scope.firstIterable = node.getChild("in")?.nextSibling ?? undefined;
      }
    }
    if (kind === "ParamList") {
      // Defaults and annotations are evaluated outside the body.
      for (let c = node.firstChild; c; c = c.nextSibling) {
        if (c.name === "VariableName" && c.prevSibling?.name !== "AssignOp") bind(c);
      }
      return false;
    }
    if (kind === "ImportStatement") {
      if (!node.parent?.type.isTop) {
        for (const name of pythonImportNames(node, text)) scope.names.add(name);
      }
      return false;
    }
    if (kind === "ScopeStatement" && node.getChild("global")) {
      for (const id of node.getChildren("VariableName")) (scope.globals ??= new Set()).add(text(id));
    }
    if (kind === "NamedExpression") {
      // A walrus in a comprehension binds in its enclosing non-comprehension scope.
      let destination = scope;
      while (destination.firstIterable && destination.parent) destination = destination.parent;
      bind(node.firstChild, destination);
    }
    if (kind === "AssignStatement" || kind === "UpdateStatement" || kind === "DeleteStatement") {
      // Walk backwards so commas in a tuple on the right never create locals.
      let target = kind === "DeleteStatement";
      for (let c = node.lastChild; c; c = c.prevSibling) {
        if (c.name === "AssignOp" || c.name === "UpdateOp" || c.name === "TypeDef") target = true;
        else if (target) bind(c);
      }
    }
    if (kind === "for") {
      for (let c = node.nextSibling; c && c.name !== "in"; c = c.nextSibling) bind(c);
    }
    if (kind === "as") bind(node.nextSibling);
    if (kind === "CapturePattern") bind(node.firstChild);
    if (kind !== "CallExpression" || !scope.from) return;
    const expr = node.firstChild;
    const member = expr?.name === "MemberExpression" ? expr.getChild("PropertyName") : null;
    const id = member ? expr?.firstChild : expr;
    if (id?.name === "VariableName" && imports.has(text(id))) {
      sites.push({ scope, id: text(id), offset: id.from, line, member: member ? text(member) : undefined });
    }
  }
  tree.iterate({
    enter(ref) {
      while (offset < ref.from) if (source.charCodeAt(offset++) === 10) line++;
      return enter(ref.node);
    },
    leave(ref) {
      if (ref.name === "FunctionDefinition") functionDepth--;
      if (opensScope(ref.node)) scope = stack.pop()!;
    },
  });
  for (const site of sites) {
    let shadow: Scope | undefined = site.scope;
    while (shadow) {
      // The outermost iterable is evaluated before comprehension targets exist.
      const first = shadow.firstIterable;
      const outside = first && first.from <= site.offset && site.offset < first.to;
      if (!outside && shadow.names.has(site.id)) break;
      shadow = shadow !== moduleScope && shadow.globals?.has(site.id) ? moduleScope : shadow.parent;
    }
    const binding = imports.get(site.id);
    if (!shadow && binding) emit(site.scope.from!, site.line, binding, site.member);
  }
  return local;
}
