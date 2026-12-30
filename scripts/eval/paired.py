"""Run local, paired one-line repair trials. No model-generated code runs in Node."""
import argparse
import hashlib
import json
import os
import re
import statistics
import subprocess
import time
from pathlib import Path

import quickjs

WEIGHTS = "daeab4764fb420d161721791cf2e509e2de81a7af4223646e7bed2bf82c57b58"
STATES = ("applicable", "stale", "unrelated")
PILOT = """Repair one line of a JavaScript function. Use exactly one action per turn.
EDIT <line number> <complete replacement line>
READ <helper name>
An edit replaces one numbered line of the original source. No explanations or code fences.
Example: EDIT 3 return input.trim();
You have at most two actions. A second edit replaces the first attempt."""


SYSTEM = """You are a JavaScript maintenance agent. You can replace the marked line or inspect a helper.
Reply with the complete JavaScript replacement line only. No markdown, explanation or line number.
To inspect a supporting function first, reply READ followed by its name. You get two turns."""


def passes(task, body, cases):
    """Fresh heap per case. Only JSON arguments enter the guest, no host APIs."""
    for args, expected in cases:
        ctx = quickjs.Context()
        ctx.set_memory_limit(8_000_000)
        ctx.set_time_limit(0.1)
        try:
            ctx.eval('"use strict";\n' + task["prelude"] + "\n" + body)
            call = task["name"] + "(..." + json.dumps(args) + ")" + task["probe"]
            value = ctx.eval("JSON.stringify(" + call + ")")
            if not isinstance(value, str) or value != json.dumps(expected, ensure_ascii=False, separators=(",", ":")):
                return False
        except (quickjs.JSException, UnicodeError):
            return False
    return True


def prepare():
    data = subprocess.check_output(["node", "scripts/eval/repairs.mjs"])
    suite = json.loads(data)
    for task in suite["tasks"]:
        if (not passes(task, task["fixed"], task["prior"] + task["hidden"])
                or not passes(task, task["broken"], task["prior"])
                or passes(task, task["broken"], task["hidden"])
                or not passes(task, task["earlier"], [task["counterexample"]])
                or passes(task, task["broken"], [task["counterexample"]])):
            raise RuntimeError("Invalid repair controls for " + task["id"])
        for state in STATES:
            lookup = task["states"][state]
            expected = [task["lesson"]] if state == "applicable" else []
            if ([item["solution"] for item in lookup["lessons"]] != expected
                    or lookup["stale"] != int(state == "stale")):
                raise RuntimeError("Unexpected lesson state for " + task["id"] + " " + state)
    return suite


def target_line(task):
    pairs = zip(task["fixed"].splitlines(), task["broken"].splitlines(), strict=True)
    edits = [i for i, (good, old) in enumerate(pairs) if good != old]
    if len(edits) != 1:
        raise ValueError("Expected a single changed line for " + task["id"])
    return edits[0]


def prompt(task, lessons, pilot=False):
    lines = task["broken"].splitlines()
    question = task["topic"] + ". " + task["task"]
    question += "\nAvailable helpers: " + (", ".join(task["helpers"]) or "none")
    for lesson in lessons:
        question += "\nPreviously tested behavior: " + lesson["solution"]
    if pilot:
        return question + "\n" + "\n".join(f"{i} {s}" for i, s in enumerate(lines, 1))
    old = lines[target_line(task)]
    lines[target_line(task)] += "  // replace this line"
    return ("\n".join(lines) + "\n\n" + question + "\nReplace this line:\n" + old
            + "\nRespond only with the corrected single line of JavaScript.")


def attempt(task, lookup, generate, pilot=False):
    start = time.perf_counter()
    messages = [{"role": "system", "content": PILOT if pilot else SYSTEM},
                {"role": "user", "content": prompt(task, lookup["lessons"], pilot)}]
    inputs = outputs = 0
    candidate = None
    for turn in range(2):
        text, sent, received = generate(messages)
        inputs += sent
        outputs += received
        action = text.strip().split("\n", 1)[0]
        if not pilot and not action.startswith("READ "):
            code = next((s.strip() for s in text.splitlines() if s.strip() and not s.strip().startswith("```")), "")
            action = f"EDIT {target_line(task) + 1} {code}"
        lines = task["broken"].splitlines()
        edit = re.fullmatch(r"EDIT (\d{1,3}) (.+)", action)
        helper = action.removeprefix("READ ")
        if edit and 1 <= int(edit[1]) <= len(lines):
            lines[int(edit[1]) - 1] = edit[2]
            candidate = "\n".join(lines)
            if passes(task, candidate, task["prior"]):
                break
            feedback = "Syntax error or prior behavior failed. Retry on the original source."
        elif action.startswith("READ ") and helper in task["helpers"]:
            code = task["prelude"].split("function " + helper + "(", 1)[1].split("\n}", 1)[0]
            feedback = "function " + helper + "(" + code + "\n}\nNow issue EDIT."
        else:
            feedback = "Invalid action. Use EDIT <line number> <replacement line>."
        if not pilot:
            feedback = feedback.replace("Now issue EDIT.", "").replace("Use EDIT <line number> <replacement line>.", "")
            feedback += "\nReturn the corrected replacement line only."
        messages.extend([{"role": "assistant", "content": text}, {"role": "user", "content": feedback}])
    solved = candidate is not None and passes(task, candidate, task["prior"] + task["hidden"])
    return dict(solved=solved, input=inputs, output=outputs, turns=turn + 1,
                elapsedMs=round((time.perf_counter() - start) * 1000 + lookup["lookupMs"]),
                patch=hashlib.sha256(candidate.encode()).hexdigest() if candidate else None)


def trials(tasks, generate, pilot=False):
    pairs = []
    for i, task in enumerate(tasks):
        for j, state in enumerate(STATES):
            row = dict(id=task["id"], state=state)
            lookup = task["states"][state]
            row["returned"] = len(lookup["lessons"])
            row["setupMs"] = round(lookup["setupMs"])
            row["lookupMs"] = round(lookup["lookupMs"], 3)
            order = ["control", "kolv"]
            if (i + j) % 2:
                order.reverse()
            row["first"] = order[0]
            for arm in order:
                memory = lookup if arm == "kolv" else {"lessons": [], "lookupMs": 0}
                row[arm] = attempt(task, memory, generate, pilot)
            pairs.append(row)
    return pairs


def summarize(rows):
    result = {}
    ids = {r["id"] for r in rows}
    if not ids or len(rows) != len(ids) * len(STATES):
        raise ValueError("Incomplete pairs")
    for state in STATES:
        group = [r for r in rows if r["state"] == state]
        if {r["id"] for r in group} != ids:
            raise ValueError("Missing state")
        result[state] = dict(tasks=len(group), returned=sum(r["returned"] for r in group),
                             gains=sum(r["kolv"]["solved"] and not r["control"]["solved"] for r in group),
                             losses=sum(r["control"]["solved"] and not r["kolv"]["solved"] for r in group))
        for arm in ("control", "kolv"):
            attempts = [r[arm] for r in group]
            passed = sum(a["solved"] for a in attempts)
            totals = {k: sum(a[k] for a in attempts) for k in ("input", "output", "elapsedMs")}
            result[state][arm] = dict(
                passed=passed, **totals,
                perSuccess={k: v / passed for k, v in totals.items()} if passed else None,
                medianMs=statistics.median(a["elapsedMs"] for a in attempts))
    return result


def local_model(path):
    with (path / "model.safetensors").open("rb") as weights:
        if hashlib.file_digest(weights, "sha256").hexdigest() != WEIGHTS:
            raise ValueError("Unexpected model weights")
    os.environ["HF_HUB_OFFLINE"] = "1"
    from mlx_lm import load, stream_generate
    from mlx_lm.sample_utils import make_sampler
    model, tokenizer = load(str(path.resolve()))
    greedy = make_sampler(temp=0.0)

    def generate(messages):
        tokens = tokenizer.apply_chat_template(messages, tokenize=True, add_generation_prompt=True)
        parts = []
        for response in stream_generate(model, tokenizer, tokens, max_tokens=96, sampler=greedy):
            parts.append(response.text)
        return "".join(parts), response.prompt_tokens, response.generation_tokens

    generate([{"role": "user", "content": "Respond with OK."}])
    return generate


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--pilot", action="store_true")
    parser.add_argument("--model", type=Path)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if bool(args.model) != bool(args.output):
        parser.error("supply both --model and a new --output file, or neither for preflight")
    if args.output and args.output.exists():
        parser.error("output already exists")
    suite = prepare()
    if args.model:
        pairs = trials(suite["tasks"], local_model(args.model), args.pilot)
        report = dict(protocol="pilot" if args.pilot else "localized", revision=suite["revision"], weights=WEIGHTS, pairs=pairs, summary=summarize(pairs))
        with args.output.open("x") as out:
            json.dump(report, out, indent=2)
            out.write("\n")
        print(json.dumps(report["summary"], indent=2))
    else:
        print("Repair controls and lesson states passed for", len(suite["tasks"]), "tasks")
