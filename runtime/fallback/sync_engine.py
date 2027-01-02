# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Offline stand-in for the sync engine.

Nothing leaves the machine: `enabled()` and `remote_ready()` are false, so the pull and
push paths return the same "disabled" summary the commercial engine returns when sync is
off, while the local queue stays readable. The commercial module of the same name replaces
it through the overlay resolved in `runtime/ext.py`; keep the signatures identical.
"""
from __future__ import annotations

from typing import Any

OFFLINE = "离线版不含同步引擎 / this build has no sync engine"


def settings(config: Any) -> dict[str, Any]:
    """Configured values, but sync is never on in this build."""
    try:
        import data_backend
        values = data_backend.sync_settings(config)
    except ImportError:
        values = {"enabled": False, "pull_interval": 30, "batch": 50,
                  "local_prefix": "L-", "conflict": "field-lww"}
    return {**values, "enabled": False}


def enabled(config: Any) -> bool:
    return False


def remote_ready() -> bool:
    return False


def target_app(config: Any) -> tuple[str, dict[str, Any]]:
    apps = (config.get("metadata") or {}).get("apps") or {}
    if not apps:
        raise ValueError("configuration has no app")
    key = next(iter(apps))
    return key, apps[key]


def queue(config: Any, limit: int = 20) -> dict[str, Any]:
    try:
        import data_backend
        return data_backend.sqlite_backend(config).queue_rows(limit)
    except ImportError:
        return {"counts": {}, "rows": []}


def status(config: Any) -> dict[str, Any]:
    rows = queue(config)
    return {
        "settings": settings(config),
        "remote": False,
        "pulling": False,
        "counts": rows.get("counts", {}),
        "revisions": rows.get("rows", []),
        "last_pull": "",
        "last_push": "",
        "pull": {},
    }


def pull_stamp(config: Any) -> str:
    return ""


def flush(config: Any, limit: int | None = None) -> dict[str, Any]:
    return {"ok": True, "enabled": False, "summary": {}}


def pull(config: Any, tables: list[str] | None = None, force: bool = False) -> dict[str, Any]:
    return {"ok": True, "enabled": False, "summary": {}}


def reinitialize(config: Any, keep_backups: int = 3) -> dict[str, Any]:
    """Rebuilding from the remote needs the engine, so the local store is left untouched."""
    return {"ok": False, "stage": "local", "error": OFFLINE}


def drop(config: Any, revision_id: str) -> dict[str, Any]:
    try:
        import data_backend
        dropped = data_backend.sqlite_backend(config).delete_revision(revision_id)
    except ImportError:
        return {"ok": False, "error": OFFLINE, "dropped": 0}
    except Exception as error:
        return {"ok": False, "error": str(error)[:200], "dropped": 0}
    return {"ok": True, "dropped": dropped}
