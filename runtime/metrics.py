# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Only aggregate timing values and route codes are kept, never request content."""
import json
import math
import os
import time


def record(folder, route, elapsed, reused, timing):
    path = os.path.join(folder, "timings.jsonl")
    row = dict(route=route, ms=round(elapsed, 2), reused=reused, time=int(time.time()), **timing)
    try:
        if os.path.exists(path) and os.stat(path).st_size > 512000:
            os.replace(path, path + ".previous")
        with open(path, "a", encoding="utf-8") as stream:
            stream.write(json.dumps(row) + "\n")
    except OSError:
        pass


def summarize(folder):
    groups = {}
    try:
        with open(os.path.join(folder, "timings.jsonl"), encoding="utf-8") as f:
            for line in f:
                try:
                    row = json.loads(line)
                    groups.setdefault(row["route"], []).append(float(row["ms"]))
                except (ValueError, KeyError, TypeError):
                    continue
    except FileNotFoundError:
        pass
    return {name: {"samples": len(values), "avg_ms": round(sum(values)/len(values), 2),
                   "p95_ms": sorted(values)[math.ceil(len(values)*.95)-1]}
            for name, values in groups.items()}
