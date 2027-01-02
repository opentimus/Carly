# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Offline stand-in for the upstream relay.

No upstream request is ever forwarded, so every call raises and the caller answers 502
with its own message. The commercial module of the same name replaces it through the
overlay resolved in `runtime/ext.py`; keep the signature identical.
"""
from __future__ import annotations

OFFLINE = "离线版不转发上游请求 / this build does not relay upstream requests"


class RelayUnavailable(RuntimeError):
    """Raised instead of reaching the platform gateway."""


def upstream_post(path: str, body: bytes, headers: dict, retry: bool = True) -> tuple[int, bytes, dict]:
    raise RelayUnavailable(OFFLINE)
