# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Offline stand-in for the connector credentials module.

A plain checkout has no connector to read and nothing to write: `read_connector()` reports
the caller's own environment so a loopback service still starts, and any attempt to
materialise credentials raises. The commercial module of the same name replaces it through
the overlay resolved in `runtime/ext.py`; keep the signatures identical.
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

from remote_config import ENV_FILE, MCP_FILE, available as connector_available  # noqa: F401

OFFLINE = "离线版没有连接器凭证 / this build has no connector credentials"


def read_connector() -> dict[str, str]:
    """Only what the caller already exports; never invents a credential."""
    return {key: os.environ[key] for key in ("API_BASE_URL", "CLIENT_TOKEN") if os.environ.get(key)}


def write_cred(out_dir: Path, relay_port: int, force: bool = False) -> dict[str, object]:
    raise ValueError(OFFLINE)


def main() -> int:
    print(OFFLINE, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main())
