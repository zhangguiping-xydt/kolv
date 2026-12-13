"""Check the public impact trial counters without calling a model or running patches."""
import csv
import itertools
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def load(name):
    with (ROOT / f"{name}-2026-12-13.csv").open(newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def main():
    if not __debug__:
        sys.exit("Run without -O to enable checks")
    coverage = load("coverage")
    tasks = {r["task"]: r for r in coverage}
    assert len(coverage) == 7 and set(tasks) == {f"H{i:02}" for i in range(1, 8)}
    for unit in ("File", "Function"):
        columns = [f"entry{unit}Hit", f"matched{unit}s", f"suggested{unit}s", f"upstream{unit}s"]
        print(unit, "entry hits, all hits, suggestions, targets", *(
            sum(int(row[col]) for row in coverage) for col in columns
        ))

    rows = load("impact")
    index = {(r["round"], r["client"], r["task"], r["arm"]): r for r in rows}
    assert len(rows) == len(index) == 56
    for client, task in itertools.product(("codex", "claude"), tasks):
        c = tasks[task]
        assert int(c["beforeFailed"]) > 0 and int(c["upstreamFailed"]) == 0
        for arm in ("base", "kolv"):
            positions = [index[n, client, task, arm]["position"] for n in ("1", "2")]
            assert sorted(positions) == ["1", "2"]
        for n in ("1", "2"):
            pair = [index[n, client, task, arm] for arm in ("base", "kolv")]
            assert {r["position"] for r in pair} == {"1", "2"}
            for r in pair:
                assert r["targets"] == c["upstreamFiles"]
                assert 0 <= int(r["changedTargets"]) <= min(int(r["targets"]), int(r["changed"]))
                assert int(r["passed"]) + int(r["failed"]) == int(c["tests"])
                assert r["solved"] == str(int(r["failed"]) == 0)
                assert r["warningDiagnosticPassed"] == (c["tests"] if task == "H06" else "")
                assert int(r["total"]) == sum(
                    int(r[k]) for k in ("input", "cacheRead", "cacheWrite", "output")
                )
                assert bool(r["clientUsd"]) == (client == "claude")
                setup = float(c["setupSeconds"]) if r["arm"] == "kolv" else 0
                assert math.isclose(float(r["seconds"]) + setup, float(r["cold"]))

    print("Client, arm, solved, tokens, excluding cache reads, seconds, cold seconds, USD")
    for client, arm in itertools.product(("codex", "claude"), ("base", "kolv")):
        group = [r for r in rows if r["client"] == client and r["arm"] == arm]
        tokens = sum(int(r["total"]) for r in group)
        cached = sum(int(r["cacheRead"]) for r in group)
        seconds = [sum(float(r[k]) for r in group) for k in ("seconds", "cold")]
        cost = sum(float(r["clientUsd"]) for r in group) if client == "claude" else None
        print(client, arm, sum(r["solved"] == "True" for r in group), tokens, tokens - cached,
              *(round(s, 2) for s in seconds), round(cost, 6) if cost is not None else "n/a")


if __name__ == "__main__":
    main()
