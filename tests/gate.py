#!/usr/bin/env python3
# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Single gate for this repo: Python tests, page tests and i18n coverage.

  python3 tests/gate.py                # run everything
  python3 tests/gate.py --install-hook # run it from the repository pre-commit hook
"""
from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PROJECT = ROOT.name
HOOK = """#!/bin/sh
# Installed by tests/gate.py --install-hook; skip with: git commit --no-verify
root=$(git rev-parse --show-toplevel) || exit 0
project="$root/{relative}"
[ -d "$project" ] || exit 0
git diff --cached --name-only | grep -q "^{relative}/" || exit 0
exec python3 "$project/tests/gate.py"
"""


def steps() -> list[tuple[str, list[str]]]:
    page_tests = sorted(p for p in (ROOT / "tests").glob("*.test.*") if p.suffix in (".js", ".cjs"))
    checks = [("python tests", [sys.executable, "-m", "unittest", "discover", "-s", "tests"])]
    if shutil.which("node"):
        checks.append(("page tests", ["node", "--test", *map(str, page_tests)]))
    else:
        print("skip page tests: node is not installed")
    checks.append(("i18n coverage",
                   [sys.executable, "-S", str(ROOT / "skills/timus-app-data/scripts/i18n_lint.py"), "--strict"]))
    return checks


def install_hook() -> int:
    git = shutil.which("git")
    if not git:
        print("git is not installed", file=sys.stderr)
        return 1
    top = subprocess.run([git, "rev-parse", "--show-toplevel"], cwd=ROOT, text=True,
                         capture_output=True, check=True).stdout.strip()
    relative = str(ROOT.relative_to(Path(top))).replace("\\", "/")
    hook = Path(subprocess.run([git, "rev-parse", "--git-dir"], cwd=ROOT, text=True,
                               capture_output=True, check=True).stdout.strip())
    hook = hook if hook.is_absolute() else Path(top) / hook
    target = hook / "hooks" / "pre-commit"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(HOOK.format(relative=relative), encoding="utf-8")
    target.chmod(0o755)
    print(f"installed {target}")
    return 0


def main() -> int:
    if "--install-hook" in sys.argv[1:]:
        return install_hook()
    failed = []
    for name, command in steps():
        print(f"== {name}", flush=True)
        if subprocess.call(command, cwd=ROOT) != 0:
            failed.append(name)
    if failed:
        print("failed: " + ", ".join(failed), file=sys.stderr)
        return 1
    print("ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
