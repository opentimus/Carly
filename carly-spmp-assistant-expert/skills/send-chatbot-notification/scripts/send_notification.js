#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CONFIG = path.join(os.homedir(), '.config', 'carly', 'notify.env');
const ENDPOINT = 'https://admin.aoaerp.com/api/im/normal/dify/thirdImMsg/send';
const nonEmpty = value => typeof value === 'string' && !!value.trim();
const fail = (errorCode, extra = {}) => ({ ok: false, error: { errorCode, ...extra } });

function readConfig(env = process.env, filename = CONFIG) {
  // Never pair a token from one source with a recipient from another.
  let { TIMUS_NOTIFY_TOKEN: token, TIMUS_NOTIFY_UUID: uuid,
        TIMUS_NOTIFY_AGENT: agent, TIMUS_NOTIFY_PLATFORM: platform } = env;
  if (token === undefined && uuid === undefined) {
    const stats = fs.lstatSync(filename);
    if (!stats.isFile() || (stats.mode & 0o077) || stats.uid !== process.getuid()) {
      throw new Error('notification_config_permissions');
    }
    for (const line of fs.readFileSync(filename, 'utf8').split(/\r?\n/)) {
      const match = /^\s*TIMUS_NOTIFY_(TOKEN|UUID|AGENT|PLATFORM)\s*=\s*["']?([^"'\r\n]*)["']?\s*$/.exec(line);
      if (!match) continue;
      if (match[1] === 'TOKEN') token = match[2];
      else if (match[1] === 'UUID') uuid = match[2];
      else if (match[1] === 'AGENT') agent = match[2];
      else platform = match[2];
    }
  }
  if (![token, uuid].every(v => nonEmpty(v) && !/\$\{|[\r\n]/.test(v))) {
    throw new Error('notification_config_missing');
  }
  // Session channel/platform from the config page (metadata.chatbot); defaults OTER / FEISHU.
  agent = nonEmpty(agent) && /^[\w.-]{1,64}$/.test(agent.trim()) ? agent.trim() : 'OTER';
  platform = nonEmpty(platform) && /^[\w-]{1,32}$/.test(platform.trim()) ? platform.trim().toUpperCase() : 'FEISHU';
  return { token: token.trim(), uuid: uuid.trim(), agent, platform };
}

async function sendNotification(args, { token, uuid, agent = 'OTER', platform = 'FEISHU' }, request = fetch) {
  if (!args || !nonEmpty(args.message) || Object.keys(args).length !== 1) {
    return fail('invalid_message');
  }
  // Only return identifiers. Never forward upstream error text or credentials.
  const safeId = value => nonEmpty(value) && !value.includes(token) && !value.includes(uuid)
    && /^[\w.:/-]{1,256}$/.test(value) ? value : undefined;
  try {
    const response = await request(ENDPOINT, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({
        agentCode: agent, platform, uuidType: 'TIMUS', uuid,
        message: args.message, ext: { groupMessage: false, groupChatId: '', mention: true }
      })
    });
    const body = await response.json().catch(() => null);
    const traceId = safeId(body?.traceId);
    const code = String(body?.code ?? '').trim();
    const rejected = nonEmpty(body?.errorCode) || body?.success === false ||
      (code && !['0', '200', 'ok', 'success'].includes(code.toLowerCase()) && body?.success !== true);
    if (rejected) {
      return fail('notification_rejected', {
        status: response.status, code: safeId(body.errorCode) || safeId(code), traceId
      });
    }
    if (!response.ok || !nonEmpty(body?.data)) {
      return fail('notification_unconfirmed', { status: response.status, traceId });
    }
    return { ok: true, data: { messageId: safeId(body.data), traceId } };
  } catch {
    return fail('notification_unconfirmed');
  }
}

async function main(argv) {
  const check = argv.length === 1 && argv[0] === '--check';
  if (argv.length && !check) return fail('invalid_arguments');
  let config;
  try {
    config = readConfig();
  } catch (error) {
    return fail(error.message === 'notification_config_permissions'
      ? 'notification_config_permissions' : 'notification_config_missing');
  }
  if (check) return { ok: true, configured: true };
  let args;
  try {
    args = JSON.parse(fs.readFileSync(0, 'utf8'));
  } catch {
    return fail('invalid_message');
  }
  return sendNotification(args, config);
}

if (require.main === module) {
  main(process.argv.slice(2)).then(result => {
    console.log(JSON.stringify(result));
    if (!result.ok) process.exitCode = result.error.errorCode === 'notification_unconfirmed' ? 3 : 2;
  });
}
module.exports = { readConfig, sendNotification };
