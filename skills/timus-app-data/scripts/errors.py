# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Shared CLI error exit: stdout carries JSON only; errors go to stderr with exit code 2."""
from __future__ import annotations

import sys


class ToolError(Exception):
    """Error caused by predictable user input to a script."""


class DateError(ToolError, ValueError):
    """Date conversion error; keeps ValueError semantics for existing callers."""


def emit_error(err: BaseException, label: str = "invalid arguments") -> None:
    print("{}: {}".format(label, err), file=sys.stderr)
