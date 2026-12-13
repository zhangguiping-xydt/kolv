"""Controlled issue replays. Use a disposable isolated host, trusted inputs and an explicit CLI opt-in."""
import argparse
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tarfile
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

from paired import PREFIX, command, diff, usage
from suite import HERE, LAB, OUT, Path, save, sha

ISSUES = json.loads((HERE / "history/issues.json").read_text())
INSTRUCTION = PREFIX + "仅允许编辑 src/ 目录内的 Python 文件。\n"


def fetch(pr):
    c = ISSUES[pr]
    raw = LAB / "issue"
    raw.mkdir(exist_ok=True)
    archive = raw / (pr + ".tar.gz")
    if not archive.exists():
        blob = subprocess.check_output(
            ["gh", "api", f"repos/{c['repo']}/tarball/{c['before']}"], timeout=120
        )
        archive.write_bytes(blob)
    if sha(archive.read_bytes()) != c["sha256"]:
        raise ValueError("Unrecognized upstream archive")
    for target in ("src", "tests"):
        patch = LAB / f"{pr}.{target}.diff"
        if not patch.exists():
            files = json.loads(
                subprocess.check_output(
                    ["gh", "api", f"repos/{c['repo']}/pulls/{pr}/files"], timeout=60
                )
            )
            patch.write_text(
                "".join(
                    f"--- a/{f['filename']}\n+++ b/{f['filename']}\n"
                    + f["patch"]
                    + "\n"
                    for f in files
                    if f["filename"].startswith(target + "/")
                    and f["filename"].endswith(".py")
                )
            )
        if sha(patch.read_bytes()) != c[target + "_patch"]:
            raise ValueError("Unrecognized upstream diff")
    with tempfile.TemporaryDirectory(dir=LAB) as td:
        with tarfile.open(archive) as tar:
            tar.extractall(td, filter="data")
        (root,) = Path(td).iterdir()
        shutil.copytree(
            root, LAB / "releases" / pr, ignore=shutil.ignore_patterns("tests", ".git")
        )
        for stage, targets in [("before", ["tests"]), ("after", ["tests", "src"])]:
            project = LAB / stage / pr
            shutil.copytree(root, project)
            for target in targets:
                subprocess.run(
                    ["git", "apply", str(LAB / f"{pr}.{target}.diff")],
                    cwd=project,
                    check=True,
                )
    for stage, expected in [("before", c["fail"]), ("after", 0)]:
        result = verify(pr, stage)
        if (
            result["passed"] != c["total"] - expected
            or result["failed"] != expected
            or result["exit"] != int(expected > 0)
        ):
            raise ValueError(f"Unexpected {stage} control for {pr}")
        save(OUT / "controls" / f"{pr}-{stage}.json", result)


def verify(pr, stage, patch=None):
    c = ISSUES[pr]
    with tempfile.TemporaryDirectory(dir=LAB) as td:
        dest = Path(td) / "project"
        shutil.copytree(LAB / (stage if stage in {"after","diagnostic"} else "before") / pr, dest)
        if patch:
            subprocess.run(
                ["git", "apply", "-"], input=patch, text=True, cwd=dest, check=True
            )
        env = dict(
            HOME=str(dest),
            TZ="UTC",
            LANG="C.UTF-8",
            PYTHONPATH=str(dest / "src"),
            PYTHONDONTWRITEBYTECODE="1",
            PYTEST_DISABLE_PLUGIN_AUTOLOAD="1",
            PATH=os.environ["PATH"],
        )
        proc = subprocess.run(
            [
                sys.executable,
                "-m",
                "pytest",
                "-q",
                "--tb=short",
                "--disable-warnings",
                "-p",
                "no:cacheprovider",
                *c["tests"],
            ],
            cwd=dest,
            env=env,
            capture_output=True,
            text=True,
            timeout=90,
        )
        lines = proc.stdout.strip().splitlines()
        counts = {
            k: int(n)
            for n, k in re.findall(r"(\d+) (failed|passed)", lines[-1] if lines else "")
        }
        return dict(
            exit=proc.returncode,
            passed=counts.get("passed", 0),
            failed=counts.get("failed", 0),
            failures=[
                l.split(" - ")[0] for l in lines if l.startswith("FAILED tests/")
            ],
            summary=lines[-1][:120] if lines else "",
        )


def run(pr, arm):
    c = ISSUES[pr]
    dest = OUT / "runs" / f"{pr}-{arm}.json"
    if dest.exists():
        return
    base = LAB / "releases" / pr
    if (base / "tests").exists() or (base / ".git").exists():
        raise ValueError("Expected a pristine tree without tests or history")
    pack = json.loads((OUT / "packs" / (pr + ".json")).read_text())
    prompt = (
        INSTRUCTION + c["task"] + ("\n\n" + pack["content"] if arm == "kolv" else "")
    )
    excluded = (
        ("ANTHROPIC_", "CLAUDE_") if args.client == "codex" else ("OPENAI_", "CODEX_")
    )
    env = {
        k: v
        for k, v in os.environ.items()
        if k not in {"Z", "LAB", "OUT", "ROOT", "NEXT", "PWD", "OLDPWD"}
        and not k.startswith(("KOLV_", "GH_", "GITHUB_", *excluded))
    }
    if args.client == "claude":
        env["CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC"] = "1"
    with tempfile.TemporaryDirectory() as tmp:
        repo = Path(tmp) / c["repo"].split("/")[-1]
        shutil.copytree(base, repo)
        start = datetime.now(timezone.utc).isoformat()
        begin = time.monotonic()
        proc = subprocess.Popen(
            command(args.client, prompt),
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
            stdout, _ = proc.communicate(timeout=240)
        except subprocess.TimeoutExpired:
            timeout = True
            os.killpg(proc.pid, signal.SIGKILL)
            stdout, _ = proc.communicate()
        seconds = time.monotonic() - begin
        stats = usage(args.client, stdout)
        files, patch = diff(repo, base)
        ok = bool(files) and all(
            f.startswith("src/") and f.endswith(".py") for f in files
        )
        patchfile = OUT / "patches" / (pr + "-" + arm + ".diff")
        patchfile.parent.mkdir(parents=True, exist_ok=True)
        patchfile.write_text(patch if ok else "")
        row = dict(
            client=args.client,
            pr=pr,
            arm=arm,
            started=start,
            seconds=seconds,
            timeout=timeout,
            exit=proc.returncode,
            files=files,
            allowed=ok,
            prompt_sha256=sha(prompt.encode()),
            patch_sha256=sha(patchfile.read_bytes()),
            **stats,
        )
        save(dest, row)
        print(pr, arm, round(seconds, 1), files, stats.get("input_all"), flush=True)


def pair(pr):
    for arm in sorted(["base", "kolv"], key=lambda a: a != ISSUES[pr]["first"]):
        run(pr, arm)


def replay(pr):
    for arm in ["base", "kolv"]:
        key = pr + "-" + arm
        row = json.loads((OUT / "runs" / (key + ".json")).read_text())
        patch = (OUT / "patches" / (key + ".diff")).read_bytes()
        if sha(patch) != row["patch_sha256"]:
            raise ValueError("Changed patch")
        res = verify(pr, arm, patch.decode())
        res["solved"] = bool(
            row["allowed"]
            and row.get("turn_ok")
            and row["exit"] == 0
            and res["exit"] == 0
            and res["passed"] == ISSUES[pr]["total"]
        )
        save(OUT / "scores" / (key + ".json"), res)
        print(key, res["summary"], res["solved"], flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["prepare", "call-cli", "replay"])
    parser.add_argument("--client", choices=["codex", "claude"], default="codex")
    args = parser.parse_args()
    with ThreadPoolExecutor(3) as pool:
        if args.action == "prepare":
            list(pool.map(fetch, ISSUES))
            save(
                LAB / "projects.json",
                {k: v["repo"].split("/")[-1] for k, v in ISSUES.items()},
            )
        if args.action == "call-cli":
            for pr in ISSUES:
                for stage in ("before", "after"):
                    if not (OUT / "controls" / f"{pr}-{stage}.json").exists():
                        raise ValueError("Verify both controls before spending quota")
            list(pool.map(pair, ISSUES))
        if args.action == "replay":
            list(pool.map(replay, ISSUES))
