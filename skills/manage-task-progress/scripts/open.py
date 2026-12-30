#!/usr/bin/env python3
# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Legacy --serve entry for task progress; previews are hosted by the Carly local service."""
import argparse
import json
import subprocess
import sys
from pathlib import Path

from prepare_progress import DEFAULT_APP, SCRIPTS, prepare
from skill_files import load_builder


def main():
    parser = argparse.ArgumentParser(description="open the task progress page or export HTML")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--serve", action="store_true")
    mode.add_argument("--output")
    parser.add_argument("--project", default="")
    parser.add_argument("--no-prefetch", action="store_true")
    parser.add_argument("--relay-port", type=int, default=47831)
    args = parser.parse_args()
    if args.serve:
        command = [sys.executable, "-S", str(SCRIPTS.parents[2] / "runtime/open.py"), "task", "--project", args.project]
        if args.no_prefetch:
            command.append("--no-prefetch")
        result = {"url": subprocess.check_output(command, text=True).strip()}
    else:
        team, data, _, warnings = prepare(DEFAULT_APP, args.project, prefetch=not args.no_prefetch)
        result = load_builder("manage-task-progress").render_page(data, Path(args.output), args.relay_port, team)
        result["warnings"] = warnings
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, RuntimeError, subprocess.CalledProcessError) as exc:
        sys.exit(str(exc))
