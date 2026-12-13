"""Reconcile each task, including failures. Offline comparisons never call a coding client."""

import argparse
import json
import random
import re
import shutil
import statistics
import subprocess
import tempfile
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

import tiktoken
from suite import HERE, LAB, OUT, cases, run_probes, save, sha, task_root


def read(path):
    return json.loads((OUT / path).read_text())


def retrieval(controls, folder):
    enc = tiktoken.get_encoding("o200k_base")
    results = {}
    for key, c in controls.items():
        p = read(f"{folder}/{key}.json")
        lines = re.findall(
            r"^- \x60([^\x60\n]+):(\d+)\x60 · \x60([^\x60\n]+)\x60", p["content"], re.M
        )
        target = (c["source"], str(c["line"]), c["symbol"])
        name = c["symbol"].split(".")[-1].lower()
        named = name in re.findall(r"[\w$]+", c["task"].lower(), flags=re.ASCII)
        results[key] = dict(
            tokens=len(enc.encode_ordinary(p["content"])),
            named=named,
            candidates=len(lines),
            rank=lines.index(target) + 1 if target in lines else None,
            file_hit=any(x[0] == c["source"] for x in lines),
        )

    def counts(items):
        if not items:
            return {"n": 0}
        return dict(
            n=len(items),
            answered=sum(r["candidates"] > 0 for r in items),
            top1=sum(r["rank"] == 1 for r in items),
            top3=sum(0 < (r["rank"] or 0) <= 3 for r in items),
            hit=sum(bool(r["rank"]) for r in items),
            file_hit=sum(r["file_hit"] for r in items),
            avg_tokens=statistics.mean(r["tokens"] for r in items),
            max_tokens=max(r["tokens"] for r in items),
        )

    return dict(
        all=counts(list(results.values())),
        named=counts([r for r in results.values() if r["named"]]),
        implicit=counts([r for r in results.values() if not r["named"]]),
        tasks=results,
    )


def replay(row):
    c = cases()[row["task"]]
    src = task_root(row["task"], c)
    if not src.exists():
        raise FileNotFoundError("Prepare the pinned task fixtures first")
    with tempfile.TemporaryDirectory(dir=LAB) as tmp:
        tree = type(LAB)(tmp) / c["repo"]
        shutil.copytree(src, tree)
        patch = OUT / "patches" / (row["label"] + ".diff")
        if patch.stat().st_size:
            subprocess.run(
                ["git", "apply", "--whitespace=nowarn", str(patch)],
                cwd=tree,
                check=True,
            )
        if any(p.is_symlink() for p in tree.rglob("*")):
            raise ValueError("Unexpected symlink")
        actual = run_probes(tree, c) if row["actual"] is not None else None
        if actual != row["actual"]:
            raise ValueError(f"Replay mismatch {row['label']}")
        return row["label"], actual


def merged(controls):
    plan = read("plan.json")
    assert sha((HERE / "cases.txt").read_bytes()) == plan["cases"]
    assert sorted(i["task"] for i in plan["order"]) == sorted(controls)
    records = []
    for p in plan["order"]:
        key = p["task"]
        client = p["client"]
        c = controls[key]
        pack = read(f"packs/{key}.json")
        for arm in ["base", "kolv"]:
            label = f"{client}-{key}-{arm}"
            r = read("runs/" + label + ".json")
            assert (
                r["label"] == label
                and r["task"] == key
                and r["client"] == client
                and r["arm"] == arm
            )
            assert (p["first"] == arm) == (r["position"] == 1)
            assert (
                sha((OUT / "patches" / (label + ".diff")).read_bytes())
                == r["patch_sha256"]
            )
            assert r["passed"] == (r["actual"] == c["expected"])
            text = (
                plan["prefix"]
                + c["task"]
                + ("\n\n" + pack["content"] if arm == "kolv" else "")
            )
            assert sha(text.encode()) == r["prompt_sha256"]
            r["repo"] = c["repo"]
            r["warm"] = r["cli_seconds"] + (
                pack["packMs"] / 1000 if arm == "kolv" else 0
            )
            r["cold"] = r["warm"] + (
                pack["initCompileMs"] / 1000 if arm == "kolv" else 0
            )
            if "raw_usage" in r:
                u = r["raw_usage"]
                assert r["input_all"] == u["input_tokens"] + u.get(
                    "cache_read_input_tokens", 0
                ) + u.get("cache_creation_input_tokens", 0)
                assert r["cached"] == u.get(
                    "cached_input_tokens", u.get("cache_read_input_tokens", 0)
                )
                assert r["output"] == u["output_tokens"]
                r["total"] = r["input_all"] + r["output"]
                r["noncached"] = r["total"] - r["cached"]
            records.append(r)
    return records


def change(a, b):
    return 100 * (b / a - 1) if a else None


def compare(pairs, metric):
    pairs = [(a, b) for a, b in pairs if metric in a and metric in b]
    if not pairs:
        return {"n": 0}
    a = [x[metric] for x, y in pairs]
    b = [y[metric] for x, y in pairs]
    stats = dict(
        n=len(pairs),
        base=statistics.mean(a),
        kolv=statistics.mean(b),
        median_base=statistics.median(a),
        median_kolv=statistics.median(b),
        delta=change(sum(a), sum(b)),
        lower=sum(x > y for x, y in zip(a, b)),
    )
    # Cluster by repository. Retain all paired trials from the same project in a draw.
    repos = sorted({x["repo"] for x, y in pairs})
    totals = [
        (
            sum(x[metric] for x, y in pairs if x["repo"] == k),
            sum(y[metric] for x, y in pairs if x["repo"] == k),
        )
        for k in repos
    ]
    rng = random.Random(1212)
    samples = []
    for _ in range(10000):
        left, right = zip(*rng.choices(totals, k=len(totals)))
        delta = change(sum(left), sum(right))
        if delta is not None:
            samples.append(delta)
    if samples:
        samples.sort()
        stats["repo_bootstrap_95"] = [
            samples[int(q * len(samples))] for q in (0.025, 0.975)
        ]
    return stats


def summarize(records):
    report = {}
    for client in ("codex", "claude"):
        subset = [r for r in records if r["client"] == client]
        pairs = list(zip(subset[::2], subset[1::2], strict=True))
        assert all(
            a["arm"] == "base" and b["arm"] == "kolv" and a["task"] == b["task"]
            for a, b in pairs
        )
        metrics = [
            "warm",
            "cold",
            "total",
            "noncached",
            "commands" if client == "codex" else "turns",
        ]
        report[client] = dict(
            n=len(pairs),
            base_pass=sum(a["passed"] for a, b in pairs),
            kolv_pass=sum(b["passed"] for a, b in pairs),
            completed=sum(bool(r.get("turn_ok")) for r in subset),
            models=sorted({r.get("model", "missing") for r in subset}),
            failed=[r["label"] for r in subset if not r["passed"]],
            both_better=sum(
                b["passed"] and b["warm"] < a["warm"] and b["total"] < a["total"]
                for a, b in pairs
                if "total" in a and "total" in b
            ),
            metrics={key: compare(pairs, key) for key in metrics},
        )
    return report


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--paired", action="store_true")
    parser.add_argument("--replay", action="store_true")
    parser.add_argument("--check", action="store_true")
    opts = parser.parse_args()
    controls = read("controls.json")
    assert (
        len(controls) == 100
        and len(Counter(x["repo"] for x in controls.values())) == 10
    )
    result = {}
    for folder in ("prior", "packs", "semantic", "auto"):
        if folder != "packs" and not (OUT / folder).exists():
            continue
        result[folder] = retrieval(controls, folder)
        print(folder, {k: v for k, v in result[folder].items() if k != "tasks"})
    if opts.check:
        goal = json.loads((HERE / "baseline.json").read_text())
        if sha((HERE / "cases.txt").read_bytes()) != goal["suite"]:
            raise ValueError(
                "Changed task manifest. Review the published baseline before comparing."
            )
        now = result["packs"]["all"]
        for k in ("top1", "top3", "file_hit"):
            if now[k] < goal[k]:
                raise ValueError("Regression in " + k)
        if now["max_tokens"] > 500:
            raise ValueError("A short hint exceeded 500 tokens")
        if result["packs"]["implicit"]["top3"] < goal["implicit_top3"]:
            raise ValueError("Regression on tasks without a function name")
        if now["answered"] - now["top3"] > goal["max_wrong_suggestions"]:
            raise ValueError("More tasks received misleading locations")
        if any(t["candidates"] > 3 for t in result["packs"]["tasks"].values()):
            raise ValueError("Too many locations in a brief hint")
        if "auto" in result:
            auto = result["auto"]["all"]
            if (
                auto["top3"] < now["top3"]
                or auto["answered"] - auto["top3"] > goal["max_wrong_suggestions"]
            ):
                raise ValueError(
                    "Automatic semantic fallback worsened the lexical baseline"
                )
    if opts.paired or opts.replay:
        records = merged(controls)
        result["clients"] = summarize(records)
        print(json.dumps(result["clients"], indent=2))
        if opts.check:
            incomplete = [
                r["label"]
                for r in records
                if r["timeout"]
                or r["exit_code"]
                or not r.get("turn_ok")
                or not r.get("model")
                or not r.get("total")
            ]
            if incomplete:
                raise ValueError(f"Incomplete CLI runs or missing usage: {incomplete}")
        if opts.replay:
            with ThreadPoolExecutor(4) as pool:
                save(OUT / "replay.json", dict(pool.map(replay, records)))
    save(OUT / "summary.json", result)


if __name__ == "__main__":
    main()
