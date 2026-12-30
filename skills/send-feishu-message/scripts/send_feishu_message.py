#!/usr/bin/env python3
# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Send a Feishu direct message through lark-cli: defaults to self, or an explicit open_id / name / email.

Input: stdin JSON with message (required), to (empty = self), as (bot default | user),
       format (markdown default | text), dry_run (bool).
Output: stdout JSON; failures return ok=false with error.errorCode and never echo credentials.
"""
import hashlib
import json
import os
import shutil
import subprocess
import sys
import time

CACHE = os.path.join(os.path.expanduser("~"), ".cache", "carly-feishu", "self.json")
CACHE_TTL = 12 * 3600
ALLOWED = {"message", "to", "as", "format", "dry_run"}
BOT_FALLBACK_CODES = {230002, 230013}
TIMEOUT = 60


def fail(code, **extra):
    return {"ok": False, "error": {"errorCode": code, **extra}}


def run(args, stdin_text=None):
    try:
        proc = subprocess.run(
            args,
            input=stdin_text,
            capture_output=True,
            text=True,
            timeout=TIMEOUT,
        )
    except FileNotFoundError:
        return None, fail("cli_missing", cli=args[0])
    except subprocess.TimeoutExpired:
        return None, fail("cli_timeout", cli=args[0])
    out = (proc.stdout or "").strip()
    try:
        return json.loads(out), None
    except json.JSONDecodeError:
        if proc.returncode != 0:
            return None, fail("cli_failed", exitCode=proc.returncode)
        return None, fail("cli_bad_output")


def cli_path():
    return shutil.which("lark-cli")


def cli_version(cli):
    try:
        proc = subprocess.run([cli, "--version"], capture_output=True, text=True, timeout=30)
    except (OSError, subprocess.TimeoutExpired):
        return ""
    line = (proc.stdout or "").strip().splitlines()
    if not line:
        return ""
    return line[0].replace("lark-cli version", "").strip() or line[0][:40]


def auth_state(cli):
    data, err = run([cli, "auth", "status"])
    if err:
        return None, err
    if not isinstance(data, dict):
        return None, fail("auth_unknown")
    identities = data.get("identities") or {}
    bot = identities.get("bot") or {}
    user = identities.get("user") or {}
    return {
        "bot": bot.get("status") == "ready" and bot.get("available") is not False,
        "user": user.get("status") in {"ready", "needs_refresh"} and user.get("available") is not False,
    }, None


def read_self_cache():
    try:
        stats = os.stat(CACHE)
        if stats.st_mode & 0o077:
            return None
        with open(CACHE, encoding="utf-8") as handle:
            data = json.load(handle)
    except (OSError, ValueError):
        return None
    if not isinstance(data, dict) or time.time() - (data.get("ts") or 0) > CACHE_TTL:
        return None
    open_id = data.get("open_id") or ""
    return {"open_id": open_id, "name": data.get("name") or ""} if open_id.startswith("ou_") else None


def write_self_cache(open_id, name):
    try:
        os.makedirs(os.path.dirname(CACHE), mode=0o700, exist_ok=True)
        with open(CACHE, "w", encoding="utf-8") as handle:
            json.dump({"open_id": open_id, "name": name, "ts": int(time.time())}, handle)
        os.chmod(CACHE, 0o600)
    except OSError:
        pass


def resolve_self(cli, refresh=False):
    if not refresh:
        cached = read_self_cache()
        if cached:
            return cached, None
    data, err = run([cli, "contact", "+get-user", "--as", "user", "--format", "json"])
    if err:
        return None, err
    user = ((data or {}).get("data") or {}).get("user") or {}
    open_id = user.get("open_id") or ""
    if not open_id.startswith("ou_"):
        return None, fail("self_unresolved")
    result = {"open_id": open_id, "name": user.get("name") or ""}
    write_self_cache(result["open_id"], result["name"])
    return result, None


def resolve_by_keyword(cli, keyword):
    data, err = run([cli, "contact", "+search-user", "--as", "user", "--query", keyword, "--format", "json"])
    if err:
        return None, err
    users = [u for u in (((data or {}).get("data") or {}).get("users") or [])
             if u.get("is_activated") is not False and (u.get("open_id") or "").startswith("ou_")]
    if not users:
        return None, fail("recipient_not_found", query=keyword)
    if len(users) == 1:
        user = users[0]
        return {"open_id": user["open_id"], "name": user.get("localized_name") or ""}, None
    candidates = [{
        "open_id": u.get("open_id"),
        "name": u.get("localized_name") or "",
        "email": u.get("enterprise_email") or u.get("email") or "",
    } for u in users]
    return None, fail("recipient_ambiguous", query=keyword, candidates=candidates)


def idempotency_key(open_id, fmt, message):
    window = int(time.time() // 600)
    raw = "\x1f".join([open_id, fmt, str(window), message])
    return hashlib.sha1(raw.encode("utf-8")).hexdigest()[:32]


def send(cli, open_id, message, fmt, identity, dry_run):
    args = [
        cli, "im", "+messages-send",
        "--as", identity,
        "--user-id", open_id,
        "--" + fmt, "-",
        "--idempotency-key", idempotency_key(open_id, fmt, message),
        "--format", "json",
    ]
    if dry_run:
        args.append("--dry-run")
    data, err = run(args, stdin_text=message)
    if err:
        return None, err, True
    if isinstance(data, dict) and data.get("ok") is False:
        error = data.get("error") or {}
        code = error.get("code") if isinstance(error, dict) else None
        text = json.dumps(error, ensure_ascii=False).lower() if error else ""
        bot_blocked = code in BOT_FALLBACK_CODES or "bot" in text or "机器人" in text
        return None, fail("send_failed", providerCode=code), bot_blocked
    return data, None, False


def message_id_of(data):
    body = (data or {}).get("data") or {}
    if isinstance(body.get("message_id"), str):
        return body["message_id"]
    message = body.get("message") or {}
    return message.get("message_id") or ""


def handle(payload, cli):
    if not isinstance(payload, dict):
        return fail("invalid_input")
    extra = set(payload) - ALLOWED
    if extra:
        return fail("unknown_field", fields=sorted(extra))
    message = payload.get("message")
    if not isinstance(message, str) or not message.strip():
        return fail("invalid_message")
    identity = payload.get("as") or "bot"
    if identity not in {"bot", "user"}:
        return fail("invalid_identity")
    fmt = payload.get("format") or "markdown"
    if fmt not in {"markdown", "text"}:
        return fail("invalid_format")
    dry_run = bool(payload.get("dry_run"))

    state, err = auth_state(cli)
    if err:
        return err
    if not state[identity] and identity == "bot" and state["user"]:
        identity = "user"
        state_note = "bot_not_ready"
    else:
        state_note = ""
    if not state[identity]:
        return fail("auth_not_ready", identity=identity)

    target = (payload.get("to") or "").strip()
    recipient = None
    if not target:
        recipient, err = resolve_self(cli)
        if err:
            return err
    elif target.startswith("ou_"):
        recipient = {"open_id": target, "name": ""}
    else:
        recipient, err = resolve_by_keyword(cli, target)
        if err:
            return err

    data, err, bot_blocked = send(cli, recipient["open_id"], message, fmt, identity, dry_run)
    fell_back = False
    if err and identity == "bot" and bot_blocked and state["user"]:
        data, err, _ = send(cli, recipient["open_id"], message, fmt, "user", dry_run)
        fell_back = err is None
        if fell_back:
            identity = "user"
    if err:
        if state_note:
            err["error"]["stateNote"] = state_note
        return err
    result = {
        "ok": True,
        "sentAs": identity,
        "format": fmt,
        "recipient": recipient,
        "messageId": message_id_of(data),
        "fallback": fell_back,
        "dryRun": dry_run,
    }
    if state_note:
        result["stateNote"] = state_note
    return result


def check(cli):
    state, err = auth_state(cli)
    if err:
        return err
    self_info, self_err = resolve_self(cli, refresh=True)
    result = {
        "ok": state["bot"] or state["user"],
        "cli": {"path": cli, "version": cli_version(cli)},
        "auth": state,
    }
    if self_info:
        result["self"] = self_info
    if self_err:
        result["selfError"] = self_err["error"]
    return result


def main(argv):
    cli = cli_path()
    if not cli:
        print(json.dumps(fail("cli_missing", cli="lark-cli"), ensure_ascii=False))
        return 2
    if "--check" in argv:
        result = check(cli)
        print(json.dumps(result, ensure_ascii=False))
        return 0 if result.get("ok") else 1
    raw = sys.stdin.read()
    try:
        payload = json.loads(raw) if raw.strip() else {}
    except json.JSONDecodeError:
        print(json.dumps(fail("invalid_json"), ensure_ascii=False))
        return 2
    result = handle(payload, cli)
    print(json.dumps(result, ensure_ascii=False))
    return 0 if result.get("ok") else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
