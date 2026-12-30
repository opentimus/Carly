// Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
// SPDX-License-Identifier: Apache-2.0
// node --test tests/i18n_dom.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const source = fs.readFileSync(__dirname + "/../skills/timus-app-data/assets/i18n/i18n.js", "utf8");

function text(value) {
  return {nodeType: 3, nodeValue: value, parentNode: null};
}

function el(tag, children = [], attrs = {}) {
  const node = {
    nodeType: 1, tagName: tag, className: "", attrs: {...attrs}, children: [],
    getAttribute(name) { return name in node.attrs ? node.attrs[name] : null; },
    hasAttribute(name) { return name in node.attrs; },
    setAttribute(name, value) { node.attrs[name] = value; },
    removeAttribute(name) { delete node.attrs[name]; }
  };
  children.forEach(child => { child.parentNode = node; node.children.push(child); });
  node.children.forEach((child, i) => { child.nextSibling = node.children[i + 1] || null; });
  node.firstChild = node.children[0] || null;
  return node;
}

function run(tree, dict) {
  const observers = [];
  const root = {removeAttribute() {}, setAttribute() {}};
  const context = {
    window: {__I18N__: dict, __LANG__: "zh"},
    location: {search: ""},
    document: {documentElement: root, readyState: "complete", title: "", body: tree, addEventListener() {}},
    MutationObserver: function (callback) { observers.push(callback); this.observe = () => {}; },
    setTimeout() {},
    console
  };
  vm.runInNewContext(source, context);
  return {observers, root};
}

const DICT = {text: {Cancel: "取消", Active: "启用", Amount: "金额", "Add detail": "添加明细"}, patterns: []};

test("Short labels translate inside controls only, longer phrases translate anywhere", () => {
  const cancel = text("Cancel");
  const active = text("Active");
  const amount = text("Amount");
  const phrase = text("Add detail");
  const titled = el("DIV", [text("row")], {title: "Cancel"});
  const tree = el("BODY", [
    el("BUTTON", [cancel]),
    el("SPAN", [active]),
    el("LABEL", [amount]),
    el("DIV", [phrase]),
    titled
  ]);
  run(tree, DICT);
  assert.equal(cancel.nodeValue, "取消", "button label");
  assert.equal(active.nodeValue, "Active", "same word as data outside a control stays untouched");
  assert.equal(amount.nodeValue, "金额", "label");
  assert.equal(phrase.nodeValue, "添加明细", "long copy translates outside controls");
  assert.equal(titled.getAttribute("title"), "取消", "attributes are copy");
});

test("Translated additions are handled by the mutation callback without re-walking siblings", () => {
  const row = text("Cancel");
  const sibling = text("Cancel");
  const tree = el("BODY", [el("BUTTON", [row]), el("BUTTON", [sibling])]);
  const {observers} = run(tree, DICT);
  assert.equal(row.nodeValue, "取消");
  assert.equal(sibling.nodeValue, "取消");
  row.nodeValue = "Cancel";
  observers[0]([{type: "characterData", target: row}]);
  assert.equal(row.nodeValue, "取消", "characterData record re-translates its own node");
});

test("Unknown text never breaks repeated passes", () => {
  const cell = text("TSK-1042");
  const tree = el("BODY", [el("DIV", [cell])]);
  const {observers} = run(tree, DICT);
  assert.equal(cell.nodeValue, "TSK-1042");
  observers[0]([{type: "characterData", target: cell}]);
  observers[0]([{type: "characterData", target: cell}]);
  assert.equal(cell.nodeValue, "TSK-1042");
});
