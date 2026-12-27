"""Private local control socket. Browser sessions never receive access to this socket."""
import fcntl
import hashlib
import json
import os
import socket
import sys
from contextlib import contextmanager

from router import ROOT

MAX_REQUEST = 16 * 1024 * 1024


def state_dir():
    # Scope reuse to this checkout and the connector environment of the caller.
    identity = [ROOT, os.path.expanduser("~"), os.getenv("API_BASE_URL"), os.getenv("CLIENT_TOKEN")]
    name = "carly-" + hashlib.sha256(json.dumps(identity).encode()).hexdigest()[:16]
    temp = os.environ.get("TMPDIR")
    if not temp or not os.path.isabs(temp) or not os.access(temp, os.W_OK):
        import tempfile
        temp = tempfile.gettempdir()
    folder = os.path.join(temp, name)
    if len(os.fsencode(folder)) > 94:
        folder = os.path.join("/tmp", name)
    os.makedirs(folder, mode=0o700, exist_ok=True)
    info = os.lstat(folder)
    if os.path.islink(folder) or info.st_uid != os.getuid() or info.st_mode & 0o077:
        raise ValueError("本机服务目录权限异常")
    return folder


@contextmanager
def exclusive(folder):
    with open(os.path.join(folder, "launch.lock"), "a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        yield


def exchange(folder, message):
    data = json.dumps(message, ensure_ascii=False).encode() + b"\n"
    if len(data) > MAX_REQUEST:
        raise ValueError("本地启动参数过大，请拆分导入文件")
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as conn:
        conn.settimeout(10)
        try:
            conn.connect(os.path.join(folder, "ctl"))
        except (ConnectionRefusedError, FileNotFoundError):
            return None
        conn.sendall(data)
        with conn.makefile("rb") as stream:
            line = stream.readline(1048576)
        return json.loads(line) if line else None


def launch(folder, message):
    with exclusive(folder):
        result = exchange(folder, message)
        if result is not None and not result.get("stale"):
            return result, True
        import subprocess
        from select import select
        # 常驻服务不继承启动终端的临时代理，避免代理退出后平台请求全部失败。
        env = {key: value for key, value in os.environ.items()
               if key.lower() not in ("http_proxy", "https_proxy", "all_proxy")}
        proc = subprocess.Popen([sys.executable, "-BS", os.path.join(ROOT, "runtime/server.py")],
                                cwd=ROOT, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                stderr=subprocess.DEVNULL, start_new_session=True)
        with proc.stdout as ready:
            if not select([ready], [], [], 10)[0]:
                proc.terminate()
                raise ValueError("Carly 服务启动超时")
            if ready.readline() != b"ready\n":
                raise ValueError("Carly 服务启动失败，请运行 python3 runtime/doctor.py")
        result = exchange(folder, message)
        if not result or result.get("stale"):
            raise ValueError("本机服务未就绪")
        return result, False
