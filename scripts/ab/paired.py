"""Explicit, quota-consuming CLI comparisons. Start from isolated, trusted fixtures only."""

import argparse
import difflib
import json
import os
import random
import shutil
import signal
import subprocess
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

from suite import LAB, OUT, Path, cases, run_probes, save, sha, task_root

PREFIX = (
    "请在当前目录完成下面的 Python 库修复，修正根因并保留其余行为。仅修改必要的库源码。"
    "可自行搜索和阅读当前项目，不读其他目录，不访问网络，不调用其他助手，不运行测试、不安装依赖、不提交。"
    "测试由外部执行。完成修改后只回复 OK。\n\n"
)
LIMIT = 150


def command(client, text):
    if client == "codex":
        return [
            "codex",
            "exec",
            "--ephemeral",
            "--skip-git-repo-check",
            "--json",
            "-s",
            "workspace-write",
            "-m",
            os.getenv("KOLV_CODEX_MODEL", "gpt-6.3-astra"),
            "-c",
            'model_reasoning_effort="low"',
            "-c",
            "features.multi_agent=false",
            "-c",
            "features.memories=false",
            "-c",
            'web_search="disabled"',
            text,
        ]
    return [
        "claude",
        "-p",
        "--output-format",
        "json",
        "--tools",
        "Read,Grep,Glob,Edit",
        "--allowedTools",
        "Read,Grep,Glob,Edit",
        "--no-session-persistence",
        "--disable-slash-commands",
        "--strict-mcp-config",
        "--mcp-config",
        '{"mcpServers":{}}',
        "--permission-mode",
        "dontAsk",
        "--max-turns",
        "16",
        "--effort",
        "low",
        text,
    ]


def usage(client, out):
    events = [json.loads(l) for l in out.splitlines() if l.startswith("{")]
    if client == "codex":
        turns = [e for e in events if e.get("type") == "turn.completed"]
        if not turns:
            return {}
        assert len(turns) == 1
        u = turns[0]["usage"]
        actions = [
            e["item"]["type"] for e in events if e.get("type") == "item.completed"
        ]
        return dict(
            raw_usage=u,
            model=os.getenv("KOLV_CODEX_MODEL", "gpt-6.3-astra"),
            input_all=u["input_tokens"],
            cached=u["cached_input_tokens"],
            output=u["output_tokens"],
            commands=actions.count("command_execution"),
            edit_events=actions.count("file_change"),
            turn_ok=True,
        )
    if not events or "usage" not in events[-1]:
        return {}
    e = events[-1]
    u = e["usage"]
    cached = u.get("cache_read_input_tokens", 0)
    return dict(
        raw_usage=u,
        model=",".join(e.get("modelUsage", {})),
        input_all=u["input_tokens"] + cached + u.get("cache_creation_input_tokens", 0),
        cached=cached,
        output=u["output_tokens"],
        turns=e.get("num_turns"),
        denied=len(e.get("permission_denials", [])),
        turn_ok=not e.get("is_error", True) and e.get("subtype") == "success",
    )


def diff(repo, base):
    def tree(root):
        return {
            p.relative_to(root).as_posix(): p
            for p in root.rglob("*")
            if p.is_file()
            and not p.is_symlink()
            and ".git" not in p.parts
            and "__pycache__" not in p.parts
        }

    a, b = tree(base), tree(repo)
    changes = []
    chunks = []
    for f in sorted(set(a) | set(b)):
        aa = a[f].read_bytes() if f in a else b""
        bb = b[f].read_bytes() if f in b else b""
        if aa == bb:
            continue
        changes.append(f)
        chunks.extend(
            difflib.unified_diff(
                aa.decode().splitlines(True),
                bb.decode().splitlines(True),
                fromfile=("a/" + f if f in a else "/dev/null"),
                tofile=("b/" + f if f in b else "/dev/null"),
            )
        )
    return changes, "".join(chunks)


def plan():
    rng = random.Random(1212)
    grouped = {}
    for key, c in sorted(cases().items()):
        grouped.setdefault(c["repo"], []).append(key)
    if len(grouped) != 10 or any(len(v) != 10 for v in grouped.values()):
        raise ValueError("Expected ten distinct tasks per project")
    rows = []
    for i, (name, keys) in enumerate(sorted(grouped.items())):
        rng.shuffle(keys)
        for j, key in enumerate(keys):
            rows.append(
                dict(
                    task=key,
                    client="codex" if j < 5 else "claude",
                    first="base" if (j + i) % 2 == 0 else "kolv",
                )
            )
    rng.shuffle(rows)
    return rows


def single(item, arm, position, controls, tasks):
    client, key = item["client"], item["task"]
    c = tasks[key]
    label = f"{client}-{key}-{arm}"
    dest = OUT / "runs" / (label + ".json")
    if dest.exists():
        return
    base = task_root(key, c)
    if sha((base / controls[key]["source"]).read_bytes()) != controls[key]["sha256"]:
        raise ValueError("Unexpected source changes")
    pack = json.loads((OUT / "packs" / (key + ".json")).read_text())
    text = PREFIX + c["task"] + ("\n\n" + pack["content"] if arm == "kolv" else "")
    exclude = (
        ("KOLV_", "ANTHROPIC_", "CLAUDE_")
        if client == "codex"
        else ("KOLV_", "OPENAI_", "CODEX_")
    )
    env = {k: v for k, v in os.environ.items() if not k.startswith(exclude)}
    if client == "codex" and (LAB / "c_home").is_dir():
        env["CODEX_HOME"] = str(LAB / "c_home")
    env["CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC"] = "1"
    with tempfile.TemporaryDirectory(prefix="trial-", dir=LAB) as tmp:
        repo = Path(tmp) / c["repo"]
        shutil.copytree(base, repo)
        start = datetime.now(timezone.utc).isoformat()
        t = time.perf_counter()
        proc = subprocess.Popen(
            command(client, text),
            cwd=repo,
            env=env,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            start_new_session=True,
            text=True,
        )
        timeout = False
        try:
            out, err = proc.communicate(timeout=LIMIT)
        except subprocess.TimeoutExpired:
            timeout = True
            os.killpg(proc.pid, signal.SIGKILL)
            out, err = proc.communicate()
        secs = round(time.perf_counter() - t, 4)
        (LAB / (label + ".out")).write_text(out)
        (LAB / (label + ".err")).write_text(err)
        stats = usage(client, out)
        changed, patch = diff(repo, base)
        (OUT / "patches").mkdir(exist_ok=True)
        (OUT / "patches" / (label + ".diff")).write_text(patch)
        allowed = controls[key]["source"].split("/")[0] + "/"
        valid = bool(changed) and all(
            p.startswith(allowed) and p.endswith(".py") for p in changed
        )
        tests = run_probes(repo, c) if valid else None
        passed = valid and tests == controls[key]["expected"]
        row = dict(
            client=client,
            task=key,
            arm=arm,
            position=position,
            label=label,
            utc=start,
            cli_seconds=secs,
            exit_code=proc.returncode,
            timeout=timeout,
            changed=changed,
            actual=tests,
            passed=passed,
            patch_sha256=sha(patch.encode()),
            prompt_sha256=sha(text.encode()),
            **stats,
        )
        save(dest, row)
        print(
            label,
            proc.returncode,
            secs,
            stats.get("input_all"),
            passed,
            changed,
            flush=True,
        )


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--call-clis", action="store_true", required=True)
    args = ap.parse_args()
    schedule = plan()
    controls = json.loads((OUT / "controls.json").read_text())
    tasks = cases()
    if set(tasks) != set(controls) or not all(
        (OUT / "packs" / (k + ".json")).exists() for k in tasks
    ):
        raise ValueError("Generate the full suite first")
    manifest = {
        "order": schedule,
        "cases": sha((Path(__file__).parent / "cases.txt").read_bytes()),
        "workers": args.workers,
        "prefix": PREFIX,
    }
    if (OUT / "plan.json").exists() and json.loads(
        (OUT / "plan.json").read_text()
    ) != manifest:
        raise ValueError("Schedule changed. Use a fresh directory.")
    save(OUT / "plan.json", manifest)

    def pair(item):
        for i, arm in enumerate(
            ("base", "kolv") if item["first"] == "base" else ("kolv", "base")
        ):
            single(item, arm, i + 1, controls, tasks)

    with ThreadPoolExecutor(args.workers) as pool:
        list(pool.map(pair, schedule))


if __name__ == "__main__":
    main()
