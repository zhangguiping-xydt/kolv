import type * as TS from "typescript";
import type { scanImports, ImportBinding } from "./source-imports.js";
import type { EmitCall } from "./source-calls.js";

type Script = NonNullable<ReturnType<typeof scanImports>["script"]>;

// Reuse the import scanner's AST. Bind only this in-memory file, never load
// libraries, tsconfig or the target of an import from the user's filesystem.
function localChecker({ ts, file }: Script) {
  const options: TS.CompilerOptions = { noLib: true, noResolve: true, allowJs: true, types: [] };
  return ts.createProgram([file.fileName], options, {
    getSourceFile: name => name === file.fileName ? file : undefined,
    getDefaultLibFileName: () => "",
    writeFile() {},
    getCurrentDirectory: () => "",
    getCanonicalFileName: name => name,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => "\n",
    fileExists: () => false,
    readFile: () => undefined,
  }).getTypeChecker();
}

export function scriptCalls(script: Script, imports: Map<string, ImportBinding | null>, rows: string[], emit: EmitCall) {
  const { ts, file, declarations } = script;
  const indexed = new Map<number, string>();
  for (const row of rows) {
    const match = /:(\d+)` · `([\w$#.]+)`/.exec(row);
    if (match) indexed.set(+match[1], match[2].split(".").at(-1)!);
  }
  const line = (node: TS.Node) => file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
  let checker: TS.TypeChecker | undefined;

  function unwrap(node: TS.Expression) {
    while (ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node) ||
      ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) node = node.expression;
    return node;
  }

  function record(node: TS.CallExpression, from: number) {
    const expr = unwrap(node.expression);
    const prop = ts.isPropertyAccessExpression(expr) ? expr : undefined;
    const id = unwrap(prop?.expression ?? expr);
    if (!ts.isIdentifier(id)) return;
    const binding = imports.get(id.text);
    if (!binding) return;
    checker ??= localChecker(script);
    const sites = checker.getSymbolAtLocation(id)?.declarations;
    // Comparing declaration identity handles hoisting, destructuring, nested
    // callbacks and block scope, including calls preceding a local declaration.
    if (sites?.length !== 1 || sites[0] !== declarations.get(id.text)?.parent) return;
    emit(from, line(id), binding, prop?.name.text);
  }

  function visit(node: TS.Node, from?: number) {
    if (ts.isFunctionLike(node)) {
      const variable = (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) &&
        ts.isVariableDeclaration(node.parent) ? node.parent : undefined;
      const name = variable?.name ?? node.name;
      // Anonymous callbacks belong to the enclosing indexed declaration.
      // Never attribute an unindexed named function to its outer function.
      if (name) {
        const start = line(variable ?? node);
        from = indexed.get(start) === name.getText(file) ? start : undefined;
      }
    }
    if (from && ts.isCallExpression(node)) record(node, from);
    ts.forEachChild(node, child => visit(child, from));
  }
  visit(file);
}
