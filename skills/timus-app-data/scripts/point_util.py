#!/usr/bin/env python3
# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Story points: positive numbers, two decimals, ROUND_HALF_UP."""

from __future__ import annotations

import argparse
import json
import re
import sys
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

from errors import ToolError, emit_error

CENT = Decimal("0.01")
# Valid input: positive numbers with optional decimals; no sign, no scientific notation.
RAW_PATTERN = re.compile(r"\d+(?:\.\d+)?|\.\d+")


class PointError(ToolError):
    """Invalid story points."""


def normalize(raw: str) -> dict[str, object]:
    text = (raw or "").strip()
    if not text:
        raise PointError("point value cannot be empty")
    if not RAW_PATTERN.fullmatch(text):
        raise PointError("point value must be positive (decimals allowed, no sign or scientific notation): {}".format(raw))
    try:
        cents = Decimal(text).quantize(CENT, rounding=ROUND_HALF_UP)
    except InvalidOperation:
        raise PointError("point value is not a valid number or is out of range: {}".format(raw))
    if cents <= 0:
        raise PointError("point value must be greater than 0, got: {}".format(raw))
    return {"text": "{:.2f}".format(cents), "cents": int((cents * 100).to_integral_value())}


def main() -> None:
    parser = argparse.ArgumentParser(description="normalize a point value to two decimals")
    parser.add_argument("raw", help="raw point value, e.g. 6.567")
    args = parser.parse_args()
    try:
        payload = normalize(args.raw)
    except PointError as err:
        emit_error(err, "invalid point value")
        sys.exit(2)
    print(json.dumps(payload, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
