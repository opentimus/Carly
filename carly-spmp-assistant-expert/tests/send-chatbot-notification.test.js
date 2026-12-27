'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const script = require.resolve('../skills/send-chatbot-notification/scripts/send_notification.js');
const { readConfig, sendNotification } = require(script);
const config = { token: 'fake-token', uuid: 'fake-recipient', agent: 'OTER', platform: 'FEISHU' };
const reply = (body, status = 200) => ({ ok: status === 200, status, json: async () => body });

test('只向配置的本人发送一次会话通知，保留换行和引号', async () => {
  const message = '待办更新\n“核对” "test"';
  const calls = [];
  const result = await sendNotification({ message }, config, async (...args) => {
    calls.push(args);
    return reply({ code: 0, data: 'om_123', traceId: 'tr_456' });
  });
  assert.equal(calls.length, 1);
  const [[url, options]] = calls;
  assert.equal(url, 'https://admin.aoaerp.com/api/im/normal/dify/thirdImMsg/send');
  assert.equal(options.method, 'POST');
  assert.equal(options.redirect, 'error');
  assert.ok(options.signal instanceof AbortSignal);
  assert.equal(options.headers.Authorization, 'Bearer fake-token');
  assert.deepEqual(JSON.parse(options.body), {
    agentCode: 'OTER', platform: 'FEISHU', uuidType: 'TIMUS', uuid: config.uuid,
    message, ext: { groupMessage: false, groupChatId: '', mention: true }
  });
  assert.deepEqual(result, { ok: true, data: { messageId: 'om_123', traceId: 'tr_456' } });
});

test('空消息、额外参数和自选接收人不会触发请求', async () => {
  let calls = 0;
  for (const input of [null, {}, { message: ' ' }, { message: 1 },
    { message: 'hi', uuid: 'other' }, { message: 'hi', ext: { groupMessage: true } }]) {
    const result = await sendNotification(input, config, () => { calls++; });
    assert.equal(result.error.errorCode, 'invalid_message');
  }
  assert.equal(calls, 0);
});

test('超时、不明确的响应和 HTTP 异常均不补发', async () => {
  for (const request of [
    () => { throw new Error(config.token); }, () => reply({}), () => reply({ data: ' ' }),
    () => reply({ data: 'id' }, 503), () => ({ json: async () => { throw new Error('bad JSON'); } })
  ]) {
    let calls = 0;
    const result = await sendNotification({ message: 'hi' }, config, () => { calls++; return request(); });
    assert.equal(calls, 1);
    assert.equal(result.error.errorCode, 'notification_unconfirmed');
    assert.ok(!JSON.stringify(result).includes(config.token));
  }
});

test('业务拒绝时保留可用追踪码，过滤服务回显的凭据', async () => {
  for (const failure of [{ success: false }, { code: 403 }, { errorCode: config.token }]) {
    const result = await sendNotification({ message: 'hi' }, config, async () =>
      reply({ ...failure, message: config.token, data: config.uuid, traceId: 'trace-1' }));
    assert.equal(result.error.errorCode, 'notification_rejected');
    assert.equal(result.error.traceId, 'trace-1');
    assert.doesNotMatch(JSON.stringify(result), /fake-token|fake-recipient/);
  }
});

test('本机文件需私有，环境变量必须成对覆盖，检查命令不发送或输出凭据', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'carly-test-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const file = path.join(home, '.config/carly/notify.env');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'TIMUS_NOTIFY_TOKEN="fake-token"\nTIMUS_NOTIFY_UUID=fake-recipient\n'
    + 'TIMUS_NOTIFY_AGENT=OTER\nTIMUS_NOTIFY_PLATFORM=feishu\n', { mode: 0o600 });
  assert.deepEqual(readConfig({}, file), config);
  assert.throws(() => readConfig({ TIMUS_NOTIFY_TOKEN: 'other' }, file), /config_missing/);
  assert.deepEqual(readConfig({ TIMUS_NOTIFY_TOKEN: 'other', TIMUS_NOTIFY_UUID: 'me' }, file),
    { token: 'other', uuid: 'me', agent: 'OTER', platform: 'FEISHU' });
  const check = () => spawnSync(process.execPath, [script, '--check'], {
    env: { HOME: home }, cwd: home, encoding: 'utf8', timeout: 5000
  });
  const result = check();
  assert.equal(result.status, 0);
  assert.deepEqual(JSON.parse(result.stdout), { ok: true, configured: true });
  assert.equal(result.stderr, '');
  fs.chmodSync(file, 0o644);
  assert.equal(JSON.parse(check().stdout).error.errorCode, 'notification_config_permissions');
  fs.unlinkSync(file);
  assert.equal(JSON.parse(check().stdout).error.errorCode, 'notification_config_missing');
});
