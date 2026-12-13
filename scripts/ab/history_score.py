"""Validate a complete set of saved CLI pairs without making additional requests."""
import json
import statistics

from history import ISSUES, INSTRUCTION
from suite import OUT, save, sha


def read(group, key):
    return json.loads((OUT / group / (key + ".json")).read_text())


def report():
    pairs = {}
    models = set()
    for pr, c in ISSUES.items():
        pack = read("packs", pr)
        before, after = [
            read("controls", pr + "-" + stage) for stage in ("before", "after")
        ]
        assert (
            before["exit"] == 1
            and before["failed"] == c["fail"]
            and before["passed"] == c["total"] - c["fail"]
        )
        assert after["exit"] == 0 and after["passed"] == c["total"]
        pair = {}
        for arm in ("base", "kolv"):
            key = pr + "-" + arm
            row = read("runs", key)
            score = read("scores", key)
            assert (row["arm"], row["pr"]) == (arm, pr)
            prompt = (
                INSTRUCTION
                + c["task"]
                + ("\n\n" + pack["content"] if arm == "kolv" else "")
            )
            assert row["prompt_sha256"] == sha(prompt.encode())
            assert row["patch_sha256"] == sha(
                (OUT / "patches" / (key + ".diff")).read_bytes()
            )
            assert score["solved"] == bool(
                row["allowed"]
                and row.get("turn_ok")
                and row["exit"] == score["exit"] == 0
                and score["passed"] == c["total"]
            )
            models.add(row["model"])
            u = row["raw_usage"]
            assert row["input_all"] == u["input_tokens"] + u.get(
                "cache_read_input_tokens", 0
            ) + u.get("cache_creation_input_tokens", 0)
            assert row["cached"] == u.get(
                "cached_input_tokens", u.get("cache_read_input_tokens", 0)
            )
            assert row["output"] == u["output_tokens"]
            warm = row["seconds"] + (pack["packMs"] / 1000 if arm == "kolv" else 0)
            cold = warm + (
                (pack["compileMs"] + pack["indexMs"]) / 1000 if arm == "kolv" else 0
            )
            pair[arm] = dict(
                solved=score["solved"],
                files=len(row["files"]),
                warm=warm,
                cold=cold,
                total=row["input_all"] + row["output"],
                uncached=row["input_all"] + row["output"] - row["cached"],
            )
        assert (
            read("runs", pr + "-" + c["first"])["started"]
            < read("runs", pr + "-" + ("kolv" if c["first"] == "base" else "base"))[
                "started"
            ]
        )
        pairs[pr] = pair
    totals = {}
    for arm in ["base", "kolv"]:
        totals[arm] = {
            metric: sum(p[arm][metric] for p in pairs.values())
            for metric in ("solved", "warm", "cold", "total", "uncached")
        }
    comparisons = {}
    for metric in ("warm", "cold", "total", "uncached"):
        deltas = [p["kolv"][metric] - p["base"][metric] for p in pairs.values()]
        comparisons[metric] = dict(
            delta=totals["kolv"][metric] / totals["base"][metric] - 1,
            median_delta=statistics.median(deltas),
            lower=sum(d < 0 for d in deltas),
        )
    summary = dict(
        models=sorted(models),
        pairs=pairs,
        totals=totals,
        comparison=comparisons,
        win_both=sum(
            p["kolv"]["solved"]
            and p["kolv"]["warm"] < p["base"]["warm"]
            and p["kolv"]["total"] < p["base"]["total"]
            for p in pairs.values()
        ),
    )
    save(OUT / "summary.json", summary)
    print(json.dumps({k: v for k, v in summary.items() if k != "pairs"}, indent=2))


if __name__ == "__main__":
    report()
