"""Opt-in blind expansion of public questions. Do not run on private tasks."""
import json
import os
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from paired import command, usage
from suite import OUT, save

RULE = """No tools, commands, files or web. Work only from your prior knowledge of this package and the supplied user questions. Return only valid JSON, an array of one object per question with exactly these keys: "id" (original id), "description" (a short English docstring describing the requested behavior), "symbols" (ordered list of up to three plausible English implementation identifiers using the library's naming conventions, qualified by class if appropriate, no paths or parentheses). Do not explain.\n"""


def expand(pair):
    repo, items = pair
    path = OUT / "intents" / (items[0]["id"] + ".json")
    if path.exists():
        return
    prompt = RULE + json.dumps(dict(package=repo, questions=items), ensure_ascii=False)
    cmd = command("codex", prompt)
    cmd[cmd.index("workspace-write")] = "read-only"
    begin = time.monotonic()
    with tempfile.TemporaryDirectory() as empty:
        env = {
            k: v
            for k, v in os.environ.items()
            if k not in {"Z", "LAB", "OUT", "ROOT", "NEXT", "PWD", "OLDPWD"}
            and not k.startswith("KOLV_")
        }
        proc = subprocess.run(
            cmd,
            cwd=empty,
            env=env,
            capture_output=True,
            text=True,
            timeout=150,
            stdin=subprocess.DEVNULL,
            check=True,
        )
    events = [
        json.loads(line)["item"]
        for line in proc.stdout.splitlines()
        if line.startswith("{") and json.loads(line)["type"] == "item.completed"
    ]
    assert all(e["type"] in ("agent_message", "reasoning", "error") for e in events)
    msg = [e["text"] for e in events if e["type"] == "agent_message"][-1]
    hints = json.loads(msg[msg.index("[") : msg.rindex("]") + 1])
    assert [h["id"] for h in hints] == [i["id"] for i in items]
    assert all(
        isinstance(h["description"], str)
        and isinstance(h["symbols"], list)
        and len(h["symbols"]) <= 3
        for h in hints
    )
    save(
        path,
        dict(
            repo=repo,
            hints=hints,
            events=[e["type"] for e in events],
            seconds=time.monotonic() - begin,
            **usage("codex", proc.stdout)
        ),
    )
    print(repo, "done", flush=True)


if __name__ == "__main__":
    if sys.argv[1] != "--call-codex":
        raise SystemExit("Explicit --call-codex required")
    groups = {}
    for file in sys.argv[2:]:
        for key, case in json.loads(Path(file).read_text()).items():
            groups.setdefault(case["repo"], []).append(dict(id=key, task=case["task"]))
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(expand, groups.items()))
