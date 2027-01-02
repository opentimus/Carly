# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Module resolution, the offline stand-ins and the zero-dependency promise."""
from __future__ import annotations

import ast
import importlib.util
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
RUNTIME = ROOT / "runtime"
FALLBACK = RUNTIME / "fallback"
LOCAL = ROOT / "skills" / "timus-app-data" / "scripts"
FALLBACK_MODULES = ("remote_config", "build_cred", "sync_engine", "timus_api", "csp_relay")

sys.path.insert(0, str(RUNTIME))
import ext


def run(code: str, **env) -> subprocess.CompletedProcess:
    base = {"API_BASE_URL": "https://example.invalid", "CLIENT_TOKEN": "mock-token"}
    base.pop("CARLY_EXT", None)
    base.update(env)
    return subprocess.run([sys.executable, "-S", "-c", code], cwd=ROOT, text=True,
                          capture_output=True, env={**os.environ, **base})


class ExtTests(unittest.TestCase):
    def test_checkout_overlay_is_discovered(self):
        if not ext.CHECKOUT.is_dir():
            self.skipTest("this checkout has no private/ext overlay")
        with patch.dict(os.environ, {}, clear=False):
            os.environ.pop(ext.ENV, None)
            paths = ext.search_path()
        self.assertIn(ext.CHECKOUT, paths)
        self.assertLess(paths.index(ext.CHECKOUT), paths.index(LOCAL))
        self.assertLess(paths.index(LOCAL), paths.index(FALLBACK))

    def test_local_module_precedes_fallback(self):
        with patch.dict(os.environ, {}, clear=False):
            os.environ.pop(ext.ENV, None)
            paths = ext.search_path()
        self.assertLess(paths.index(LOCAL), paths.index(FALLBACK))
        self.assertTrue(all(path is LOCAL or path is FALLBACK or path.is_dir() for path in paths))

    def test_overlay_precedes_local(self):
        with tempfile.TemporaryDirectory() as tmp:
            with patch.dict(os.environ, {ext.ENV: tmp}):
                paths = ext.search_path()
            self.assertEqual(paths[0], Path(tmp))
            self.assertLess(paths.index(LOCAL), paths.index(FALLBACK))

    def test_overlay_module_shadows_the_checked_in_one(self):
        with tempfile.TemporaryDirectory() as tmp:
            (Path(tmp) / "sync_engine.py").write_text("ORIGIN = 'overlay'\n", encoding="utf-8")
            done = run("import sys\n"
                       "sys.path.insert(0, 'runtime')\n"
                       "import ext\n"
                       "ext.activate()\n"
                       "import sync_engine\n"
                       "print(sync_engine.ORIGIN)", CARLY_EXT=tmp)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(done.stdout.strip(), "overlay")

    def test_fallback_reports_offline_instead_of_failing(self):
        # A public checkout: no overlay, and the scripts directory no longer holds these modules.
        code = (
            "import sys\n"
            "sys.path.insert(0, %r)\n"
            "sys.path.insert(0, %r)\n"
            "import remote_config, build_cred, sync_engine, timus_api, csp_relay\n"
            "print(remote_config.available())\n"
            "print(remote_config.state()['configured'])\n"
            "print(build_cred.read_connector().get('CLIENT_TOKEN'))\n"
            "print(sync_engine.enabled({}))\n"
            "print(sync_engine.flush({})['enabled'])\n"
            "print(sync_engine.status({})['remote'])\n"
            "print(sync_engine.reinitialize({})['ok'])\n"
            "print(sorted(sync_engine.queue({})))\n"
            "for call in (lambda: timus_api.fetch_all('a', 't'),\n"
            "             lambda: csp_relay.upstream_post('/x', b'', {}),\n"
            "             lambda: build_cred.write_cred('.', 1),\n"
            "             lambda: remote_config.save('https://example.invalid', 'token')):\n"
            "    try:\n"
            "        call()\n"
            "    except Exception as error:\n"
            "        print(type(error).__name__)\n"
        ) % (str(LOCAL), str(FALLBACK))
        done = run(code)
        self.assertEqual(done.returncode, 0, done.stderr)
        output = done.stdout
        self.assertTrue(output.startswith("False\nFalse\nmock-token\nFalse\nFalse\nFalse\nFalse\n"),
                        output)
        self.assertIn("['counts', 'rows']", output)
        self.assertTrue(output.rstrip().endswith(
            "BackendError\nRelayUnavailable\nValueError\nValueError"), output)

    def test_runtime_imports_without_site_packages(self):
        done = run("import sys; sys.path.insert(0, 'runtime'); import pages, server, doctor; print('ok')")
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(done.stdout.strip(), "ok")

    def test_runtime_imports_no_third_party_module(self):
        local = {path.stem for path in list(RUNTIME.glob("*.py")) + list(FALLBACK.glob("*.py"))}
        allowed = set(sys.builtin_module_names) | local | {"__future__"}
        allowed |= set(getattr(sys, "stdlib_module_names", ()))
        offenders = {}
        for path in sorted(RUNTIME.rglob("*.py")):
            for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
                names = []
                if isinstance(node, ast.Import):
                    names = [alias.name for alias in node.names]
                elif isinstance(node, ast.ImportFrom) and not node.level:
                    names = [node.module or ""]
                for name in names:
                    root = name.split(".")[0]
                    if not root or root in allowed:
                        continue
                    spec = importlib.util.find_spec(root)
                    origin = str(getattr(spec, "origin", "") or "")
                    if "site-packages" in origin or "dist-packages" in origin:
                        offenders.setdefault(root, []).append(f"{path.name}:{node.lineno}")
        self.assertFalse(offenders, f"runtime depends on installed packages: {offenders}")


if __name__ == "__main__":
    unittest.main()
