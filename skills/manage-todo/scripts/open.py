# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Legacy todo command; forwards straight to the unified launcher."""
from pathlib import Path
import runpy
import sys

if __name__ == "__main__":
    runtime = Path(__file__).resolve().parents[3] / "runtime"
    sys.path.insert(0, str(runtime))
    sys.argv.insert(1, "todo")
    runpy.run_path(str(runtime / "open.py"), run_name="__main__")
