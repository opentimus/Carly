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
        raise ValueError("this skill has no page; follow its SKILL.md")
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
    parser = argparse.ArgumentParser(description="Open a Carly page by route key, English/Chinese entry name or legacy command")
    parser.add_argument("route", nargs="?")
    parser.add_argument("--list", action="store_true", help="list all skills and entries")
    parser.add_argument("--unit", default="")
    parser.add_argument("--project", default="")
    parser.add_argument("--no-prefetch", action="store_true")
    parser.add_argument("--input", help="project plan file; - for stdin")
    parser.add_argument("--create", choices=("manual", "batch"))
    parser.add_argument("--refresh", action="store_true", help="clear the local query cache before returning the page URL")
    args = parser.parse_args()
    if args.list:
        for key, row in registry()[0].items():
            print(key, row["title"], row["skill"], "" if "view" in row else "(no page)")
        return
    if not args.route:
        parser.error("enter a route key or an entry name")
    key = resolve(args.route)
    if args.unit and key not in ("org","member"):
        parser.error("--unit only applies to org and member")
    if args.create and key != "todo":
        parser.error("--create only applies to todo")
    if (args.project or args.no_prefetch) and key not in ("task","plan"):
        parser.error("--project and --no-prefetch only apply to plan and task")
    if args.input is not None:
        if key != "plan":
            parser.error("--input only applies to plan")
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
