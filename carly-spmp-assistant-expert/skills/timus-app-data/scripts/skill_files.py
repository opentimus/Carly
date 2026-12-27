"""共享页面资源装配和按技能路径加载的独立构建器。"""
from functools import lru_cache
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path

SKILLS = Path(__file__).resolve().parents[2]


def read_template(path):
    """将同目录的样式与交互嵌入模板，导出页无需额外请求资源。"""
    path = Path(path)
    text = path.read_text(encoding="utf-8")
    for marker, filename in (("__STYLE_CSS__", "style.css"), ("__APP_JS__", "app.js")):
        if marker in text:
            text = text.replace(marker, path.with_name(filename).read_text(encoding="utf-8"))
    return text


@lru_cache(maxsize=None)
def load_builder(skill):
    """避免不同技能的 scripts/build.py 在同一进程内重名。"""
    path = SKILLS / skill / "scripts" / "build.py"
    spec = spec_from_file_location(skill.replace("-", "_") + "_build", path)
    module = module_from_spec(spec)
    spec.loader.exec_module(module)
    return module
