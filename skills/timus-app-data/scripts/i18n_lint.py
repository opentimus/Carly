#!/usr/bin/env python3
# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Check UI copy i18n coverage: scan templates and front-end scripts for English UI copy and compare with the zh dictionary.

UI copy in source files is English; assets/i18n/en-zh.json supplies the Chinese rendering.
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
DICT = HERE.parent / "assets" / "i18n" / "en-zh.json"
HAN = re.compile(r"[\u4e00-\u9fff]")
ATTRS = ("placeholder", "title", "aria-label", "alt", "data-tip", "data-status-label")
TECH = re.compile(
    r"^(?:GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\b"
    r"|^(?:Content|Accept|Authorization|Bearer|Cache-Control|Keep-Alive|User-Agent|Sec-|X-)"
    r"|^(?:application|text|multipart)/|^charset=|^utf-8$|^no-cache$|^no-store$|^max-age=|^keep-alive$"
    r"|^(?:SPMP|TIMUS|JSON|CSV|TSV|URL|HTTP|HTTPS|DOM|API|ID|OK|UTC|NaN|Infinity)$"
    r"|^(?:Enter|Escape|Tab|Space|Spacebar|Backspace|Arrow(?:Up|Down|Left|Right)|Home|End|PageUp|PageDown)$"
    r"|^(?:click|change|input|submit|blur|focus|keydown|keyup|error|load|scroll|resize|mouseover|mouseout)$"
    r"|^(?:true|false|null|undefined|number|string|boolean|object|function|Text|SingleSelect|MultiSelect|DateTime|AutoNumber|User|Lookup|English|Chinese)$"
)
CODE = re.compile(r"[{};=]|=>|\bfunction\b|\breturn\b|\(\)|\$\(|\.test\(|throw Error|>]")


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
    """Roughly extract string literals from JS source."""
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
                    nxt = src[index + 1:index + 2]
                    if nxt in "\"'\\":
                        buffer.append(nxt)
                    elif nxt == "n":
                        buffer.append("\n")
                    elif nxt == "t":
                        buffer.append("\t")
                    else:
                        buffer.append(cell + nxt)
                    index += 2
                    continue
                if cell == quote:
                    index += 1
                    break
                if cell == "\n" and quote != "`":
                    buffer = []
                    index += 1
                    break
                buffer.append(cell)
                index += 1
            if buffer:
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


def is_copy(text: str) -> bool:
    piece = text.strip()
    if len(piece) < 2 or len(piece) > 140 or HAN.search(piece):
        return False
    if not re.search(r"[A-Za-z]", piece):
        return False
    if TECH.match(piece) or CODE.search(piece):
        return False
    if re.match(r"^[a-z0-9_./:#\[\]$@+-]+$", piece):
        return False
    if piece.startswith(("#", ".", "__", "/", "(", "-", "·")):
        return False
    if re.search(r"__[A-Z_]+__|^sys\.|^S\.|^https?://|^data:", piece):
        return False
    if " " in piece:
        words = piece.split()
        if len(words) >= 2 and any(re.match(r"^[A-Z][a-z]", word) or re.search(r"[.!?…]$", word) for word in words):
            return True
    if re.match(r"^[A-Z][a-z]+$", piece):
        return True
    if " " in piece and (piece.endswith(("…", "...", "?", "!", ":"))):
        return True
    return False


def visible(pieces: list[str]) -> set[str]:
    found: set[str] = set()
    for piece in pieces:
        if not re.search(r"[A-Za-z]", piece):
            continue
        candidates = [piece]
        if "<" in piece and ">" in piece:
            parser = _Text()
            try:
                parser.feed(piece)
            except Exception:  # noqa: BLE001 - ignore incomplete fragments
                continue
            candidates = parser.pieces
        for text in candidates:
            for part in str(text).split("\n"):
                part = re.sub(r"\s+", " ", part).strip()
                if is_copy(part):
                    found.add(part)
    return found


def load_dict() -> tuple[dict[str, str], list[tuple[re.Pattern[str], str]]]:
    data = json.loads(DICT.read_text(encoding="utf-8"))
    text = data.get("text") or {}
    # Samples are whitespace-normalized, so a key that pads a trailing space ("Stored in ") also covers it stripped.
    for key, value in list(text.items()):
        text.setdefault(key.strip(), value)
    patterns = [(re.compile(str(re_s)), str(to)) for re_s, to in data.get("patterns") or []]
    return text, patterns


def _literal(text: str) -> str:
    """Escape only regex metacharacters; re.escape also escapes spaces, which patterns do not."""
    return re.sub(r"([\\.^$*+?{}\[\]|()])", r"\\\1", text)


def covered(sample: str, text: dict[str, str], patterns) -> bool:
    if sample in text:
        return True
    if any(regex.search(sample) for regex, _ in patterns):
        return True
    # A fragment of a concatenated string (`'Pricing "' + name + '" already exists'`) is covered by the
    # pattern that matches the whole sentence, so it needs no dictionary entry of its own.
    return any(regex.pattern.lstrip("^").startswith(_literal(sample)) for regex, _ in patterns)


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
                stripped = re.sub(r"<script[\s\S]*?</script>", "", source)
                parser_html = _Text()
                parser_html.feed(stripped)
                samples |= visible([stripped] + parser_html.pieces)
            else:
                samples |= visible(strings_of(source))
        missing = sorted(s for s in samples if not covered(s, text, patterns))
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
