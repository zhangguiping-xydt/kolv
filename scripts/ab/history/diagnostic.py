"""Secondary Click control. Preserve the strict test suite and primary verdict."""
import shutil

CHECKS = (
    ("tests/test_basic.py", "reserved for the automatic help option"),
    ("tests/test_options.py", "'target' is used by an argument"),
)


def prepare_control(lab, verify):
    root = lab / "diagnostic" / "3678"
    shutil.copytree(lab / "before" / "3678", root)
    for name, text in CHECKS:
        p = root / name
        old = p.read_text()
        target = f'pytest.warns(UserWarning, match="{text}")'
        if old.count(target) != 1:
            raise ValueError("Unexpected warning check")
        p.write_text(old.replace(target, "pytest.warns(UserWarning)"))
    for patch, should_pass in (
        (None, False),
        ((lab / "3678.src.diff").read_text(), True),
    ):
        row = verify("3678", "diagnostic", patch)
        if row["passed"] + row["failed"] != 776 or (row["exit"] == 0) != should_pass:
            raise ValueError("Invalid secondary control")


def assess(pr, patch, verify, allowed, changed, lab):
    # Called after stopping the primary clock. Never give test feedback to the CLI.
    targets = {
        s[6:]
        for s in (lab / f"{pr}.src.diff").read_text().splitlines()
        if s.startswith("--- a/")
    }
    diagnostic = None
    if pr == "3678" and allowed:
        result = verify(pr, "diagnostic", patch)
        diagnostic = {k: result[k] for k in ("exit", "passed", "failed")}
    return dict(
        targets=len(targets),
        changedTargets=len(set(changed) & targets),
        warningControl=diagnostic,
    )
