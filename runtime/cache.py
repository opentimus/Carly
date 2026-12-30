# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Bounded in-memory query cache. A write also invalidates in-flight reads."""
from collections import OrderedDict
import threading
import time

TTL = {"sys.org":300, "sys.member":300, "sys.customer":180, "sys.channel":180, "sys.project":120,
       "sys.domain":60, "sys.subcontract":60, "sys.module":60, "sys.structure":60, "sys.step":60, "sys.need":60,
       "sys.plan":60, "sys.pricing":30, "sys.todo":5, "sys.task":5}


class QueryCache:
    def __init__(self, clock=time.monotonic):
        self.clock = clock
        self.lock = threading.Lock()
        self.entries = OrderedDict()
        self.epoch = self.hits = self.misses = 0
        self.bypass_until = 0

    def invalidate(self, delay=0):
        with self.lock:
            self.epoch += 1
            self.entries.clear()
            self.bypass_until = max(self.bypass_until, self.clock()+delay)

    def get(self, key, ttl, load, valid):
        if not ttl:
            return load()
        with self.lock:
            now = self.clock()
            stored = self.entries.get(key)
            if stored and stored[0] > now:
                self.hits += 1
                self.entries.move_to_end(key)
                return stored[1]
            self.misses += 1
            epoch = self.epoch
        result = load()
        if valid(result):
            with self.lock:
                if epoch == self.epoch and now >= self.bypass_until:
                    self.entries[key] = (now + ttl, result)
                    if len(self.entries) > 64:
                        self.entries.popitem(last=False)
        return result
