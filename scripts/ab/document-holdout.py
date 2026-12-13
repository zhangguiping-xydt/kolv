"""Freeze literal defaults from two public OpenClaw snapshots before running Kolv."""
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

repo = Path(sys.argv[1])
snapshots = {
    "en": "72b63a35495e8c030d4229db2696c852b537fb11",
    "zh": "b817600533129771ace2801d7c05901c7f850fb8",
}

# A second split keeps only keys unseen in the first split, across languages.
excluded = set()
if len(sys.argv) == 3:
    excluded = {r["key"].casefold() for r in json.loads(Path(sys.argv[2]).read_text())}
    snapshots = {
        "en": "2e08f0f4221f522b60423ed6ffd83427942b28de",
        "zh": "213a704b71f4996dc82a583288ee53785215f627",
    }


def git(*args):
    return subprocess.check_output(["git", "-C", repo, *args]).decode("utf-8")


def digest(text):
    return hashlib.sha256(text.encode()).hexdigest()


rows = []
seen = set()
for lang, rev in snapshots.items():
    folder = "docs" if lang == "en" else "docs/zh-CN"
    paths = git(
        "grep", "-liE", "defaults to|默认(值)?(是|为|使用)", rev, "--", folder + "/*.md"
    ).splitlines()
    for spec in sorted(paths):
        filename = spec.split(":", 1)[1]
        # The channels documentation was used during development.
        if "/channels/" in filename:
            continue
        source = git("show", spec)
        in_code = False
        for number, line in enumerate(source.splitlines(), 1):
            if line.lstrip().startswith(("\x60\x60\x60", "~~~")):
                in_code = not in_code
                continue
            if in_code or re.search(
                r"\b(if|when|unless|except|only|until|previously|before)\b|如果|条件|当|仅|除非|以前",
                line,
                re.I,
            ):
                continue
            # Reference labels are the two verbatim Markdown fields.
            m = re.match(
                r'^\s*(?:[-*] )?\x60([A-Za-z][\w.\-]+)\x60\s+(?:defaults to |默认(?:值)?(?:为|是|使用)\s*)(?:\x60|\*\*)"?([\w./+-]+)"?(?:\x60|\*\*)',
                line,
                re.I,
            )
            if not m:
                continue
            key, value = m.groups()
            pair = (lang, key.lower(), value)
            if pair in seen or key.casefold() in excluded:
                continue
            seen.add(pair)
            rows.append(
                dict(
                    lang=lang,
                    revision=rev,
                    path=filename,
                    line=number,
                    sha256=digest(line),
                    text=line,
                    key=key,
                    value=value,
                )
            )
if not rows:
    raise ValueError("No matches in pinned snapshots")
print(json.dumps(rows, ensure_ascii=False, indent=2))
