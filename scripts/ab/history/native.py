"""Paired public issue replay with reviewed pre-change tests. Persist counters only."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import random
import shutil
import signal
import subprocess
import sys
import tarfile
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from history import ISSUES, INSTRUCTION, LAB, OUT, command, diff, usage, verify, save, sha

SEED = 413031
LIMIT = 240
REPORT = LAB / "anonymous"
IDS = {pr: f"H{i:02}" for i, pr in enumerate(ISSUES, 1)}
CLIENTS = ("codex", "claude")
clock = time.monotonic


def read(path):
    return json.loads(path.read_text())


def plan():
    rng = random.Random(SEED)
    tasks = list(ISSUES)
    rng.shuffle(tasks)
    order = [
        dict(task=IDS[pr], client=client, first=("base" if (i+j)%2 == 0 else "kolv"))
        for i, pr in enumerate(tasks) for j, client in enumerate(CLIENTS)
    ]
    rng.shuffle(order)
    return order


def lesson(pr, mode):
    root = LAB / "seed" / pr
    env = dict(PATH=os.environ["PATH"], KOLV_BENCH=str(LAB), PYTEST_DISABLE_PLUGIN_AUTOLOAD="1",
               PYTHONPATH=str(root / "src"), PYTHONDONTWRITEBYTECODE="1",
               LANG="C.UTF-8", HOME=str(LAB / "empty-home"))
    result = subprocess.run(["node", str(HERE / "lessons.mjs"), mode, pr], env=env,
                            text=True, capture_output=True, timeout=120)
    if result.returncode:
        raise RuntimeError(f"Lesson {mode} failed at {IDS[pr]}")
    return result.stdout.strip()


def prepare():
    REPORT.mkdir(mode=0o700)
    (LAB / "empty-home").mkdir(exist_ok=True)
    setup = []
    for pr, c in ISSUES.items():
        root = LAB / "seed" / pr
        archive = LAB / "issue" / (pr + ".tar.gz")
        if sha(archive.read_bytes()) != c["sha256"]:
            raise ValueError("Unexpected source archive")
        with tempfile.TemporaryDirectory(dir=LAB) as td:
            with tarfile.open(archive) as tar:
                tar.extractall(td, filter="data")
            pristine, = Path(td).iterdir()
            shutil.copytree(pristine, root)
            def fingerprint(tree):
                return {f.relative_to(tree):sha(f.read_bytes()) for f in tree.rglob("*")
                        if f.is_file() and "tests" not in f.relative_to(tree).parts and ".git" not in f.parts}
            if fingerprint(LAB/"releases"/pr)!=fingerprint(pristine):
                raise ValueError("Unexpected change to the assistant's source tree")
        for target in ("tests","src"):
            if sha((LAB / f"{pr}.{target}.diff").read_bytes()) != c[target+"_patch"]:
                raise ValueError("Unexpected upstream patch")
        controls = []
        for stage, missing in [("before", c["fail"]), ("after", 0)]:
            ctrl = verify(pr, stage)
            if (ctrl["exit"],ctrl["passed"],ctrl["failed"]) != (int(missing>0),c["total"]-missing,missing):
                raise RuntimeError(f"Control mismatch {IDS[pr]}")
            controls.append({k:ctrl[k] for k in ("passed","failed","exit")})
        start = clock()
        lesson(pr, "prepare")
        setup_time = clock()-start
        brief, detail = lesson(pr, "read"), lesson(pr, "check")
        if json.loads(brief)["lessons"] != [
            {k:l[k] for k in ("solution","code")} for l in json.loads(detail)["lessons"]
        ]:
            raise RuntimeError("Unexpected compact response")
        setup.append(dict(task=IDS[pr], controls=controls, setup=setup_time,
                          briefHash=sha(brief.encode()), briefBytes=len(brief.encode()),
                          detailBytes=len(detail.encode())))
        print(IDS[pr], "prepared", flush=True)
    save(REPORT / "plan.json", dict(seed=SEED, limit=LIMIT, setup=setup, order=plan(),
        versions={c:subprocess.check_output([c,"--version"], text=True).strip().split()[0 if c=="claude" else 1] for c in CLIENTS},
        inputs={f.name:sha(f.read_bytes()) for f in [HERE / "issues.json", HERE / "lessons.mjs",
              Path(__file__), HERE.parent / "paired.py", HERE.parent / "history.py"]}))


def counters(client, output):
    # Never archive stdout, provider metadata, patches, file names or prompts.
    try:
        stats = usage(client,output)
        if not stats:
            return None
        u = stats["raw_usage"]
        cached = stats["cached"]
        write = u.get("cache_creation_input_tokens",0)
        normal = stats["input_all"] - cached - write
        generated = stats["output"]
        if not all(type(n) is int and n>=0 for n in [normal,cached,write,generated]):
            return None
        usd = None
        if client=="claude":
            last = [json.loads(l) for l in output.splitlines() if l.startswith("{")][-1]
            cost = last.get("total_cost_usd")
            if type(cost) in (float,int) and 0<=cost<1e6:
                usd=cost
        return dict(input=normal,cacheRead=cached,cacheWrite=write,output=generated,
                    total=stats["input_all"]+generated,clientUsd=usd,
                    model=hashlib.sha256(stats["model"].encode()).hexdigest()[:16],
                    completed=bool(stats["turn_ok"]))
    except (ValueError,KeyError,TypeError,AssertionError,IndexError):
        return None


def run(task,pr,client,arm,position,control):
    start=clock()
    base=LAB/"releases"/pr
    if (base/"tests").exists() or (base/".git").exists():
        raise ValueError("Reference tests and history must stay hidden")
    prompt=INSTRUCTION+ISSUES[pr]["task"]
    retrieval=0
    if arm=="kolv":
        t=clock()
        brief=lesson(pr,"read")
        retrieval=clock()-t
        if sha(brief.encode())!=control["briefHash"]:
            raise ValueError("Recall changed after setup")
        prompt+="\n\nKolv 已审核的旧版行为，仅供参考，当前需求优先。\n"+brief
    excluded=("ANTHROPIC_","CLAUDE_") if client=="codex" else ("OPENAI_","CODEX_")
    env={k:v for k,v in os.environ.items() if k not in {"PWD","OLDPWD","PYTHONPATH","T","D","P","L","ROOT","LAB","OUT"}
         and not k.startswith(("KOLV_","GITHUB_","GH_",*excluded))}
    env["CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC"]="1"
    with tempfile.TemporaryDirectory() as td:
        repo=Path(td)/"project"
        shutil.copytree(base,repo)
        t=clock()
        proc=subprocess.Popen(command(client,prompt),cwd=repo,env=env,stdin=subprocess.DEVNULL,
                              stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,
                              start_new_session=True,text=True,errors="replace")
        timeout=False
        try:
            out,_=proc.communicate(timeout=LIMIT)
        except subprocess.TimeoutExpired:
            timeout=True
            os.killpg(proc.pid,signal.SIGKILL)
            out,_=proc.communicate()
        wall=clock()-t
        counts=counters(client,out)
        verdict=dict(exit=None,passed=0,failed=0)
        allowed=False
        changed=[]
        test_time=0
        try:
            if any(p.is_symlink() for p in repo.rglob("*")):
                raise ValueError("Unexpected symlink")
            changed,patch=diff(repo,base)
            allowed=bool(changed) and all(p.startswith("src/") and p.endswith(".py") for p in changed)
            if allowed:
                t=clock()
                try:
                    result=verify(pr,"candidate",patch)
                    verdict={k:result[k] for k in verdict}
                finally:
                    test_time=clock()-t
        except (ValueError, OSError, subprocess.SubprocessError):
            pass
    elapsed=clock()-start
    ok=bool(allowed and counts and counts["completed"] and proc.returncode==0 and not timeout
            and verdict["exit"]==0 and verdict["failed"]==0 and verdict["passed"]==ISSUES[pr]["total"])
    row=dict(task=task,client=client,arm=arm,position=position,timeout=timeout,
             exit=proc.returncode,changed=len(changed),allowed=allowed,tests=verdict,usage=counts,
             seconds=elapsed,cli=wall,retrieval=retrieval,verification=test_time,
             cold=elapsed+(control["setup"] if arm=="kolv" else 0),solved=ok)
    save(REPORT/"runs"/(client+"-"+task+"-"+arm+".json"),row)
    print(client,task,arm,round(elapsed,1),counts and counts["total"],ok,flush=True)


def pair(item):
    task,client=item["task"],item["client"]
    pr=next(k for k,v in IDS.items() if v==task)
    control=next(t for t in read(REPORT/"plan.json")["setup"] if t["task"]==task)
    for i,arm in enumerate(sorted(["base","kolv"],key=lambda k:k!=item["first"])):
        if not (REPORT/"runs"/(client+"-"+task+"-"+arm+".json")).exists():
            run(task,pr,client,arm,i+1,control)


if __name__=="__main__":
    ap=argparse.ArgumentParser()
    ap.add_argument("action",choices=["prepare","call-clis"])
    ap.add_argument("--workers",type=int,default=2)
    args=ap.parse_args()
    if args.action=="prepare":
        prepare()
    else:
        manifest=read(REPORT/"plan.json")
        if manifest["order"]!=plan() or len(manifest["setup"])!=len(ISSUES):
            raise RuntimeError("Prepare and freeze all controls first")
        with ThreadPoolExecutor(args.workers) as pool:
            list(pool.map(pair,manifest["order"]))
