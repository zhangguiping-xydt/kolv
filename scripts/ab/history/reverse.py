"""Optional second paid run, counterbalancing the first arm for each task."""
import argparse
import random
from concurrent.futures import ThreadPoolExecutor

import native


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--call-clis", action="store_true", required=True)
    parser.add_argument("--workers", type=int, default=3)
    args = parser.parse_args()
    prior = native.REPORT
    plan = native.read(prior / "plan.json")
    assert plan["order"] == native.plan()
    for item in plan["order"]:
        for arm in ("base", "kolv"):
            assert (prior / "runs" / f"{item['client']}-{item['task']}-{arm}.json").exists()
        item["first"] = "kolv" if item["first"] == "base" else "base"
    plan["seed"] += 1
    random.Random(plan["seed"]).shuffle(plan["order"])
    discover = "discover.mjs" in plan["inputs"]
    for pr, key in native.IDS.items():
        control = next(t for t in plan["setup"] if t["task"] == key)
        assert native.sha(native.lesson(pr, "read", discover).encode()) == control["briefHash"]
        native.lesson(pr, "check", discover)
    native.REPORT = native.LAB / "reverse"
    target = native.REPORT / "plan.json"
    if target.exists() and native.read(target) != plan:
        raise ValueError("Inputs changed")
    native.save(target, plan)
    with ThreadPoolExecutor(args.workers) as pool:
        list(pool.map(native.pair, plan["order"]))


if __name__ == "__main__":
    main()
