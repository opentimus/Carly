// Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
// SPDX-License-Identifier: Apache-2.0
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

module.exports = function renderPage(skill) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'carly-finance-test-'));
  try {
    const output = path.join(dir, 'index.html');
    const entry = path.join(__dirname, '..', 'skills', skill, 'scripts', 'build.py');
    execFileSync('python3', [entry, '--render-only', '--output', output]);
    return fs.readFileSync(output, 'utf8');
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
};
