"""Compatibility entry point for all existing Carly page commands."""
from pathlib import Path
import runpy
import sys

if __name__ == "__main__":
    runtime = Path(__file__).resolve().parents[3] / "runtime"
    sys.path.insert(0, str(runtime))
    runpy.run_path(str(runtime / "open.py"), run_name="__main__")
