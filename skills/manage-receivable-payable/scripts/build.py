#!/usr/bin/env python3
# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "timus-app-data" / "scripts"))
from finance_pages import main

if __name__ == "__main__":
    main("receivable")
