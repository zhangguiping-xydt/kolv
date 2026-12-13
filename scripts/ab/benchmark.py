"""Run from a built Kolv workspace. Model calls require the explicit --call-clis option."""

import argparse
import os
import subprocess
import sys
import tempfile
from pathlib import Path


def main():
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument(
        "--locations",
        action="store_true",
        help="Run 30 behavior-only source location queries on six additional projects",
    )
    mode.add_argument(
        "--call-clis",
        action="store_true",
        help="Use the authenticated Codex and Claude Code clients for 200 runs",
    )
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument(
        "--prior",
        type=Path,
        help="Built packages/core/dist/index.js from a previous checkout",
    )
    args = parser.parse_args()
    root = Path(__file__).resolve().parent
    env = dict(
        os.environ,
        KOLV_BENCH=tempfile.mkdtemp(prefix="kolv-benchmark-"),
        PYTHONDONTWRITEBYTECODE="1",
    )
    print("Results directory", env["KOLV_BENCH"], flush=True)

    def run(*cmd):
        subprocess.run(cmd, env=env, check=True)

    flags = ["--locations"] if args.locations else []
    run(sys.executable, root / ("locations.py" if args.locations else "suite.py"))
    run("node", root / "packs.mjs", *flags)
    if args.prior:
        run("node", root / "packs.mjs", args.prior.resolve(), *flags)
    if args.locations:
        run(sys.executable, root / "locations.py", "--check")
        return
    run(sys.executable, root / "calls.py", "--check")
    run("node", root / "function-memory.mjs")
    if args.call_clis:
        run(sys.executable, root / "score.py", "--check")
        run(
            sys.executable,
            root / "paired.py",
            "--call-clis",
            "--workers",
            str(args.workers),
        )
    run(
        sys.executable,
        root / "score.py",
        "--check",
        *(["--paired"] if args.call_clis else []),
    )


if __name__ == "__main__":
    main()
