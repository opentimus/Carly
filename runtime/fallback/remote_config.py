# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Offline stand-in for the gateway settings module.

This build stores no base URL and no token, so `available()` is always false and the
cloud features stay switched off. The commercial module of the same name replaces it
through the overlay resolved in `runtime/ext.py`; keep the signatures identical.
"""
from __future__ import annotations

import os
from pathlib import Path

CONVENTIONAL = Path(os.path.expanduser("~/.carly/connection.json"))
ENV_FILE = Path.home() / ".workbuddy/mcp-servers/timus-runtime-connector/.env.local"
MCP_FILE = Path.home() / ".workbuddy/mcp.json"
OFFLINE = "离线版不保存云端连接 / this build does not store a cloud connection"


def settings_path() -> Path:
    return CONVENTIONAL


def validate_base(value: str) -> str:
    raise ValueError(OFFLINE)


def load() -> dict[str, str]:
    return {"base": "", "token": ""}


def save(base: str, token: str) -> dict[str, str]:
    raise ValueError(OFFLINE)


def resolve() -> dict[str, str]:
    """Same shape as the commercial module: {base, token, source}."""
    return {"base": "", "token": "", "source": ""}


def available() -> bool:
    return False


def mask(token: str) -> str:
    text = str(token or "")
    if not text:
        return ""
    if len(text) <= 8:
        return "****"
    return text[:3] + "****" + text[-4:]


def reveal() -> str:
    return ""


def state() -> dict[str, object]:
    """Everything the config page may see; the fields are identical to the commercial module."""
    return {
        "base_url": "",
        "token": "",
        "configured": False,
        "source": "",
        "file": str(settings_path()),
    }
