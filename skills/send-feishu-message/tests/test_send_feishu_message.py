# Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
# SPDX-License-Identifier: Apache-2.0
"""Offline tests: no network access and no lark-cli binary calls."""
import importlib.util
import io
import json
import pathlib
import unittest
from unittest import mock

MODULE_PATH = pathlib.Path(__file__).resolve().parents[1] / "scripts" / "send_feishu_message.py"
spec = importlib.util.spec_from_file_location("send_feishu_message", MODULE_PATH)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

SELF = {"open_id": "ou_self", "name": "Me"}


class HandleTest(unittest.TestCase):
    def call(self, payload, **patches):
        defaults = {
            "auth_state": mock.DEFAULT,
            "resolve_self": mock.DEFAULT,
            "resolve_by_keyword": mock.DEFAULT,
            "send": mock.DEFAULT,
        }
        applied = {**defaults, **patches}
        with mock.patch.multiple(module, **applied) as patched:
            result = module.handle(payload, "/fake/lark-cli")
        return result, patched

    def test_default_recipient_is_self_with_bot_markdown(self):
        send = mock.Mock(return_value=({"ok": True, "data": {"message_id": "om_1"}}, None, False))
        result, patched = self.call(
            {"message": "hi"},
            auth_state=mock.Mock(return_value=({"bot": True, "user": True}, None)),
            resolve_self=mock.Mock(return_value=(SELF, None)),
            send=send,
        )
        self.assertTrue(result["ok"])
        self.assertEqual(result["recipient"]["open_id"], "ou_self")
        self.assertEqual(result["messageId"], "om_1")
        self.assertFalse(result["fallback"])
        args = send.call_args[0]
        self.assertEqual(args[4], "bot")
        self.assertEqual(args[3], "markdown")

    def test_ambiguous_recipient_never_sends(self):
        send = mock.Mock()
        candidates = [{"open_id": "ou_a", "name": "A", "email": ""}]
        result, _ = self.call(
            {"message": "hi", "to": "王"},
            auth_state=mock.Mock(return_value=({"bot": True, "user": True}, None)),
            resolve_by_keyword=mock.Mock(return_value=(None, module.fail(
                "recipient_ambiguous", query="王", candidates=candidates))),
            send=send,
        )
        self.assertFalse(result["ok"])
        self.assertEqual(result["error"]["errorCode"], "recipient_ambiguous")
        send.assert_not_called()

    def test_bot_blocked_falls_back_to_user(self):
        send = mock.Mock(side_effect=[
            (None, module.fail("send_failed", providerCode=230002), True),
            ({"ok": True, "data": {"message_id": "om_2"}}, None, False),
        ])
        result, _ = self.call(
            {"message": "hi"},
            auth_state=mock.Mock(return_value=({"bot": True, "user": True}, None)),
            resolve_self=mock.Mock(return_value=(SELF, None)),
            send=send,
        )
        self.assertTrue(result["ok"])
        self.assertTrue(result["fallback"])
        self.assertEqual(result["sentAs"], "user")
        self.assertEqual(send.call_args_list[1][0][4], "user")

    def test_bot_blocked_without_user_identity_reports_error(self):
        send = mock.Mock(return_value=(None, module.fail("send_failed", providerCode=230002), True))
        result, _ = self.call(
            {"message": "hi"},
            auth_state=mock.Mock(return_value=({"bot": True, "user": False}, None)),
            resolve_self=mock.Mock(return_value=(SELF, None)),
            send=send,
        )
        self.assertFalse(result["ok"])
        self.assertEqual(result["error"]["errorCode"], "send_failed")
        self.assertEqual(send.call_count, 1)

    def test_rejects_unknown_field_and_empty_message(self):
        for payload, code in (({"message": "  "}, "invalid_message"),
                              ({"message": "hi", "extra": 1}, "unknown_field"),
                              ({"message": "hi", "format": "html"}, "invalid_format"),
                              ({"message": "hi", "as": "ghost"}, "invalid_identity")):
            result, patched = self.call(payload)
            self.assertFalse(result["ok"], payload)
            self.assertEqual(result["error"]["errorCode"], code)
            patched["send"].assert_not_called()


class HelperTest(unittest.TestCase):
    def test_idempotency_key_stable_within_window(self):
        with mock.patch.object(module.time, "time", return_value=1_700_000_001):
            first = module.idempotency_key("ou_a", "markdown", "hi")
            second = module.idempotency_key("ou_a", "markdown", "hi")
        self.assertEqual(first, second)
        self.assertLessEqual(len(first), 50)
        with mock.patch.object(module.time, "time", return_value=1_700_001_001):
            later = module.idempotency_key("ou_a", "markdown", "hi")
        self.assertNotEqual(first, later)

    def test_message_id_extraction(self):
        self.assertEqual(module.message_id_of({"data": {"message_id": "om_x"}}), "om_x")
        self.assertEqual(module.message_id_of({"data": {"message": {"message_id": "om_y"}}}), "om_y")
        self.assertEqual(module.message_id_of({}), "")


if __name__ == "__main__":
    unittest.main()
