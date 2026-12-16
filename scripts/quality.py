"""Reconstruct the pinned localization set without running package or probe code."""
import ast
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile
import urllib.request

REV = "94f80886c70fc72739875b693d2161eb4fe1dbf9"
FIXTURES = "ca0511c16b41c77255512b44fca1015f9837f2b18b6f0f68c861cbaabf5b40ec"


def archived(name):
    return subprocess.check_output(["git", "show", f"{REV}:scripts/ab/{name}"]).decode()


def digest(data):
    return hashlib.sha256(data).hexdigest()


def prepare(root):
    for repo, info in json.loads(archived("repos.json")).items():
        cache = os.environ.get("KOLV_RELEASE_CACHE")
        archive = Path(cache or root) / (repo + ".tar.gz")
        if not archive.exists():
            archive = root / archive.name
            with urllib.request.urlopen(info["url"], timeout=60) as response:
                archive.write_bytes(response.read())
        if digest(archive.read_bytes()) != info["sha256"]:
            raise ValueError("Release digest mismatch for " + repo)
        with tarfile.open(archive) as tar:
            tar.extractall(root / repo, filter="data")

    controls, hashes = {}, {}
    for line in archived("cases.txt").splitlines():
        if not line or line.startswith("#"):
            continue
        if line.startswith("@"):
            repo, module = line[1:].split()
            continue
        key, symbol, before, after, task, _ = line.split("|")
        [release] = (root / repo).iterdir()
        project = root / "tasks" / key / repo
        shutil.copytree(release, project, ignore=shutil.ignore_patterns(
            "test", "tests", "test_*.py", "*_test.py", "__pycache__", ".pytest_cache"))
        file = project / (module + ".py")
        text = file.read_text(encoding="utf8")
        scope = ast.parse(text)
        for part in symbol.split("."):
            scope = [n for n in scope.body if getattr(n, "name", None) == part][-1]
        lines = text.splitlines(keepends=True)
        [index] = [i for i in range(scope.lineno - 1, scope.end_lineno) if before in lines[i]]
        lines[index] = lines[index].replace(before, after, 1)
        file.write_bytes("".join(lines).encode())
        hashes[key] = digest(file.read_bytes())
        controls[key] = dict(repo=repo, task=task, source=module + ".py", line=scope.lineno, symbol=symbol)
    if len(controls) != 100 or digest("".join(k + hashes[k] for k in sorted(hashes)).encode()) != FIXTURES:
        raise ValueError("Unexpected localization fixtures")
    (root / "controls.json").write_text(json.dumps(controls))


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="kolv-quality-") as folder:
        prepare(Path(folder))
        subprocess.run(["node", "scripts/quality.mjs", folder], check=True)
