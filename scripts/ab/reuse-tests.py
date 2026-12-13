"""Execute three trusted, pinned regression tests on disposable Git exports."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

cases = json.loads(Path(__file__).with_name("memory").joinpath("reuse.json").read_text())
parent = Path(sys.argv[1]).resolve()
out = []
for case in cases:
    project = case["repo"]
    revision = case["fix"]
    test = case["test"]
    source = test.split("::")[0]

    def git(*args):
        return subprocess.check_output(["git", "-C", parent / project, *args],
                                       env={**os.environ, "GIT_NO_LAZY_FETCH": "1"})

    old = git("rev-parse", revision + "^").decode().strip()
    for arm, commit in [("parent", old), ("fixed", revision), ("comment-only", revision)]:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            subprocess.run(["tar", "-x", "-C", root], input=git("archive", commit), check=True)
            (root / source).write_bytes(git("show", revision + ":" + source))
            if arm == "comment-only":
                with (root / case["file"]).open("ab") as f:
                    f.write(b"\n# Kolv comment-only control\n")
            r = subprocess.run(
                [sys.executable, "-B", "-m", "pytest", "-q", "--tb=short",
                 "-p", "no:cacheprovider", test], cwd=root,
                env={**os.environ, "PYTEST_DISABLE_PLUGIN_AUTOLOAD": "1",
                     "PYTHONPATH": os.pathsep.join([tmp, str(root / "src")])},
                text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=60,
            )
            symptom = case["symptom"] if arm == "parent" else "1 passed"
            if (r.returncode != (1 if arm == "parent" else 0) or symptom not in r.stdout
                    or (arm == "parent" and f"FAILED {test}" not in r.stdout)):
                raise RuntimeError(f"{project} {arm} did not reproduce\n{r.stdout}")
            out.append(dict(repo=project, arm=arm, commit=commit, test=test,
                            exit=r.returncode, observed=symptom))
print(json.dumps(out, indent=2))
