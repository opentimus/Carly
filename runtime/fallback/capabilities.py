# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Offline stand-in for the capability list.

A plain checkout shows the settings and members view only; the metadata schema editor and the
database browser are part of the commercial build, which ships its own capabilities module
through the overlay resolved in `runtime/ext.py`.
"""
from __future__ import annotations

CAPABILITIES = frozenset({"settings", "members"})
