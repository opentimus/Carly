# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Offline stand-in for the platform read API.

Reads come from the local store only; anything that would have to page the gateway raises.
The value helpers are kept because public code shapes rows with them. The commercial module
of the same name replaces it through the overlay resolved in `runtime/ext.py`; keep the
signature identical.
"""
from __future__ import annotations

import urllib.request

from pack_lib import value_text

OFFLINE = "离线版只读本地数据，不访问平台接口 / this build reads the local store only"
# Same proxy-less opener as the commercial module: a corporate proxy must never intercept a platform call.
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def text(value) -> str:
    """Read Text / rich-text values: accepts [{text,type}] and plain strings."""
    return value_text(value, first=True)


def get_field(row: dict, name: str):
    for item in row.get("payloadFieldList", []):
        if item.get("name") == name:
            return item.get("value")
    return None


def fetch_all(app: str, table: str, query_fields: list[dict] | None = None,
              return_fields: list[str] | None = None) -> list[dict]:
    """Raw rows from the local store, with the same shape the paging implementation returns."""
    try:
        import data_backend
    except ImportError as error:
        raise RuntimeError(OFFLINE) from error
    config = data_backend.load_config_cached()
    return data_backend.sqlite_fetch_all(app, table, query_fields, return_fields, config=config)
