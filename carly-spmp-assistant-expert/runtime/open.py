#!/usr/bin/env python3
"""Resolve a Carly view and print its loopback URL."""
import time
START = time.perf_counter()
import sys

try:
    from vaultfs import activate as _vault_activate
    _vault_activate()
except ImportError:
    pass

from client import launch, state_dir
from metrics import record
from router import resolve, registry


def request_url(request):
    key = request["route"]
    if "view" not in registry()[0][key]:
        raise ValueError("该技能没有界面，请按对应 SKILL.md 操作")
    folder = state_dir()
    result, reused = launch(folder, request)
    if result.get("error"):
        raise ValueError(result["error"])
    record(folder, key, (time.perf_counter()-START)*1000, reused, result["timing"])
    print(result["url"])


def main():
    if len(sys.argv) == 2 and not sys.argv[1].startswith("-"):
        return request_url({"route":resolve(sys.argv[1])})
    import argparse
    parser = argparse.ArgumentParser(description="打开 Carly 页面，支持快捷码、中文入口和旧命令")
    parser.add_argument("route", nargs="?")
    parser.add_argument("--list", action="store_true", help="列出全部技能与入口")
    parser.add_argument("--unit", default="")
    parser.add_argument("--project", default="")
    parser.add_argument("--no-prefetch", action="store_true")
    parser.add_argument("--input", help="项目计划文件，- 表示标准输入")
    parser.add_argument("--create", choices=("manual", "batch"))
    parser.add_argument("--refresh", action="store_true", help="清除本机查询缓存后返回页面地址")
    args = parser.parse_args()
    if args.list:
        for key, row in registry()[0].items():
            print(key, row["title"], row["skill"], "" if "view" in row else "（非页面）")
        return
    if not args.route:
        parser.error("请输入页面快捷码或中文入口")
    key = resolve(args.route)
    if args.unit and key not in ("org","member"):
        parser.error("--unit 仅适用于组织和成员")
    if args.create and key != "todo":
        parser.error("--create 仅适用于待办")
    if (args.project or args.no_prefetch) and key not in ("task","plan"):
        parser.error("--project 和 --no-prefetch 仅适用于项目计划和进度")
    if args.input is not None:
        if key != "plan":
            parser.error("--input 仅适用于项目计划")
        if args.input == "-":
            args.input = sys.stdin.read()
        else:
            with open(args.input, encoding="utf-8") as stream:
                args.input = stream.read()
    args.route = key
    request_url(vars(args))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError) as e:
        print(str(e), file=sys.stderr)
        sys.exit(2)
