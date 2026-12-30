# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""License and attribution: root notices and per-file copyright/SPDX headers."""
from __future__ import annotations

import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
COPYRIGHT = "Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)"
SPDX = "SPDX-License-Identifier: Apache-2.0"
SOURCE_DIRS = ("runtime", "skills", "tests")
SUFFIXES = {".py", ".js", ".cjs", ".css", ".tpl"}


def source_files():
    for base in SOURCE_DIRS:
        for path in sorted((ROOT / base).rglob("*")):
            if path.is_file() and path.suffix in SUFFIXES and "__pycache__" not in path.parts:
                yield path


class LicenseTests(unittest.TestCase):
    def test_root_notices(self):
        license_text = (ROOT / "LICENSE").read_text(encoding="utf-8")
        self.assertIn("Apache License", license_text)
        self.assertIn("Version 2.0, January 2004", license_text)
        notice_text = (ROOT / "NOTICE").read_text(encoding="utf-8")
        self.assertIn(COPYRIGHT, notice_text)
        self.assertIn(SPDX, notice_text)

    def test_source_files_carry_header(self):
        missing = []
        for path in source_files():
            head = "\n".join(path.read_text(encoding="utf-8").splitlines()[:5])
            if COPYRIGHT not in head or SPDX not in head:
                missing.append(str(path.relative_to(ROOT)))
        self.assertFalse(missing, "missing license header: " + ", ".join(missing))


if __name__ == "__main__":
    unittest.main()
