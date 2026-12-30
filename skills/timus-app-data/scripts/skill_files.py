# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Shared page asset assembly and per-skill builders loaded by path."""
from functools import lru_cache
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path

SKILLS = Path(__file__).resolve().parents[2]


def read_template(path):
    """Inline sibling CSS and JS into the template so exported pages need no extra requests."""
    path = Path(path)
    text = path.read_text(encoding="utf-8")
    for marker, filename in (("__STYLE_CSS__", "style.css"), ("__APP_JS__", "app.js")):
        if marker in text:
            text = text.replace(marker, path.with_name(filename).read_text(encoding="utf-8"))
    return text


@lru_cache(maxsize=None)
def load_builder(skill):
    """Avoid module name clashes between different skills' scripts/build.py in one process."""
    path = SKILLS / skill / "scripts" / "build.py"
    spec = spec_from_file_location(skill.replace("-", "_") + "_build", path)
    module = module_from_spec(spec)
    spec.loader.exec_module(module)
    return module
