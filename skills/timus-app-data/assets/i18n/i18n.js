// Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
// SPDX-License-Identifier: Apache-2.0
/* UI multi-language: translate rendered DOM text with the injected window.__I18N__ dictionary.
   English is the source copy; zh pages inject en-zh, en pages inject zh-en (for Chinese data labels). */
(function () {
  var root = document.documentElement;
  var lang = window.__LANG__ || "zh";
  var DICT = window.__I18N__;
  if (!DICT) {
    if (root) root.removeAttribute("data-i18n-pending");
    return;
  }
  var TEXT = DICT.text || {};
  /* Metadata option values (status names, kinds) carry their own English label: translate them
     anywhere, even as short words, because they are enums rather than free-form data. */
  var ENUMS = (typeof window !== "undefined" && window.__I18N_ENUMS__) || {};
  var PATTERNS = [];
  (DICT.patterns || []).forEach(function (pair) {
    try { PATTERNS.push([new RegExp(pair[0]), String(pair[1]).replace(/\{(\d)\}/g, "$$$1")]); } catch (err) {}
  });
  var ATTRS = ["placeholder", "title", "aria-label", "alt", "data-status-label"];
  var SKIP = { SCRIPT: 1, STYLE: 1, PRE: 1, CODE: 1 };
  /* Short keys are labels ("Cancel", "Active", "Close"); the same word as a project, unit or role
     name is data, so short keys apply only inside controls. */
  var CONTROL = { BUTTON: 1, LABEL: 1, TH: 1, OPTION: 1 };
  var SHORT = [];
  Object.keys(TEXT).forEach(function (key) { if (key.length <= 6) SHORT.push(key); });
  SHORT.sort(function (a, b) { return b.length - a.length; });
  var memo = {};
  var missed = {};
  var missedCount = 0;
  var applying = false;
  var DEBUG = /[?&]i18n=debug/.test(location.search);
  var misses = typeof Set === "function" ? new Set() : null;

  function inControl(node) {
    var el = node.nodeType === 1 ? node : node.parentNode;
    while (el && el.nodeType === 1) {
      if (CONTROL[el.tagName]) return true;
      el = el.parentNode;
    }
    return false;
  }

  function blocked(node) {
    var el = node.nodeType === 1 ? node : node.parentNode;
    while (el && el.nodeType === 1) {
      if (SKIP[el.tagName]) return true;
      if (el.getAttribute && el.getAttribute("translate") === "no") return true;
      el = el.parentNode;
    }
    return false;
  }

  function escaped(key) { return key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
  function replaceShort(out, key) {
    var target = TEXT[key];
    if (/^[A-Za-z0-9 _.,:'’()\/-]+$/.test(key)) {
      var re = new RegExp("(^|[^A-Za-z0-9_])" + escaped(key) + "(?![A-Za-z0-9_])", "g");
      return out.replace(re, function (all, lead) { return lead + target; });
    }
    return out.split(key).join(target);
  }
  function deep(text) {
    if (memo[text] !== undefined) return memo[text];
    var out = text;
    for (var pass = 0; pass < 2; pass++) {
      /* Sentence first: whole-sentence translation is more specific than short-word splitting; run first to avoid fragmenting long sentences */
      for (var j = 0; j < PATTERNS.length; j++) {
        if (PATTERNS[j][0].test(out)) out = out.replace(PATTERNS[j][0], PATTERNS[j][1]);
      }
      for (var i = 0; i < SHORT.length; i++) {
        if (out.indexOf(SHORT[i]) >= 0) out = replaceShort(out, SHORT[i]);
      }
    }
    memo[text] = out;
    return out;
  }
  function tr(value, allowShort) {
    if (!value) return value;
    var key = String(value).trim();
    if (!key) return value;
    if (ENUMS[key] !== undefined) {
      var at0 = value.indexOf(key);
      return at0 < 0 ? value : value.slice(0, at0) + ENUMS[key] + value.slice(at0 + key.length);
    }
    if (key.length <= 6 && !allowShort) return value;
    /* Most text on a page is data that never matches; remembering it skips 383 regex tests per node. */
    if (missed[key]) return value;
    var hit = TEXT[key];
    var matched = hit !== undefined;
    if (!matched) {
      for (var i = 0; i < PATTERNS.length; i++) {
        if (PATTERNS[i][0].test(key)) { hit = key.replace(PATTERNS[i][0], PATTERNS[i][1]); matched = true; break; }
      }
    }
    if (!matched) {
      missed[key] = 1;
      if (++missedCount > 4000) { missed = {}; missedCount = 0; }
      return value;
    }
    if (lang === "en" && /[\u4e00-\u9fff]/.test(hit)) hit = deep(hit);
    if (hit === key) return value;
    var at = value.indexOf(key);
    return at < 0 ? value : value.slice(0, at) + hit + value.slice(at + key.length);
  }

  function doAttrs(el) {
    if (!el.getAttribute) return;
    for (var i = 0; i < ATTRS.length; i++) {
      var name = ATTRS[i];
      if (!el.hasAttribute(name)) continue;
      var value = el.getAttribute(name);
      var next = tr(value, true);
      if (next !== value) el.setAttribute(name, next);
    }
  }

  /* confirm/alert/prompt do not go through DOM; wrap them so dialog text is translated too */
  ["confirm", "alert"].forEach(function (name) {
    var orig = window[name];
    if (typeof orig !== "function" || orig.__i18n) return;
    var wrapped = function (msg) { return orig.call(window, tr(String(msg == null ? "" : msg))); };
    wrapped.__i18n = true;
    window[name] = wrapped;
  });
  if (typeof window.prompt === "function" && !window.prompt.__i18n) {
    var origPrompt = window.prompt;
    var wrappedPrompt = function (msg, def) { return origPrompt.call(window, tr(String(msg == null ? "" : msg)), def); };
    wrappedPrompt.__i18n = true;
    window.prompt = wrappedPrompt;
  }

  function walk(node) {
    if (!node) return;
    if (node.nodeType === 3) {
      var value = node.nodeValue;
      var next = tr(value, inControl(node));
      if (next !== value) { node.nodeValue = next; return; }
      var text = String(value || "").trim();
      if (DEBUG && misses && text && /[A-Za-z]/.test(text) && tr(text) === value) misses.add(text);
      return;
    }
    if (node.nodeType !== 1) return;
    if (blocked(node)) {
      if (DEBUG && misses && node.tagName !== "SCRIPT") misses.add("BLOCKED:" + node.tagName + "." + String(node.className || "") + "|" + String(node.textContent || "").trim().slice(0, 24));
      return;
    }
    doAttrs(node);
    if (node.tagName === "TEXTAREA") return;
    for (var child = node.firstChild; child; child = child.nextSibling) walk(child);
  }

  function translateAll() {
    if (applying) return;
    applying = true;
    try {
      if (document.body) walk(document.body);
      if (document.title) {
        var title = tr(document.title);
        if (title !== document.title) document.title = title;
      }
    } catch (err) {
      /* Translation failure does not affect page usability */
    } finally {
      applying = false;
      if (root) root.removeAttribute("data-i18n-pending");
    }
  }

  function start() {
    translateAll();
    if (typeof MutationObserver !== "function" || !document.body) return;
    new MutationObserver(function (records) {
      if (applying) return;
      applying = true;
      try {
        for (var i = 0; i < records.length; i++) {
          var record = records[i];
          if (record.type === "characterData") { walk(record.target); continue; }
          if (record.type === "attributes") { doAttrs(record.target); continue; }
          for (var j = 0; j < record.addedNodes.length; j++) walk(record.addedNodes[j]);
        }
      } catch (err) {
      } finally {
        applying = false;
      }
    }).observe(document.body, {
      childList: true, subtree: true, characterData: true,
      attributes: true, attributeFilter: ATTRS
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
  setTimeout(function () { if (root) root.removeAttribute("data-i18n-pending"); }, 2000);
  if (DEBUG) {
    setTimeout(function () {
      if (misses) console.info("i18n-miss " + JSON.stringify(Array.from(misses)));
    }, 2500);
  }
})();
