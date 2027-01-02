# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Shared test helpers.

A public checkout has no private overlay, so the pipeline modules resolve to the offline
stand-ins in `runtime/fallback` and anything that exercises the gateway cannot run. Those
tests are skipped rather than failed, which keeps CI meaningful for both builds.
"""
from __future__ import annotations

import functools
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "skills" / "timus-app-data" / "scripts"
FALLBACK = ROOT / "runtime" / "fallback"
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))

import overlay  # noqa: E402,F401  -- puts the overlay directories on sys.path
from ext import search_path  # noqa: E402


def is_fallback(name: str) -> bool:
    """True when `name` resolves to the offline stand-in instead of a shipped module."""
    for folder in search_path():
        if (folder / (name + ".py")).is_file():
            return folder == FALLBACK
    return False


def requires(name: str):
    """Skip the test when `name` is the offline stand-in."""
    def wrap(func):
        @functools.wraps(func)
        def run(self, *args, **kwargs):
            if is_fallback(name):
                self.skipTest(f"{name} is the offline stand-in; add the private overlay to run this")
            return func(self, *args, **kwargs)
        return run
    return wrap
