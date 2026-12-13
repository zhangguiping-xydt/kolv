"""Prepare a pinned transfer suite or score actual rendered packs offline."""
import argparse
import json
import re
from concurrent.futures import ThreadPoolExecutor
from statistics import median
import tiktoken
from suite import HERE, LAB, OUT, download, save, sha

DATA = HERE / "semantic"
CONTROLS = DATA / "controls.json"
PATTERN = re.compile(r"^- `([^`]+:\d+)` · `([^`]+)`", re.M)


def prepare():
    repos = json.loads((DATA / "repos.json").read_text())
    if (
        sha(CONTROLS.read_bytes())
        != "fb8dd2aff54db72bca38a2449d30be2f1c70081fb80e9cca3ecadb9512c8be01"
    ):
        raise ValueError("Review changes to the held-out tasks")
    tasks = json.loads(CONTROLS.read_text())
    assert len({c["task"] for c in tasks.values()}) == 50 and len(repos) == 10
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(lambda repo: download(repo, repos), repos))
    for c in tasks.values():
        line = (
            (LAB / "releases" / c["repo"] / c["source"])
            .read_text()
            .splitlines()[c["line"] - 1]
        )
        name = c["symbol"].split(".")[-1]
        assert re.search(r"\b(?:def|function|var)\s+" + re.escape(name) + r"\b", line)
        assert name.lower() not in c["task"].lower()
    save(LAB / "projects.json", {r: r for r in repos})
    save(OUT / "controls.json", tasks)


def stats(rows):
    n = len(rows)
    shown = sum(x["answered"] for x in rows)
    top1 = sum(x["rank"] == 1 for x in rows)
    hit = sum(bool(x["rank"]) for x in rows)
    wrong = shown - hit
    return dict(
        n=n,
        answered=shown,
        abstained=n - shown,
        coverage=shown / n,
        top1=top1,
        top3=hit,
        recall=hit / n,
        wrong=wrong,
        wrong_all=wrong / n,
        wrong_shown=wrong / shown if shown else None,
        wrong_first=shown - top1,
        median_tokens=median(x["tokens"] for x in rows),
        max_tokens=max(x["tokens"] for x in rows),
        median_ms=median(x["ms"] for x in rows),
    )


def score(out):
    tasks = json.loads((out / "controls.json").read_text())
    hints = {
        h["id"]: h
        for p in (out / "intents").glob("*.json")
        for h in json.loads(p.read_text())["hints"]
    }
    encoder = tiktoken.get_encoding("o200k_base")
    rows = {}
    indexed = []
    negatives = []
    guesses = []
    seen = set()
    for file in sorted((out / "results").glob("*.json")):
        data = json.loads(file.read_text())
        indexed += data["indexed"]
        negatives += [bool(PATTERN.search(o["content"])) for o in data["negatives"]]
        for key, profiles in data["results"].items():
            assert key not in seen
            seen.add(key)
            c = tasks[key]
            assert c["repo"] == file.stem
            target = (c["source"] + ":" + str(c["line"]), c["symbol"])
            if key in hints:
                names = hints[key]["symbols"]
                leaf = [s.split(".")[-1] for s in names]
                guesses.append(
                    dict(
                        id=key,
                        exact=c["symbol"] in names,
                        leaf=c["symbol"].split(".")[-1] in leaf,
                        first=c["symbol"].split(".")[-1] in leaf[:1],
                    )
                )
            for arm, o in profiles.items():
                hits = PATTERN.findall(o["content"])
                assert len(hits) <= 3
                rank = hits.index(target) + 1 if target in hits else None
                rows.setdefault(arm, {})[key] = dict(
                    rank=rank,
                    answered=bool(hits),
                    tokens=len(encoder.encode_ordinary(o["content"])),
                    ms=o["ms"],
                    candidates=hits,
                )
    assert seen == tasks.keys() and all(r.keys() == seen for r in rows.values())
    assert len(negatives) == 10 * len({c["repo"] for c in tasks.values()})
    if hints:
        assert seen == hints.keys()
    summary = dict(
        indexed=len(set(indexed)),
        missing=sorted(seen - set(indexed)),
        negative_tests=len(negatives),
        negative_answers=sum(negatives),
        guesses={k: sum(g[k] for g in guesses) for k in ["exact", "leaf", "first"]},
        profiles={a: stats(list(r.values())) for a, r in rows.items()},
    )
    save(out / "summary.json", summary)
    save(out / "details.json", dict(profiles=rows, guesses=guesses))
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    if any(p["max_tokens"] > 500 for p in summary["profiles"].values()):
        raise ValueError("Brief pack exceeds token limit")
    return summary


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["prepare", "score"])
    args = parser.parse_args()
    if args.action == "prepare":
        prepare()
    else:
        result = score(OUT)
        if any(
            key.startswith("N")
            for key in json.loads((OUT / "controls.json").read_text())
        ):
            if json.loads((OUT / "controls.json").read_text()) != json.loads(
                CONTROLS.read_text()
            ):
                raise ValueError("Unexpected task manifest")
            if result["indexed"] != 50 or result["negative_answers"] > 0:
                raise ValueError(
                    "Missing declarations or spurious matches on unrelated questions"
                )
