#!/usr/bin/env python3
# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Convert "day N" ranges into real dates (day 1 = --start-date).

  date_util.py batch --start-date 2026-12-01 --task 'deploy|1|2' --task 'integration|3|5'
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import date, datetime, timedelta

from errors import DateError, ToolError, emit_error


def _parse_day(text: str) -> date:
    return datetime.strptime(text, "%Y-%m-%d").date()


def _fmt(day: date) -> str:
    return day.strftime("%Y-%m-%d")


def _nth_day(base: date, n: int) -> date:
    if n < 1:
        raise DateError("day count must be >= 1, got {}".format(n))
    return base + timedelta(days=n - 1)


def _range_payload(base: date, start_day: int, end_day: int) -> dict[str, str]:
    start = _nth_day(base, start_day)
    end = _nth_day(base, end_day)
    if end < start:
        raise DateError(
            "end date {} is earlier than start date {}; check the start/end day numbers".format(_fmt(end), _fmt(start))
        )
    return {"start_date": _fmt(start), "end_date": _fmt(end)}


def _parse_task(raw: str) -> tuple[str, int, int]:
    parts = raw.split("|")
    if len(parts) != 3 or not parts[0].strip():
        raise DateError("--task must look like 'name|start day|end day', got: {}".format(raw))
    try:
        return parts[0].strip(), int(parts[1]), int(parts[2])
    except ValueError:
        raise DateError("--task start/end day must be integers, got: {}".format(raw))


def main() -> None:
    parser = argparse.ArgumentParser(description="convert \"day N\" ranges into real dates")
    sub = parser.add_subparsers(dest="command", required=True)
    bat = sub.add_parser("batch", help="convert the dates of several tasks at once")
    bat.add_argument("--start-date", required=True, help="date of day 1 as YYYY-MM-DD")
    bat.add_argument("--task", action="append", default=[], metavar="name|start day|end day",
                     help="one task, repeatable; e.g. --task 'env setup|1|2'")
    args = parser.parse_args()
    if not args.task:
        emit_error(DateError("batch needs at least one --task"), "date calculation error")
        sys.exit(2)

    try:
        base = _parse_day(args.start_date)
        items: list[dict[str, str]] = []
        for raw in args.task:
            name, start_day, end_day = _parse_task(raw)
            items.append({"task": name, **_range_payload(base, start_day, end_day)})
    except (ToolError, ValueError) as exc:
        emit_error(exc, "date calculation error")
        sys.exit(2)

    print(json.dumps({"start_date": _fmt(base), "count": len(items), "items": items},
                     ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
