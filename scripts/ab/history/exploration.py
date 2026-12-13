"""Count tool requests in memory. Do not save commands, tool IDs, or paths."""
import collections
import json
import shlex
from pathlib import PurePosixPath


def shell_request(raw):
    # Count a single command only. Compound commands, redirections, shell
    # substitutions, and other tools stay in the "other" denominator.
    try:
        args = shlex.split(raw)
        if len(args) == 3 and args[1] in ("-c", "-lc"):
            raw = args[2]
        lexer = shlex.shlex(raw, posix=True, punctuation_chars=True)
        lexer.whitespace_split = True
        args = tuple(lexer)
    except ValueError:
        return "other", (), None
    if (
        not args
        or any(c in raw for c in ("`", "$", "\n"))
        or any(x and not x.strip("();<>|&") for x in args)
    ):
        return "other", (), None
    name = PurePosixPath(args[0]).name
    if name in ("rg", "grep", "ls", "find", "fd"):
        return "search", args, None
    if name in ("cat", "head", "tail", "nl", "wc", "sed") and not (
        name == "sed" and "-n" not in args
    ):
        targets = [str(PurePosixPath(x)) for x in args[1:] if x.endswith(".py")]
        return "read", args, targets[0] if len(targets) == 1 else None
    return "other", (), None


def requests(client, event):
    if client == "codex" and event.get("type") == "item.completed":
        item = event["item"]
        if item["type"] == "command_execution":
            yield shell_request(item["command"])
        elif item["type"] == "file_change":
            yield "edit", (), None
    elif client == "claude" and event.get("type") == "assistant":
        for block in event["message"]["content"]:
            if block.get("type") != "tool_use":
                continue
            args = block["input"]
            kind = {
                "Read": "read",
                "Glob": "search",
                "Grep": "search",
                "Edit": "edit",
            }.get(block["name"], "other")
            path = args.get("file_path", "")
            target = (
                str(PurePosixPath(path))
                if kind == "read" and path.endswith(".py")
                else None
            )
            yield kind, (block["name"], json.dumps(args, sort_keys=True)), target


def measure(client, output):
    counts = collections.Counter(
        dict.fromkeys(
            ("read", "search", "other", "edit", "duplicates", "fileReads", "revisits"),
            0,
        )
    )
    seen, files = set(), set()
    try:
        for line in output.splitlines():
            if not line.startswith("{"):
                continue
            for kind, signature, target in requests(client, json.loads(line)):
                counts[kind] += 1
                if kind in ("edit", "other"):
                    seen.clear()
                    files.clear()
                    continue
                counts["duplicates"] += int(signature in seen)
                seen.add(signature)
                if target:
                    counts["fileReads"] += 1
                    counts["revisits"] += int(target in files)
                    files.add(target)
    except (KeyError, TypeError, ValueError, AttributeError):
        return None
    return dict(counts) if sum(counts.values()) else None
