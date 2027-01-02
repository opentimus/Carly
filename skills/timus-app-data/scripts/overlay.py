# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Put the overlay and fallback module directories on sys.path.

Entry points that import the pipeline directly (skill scripts, tests) call `import overlay`
right after they add this directory to sys.path, so the modules kept out of this tree are
found before the offline stand-ins. The resolution itself lives in `runtime/ext.py`.
"""
import sys
from pathlib import Path

RUNTIME = Path(__file__).resolve().parents[3] / "runtime"
if str(RUNTIME) not in sys.path:
    sys.path.insert(0, str(RUNTIME))

from ext import activate  # noqa: E402

activate()
