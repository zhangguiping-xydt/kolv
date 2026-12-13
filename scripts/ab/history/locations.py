"""Grade frozen public hints independently. Never pass the fixed tree to discovery."""
import ast
import json

import native


def definitions(file, name):
    nodes = ast.parse(file.read_bytes()).body
    if "." in name:
        owner, name = name.split(".", 1)
        nodes = [
            fn
            for cls in nodes
            if isinstance(cls, ast.ClassDef) and cls.name == owner
            for fn in cls.body
        ]
    return [
        n
        for n in nodes
        if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))
        and n.name == name
        and not any(
            ast.unparse(d).split(".")[-1] == "overload" for d in n.decorator_list
        )
    ]


def audit():
    plan = native.read(native.REPORT / "plan.json")
    if "discover.mjs" not in plan["inputs"]:
        raise ValueError("Prepare a discovery run first")
    rows = []
    for pr, key in native.IDS.items():
        stage = next(t for t in plan["setup"] if t["task"] == key)
        brief = native.lesson(pr, "read", native.policy(plan))
        if native.sha(brief.encode()) != stage["briefHash"]:
            raise ValueError("The delivered result differs from the trial")
        hint = json.loads(brief).get("sourceHint")
        probe = native.read(native.REPORT / "discovery" / (key + ".json"))
        if probe["hint"] != bool(hint):
            raise ValueError("Hint count changed")
        located = changed = False
        if hint:
            file = hint["file"]
            before = definitions(native.LAB / "releases" / pr / file, hint["symbol"])
            after = definitions(native.LAB / "after" / pr / file, hint["symbol"])
            located = len(before) == 1 and before[0].lineno == hint["line"]
            changed = (
                located
                and len(after) == 1
                and ast.dump(before[0]) != ast.dump(after[0])
            )
        rows.append(dict(**probe, liveLine=located, functionHit=changed))
    return rows


if __name__ == "__main__":
    print(json.dumps(audit(), indent=2))
