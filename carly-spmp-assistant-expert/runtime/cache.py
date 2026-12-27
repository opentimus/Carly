"""Bounded in-memory query cache. A write also invalidates in-flight reads."""
from collections import OrderedDict
import threading
import time

TTL = {"组织单元":300, "组织成员":300, "客户关系":180, "合作渠道":180, "签约项目":120,
       "业务领域":60, "专业分包":60, "系统模块":60, "模块结构":60, "工序细项":60, "客户需求":60,
       "项目计划":60, "定价标准":30, "待办任务":5, "任务进度":5}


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
