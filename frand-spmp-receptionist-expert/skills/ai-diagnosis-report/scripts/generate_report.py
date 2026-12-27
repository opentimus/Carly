"""Render one interview as a single-page consulting report. Commercial figures come only from the local data directory."""
import json
import sys
from datetime import date
from html import escape
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FIELDS = 'name', 'flow'
KEYS = ('q6', 'q7', 'q8', 'q9', 'q10')
DEFAULT_DECISIONS = ('是否批准两周试点', '由谁出任项目总监并授权', '是否按首年投入确认范围与报价')


def need(ok, message):
    if not ok:
        raise ValueError(message)


def num(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def load(key, root):
    return json.loads((root / 'data' / f'{key}.json').read_text(encoding='utf8'))


def band(lo, hi):
    if lo == hi:
        return f'{lo / 10000:g} 万元'
    return f'{lo / 10000:g}–{hi / 10000:g} 万元'


def reliability(d, value_cfg):
    """兑现系数：阐述具体度、责任人明确、首项可验证三项加权，取下限保底。"""
    spec = value_cfg.get('reliability') or {}
    keys = ('describe', 'owner', 'proof')
    weights = {k: float(spec.get(k) or 0) for k in keys}
    need(abs(sum(weights.values()) - 1) < 1e-6, 'value.reliability 权重需合计为 1')
    rel = d.get('reliability')
    need(isinstance(rel, dict), 'reliability 需为对象，含 describe、owner、proof 三项 0–1 得分')
    total = 0.0
    for key in keys:
        raw = rel.get(key)
        need(num(raw) and 0 <= float(raw) <= 1, f'reliability.{key} 需为 0–1 的数字')
        total += weights[key] * float(raw)
    return max(float(spec.get('floor') or 0.3), min(1.0, total)), weights


def valuation(d, cfg, rates, scope_days):
    """位置分与价值差两条线：分越低差距越大，可释放产能越高；首年投入按人力盘子比例计，ROI 按实际数计算。"""
    scores, weights = d['diagnosis'], cfg['weights']
    value_cfg = cfg.get('value') or {}
    managers, cost = d.get('managers'), d.get('cost')
    need(type(managers) is int and managers > 0, 'managers 需为正整数：带项目的项目经理人数')
    need(num(cost) and cost > 0, 'cost 需为正数：项目经理月综合成本（元）')
    pool = managers * float(cost) * 12 / 10000
    maturity = sum(weights[k] * scores[k]['level'] for k in scores) / cfg['max']
    gap = 1 - maturity
    bandwidth = value_cfg.get('bandwidth')
    need(num(bandwidth) and 0 < float(bandwidth) <= 1,
         'value.bandwidth 需为 0–1 之间的数字：项目经理带宽释放率')
    bandwidth = float(bandwidth)
    factor, _ = reliability(d, value_cfg)
    day = rates['day']
    floor_price = rates['product'] + rates['maintenanceMonthly'] * 12
    change = (scope_days + float(rates.get('trainingDays') or 0)) * day / 10000
    invest = (floor_price / 10000, (floor_price + scope_days * day) / 10000)
    floor = (invest[0] + change, invest[1] + change)
    share = rates.get('payrollShare')
    need(num(share) and 0 < float(share) <= 1, 'pricing.payrollShare 需为 0–1 之间的数字：首年投入占年人力盘子比例')
    share = float(share)
    v = pool * bandwidth * gap * factor
    # 首年投入按年人力盘子的固定比例计（价值定价变量），不低于成本底价；ROI 按实际数算出，不取区间
    total = max(pool * share, floor[1])
    return {
        'pool': pool, 'managers': managers, 'cost': float(cost), 'maturity': maturity, 'gap': gap,
        'bandwidth': bandwidth, 'factor': factor, 'payrollShare': share,
        'v': v, 'invest': invest, 'change': change, 'floor': floor,
        'total': total, 'roi': v / total,
    }


def js(value):
    return (json.dumps(value, ensure_ascii=False).replace('<', '\\u003c').replace('>', '\\u003e')
            .replace('&', '\\u0026').replace('\u2028', '\\u2028').replace('\u2029', '\\u2029'))


def profile_text(links):
    parts = []
    for link in links:
        parts.append(str(link.get('title') or ''))
        parts.append(str(link.get('record') or ''))
        for m in link.get('demo') or []:
            parts.append(str(m.get('say') or ''))
            card = m.get('card') or {}
            for key in ('title', 'subject', 'meta', 'note', 'submit', 'ok'):
                parts.append(str(card.get(key) or ''))
            for x in card.get('cols') or []:
                parts.append(str(x))
            for row in card.get('rows') or []:
                parts.extend(str(v) for v in row)
            for field in card.get('fields') or []:
                parts.extend(str(v) for v in field)
            for x in card.get('items') or []:
                parts.append(str(x))
    return ' '.join(parts)


def target_links(d, cfg):
    target = cfg.get('target') or {}
    profiles = target.get('profiles')
    need(isinstance(profiles, dict) and profiles, 'target.profiles 需为非空对象')
    for name, profile in profiles.items():
        text = profile_text(profile.get('links') or [])
        for word in profile.get('banned') or []:
            need(str(word) not in text, f'目标态「{name}」含该行业禁用词：{word}')
    name = str(d.get('industry') or '').strip()
    if name not in profiles:
        business = d.get('business') or {}
        hay = ' '.join([str(d.get('company') or '')] + [
            str(m.get('name') or '') for m in business.get('mix') or [] if isinstance(m, dict)])
        name = next((n for n, p in profiles.items()
                     if any(str(k) in hay for k in p.get('keywords') or [])),
                    target.get('default') or '通用')
    need(name in profiles, '缺少目标态行业模板：' + name)
    return profiles[name].get('links') or []


def target_scripts(links):
    return [{'record': str(l.get('record') or ''),
             'beats': [{'who': str(m.get('who')), 'kind': str(m.get('kind') or 'say'),
                        'say': str(m.get('say')), 'card': m.get('card')} for m in l.get('demo') or []]}
            for l in links]


def target_section(cfg, links):
    target = cfg.get('target') or {}

    def scene(i, link):
        return (f'<button class="scene" type="button" role="tab" aria-controls="chat" data-i="{i}">'
                f'<i>{i + 1:02d}</i><b>{escape(str(link.get("title")))}</b></button>')

    main = ''.join(scene(i, l) for i, l in enumerate(links) if l.get('main'))
    more = ''.join(scene(i, l) for i, l in enumerate(links) if not l.get('main'))

    avatar = {'我': '我', '我的智能体': 'AI', '对方': '对', '对方的智能体': 'AI'}
    side = {'我': 'me', '我的智能体': 'agent', '对方': 'peer', '对方的智能体': 'peeragent'}

    def card_html(card):
        kind = str(card.get('type') or 'data')
        title = escape(str(card.get('title') or ''))
        body = f'<h4>{title}</h4>'
        if kind == 'data':
            head = ''.join(f'<th>{escape(str(x))}</th>' for x in card.get('cols') or [])

            def cell(i, v):
                text = escape(str(v))
                return f'<td class="k">{text}</td>' if i == 0 else f'<td>{text}</td>'

            rows = ''.join('<tr>' + ''.join(cell(i, v) for i, v in enumerate(r)) + '</tr>'
                           for r in card.get('rows') or [])
            body += f'<table class="ct"><thead><tr>{head}</tr></thead><tbody>{rows}</tbody></table>'
        elif kind == 'form':
            body += '<div class="fields">' + ''.join(
                f'<label><span>{escape(str(f[0]))}</span>'
                f'<input value="{escape(str(f[1]))}" readonly></label>' for f in card.get('fields') or [])
            body += f'</div><button class="btn" type="button">{escape(str(card.get("submit") or "确认"))}</button>'
        elif kind == 'approval':
            body += (f'<p class="subject">{escape(str(card.get("subject") or ""))}</p>'
                     f'<p class="meta">{escape(str(card.get("meta") or ""))}</p>'
                     '<div class="row"><button class="btn" type="button">'
                     f'{escape(str(card.get("ok") or "通过"))}</button>'
                     '<button class="ghost" type="button">驳回</button></div>')
        else:
            body += (f'<p class="meta">{escape(str(card.get("note") or ""))}</p>'
                     '<ul class="items">' + ''.join(
                         f'<li>{escape(str(x))}</li>' for x in card.get('items') or []) + '</ul>')
        return f'<div class="card" data-kind="{escape(kind)}">{body}</div>'

    def line(m):
        name = str(m.get('who'))
        inner = (card_html(m['card']) if m.get('card')
                 else f'<p>{escape(str(m.get("say")))}</p>')
        return (f'<div class="msg {side.get(name, "peer")}"><span class="av">{avatar.get(name, "·")}</span>'
                f'<span class="body"><span class="who">{escape(name)}</span>{inner}</span></div>')

    first = links[0] if links else {}
    chat = ''.join(line(m) for m in first.get('demo') or [] if m.get('kind') != 'act')
    chat += f'<p class="receipt">留痕：{escape(str(first.get("record") or ""))}</p>'

    def print_line(m):
        who = escape(str(m.get('who')))
        card = m.get('card') or {}
        if not card:
            return f'<p>{who}：{escape(str(m.get("say")))}</p>'
        kind = str(card.get('type') or '')
        title = escape(str(card.get('title') or ''))
        if kind == 'data':
            detail = '　'.join(' / '.join(str(v) for v in r) for r in card.get('rows') or [])
        elif kind == 'form':
            detail = '　'.join(f'{f[0]} {f[1]}' for f in card.get('fields') or [])
        elif kind == 'approval':
            detail = f'{card.get("subject")}（{card.get("meta")}）'
        else:
            detail = f'{card.get("note")}　' + '；'.join(str(x) for x in card.get('items') or [])
        return f'<p>{who}：{title}｜{escape(str(detail))}</p>'

    prints = ''.join(
        f'<div class="scene-print"><h4>{i + 1:02d}　{escape(str(l.get("title")))}</h4>'
        + ''.join(print_line(m) for m in l.get('demo') or [])
        + f'<p class="receipt">留痕：{escape(str(l.get("record") or ""))}</p></div>'
        for i, l in enumerate(links))
    note = target.get('note') or ''
    note_lines = [note] if isinstance(note, str) else list(note)
    need(all(isinstance(x, str) for x in note_lines), 'target.note 需为字符串或字符串数组')
    note_html = ''.join(f'<p class="note">{escape(x)}</p>' for x in note_lines if x.strip())
    return ('<section id="target"><h2 class="sec"><b>03</b>目标态</h2>' + note_html +
            '<div class="demo"><div class="scene-col">'
            f'<div class="scenes" role="tablist" aria-label="目标态场景">{main}</div>'
            f'<details class="more"><summary>更多 {sum(1 for l in links if not l.get("main"))} 个场景</summary>'
            f'<div class="scenes">{more}</div></details></div>'
            '<div class="chat"><div class="chat-bar"><span>对话演示</span>'
            '<button id="replay" type="button">重播</button></div>'
            f'<div class="chat-body" id="chat" role="log" aria-live="polite">{chat}</div></div></div>'
            '<p class="target-total">人只拍板；记录、汇总、同步归智能体。</p>'
            f'<div class="scene-prints">{prints}</div></section>')


def render(d, root=ROOT):
    rates, tasks = load('pricing', root), load('customization', root)
    cfg = load('scoring', root)
    questions, weights = cfg['questions'], cfg['weights']
    need(isinstance(weights, dict) and set(weights) == set(KEYS)
         and all(num(v) for v in weights.values()), 'weights 需覆盖 q6 至 q10')
    need(abs(sum(weights.values()) - 1) < 1e-6, 'weights 需合计为 1')
    interview = cfg.get('interview')
    need(isinstance(interview, list) and len(interview) == 10
         and [i.get('round') for i in interview] == list(range(1, 11))
         and all(str(i.get('prompt') or '').strip() and str(i.get('output') or '').strip() for i in interview),
         'interview 需为第 1 至 10 轮的十项，含 prompt 与 output')
    need({k for i in interview for k in i.get('keys') or []} == set(KEYS), 'interview 的 keys 需覆盖 q6 至 q10')
    need(all(str(questions[k].get('short') or '').strip() and str(questions[k].get('effect') or '').strip()
             for k in KEYS), '每题需提供 short 与 effect')
    ladders = cfg.get('ladder') or {}
    mgmt_ladder, ai_ladder = ladders.get('management') or [], ladders.get('ai') or []
    need(all(isinstance(x, list) and len(x) == cfg['max'] and all(str(s.get('stage') or '').strip() for s in x)
             for x in (mgmt_ladder, ai_ladder)), 'ladder 需含 management 与 ai 两条五级阶梯')
    actions, gaps = d.get('actions'), d.get('gaps')
    scores = d.get('diagnosis')
    need(isinstance(actions, list) and len(actions) == 3 and
         len({a.get('name') for a in actions}) == 3, '需要三个不同的改进项')
    need(isinstance(gaps, list), 'gaps 需为数组')
    raw_company = str(d.get('company') or '').strip()
    need(raw_company, '缺少客户名称 company')
    company = escape(raw_company)
    export_name = (json.dumps(raw_company, ensure_ascii=False)
                   .replace('<', '\\u003c').replace('>', '\\u003e').replace('&', '\\u0026'))
    need(isinstance(scores, dict) and set(scores) == set(KEYS), 'diagnosis 需包含 q6 至 q10 五项')
    for key in KEYS:
        item = scores[key] or {}
        need(isinstance(item, dict) and type(item.get('level')) is int and 1 <= item['level'] <= cfg['max']
             and str(item.get('evidence') or '').strip(), '评分需为 1 至 5 级并附访谈依据：' + key)

    business = d.get('business')
    if business is not None:
        need(isinstance(business, dict), 'business 需为对象')
        mix = business.get('mix') or []
        need(isinstance(mix, list) and all(
            isinstance(m, dict) and str(m.get('name') or '').strip()
            and type(m.get('share')) is int and 0 <= m['share'] <= 100 for m in mix), 'mix 需为 [{name, share}]')
    priority = d.get('priority')
    if priority is not None:
        need(isinstance(priority, dict) and all(str(priority.get(k) or '').strip() for k in ('concern', 'advice', 'reason')),
             'priority 需含 concern、advice、reason')
    decisions = d.get('decisions') or list(DEFAULT_DECISIONS)
    need(isinstance(decisions, list) and 1 <= len(decisions) <= 5 and all(str(x).strip() for x in decisions),
         'decisions 需为 1 至 5 条')
    summary = d.get('summary')
    need(isinstance(summary, list) and len(summary) == 3 and all(str(x).strip() for x in summary),
         'summary 需为三条诊断总结')

    today = date.today().isoformat()
    total_score = sum(scores[key]['level'] for key in KEYS)
    max_score = cfg['max'] * len(KEYS)
    gates = [g for g in cfg.get('gates', []) if scores[g['key']]['level'] < g['below']]
    verdict = next((g.get('verdict') for g in gates if g.get('verdict')), cfg.get('verdict', ''))
    stage = next((b['label'] for b in cfg.get('bands', []) if total_score <= b['max']), '')
    margin = float(d.get('margin') or 0)
    quote = d.get('margin_quote')
    if quote not in (None, '') and margin:
        need(abs(float(quote) - margin) <= 5,
             f'毛利率口径不一致：报价口径 {float(quote):g}% 与实际口径 {margin:g}% 相差超过 5 个点，请核对后二选一')
    budget = float(d.get('budget') or 0)
    scope_days = sum(actions[0]['tasks'].values())
    val = valuation(d, cfg, rates, scope_days)

    def money(value):
        text = f'{value:.1f}'
        return text[:-2] if text.endswith('.0') else text

    def rng(lo, hi):
        return money(lo) if abs(hi - lo) < 1e-9 else f'{money(lo)}–{money(hi)}'

    v, roi, total = val['v'], val['roi'], val['total']
    floor_lo, floor_hi = val['floor']
    bandwidth, factor, gap = val['bandwidth'], val['factor'], val['gap']
    payroll_share = val['payrollShare']
    invest = band(val['invest'][0] * 10000, val['invest'][1] * 10000)
    expect = d.get('expectRoi')
    need(num(expect) and 0.5 <= float(expect) <= 20, 'expectRoi 需为 0.5–20 之间的数字（倍）：第 9 轮的期望 ROI')
    expect = float(expect)

    roi_html = ('<div><b>未回本</b><span>测算 ROI（倍）</span></div>' if roi < 1
                else f'<div><b>{money(roi)}</b><span>测算 ROI（倍）</span></div>')
    if roi >= expect:
        exp_text = f'测算 {money(roi)} 倍，高于期望。'
    else:
        exp_text = (f'测算 {money(roi)} 倍，低于期望：差额来自规模与兑现系数，'
                    '再往上只能靠增量收入或缩小范围。')
    coverage = (f'试点预算 {budget:g} 万' + ('覆盖' if budget >= val['change'] else '低于')
                + f'变革与培训估算 {val["change"]:g} 万。') if budget else ''
    if roi >= 1 and v > 0:
        pay_fig = money(12 / roi)
        pay_text = f'回收期 {pay_fig} 个月。'
    else:
        pay_fig = '未回本'
        pay_text = '首年未回本，回收期超出 12 个月。'
    ledger_note = (
        '<p class="ledger-note">'
        f'可释放产能 {money(v)} 万/年 = 年人力盘子 {val["pool"]:g} 万（{val["managers"]} 人 × {val["cost"]:g} 元/月 × 12）'
        f' × 带宽释放 {bandwidth * 100:g}% × 差距 {gap:.2f}（1 − 加权成熟度 {val["maturity"]:.2f}）'
        f' × 兑现系数 {factor:.2f}。'
        f'首年投入 {money(total)} 万按年人力盘子的 {payroll_share * 100:g}% 计（价值定价，含产品、实施、变革与培训），'
        f'成本底价 {rng(floor_lo, floor_hi)} 万只作下限（其中产品与实施 {invest}，'
        f'变革与培训 {val["change"]:g} 万：首个改进项 {scope_days} 人天 + 培训 {rates.get("trainingDays"):g} 人天）。'
        '首年不按稳态承诺。' + pay_text + coverage + '</p>'
        f'<p class="expect">你自己的期望：{expect:g} 倍。{exp_text}</p>')
    ledger_html = ('<div class="figures ledger">'
                   f'<div><b>{pay_fig}</b><span>回收期（月）</span></div>'
                   f'<div><b>{expect:g}</b><span>你的期望（倍）</span></div></div>' + ledger_note)


    rail = [('#cover', '01', '判断'), ('#business', '02', '现状'),
            ('#target', '03', '目标态'), ('#plan', '04', '走法')]
    nav = ('<nav aria-label="章节导航"><ul class="rail-list">' + ''.join(
        f'<li><a href="{href}"><b>{no}</b><span>{escape(title)}</span></a></li>'
        for href, no, title in rail) + '</ul></nav>'
        '<button id="export" type="button">导出</button>')

    facts = []
    industry_text = str(d.get('industry') or '').strip()
    if industry_text:
        facts.append(('行业与核心业务（原话）', escape(industry_text)))
    management = str(d.get('management') or '').strip()
    if management:
        facts.append(('管理方式（原话）', escape(management)))
    ai_info = d.get('ai') if isinstance(d.get('ai'), dict) else {}
    touch = str(ai_info.get('touch') or '').strip()
    compare = str(ai_info.get('compare') or '').strip()
    if touch:
        facts.append(('已交给 AI 的环节', escape(touch)))
    if compare:
        facts.append(('前后对比', escape(compare)))
    facts.append(('年人力盘子', escape(f'{val["pool"]:g} 万元/年（{val["managers"]} 位项目经理）')))
    if margin:
        facts.append(('财务实际毛利率', f'{margin:g}%'))
    facts.append(('首年投入', escape(f'{money(total)} 万元（含产品、实施、变革与培训）')))
    facts_html = ''.join(f'<div><dt>{k}</dt><dd>{v}</dd></div>' for k, v in facts)

    dim_rows = ''
    for key in KEYS:
        q, item = questions[key], scores[key]
        dim_rows += (f'<tr><td class="name">{escape(q["short"])}</td>'
                     f'<td class="score">{item["level"]}<small>/{cfg["max"]}</small>'
                     f'<span class="arrow">→{cfg["max"]}/{cfg["max"]}</span></td>'
                     f'<td>{escape(str(item.get("headline") or q["title"]))}</td>'
                     f'<td>{escape(str(q.get("effect") or q["levels"][cfg["max"] - 1]))}</td></tr>')

    evidence = ''.join(
        f'<li><b>{escape(questions[key]["short"])}</b>'
        f'<span>{escape(scores[key]["evidence"])}</span>'
        f'<em>满分：{escape(questions[key]["levels"][cfg["max"] - 1])}</em></li>' for key in KEYS)

    scene_links = target_links(d, cfg)
    target_html = target_section(cfg, scene_links)

    def rung(ladder, level):
        return str(ladder[level - 1].get('stage') or '')

    def ladder_html(title, key, ladder):
        level = scores[key]['level']
        items = ''.join(
            f'<li class="{"on" if i + 1 == level else ("done" if i + 1 < level else "")}">'
            f'<b>{i + 1:02d}　{escape(str(s.get("stage")))}</b>'
            f'<em>{escape(str(s.get("entry") or ""))}</em></li>'
            for i, s in enumerate(ladder))
        nxt = ladder[level] if level < len(ladder) else None
        foot = (f'下一级「{escape(str(nxt.get("stage")))}」入口：{escape(str(nxt.get("entry") or ""))}；'
                f'不达标即停：{escape(str(nxt.get("stop") or ""))}'
                if nxt else '已在最高一级：按停止条件守住，任一环节一个月靠人工即退回。')
        return (f'<div class="ladder"><h3>{escape(title)}<span>第 {level}/{cfg["max"]} 级</span></h3>'
                f'<ol class="rungs">{items}</ol><p>{foot}</p></div>')

    ladders_html = (ladder_html('管理方式', 'q6', mgmt_ladder) + ladder_html('AI 深度', 'q7', ai_ladder))
    pos = (f'<p class="pos"><b>管理方式</b>{escape(rung(mgmt_ladder, scores["q6"]["level"]))}'
           f'（第 {scores["q6"]["level"]}/{cfg["max"]} 级）　·　<b>AI 深度</b>'
           f'{escape(rung(ai_ladder, scores["q7"]["level"]))}（第 {scores["q7"]["level"]}/{cfg["max"]} 级）</p>')

    plan_rows = d.get('plan')
    need(isinstance(plan_rows, list) and len(plan_rows) == 3 and all(
        isinstance(p, dict) and all(str(p.get(k) or '').strip() for k in ('phase', 'action', 'owner', 'leading', 'stop'))
        for p in plan_rows), 'plan 需三项且含 phase/action/owner/leading/stop')
    plan_html = ''.join(
        f'<tr><td class="ph">{escape(str(p["phase"]))}</td><td>{escape(str(p["action"]))}'
        f'<em>{escape(str(p["owner"]))}</em></td><td>{escape(str(p["leading"]))}</td>'
        f'<td>{escape(str(p["stop"]))}</td></tr>' for p in plan_rows)

    acts = ''
    for a in actions:
        need(all(a.get(k) for k in FIELDS) and isinstance(a.get('tasks'), dict), '改进项缺少必填字段')
        for name, n in a['tasks'].items():
            span = tasks.get(name)
            need(span and type(n) is int and span[0] <= n <= span[1], '交付人天超出参考范围：' + name)
        acts += f'<li><b>{escape(a["name"])}</b><span>{escape(a["flow"])}</span></li>'

    decision_html = ''.join(f'<li>{escape(str(x))}</li>' for x in decisions)
    all_gaps = '；'.join(escape(str(g)) for g in gaps)
    weights_text = ' · '.join(f'{escape(questions[k]["short"])} {weights[k] * 100:g}%' for k in KEYS)
    rubric = ''.join(
        f'<details><summary>{escape(questions[key]["short"])}</summary><ol>'
        + ''.join(f'<li>{escape(text)}</li>' for text in questions[key]['levels'])
        + '</ol></details>' for key in KEYS)
    scripts = target_scripts(scene_links)

    css = (root / 'assets/business.css').read_text(encoding='utf8')
    report_js = (root / 'assets/report.js').read_text(encoding='utf8')
    return ('<!doctype html><html lang="zh"><meta charset="utf-8">'
            '<meta name="viewport" content="width=device-width,initial-scale=1">'
            f'<title>{company} · 项目管理与 AI 分工诊断报告</title><style>{css}</style><body>' + nav +
            '<div class="shell">'
            '<header class="cover" id="cover">'
            f'<p class="eyebrow">项目管理与 AI 分工诊断　·　{today}　·　机密</p>'
            f'<h1>{company}</h1><p class="lede">项目管理制度与 AI 分工诊断</p>'
            f'<p class="verdict">{escape(verdict)}</p>'
            '<p class="summary-title">诊断总结</p>'
            '<ul class="summary">' + ''.join(f'<li>{escape(str(x))}</li>' for x in summary) + '</ul>'
            '<div class="figures">'
            f'<div><b>{money(v)}</b><span>可释放产能（万元/年）</span></div>'
            f'<div><b>{money(total)}</b><span>首年投入（万元）</span></div>'
            + roi_html + '</div>' + pos +
            ledger_html +
            f'<p class="caveat">位置分越高、可释放越少：你现在的分是 {val["maturity"]:.2f}（满分 1），差距 {val["gap"]:.2f} 就是可改造的部分。'
            + (f'前置缺口：{"、".join(escape(questions[g["key"]]["short"]) for g in gates)}。' if gates else '')
            + '</p>'
            + (f'<div class="pair"><p><b>你最关心</b>{escape(priority["concern"])}</p>'
               f'<p><b>建议先做</b>{escape(priority["advice"])}</p></div>' if priority else '')
            + '<p class="source">依据：十轮访谈自述（E2），未核系统数据。</p>'
            '</header>'
            '<section id="business"><h2 class="sec"><b>02</b>现状</h2>'
            f'<dl class="facts">{facts_html}</dl>'
            f'<p class="tally">{escape(stage)}　·　五维合计 {total_score}/{max_score} 只作档位标签，'
            '判断看单题是否过门槛</p>'
            f'<table class="dim"><thead><tr><th>维度</th><th>分（现→用后）</th><th>判断</th><th>用后效果（{cfg["max"]} 分）</th></tr></thead>'
            f'<tbody>{dim_rows}</tbody></table>'
            f'<details class="fold"><summary>依据与满分口径</summary><ul class="ev">{evidence}</ul></details>'
            '</section>' + target_html +
            '<section id="plan"><h2 class="sec"><b>04</b>走法</h2>'
            f'<div class="ladders">{ladders_html}</div>'
            '<table class="plan"><thead><tr><th>阶段</th><th>动作</th><th>领先指标</th>'
            f'<th>停止条件</th></tr></thead><tbody>{plan_html}</tbody></table>'
            f'<ul class="acts">{acts}</ul></section>'
            f'<div class="decisions"><h3>决策</h3><ol>{decision_html}</ol></div>'
            + (f'<p class="gaps">待确认：{all_gaps}</p>' if all_gaps else '')
            + '<section id="appendix"><h2 class="sec"><b>05</b>口径</h2>'
            f'<p>评分：五维各 1–5 分，权重 {weights_text}。证据 E1 系统或文件、E2 访谈原话、E3 推断。</p>'
            f'<p>阶梯：管理方式与 AI 深度各 {cfg["max"]} 级，现级、下一级入口与停止条件见走法；升级前一层没跑通就不进下一层。</p>'
            f'<p>投入：首年投入按年人力盘子的 {payroll_share * 100:g}% 计（价值定价，含产品、实施、变革与培训），成本底价 {rng(floor_lo, floor_hi)} 万只作下限与两周试点校验（其中产品与实施 {invest}：标准产品 {rates["product"] / 10000:g} 万元/年 + 维护 {rates["maintenanceMonthly"]:g} 元/月，个性化实施按首个改进项核定；变革与培训按首个改进项 {scope_days} 人天 + 培训 {rates.get("trainingDays"):g} 人天计），不从预算总额倒推，预算只作试点覆盖校验；次年起按产品 + 维护续费，实施另计。不含接口、许可与税费。</p>'
            f'<p>价值：可释放产能 = 年人力盘子 × 带宽释放 {bandwidth * 100:g}% × 差距 × 兑现系数。差距 = 1 − 加权成熟度，位置越低差距越大，可释放越多，但兑现要有人核与留痕；兑现系数按阐述具体度、责任人明确、首项可验证三项加权，下限 0.3。首年投入 = 年人力盘子 × {payroll_share * 100:g}% 且不低于成本底价；测算 ROI = 可释放产能 ÷ 首年投入，按实际结果计算。增量收入须有订单与交付产能承接，不计入 ROI。</p>'
            + rubric +
            '<p class="muted">基于十轮访谈自述，未核系统数据；投入为区间估算，不构成报价。</p></section>'
            '</div><footer><div class="foot-in"><span>以上内容仅供参考，具体以合同标准为准</span></div></footer>'
            '<script>window.EXPORT_NAME="项目管理与 AI 分工诊断-"+'
            + export_name + '+"-"+new Date().toLocaleDateString("sv-SE")+".html";'
            'window.SCRIPTS=' + js(scripts) + ';'
            '</script><script>' + report_js + '</script></body></html>')


if __name__ == '__main__':
    try:
        data = json.load(sys.stdin)
        if '--check' not in sys.argv[1:]:
            sys.exit('报告只能由 serve_gateway.py 在客户提交企业名称与联系方式后渲染；本地只允许 --check 做结构校验')
        data.setdefault('company', '结构校验占位企业')
        page = render(data)
        sys.stdout.write(f'结构校验通过：{len(page)} 字节，未输出 HTML\n')
    except (ValueError, KeyError, TypeError, OSError) as err:
        sys.exit(f'生成失败，请检查输入和本地数据：{err}')
