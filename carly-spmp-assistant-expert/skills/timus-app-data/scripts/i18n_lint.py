#!/usr/bin/env python3
"""Check UI copy i18n coverage: scan templates and front-end scripts for Chinese copy and compare with the dictionary.

Usage: python3 -S i18n_lint.py [--strict] [--missing N]
Exit code: 1 when --strict is set and untranslated copy exists.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from html.parser import HTMLParser
from pathlib import Path

HERE = Path(__file__).resolve().parent
SKILLS = HERE.parents[1]
DICT = HERE.parent / "assets" / "i18n" / "zh-en.json"
HAN = re.compile(r"[\u4e00-\u9fff]")
EDGE = " ><\"'()+,;:、"
IGNORED = re.compile(r"^(中文|English|sys\..*|里程碑|任务|估点|负责人|状态|备注|角色|项目ID|第几天开始|第几天结束|任务状态|开始时间|结束时间|共|第|行|条|天|个|名|位|次|项|名成员|的操作)$")
CODE_MARK = re.compile(r"(esc\(|\.map\(|function|&&|\|\||=>|[\{\}\[\]\$\(]|==|!=|; |\?\s*[\"']|:\s*[\"']|\?\s*$)")
ATTRS = ("placeholder", "title", "aria-label", "alt", "data-tip")


class _Text(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.pieces: list[str] = []

    def handle_starttag(self, tag, attrs):
        for key, value in attrs:
            if key in ATTRS and value:
                self.pieces.append(value)

    def handle_data(self, data):
        self.pieces.append(data)


def strings_of(src: str) -> list[str]:
    """Roughly extract visible copy from JS literals and HTML fragments."""
    out: list[str] = []
    index, size = 0, len(src)
    while index < size:
        char = src[index]
        if char in "\"'`":
            quote = char
            index += 1
            buffer: list[str] = []
            while index < size:
                cell = src[index]
                if cell == "\\":
                    buffer.append(src[index:index + 2])
                    index += 2
                    continue
                if cell == quote:
                    index += 1
                    break
                buffer.append(cell)
                index += 1
            out.append("".join(buffer))
        elif char == "/" and index + 1 < size and src[index + 1] == "/":
            stop = src.find("\n", index)
            index = size if stop < 0 else stop
        elif char == "/" and index + 1 < size and src[index + 1] == "*":
            stop = src.find("*/", index)
            index = size if stop < 0 else stop + 2
        else:
            index += 1
    return out


def visible(pieces: list[str]) -> set[str]:
    found = set()
    for piece in pieces:
        if not HAN.search(piece):
            continue
        if "\uFEFF" in piece or "\\uFEFF" in piece:          # CSV / export templates are not UI copy
            continue
        # In JS literals \n and \t are escapes: treat them as real whitespace before normalizing
        piece = piece.replace("\\r", " ").replace("\\n", " ").replace("\\t", " ")
        if "<" in piece:
            parser = _Text()
            try:
                parser.feed(piece)
            except Exception:  # noqa: BLE001 - ignore incomplete fragments
                continue
            candidates = parser.pieces
        else:
            candidates = [piece]
        for text in candidates:
            text = re.sub(r"\s+", " ", text).strip().strip(EDGE)
            if not text or not HAN.search(text) or len(text) >= 80:
                continue
            if text.startswith("sys."):
                continue
            if text.count("「") != text.count("」") or text.count("（") != text.count("）"):
                continue
            if text.startswith("·") or text.endswith("·") or text[0] in "，。：；）" or text[-1] in "「（，：":
                continue
            if IGNORED.match(text):
                continue
            if CODE_MARK.search(text):
                continue
            if not HAN.search(text.strip(EDGE)):
                continue
            found.add(text.strip(EDGE))
    return found


def load_dict() -> tuple[dict[str, str], list[tuple[re.Pattern[str], str]]]:
    data = json.loads(DICT.read_text(encoding="utf-8"))
    text = data.get("text") or {}
    patterns = [(re.compile(str(re_s)), str(to)) for re_s, to in data.get("patterns") or []]
    return text, patterns


def covered(sample: str, text: dict[str, str], patterns) -> bool:
    if sample in text:
        return True
    return any(regex.search(sample) for regex, _ in patterns)


ATTR_PREFIX = re.compile(r"^[a-zA-Z-]+\s*=\s*[\"']")


def missing_of(samples: set[str], text: dict[str, str], patterns) -> list[str]:
    """HTML parsing may truncate attribute values and keep a placeholder=" prefix; strip it and re-check once."""
    out = []
    for sample in sorted(samples):
        if covered(sample, text, patterns):
            continue
        stripped = ATTR_PREFIX.sub("", sample)
        if stripped != sample and covered(stripped, text, patterns):
            continue
        out.append(sample)
    return out


def main() -> int:
    parser = argparse.ArgumentParser(description="check multilingual coverage of UI copy")
    parser.add_argument("--strict", action="store_true", help="exit non-zero when copy is missing")
    parser.add_argument("--missing", type=int, default=0, help="max missing entries listed per skill")
    args = parser.parse_args()
    text, patterns = load_dict()
    rows = []
    total = misses = 0
    for skill in sorted(p for p in SKILLS.glob("*") if (p / "assets").is_dir()):
        samples: set[str] = set()
        for file in sorted((skill / "assets").rglob("*")):
            if file.suffix not in {".js", ".tpl"} or "i18n" in file.parts:
                continue
            source = file.read_text(encoding="utf-8", errors="ignore")
            if file.suffix == ".tpl":
                source = re.sub(r"<script[\s\S]*?</script>", "", source)
                parser_html = _Text()
                parser_html.feed(source)
                samples |= visible([source] + parser_html.pieces)
            else:
                samples |= visible(strings_of(source))
        missing = missing_of(samples, text, patterns)
        total += len(samples)
        misses += len(missing)
        rows.append((skill.name, len(samples), len(missing), missing))
    print("skill\tcopy\ttranslated\tmissing\tcoverage")
    for name, count, missing_count, _ in rows:
        rate = 0.0 if not count else (count - missing_count) / count * 100
        print("{}\t{}\t{}\t{}\t{:.1f}%".format(name, count, count - missing_count, missing_count, rate))
    rate = 0.0 if not total else (total - misses) / total * 100
    print("total\t{}\t{}\t{}\t{:.1f}%".format(total, total - misses, misses, rate))
    if args.missing:
        for name, _, missing_count, missing in rows:
            if not missing_count:
                continue
            print("\n[{}] {} missing:".format(name, missing_count))
            for sample in missing[: args.missing]:
                print("  -", sample)
    if args.strict and misses:
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
