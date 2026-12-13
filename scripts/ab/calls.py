"""Independent Python AST check of direct cross-file calls in public packages."""
import argparse
import ast
import collections
import json
import os
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[2]
FUN = (ast.FunctionDef, ast.AsyncFunctionDef)


def imports(tree, file):
    result = {}
    for stmt in tree.body:
        if isinstance(stmt, ast.ImportFrom):
            parts = (stmt.module or "").split(".") if stmt.module else []
            if stmt.level:
                bases = [Path(file).parents[stmt.level - 1].joinpath(*parts)]
            else:
                bases = [Path(*parts), Path("src", *parts)]
            for name in stmt.names:
                result[name.asname or name.name] = [(base, name.name) for base in bases]
        if isinstance(stmt, ast.Import):
            for name in stmt.names:
                parts = name.name.split(".")
                result[name.asname or name.name] = [
                    (Path(*parts), None),
                    (Path("src", *parts), None),
                ]
    return result


def sites(node):
    if isinstance(node, FUN + (ast.ClassDef,)):
        return
    if isinstance(node, ast.Call):
        yield node
    for child in ast.iter_child_nodes(node):
        yield from sites(child)


def check(repo):
    data = json.loads(
        subprocess.check_output(
            [
                "node",
                "--input-type=module",
                "-e",
                """import {analyzeCodebaseDeep} from "./packages/core/dist/index.js";
        const {rootPath,sourceLocations,sourceCalls}=analyzeCodebaseDeep(process.argv[1]);
        console.log(JSON.stringify({rootPath,sourceLocations,sourceCalls}))""",
                str(repo),
            ],
            cwd=ROOT,
        )
    )
    included = set()
    for line in data["sourceLocations"]:
        if m := re.search(r"\x60([^:]+\.py):(\d+)\x60", line):
            included.add((m[1], int(m[2])))
    if not included:
        return None
    trees = {
        file: ast.parse((Path(data["rootPath"]) / file).read_bytes())
        for file in sorted({f for f, _ in included})
    }
    definitions = collections.defaultdict(list)
    for file, tree in trees.items():
        for node in tree.body:
            if isinstance(node, FUN) and (file, node.lineno) in included:
                definitions[(file, node.name)].append(node.lineno)
            if isinstance(node, ast.ClassDef):
                for method in node.body:
                    if isinstance(method, FUN) and (file, method.lineno) in included:
                        definitions[(file, node.name + "." + method.name)].append(
                            method.lineno
                        )
    pairs = collections.defaultdict(set)
    for file, tree in trees.items():
        bindings = imports(tree, file)
        for node in ast.walk(tree):
            if not isinstance(node, FUN) or (file, node.lineno) not in included:
                continue
            blocked = {
                arg.arg
                for arg in node.args.args + node.args.kwonlyargs + node.args.posonlyargs
            }
            for stmt in node.body:
                for call in sites(stmt):
                    if not isinstance(call.func, (ast.Name, ast.Attribute)):
                        continue
                    name = ast.unparse(call.func)
                    candidates = set()
                    for local, options in bindings.items():
                        if local in blocked or (
                            name != local and not name.startswith(local + ".")
                        ):
                            continue
                        suffix = name[len(local) :].lstrip(".")
                        for base, member in options:
                            qualified = ".".join(filter(None, (member, suffix)))
                            variants = [(base, qualified)]
                            if member and suffix:
                                variants.append((base / member, suffix))
                            for mod, symbol in variants:
                                for target in (
                                    str(mod) + ".py",
                                    str(mod / "__init__.py"),
                                ):
                                    if target == file:
                                        continue
                                    for line in definitions.get((target, symbol), []):
                                        candidates.add((target, line))
                    if len(candidates) == 1:
                        target, line = candidates.pop()
                        pairs[(file, node.lineno, target, line)].add(call.lineno)
    proposed = set()
    verified = set()
    for row in data["sourceCalls"]:
        if m := re.fullmatch(r"  call (.+\.py):(\d+) @(\d+) -> (.+\.py):(\d+)", row):
            f, l, site, g, n = m.groups()
            pair = (f, int(l), g, int(n))
            proposed.add(pair)
            if int(site) in pairs.get(pair, set()):
                verified.add(pair)
    return {"proposed": len(proposed), "reference": len(pairs), "exact": len(verified)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--check", action="store_true", help="Check the ten pinned repair packages"
    )
    args = parser.parse_args()
    base = Path(os.environ["KOLV_BENCH"]) / "releases"
    results = {
        p.name: result
        for p in sorted(base.iterdir())
        if (result := check(p)) is not None
    }
    print(json.dumps(results, indent=2))
    if args.check:
        exact = sum(row["exact"] for row in results.values())
        extra = sum(row["proposed"] for row in results.values()) - exact
        missing = sum(row["reference"] for row in results.values()) - exact
        if len(results) != 10 or exact < 469 or extra > 10 or missing > 22:
            raise SystemExit("Static call regression on the ten pinned Python packages")
