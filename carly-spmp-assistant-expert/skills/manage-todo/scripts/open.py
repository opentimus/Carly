"""兼容旧待办命令，直接进入统一启动脚本。"""
from pathlib import Path
import runpy
import sys

if __name__ == "__main__":
    runtime = Path(__file__).resolve().parents[3] / "runtime"
    sys.path.insert(0, str(runtime))
    sys.argv.insert(1, "todo")
    runpy.run_path(str(runtime / "open.py"), run_name="__main__")
