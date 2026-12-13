"""Kolv paired repair suite. Only use trusted local case definitions in an isolated environment."""

import ast
import concurrent.futures
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
LAB = Path(os.environ["KOLV_BENCH"]).resolve()
LAB.mkdir(parents=True, exist_ok=True)
OUT = LAB / "evidence"
OUT.mkdir(exist_ok=True)
REPOS = json.loads((HERE / "repos.json").read_text())


def save(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(obj, ensure_ascii=False, indent=2, sort_keys=True) + "\n"
    )


def sha(blob):
    return hashlib.sha256(blob).hexdigest()


def download(repo, releases=REPOS):
    info = releases[repo]
    blob = LAB / (repo + ".tar.gz")
    if not blob.exists():
        with urllib.request.urlopen(info["url"], timeout=45) as src:
            blob.write_bytes(src.read())
    if sha(blob.read_bytes()) != info["sha256"]:
        raise ValueError("Unexpected release hash for " + repo)
    base = LAB / "releases" / repo
    if not base.exists():
        with tempfile.TemporaryDirectory(dir=LAB) as tmp:
            with tarfile.open(blob) as archive:
                archive.extractall(tmp, filter="data")
            [d] = Path(tmp).iterdir()
            base.parent.mkdir(exist_ok=True)
            d.rename(base)
    return base


def cases():
    out = {}
    for line in (HERE / "cases.txt").read_text().splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        if line.startswith("@"):
            repo, module = line[1:].split()
            continue
        key, symbol, before, after, task, probe = line.split("|")
        if key in out:
            raise ValueError(key)
        out[key] = dict(
            repo=repo,
            module=module,
            symbol=symbol,
            before=before,
            after=after,
            task=task,
            probe=probe,
        )
    return out


def run_probes(repo, c):
    module = (
        c["module"].removeprefix("src/").replace("/", ".").removesuffix(".__init__")
    )
    # Run the bundled differential checks externally. No tests or reference values are
    # present in the working tree shown to either assistant.
    script = f"""
import importlib, json, itertools, datetime
m = importlib.import_module({module!r})
f = m.{c["symbol"]}
v = {c["probe"]}
print(json.dumps([repr(x) for x in v], ensure_ascii=False))
"""
    env = dict(
        HOME=str(repo),
        LANG="C.UTF-8",
        TZ="UTC",
        PYTHONHASHSEED="1",
        PYTHONPATH=os.pathsep.join([str(repo / "src"), str(repo), *sys.path[1:]]),
    )
    try:
        p = subprocess.run(
            [sys.executable, "-B", "-c", script],
            cwd=repo,
            env=env,
            capture_output=True,
            text=True,
            timeout=8,
        )
        if p.returncode:
            return {"error": p.stderr.strip().splitlines()[-1][:180]}
        return json.loads(p.stdout)
    except (subprocess.TimeoutExpired, ValueError):
        return {"error": "timeout or invalid output"}


def task_root(key, c):
    return LAB / "tasks" / key / c["repo"]


def build(item):
    key, c = item
    root = LAB / "releases" / c["repo"]
    repo = task_root(key, c)
    if repo.exists():
        raise FileExistsError(repo)
    shutil.copytree(
        root,
        repo,
        ignore=shutil.ignore_patterns(
            "test", "tests", "test_*.py", "*_test.py", "__pycache__", ".pytest_cache"
        ),
    )
    rel = c["module"] + ".py"
    p = repo / rel
    src = p.read_text()
    scope = ast.parse(src)
    for part in c["symbol"].split("."):
        scope = [s for s in scope.body if getattr(s, "name", None) == part][-1]
    lines = src.splitlines(keepends=True)
    body = lines[scope.lineno - 1 : scope.end_lineno]
    indices = [i for i, t in enumerate(body) if c["before"] in t]
    if len(indices) != 1:
        raise ValueError((key, c["before"], indices))
    i = indices[0]
    good = run_probes(repo, c)
    body[i] = body[i].replace(c["before"], c["after"], 1)
    lines[scope.lineno - 1 : scope.end_lineno] = body
    p.write_text("".join(lines))
    ast.parse(p.read_text())
    bad = run_probes(repo, c)
    if not isinstance(good, list) or len(good) < 3 or bad == good:
        raise ValueError((key, good, bad))
    return dict(
        expected=good,
        broken=bad,
        source=rel,
        line=scope.lineno,
        changed_line=scope.lineno + i,
        sha256=sha(p.read_bytes()),
        symbol=c["symbol"],
        repo=c["repo"],
        task=c["task"],
    )


def prepare():
    selected = cases()
    with concurrent.futures.ThreadPoolExecutor(5) as pool:
        list(pool.map(download, sorted({c["repo"] for c in selected.values()})))
        futures = {key: pool.submit(build, (key, c)) for key, c in selected.items()}
        records = {}
        for key, future in futures.items():
            try:
                records[key] = future.result()
            except Exception as e:
                print(key, str(e)[:320], flush=True)
    print(len(records), "valid tasks", flush=True)
    assert len(records) == len(selected)
    assert len({(v["repo"], v["source"], v["line"]) for v in records.values()}) == len(
        records
    )
    assert len({v["task"] for v in records.values()}) == len(records)
    save(OUT / "controls.json", records)


if __name__ == "__main__":
    prepare()
