"""Behavior-only source lookup on intact releases. Never run the downloaded code."""

import argparse
import json
import re
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

from score import read, retrieval
from suite import HERE, LAB, OUT, download, save, sha

TASKS = HERE / "locations" / "tasks.txt"
RELEASES = json.loads((TASKS.parent / "repos.json").read_text())


def controls():
    if (
        sha(TASKS.read_bytes())
        != "acef0bd704758796601e2660cf10d44504217a0101b0c5d2ecf5418455448169"
    ):
        raise ValueError(
            "Review changes to the transfer suite before updating its digest"
        )
    rows = {}
    for i, row in enumerate(TASKS.read_text().splitlines(), 1):
        repo, source, line, symbol, task = row.split("|")
        text = (
            (LAB / "releases" / repo / source).read_text().splitlines()[int(line) - 1]
        )
        name = symbol.split(".")[-1]
        if not re.search(r"\b(?:def|function|var)\s+" + re.escape(name) + r"\b", text):
            raise ValueError(f"Invalid ground truth for {repo} {symbol}")
        rows[f"Q{i:02}"] = dict(
            repo=repo, source=source, line=int(line), symbol=symbol, task=task
        )
    assert Counter(x["repo"] for x in rows.values()) == {r: 5 for r in RELEASES}
    assert len({x["task"] for x in rows.values()}) == 30
    return rows


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    if not parser.parse_args().check:
        with ThreadPoolExecutor(4) as pool:
            list(pool.map(lambda repo: download(repo, RELEASES), RELEASES))
        save(OUT / "controls.json", controls())
        return
    rows = controls()
    assert rows == read("controls.json")
    report = {}
    for folder in ("prior", "packs"):
        if folder == "prior" and not (OUT / folder).exists():
            continue
        result = retrieval(rows, folder)
        for task, stats in result["tasks"].items():
            stats["indexed"] = read(f"{folder}/{task}.json")["indexed"]
        result["all"]["indexed"] = sum(r["indexed"] for r in result["tasks"].values())
        assert result["named"]["n"] == 0
        print(folder, result["all"])
        report[folder] = result
    save(OUT / "summary.json", report)
    current = report["packs"]["all"]
    if current["indexed"] < len(rows):
        raise ValueError("A target declaration is missing from the source index")
    if current["top3"] < 6 or current["answered"] - current["top3"] > 15:
        raise ValueError("Regression on behavior-only queries")
    if current["max_tokens"] > 500:
        raise ValueError("Brief hint exceeded 500 tokens")


if __name__ == "__main__":
    main()
