(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };

  var exportBtn = $('export');
  if (exportBtn) {
    exportBtn.addEventListener('click', function () {
      var clone = document.documentElement.cloneNode(true);
      clone.querySelectorAll('.card .btn,.card .ghost').forEach(function (b) {
        var tag = document.createElement('span');
        tag.className = 'tag-static';
        tag.textContent = b.textContent;
        b.replaceWith(tag);
      });
      var blob = new Blob(['<!doctype html>' + clone.outerHTML], { type: 'text/html;charset=utf-8' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = window.EXPORT_NAME || '诊断报告.html';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    });
  }

  var links = [].slice.call(document.querySelectorAll('.rail-list a'));
  var targets = links.map(function (a) { return document.querySelector(a.getAttribute('href')); }).filter(Boolean);
  if (window.IntersectionObserver && targets.length) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        links.forEach(function (l) {
          l.classList.toggle('active', l.getAttribute('href') === '#' + e.target.id);
        });
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    targets.forEach(function (t) { io.observe(t); });
  }

  var rail = document.querySelector('nav');
  if (rail && window.matchMedia('(hover:none)').matches) {
    rail.addEventListener('click', function (ev) {
      if (!ev.target.closest('a') || rail.classList.contains('open')) return;
      ev.preventDefault();
      rail.classList.add('open');
    });
    document.addEventListener('click', function (ev) {
      if (!rail.contains(ev.target)) rail.classList.remove('open');
    });
  }

  var chat = $('chat');
  if (chat && Array.isArray(window.SCRIPTS)) {
    var AV = { '我': '我', '我的智能体': 'AI', '对方': '对', '对方的智能体': 'AI' };
    var SIDE = { '我': 'me', '我的智能体': 'agent', '对方': 'peer', '对方的智能体': 'peeragent' };
    var timers = [];

    var el = function (tag, cls, text) {
      var node = document.createElement(tag);
      if (cls) node.className = cls;
      if (text != null) node.textContent = text;
      return node;
    };
    var av = function (who) { return el('span', 'av', AV[who] || '·'); };
    var stop = function () { timers.forEach(clearTimeout); timers = []; };

    var cardEl = function (c) {
      var box = el('div', 'card');
      box.dataset.kind = c.type || 'data';
      box.appendChild(el('h4', null, c.title || ''));
      if (c.type === 'data') {
        var table = el('table', 'ct'), head = el('thead'), headRow = el('tr');
        (c.cols || []).forEach(function (x) { headRow.appendChild(el('th', null, x)); });
        head.appendChild(headRow);
        table.appendChild(head);
        var body = el('tbody');
        (c.rows || []).forEach(function (row) {
          var tr = el('tr');
          row.forEach(function (v, i) { tr.appendChild(el('td', i ? null : 'k', v)); });
          body.appendChild(tr);
        });
        table.appendChild(body);
        box.appendChild(table);
      } else if (c.type === 'form') {
        var fields = el('div', 'fields');
        (c.fields || []).forEach(function (f) {
          var label = el('label'), input = el('input');
          label.appendChild(el('span', null, f[0]));
          input.value = f[1];
          input.readOnly = true;
          label.appendChild(input);
          fields.appendChild(label);
        });
        box.appendChild(fields);
        box.appendChild(el('button', 'btn', c.submit || '确认'));
      } else if (c.type === 'approval') {
        box.appendChild(el('p', 'subject', c.subject || ''));
        box.appendChild(el('p', 'meta', c.meta || ''));
        var row = el('div', 'row');
        var ok = el('button', 'btn', c.ok || '通过');
        row.appendChild(ok);
        row.appendChild(el('button', 'ghost', '驳回'));
        box.appendChild(row);
        ok.addEventListener('click', function () {
          row.remove();
          box.appendChild(el('p', 'meta', '已通过 · 刚刚'));
        });
      } else {
        box.appendChild(el('p', 'meta', c.note || ''));
        var list = el('ul', 'items');
        (c.items || []).forEach(function (x) { list.appendChild(el('li', null, x)); });
        box.appendChild(list);
      }
      return box;
    };

    var bubble = function (m) {
      var wrap = el('div', 'msg ' + (SIDE[m.who] || 'peer'));
      var body = el('span', 'body');
      body.appendChild(el('span', 'who', m.who));
      if (m.card) body.appendChild(cardEl(m.card));
      else body.appendChild(el('p', null, m.say));
      wrap.appendChild(av(m.who));
      wrap.appendChild(body);
      return wrap;
    };

    var acting = function (m) {
      var wrap = el('div', 'act');
      var body = el('span', 'body');
      body.appendChild(el('span', 'who', m.who));
      var line = el('em', null, m.say);
      for (var i = 0; i < 3; i++) line.appendChild(el('i'));
      body.appendChild(line);
      wrap.appendChild(av(m.who));
      wrap.appendChild(body);
      return wrap;
    };

    var play = function (i) {
      stop();
      chat.innerHTML = '';
      var script = window.SCRIPTS[i];
      if (!script) return;
      var at = 220;
      script.beats.forEach(function (m) {
        if (m.kind === 'act') {
          var node = acting(m), start = at;
          timers.push(setTimeout(function () { chat.appendChild(node); }, start));
          timers.push(setTimeout(function () { node.remove(); }, start + 850));
          at = start + 980;
        } else {
          var item = bubble(m), when = at;
          timers.push(setTimeout(function () {
            chat.appendChild(item);
            chat.scrollTop = chat.scrollHeight;
          }, when));
          at = when + 430;
        }
      });
      timers.push(setTimeout(function () {
        var receipt = el('p', 'receipt', '留痕：' + script.record);
        chat.appendChild(receipt);
      }, at + 200));
    };

    var scenes = [].slice.call(document.querySelectorAll('.scene'));
    scenes.forEach(function (btn) {
      btn.addEventListener('click', function () {
        scenes.forEach(function (x) { x.setAttribute('aria-selected', x === btn ? 'true' : 'false'); });
        play(parseInt(btn.getAttribute('data-i'), 10));
      });
    });
    var replay = $('replay');
    if (replay) {
      replay.addEventListener('click', function () {
        var current = scenes.filter(function (x) { return x.getAttribute('aria-selected') === 'true'; })[0];
        play(current ? parseInt(current.getAttribute('data-i'), 10) : 0);
      });
    }
  }

})();
