<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>__TITLE__</title>
<style>
__STYLE_CSS__</style>
</head>
<body>
<div class="sheet">
  <div class="eyebrow">SPMP · Business Framework</div>
  <h1>项目交付经营全景</h1>
  <p class="sub">从渠道获客到财务经营的高层业务闭环 · 粗颗粒视图</p>

  <div class="row">
    <section class="stage" style="--c:#8fb3e8">
      <div class="stage-head"><span class="num">01</span><h2>渠道与客户</h2></div>
      <ul>
        <li><b>合作渠道</b>：获客来源与伙伴关系</li>
        <li><b>客户关系</b>：客户建档、归属与状态</li>
        <li>输出：可签约的客户</li>
      </ul>
    </section>
    <span class="arrow">→</span>
    <section class="stage" style="--c:#82c4b8">
      <div class="stage-head"><span class="num">02</span><h2>签约与定价</h2></div>
      <ul>
        <li><b>签约项目</b>：客户、交付单元、商务与状态</li>
        <li><b>定价标准</b>：计费项 / 计费子项与单价</li>
        <li>输出：项目基线报价</li>
      </ul>
    </section>
    <span class="arrow">→</span>
    <section class="stage" style="--c:#c9a9e8">
      <div class="stage-head"><span class="num">03</span><h2>需求拆解</h2></div>
      <ul>
        <li><b>客户需求</b>：按项目归集</li>
        <li><b>逐级拆解</b>：业务领域 → 专业分包 → 系统模块 → 模块结构 → 工序细项</li>
        <li>输出：可估点的工作包</li>
      </ul>
    </section>
  </div>

  <div class="turn"><span>需求落定 · 进入计划与执行</span></div>

  <div class="row">
    <section class="stage" style="--c:#d6b171">
      <div class="stage-head"><span class="num">04</span><h2>计划排期</h2></div>
      <ul>
        <li><b>里程碑</b>：交付阶段划分</li>
        <li><b>项目计划</b>：任务、角色、估点与起止天</li>
        <li>工序细项转入计划后下发执行</li>
      </ul>
    </section>
    <span class="arrow">→</span>
    <section class="stage" style="--c:#8fc98a">
      <div class="stage-head"><span class="num">05</span><h2>交付执行与质量</h2></div>
      <ul>
        <li><b>任务进度</b>：<span class="nowrap">产品 → 设计 → 开发 → 测试 → 上线</span></li>
        <li><b>缺陷管理</b>：关联任务、级别与状态</li>
        <li><b>待办协同</b>：组织内派活与跟进</li>
      </ul>
    </section>
    <span class="arrow">→</span>
    <section class="stage" style="--c:#e39b8f">
      <div class="stage-head"><span class="num">06</span><h2>财务与经营</h2></div>
      <ul>
        <li><b>应收应付</b>：按定价与截止日形成账单</li>
        <li><b>实收实付</b>：登记、对账与冲正</li>
        <li><b>经营分析</b>：回款率、账龄、逾期与收支预测</li>
      </ul>
    </section>
  </div>

  <div class="scene" aria-label="A 角色与机器人、B 角色与机器人相互协作的示意图">
    <svg viewBox="0 0 860 372" role="img" aria-hidden="true">
      <defs>
        <radialGradient id="ov-g-robot" cx="50%" cy="30%" r="75%">
          <stop offset="0%" stop-color="#8fb3e8" stop-opacity=".20"/>
          <stop offset="100%" stop-color="#8fb3e8" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="ov-g-person" cx="50%" cy="30%" r="75%">
          <stop offset="0%" stop-color="#8fc98a" stop-opacity=".20"/>
          <stop offset="100%" stop-color="#8fc98a" stop-opacity="0"/>
        </radialGradient>
        <linearGradient id="ov-g-box" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#252525"/>
          <stop offset="100%" stop-color="#181818"/>
        </linearGradient>
      </defs>

      <g fill="none" stroke="#d6b171" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" opacity=".85">
        <path d="M300 158V222"/>
        <path d="M294.5 158L300 149L305.5 158"/>
        <path d="M294.5 222L300 231L305.5 222"/>
        <path d="M560 158V222"/>
        <path d="M554.5 158L560 149L565.5 158"/>
        <path d="M554.5 222L560 231L565.5 222"/>
        <path d="M358 100H502"/>
        <path d="M358 105.5L349 100L358 94.5"/>
        <path d="M502 105.5L511 100L502 94.5"/>
        <path d="M358 280H502"/>
        <path d="M358 285.5L349 280L358 274.5"/>
        <path d="M502 285.5L511 280L502 274.5"/>
        <path d="M347.7 133L512.3 247"/>
        <path d="M344.6 137.5L340.3 127.9L350.8 128.5"/>
        <path d="M509.2 251.5L519.7 252.1L515.4 242.5"/>
        <path d="M347.7 247L512.3 133"/>
        <path d="M350.8 251.5L340.3 252.1L344.6 242.5"/>
        <path d="M515.4 137.5L519.7 127.9L509.2 128.5"/>
      </g>
      <rect x="360" y="168" width="140" height="44" rx="20" fill="url(#ov-g-box)" stroke="#3d3a33" stroke-width="1.4"/>
      <text x="430" y="195" text-anchor="middle" fill="#e2e2e2" font-size="13" letter-spacing="2">业务数据</text>

      <circle cx="300" cy="100" r="46" fill="#272727" stroke="#383838" stroke-width="1.5"/>
      <circle cx="300" cy="100" r="46" fill="url(#ov-g-person)"/>
      <g transform="translate(282 82) scale(1.5)" fill="none" stroke="#8fc98a" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="8" r="5"/>
        <path d="M20 21a8 8 0 0 0-16 0"/>
      </g>
      <text x="244" y="104" text-anchor="end" fill="#8c8c8c" font-size="12" letter-spacing="1">A 角色</text>

      <circle cx="300" cy="280" r="46" fill="#272727" stroke="#383838" stroke-width="1.5"/>
      <circle cx="300" cy="280" r="46" fill="url(#ov-g-robot)"/>
      <g transform="translate(282 262) scale(1.5)" fill="none" stroke="#8fb3e8" stroke-width="0.95" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 8V4H8"/>
        <rect width="16" height="12" x="4" y="8" rx="2"/>
        <path d="M2 14h2"/>
        <path d="M20 14h2"/>
        <path d="M15 13v2"/>
        <path d="M9 13v2"/>
      </g>
      <text x="244" y="284" text-anchor="end" fill="#8c8c8c" font-size="12" letter-spacing="1">A 机器人</text>

      <circle cx="560" cy="100" r="46" fill="#272727" stroke="#383838" stroke-width="1.5"/>
      <circle cx="560" cy="100" r="46" fill="url(#ov-g-person)"/>
      <g transform="translate(542 82) scale(1.5)" fill="none" stroke="#8fc98a" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="8" r="5"/>
        <path d="M20 21a8 8 0 0 0-16 0"/>
      </g>
      <text x="616" y="104" text-anchor="start" fill="#8c8c8c" font-size="12" letter-spacing="1">B 角色</text>

      <circle cx="560" cy="280" r="46" fill="#272727" stroke="#383838" stroke-width="1.5"/>
      <circle cx="560" cy="280" r="46" fill="url(#ov-g-robot)"/>
      <g transform="translate(542 262) scale(1.5)" fill="none" stroke="#8fb3e8" stroke-width="0.95" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 8V4H8"/>
        <rect width="16" height="12" x="4" y="8" rx="2"/>
        <path d="M2 14h2"/>
        <path d="M20 14h2"/>
        <path d="M15 13v2"/>
        <path d="M9 13v2"/>
      </g>
      <text x="616" y="284" text-anchor="start" fill="#8c8c8c" font-size="12" letter-spacing="1">B 机器人</text>
    </svg>
  </div>
</div>
<script>const D = __DATA_JSON__;</script>
<script>
__APP_JS__</script>
</body>
</html>
