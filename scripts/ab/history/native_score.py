"""Audit anonymous native CLI trials without repositories, model access, or network."""
import argparse
import json
import math
import re
import statistics
from pathlib import Path

CLIENTS = ("codex", "claude")
ARMS = ("base", "kolv")
TOKENS = ("input", "cacheRead", "cacheWrite", "output")
COUNTERS = (*TOKENS, "total", "clientUsd")
TIMERS = ("seconds", "cold", "cli", "retrieval", "verification")
ACTIONS = ("read", "search", "edit", "other", "duplicates", "fileReads", "revisits")


def read(path):
    return json.loads(path.read_text())


def validate(r, stage, position, key, client, arm):
    assert set(r) == {
        "task",
        "client",
        "arm",
        "position",
        "timeout",
        "exit",
        "changed",
        "allowed",
        "tests",
        "usage",
        "solved",
        *TIMERS,
    }
    assert (r["task"], r["client"], r["arm"], r["position"]) == (
        key,
        client,
        arm,
        position,
    )
    assert all(
        isinstance(r[k], (int, float)) and math.isfinite(r[k]) and r[k] >= 0
        for k in TIMERS
    )
    assert r["seconds"] >= r["cli"] + r["retrieval"] + r["verification"]
    assert (r["retrieval"] > 0) == (arm == "kolv")
    assert math.isclose(
        r["seconds"] + (stage["setup"] if arm == "kolv" else 0), r["cold"]
    )
    assert type(r["exit"]) == int and type(r["changed"]) == int and r["changed"] >= 0
    assert all(type(r[k]) == bool for k in ("timeout", "allowed", "solved"))
    s = r["tests"]
    assert set(s) == {"failed", "passed", "exit"} and all(
        type(s[k]) == int for k in ("failed", "passed")
    )
    assert s["exit"] is None or type(s["exit"]) == int
    u = r["usage"]
    if u is not None:
        assert (
            set(u) == {*COUNTERS, "model", "completed"} and type(u["completed"]) == bool
        )
        assert re.fullmatch("[0-9a-f]{16}", u["model"])
        assert all(type(u[k]) == int and u[k] >= 0 for k in TOKENS)
        assert sum(u[k] for k in TOKENS) == u["total"]
        assert u["clientUsd"] is None or (
            type(u["clientUsd"]) in (float, int) and 0 <= u["clientUsd"] < 1e6
        )
    assert r["solved"] == bool(
        not r["timeout"]
        and r["allowed"]
        and r["changed"]
        and u
        and u["completed"]
        and r["exit"] == 0
        and s["exit"] == 0
        and s["passed"] == stage["controls"][1]["passed"]
        and s["failed"] == 0
    )


def audit(folder):
    plan = read(folder / "plan.json")
    assert set(plan) == {"seed", "limit", "setup", "order", "inputs", "versions"}
    assert all(re.fullmatch(r"[0-9.]+", v) for v in plan["versions"].values())
    assert all(re.fullmatch("[0-9a-f]{64}", v) for v in plan["inputs"].values())
    stages = {t["task"]: t for t in plan["setup"]}
    assert len(stages) == len(plan["setup"]) == 7
    assert set(stages) == {f"H{i:02}" for i in range(1, 8)}
    for stage in stages.values():
        assert set(stage) == {
            "setup",
            "task",
            "briefHash",
            "briefBytes",
            "detailBytes",
            "controls",
        }
        assert re.fullmatch("[0-9a-f]{64}", stage["briefHash"])
        assert 0 < stage["briefBytes"] < stage["detailBytes"] and stage["setup"] > 0
        bad, good = stage["controls"]
        assert (
            bad["failed"] > 0
            and bad["exit"] == 1
            and good["failed"] == good["exit"] == 0
        )
        assert bad["passed"] + bad["failed"] == good["passed"] > 0
    lines = {}
    for item in plan["order"]:
        k, c, first = item["task"], item["client"], item["first"]
        assert set(item) == {"task", "client", "first"}
        assert k in stages and c in CLIENTS and first in ARMS and (k, c) not in lines
        pair = []
        for arm in ARMS:
            r = read(folder / "runs" / f"{c}-{k}-{arm}.json")
            validate(r, stages[k], 1 if arm == first else 2, k, c, arm)
            if "discover.mjs" in plan["inputs"]:
                actions = read(folder / "actions" / f"{c}-{k}-{arm}.json")
                if actions is not None:
                    assert set(actions) == set(ACTIONS)
                    assert all(type(v) is int and v >= 0 for v in actions.values())
                    assert actions["revisits"] <= actions["fileReads"] <= actions["read"]
                    assert actions["duplicates"] <= actions["read"] + actions["search"]
                r["actions"] = actions
            pair.append(r)
        lines[k, c] = pair
    assert len(lines) == 14 and len(list((folder / "runs").iterdir())) == 28
    if "discover.mjs" in plan["inputs"]:
        assert len(list((folder / "actions").iterdir())) == 28
    return plan, lines


def totals(rows):
    data = {k: sum(x[k] for x in rows) for k in ("solved", "timeout", *TIMERS)}
    data["count"] = len(rows)
    data["medianSeconds"] = statistics.median(x["seconds"] for x in rows)
    data["missingUsage"] = sum(x["usage"] is None for x in rows)
    for key in COUNTERS:
        v = [r["usage"][key] if r["usage"] else None for r in rows]
        data[key] = sum(v) if None not in v else None
    data["withoutCacheReads"] = (
        None if data["missingUsage"] else data["total"] - data["cacheRead"]
    )
    if "actions" in rows[0]:
        missing = sum(r["actions"] is None for r in rows)
        data["missingActions"] = missing
        data["actions"] = {
            k: None if missing else sum(r["actions"][k] for r in rows) for k in ACTIONS
        }
    return data


def aggregate(lines):
    result = {}
    for c in CLIENTS:
        pairs = [
            pair
            for trial in lines
            for (k, client), pair in sorted(trial.items())
            if c == client
        ]
        assert len({r["usage"]["model"] for p in pairs for r in p if r["usage"]}) <= 1
        a, b = [totals([p[i] for p in pairs]) for i in range(2)]
        change = {
            k: 100 * (b[k] / a[k] - 1) if a[k] and b[k] is not None else None
            for k in (*TIMERS, *COUNTERS, "withoutCacheReads")
        }
        result[c] = dict(
            base=a,
            kolv=b,
            changePct=change,
            faster=sum(y["seconds"] < x["seconds"] for x, y in pairs),
            fewerTokens=sum(
                x["usage"] is not None
                and y["usage"] is not None
                and y["usage"]["total"] < x["usage"]["total"]
                for x, y in pairs
            ),
            bothSolved=sum(x["solved"] and y["solved"] for x, y in pairs),
            bothSolvedFasterAndFewerTokens=sum(
                x["solved"]
                and y["solved"]
                and y["seconds"] < x["seconds"]
                and y["usage"]["total"] < x["usage"]["total"]
                for x, y in pairs
            ),
        )
    return result


def score(first, second):
    p, a = audit(first)
    q, b = audit(second)
    assert all(p[k] == q[k] for k in ("setup", "limit", "inputs", "versions"))
    assert all(a[k][0]["position"] != b[k][0]["position"] for k in a)
    return dict(first=aggregate([a]), second=aggregate([b]), both=aggregate([a, b]))


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Enable Python assertions")
    parser = argparse.ArgumentParser()
    parser.add_argument("first", type=Path)
    parser.add_argument("second", type=Path)
    args = parser.parse_args()
    print(json.dumps(score(args.first, args.second), indent=2, sort_keys=True))
