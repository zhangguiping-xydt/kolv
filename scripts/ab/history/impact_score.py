"""Grade the seven frozen impact prompts after retrieval, without a model."""
import ast
import json
from collections import defaultdict
from pathlib import Path

import native


def implementations(path):
    # Include top-level functions and direct methods with one non-overload
    # implementation. New symbols cannot be pointed to in a parent tree.
    found = defaultdict(list)

    def visit(nodes, owner=""):
        for n in nodes:
            if isinstance(n, ast.ClassDef) and not owner:
                visit(n.body, n.name + ".")
            if not isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)):
                continue
            if any(
                ast.unparse(d).split(".")[-1] == "overload" for d in n.decorator_list
            ):
                continue
            found[owner + n.name].append((n.lineno, ast.dump(n)))

    if path.exists():
        visit(ast.parse(path.read_bytes()).body)
    return {k: v[0] for k, v in found.items() if len(v) == 1}


def evaluate():
    plan = native.read(native.REPORT / "plan.json")
    if native.policy(plan) != "impact":
        raise ValueError("Prepare an impact trial first")
    results = []
    for pr, key in native.IDS.items():
        brief = native.lesson(pr, "read", "impact")
        stage = next(s for s in plan["setup"] if s["task"] == key)
        assert (
            native.sha(brief.encode()) == stage["briefHash"]
        ), "Frozen response changed"
        report = json.loads(brief)
        hint = report["sourceHint"]
        guesses = [(hint["file"], hint["symbol"], hint["line"], "entry")]
        for c in report["checks"]:
            file, line = c["location"].rsplit(":", 1)
            guesses.append((file, c["symbol"], int(line), c["reason"]))
        assert len(guesses) <= 4
        assert len(set((f, n) for f, n, _, _ in guesses)) == len(guesses)
        patch = (native.LAB / f"{pr}.src.diff").read_bytes()
        assert native.sha(patch) == native.ISSUES[pr]["src_patch"]
        files = {s[6:] for s in patch.decode().splitlines() if s.startswith("--- a/")}
        parent = {
            f: implementations(native.LAB / "releases" / pr / f)
            for f in files | {g[0] for g in guesses}
        }
        changed = set()
        for f in files:
            after = implementations(native.LAB / "after" / pr / f)
            for name in parent[f].keys() & after.keys():
                if parent[f][name][1] != after[name][1]:
                    changed.add((f, name))
        rows = []
        seen = set()
        for f, name, line, reason in guesses:
            assert parent[f][name][0] == line
            rows.append(
                dict(
                    reason=reason,
                    newFile=f not in seen,
                    fileHit=f in files,
                    functionHit=(f, name) in changed,
                )
            )
            seen.add(f)
        results.append(
            dict(task=key, files=len(files), functions=len(changed), predictions=rows)
        )
    return results


if __name__ == "__main__":
    if not __debug__:
        raise ValueError("Enable Python assertions")
    print(json.dumps(evaluate(), indent=2))
