// Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
// SPDX-License-Identifier: Apache-2.0
/* Shared fake DOM for page tests. Pages wire handlers at load time ($("x").onclick = f),
   so evaluating a page's script needs every element to exist and tolerate any property write. */
function element() {
  const node = {
    classList: {add() {}, remove() {}, toggle() {}, contains: () => false},
    style: {}, dataset: {}, children: [], value: '', textContent: '', innerHTML: '', hidden: false,
    addEventListener() {}, removeEventListener() {}, setAttribute() {}, removeAttribute() {},
    getAttribute: () => null, remove() {}, appendChild() {}, insertBefore() {}, after() {},
    replaceChildren() {}, focus() {}, blur() {},
    querySelector: () => null, querySelectorAll: () => [], closest: () => null
  };
  return node;
}

function makeDocument() {
  const nodes = new Map();
  return {
    getElementById(id) {
      if (!nodes.has(id)) nodes.set(id, element());
      return nodes.get(id);
    },
    querySelector: () => element(),
    querySelectorAll: () => [],
    createElement: () => element(),
    addEventListener() {},
    documentElement: element(),
    body: element(),
    head: element()
  };
}

function context(extra = {}) {
  return Object.assign({
    document: makeDocument(),
    window: {addEventListener() {}, location: {protocol: 'http:'}},
    getComputedStyle: () => ({getPropertyValue: () => ''}),
    location: {protocol: 'http:', search: '', origin: 'http://127.0.0.1:0'},
    setTimeout() {}, clearTimeout() {}, setImmediate
  }, extra);
}

module.exports = {element, makeDocument, context};
