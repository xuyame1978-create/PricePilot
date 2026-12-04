'use strict';
const $ = (s) => document.querySelector(s);
const main = $('#app'),
  modal = $('#modal'),
  content = $('#modal-content');
const { cash, compact } = PP;
const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const id = () => crypto.randomUUID();
const today = () => new Date().toLocaleDateString('sv-SE');
const stamp = () => new Date().toISOString();
let db,
  revision,
  page,
  activeTab = 'actual',
  storeFilter = '',
  draft = '',
  preview = null;
let writeQueue = Promise.resolve(),
  writeError = false,
  noticeTimer;
const current = () => db.products.find((p) => p.id === db.current);
const initial = () => ({
  profile: { stage: '', channel: '', skipped: false },
  products: [],
  current: null,
});
const button = (action, label, cls = '') =>
  `<button type="button" class="${cls}" data-act="${action}">${label}</button>`;
const fullPrice = (v) => (v == null ? '待补成本' : '¥' + cash(v));
function notify(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => el.classList.remove('show'), 3500);
}
function persist() {
  const data = JSON.stringify(db);
  const task = writeQueue.then(async () => {
    if (writeError) throw Error('保存已暂停。请刷新以读取磁盘上的版本。');
    const res = await fetch('/api/workspace', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: `{"rev":${revision},"data":${data}}`,
    });
    const result = await res.json();
    if (!res.ok) throw Error(result.error);
    revision = result.rev;
  });
  writeQueue = task.catch((e) => {
    writeError = true;
    if (!$('#save-error'))
      document.body.insertAdjacentHTML(
        'afterbegin',
        `<div id="save-error" role="alert">更改未保存。${esc(e.message)} <button onclick="location.reload()">重新载入</button></div>`,
      );
  });
  return task;
}
function dialog(title, body) {
  content.innerHTML = `<div class="dialog-title"><h2 id="dialog-title">${title}</h2><button class="cross" type="button" aria-label="关闭" data-act="close">×</button></div>${body}`;
  modal.setAttribute('aria-labelledby', 'dialog-title');
  if (!modal.open) modal.showModal();
}
function issue(error) {
  const errorEl = modal.open ? $('#modal-content .error') : main.querySelector('.error');
  if (errorEl) errorEl.textContent = error.message;
  else notify(error.message);
}
const errLine = '<div class="error" role="alert"></div>';
function field(label, name, value = '', opts = {}) {
  const type = opts.type || 'text';
  return `<label class="field"><span>${label}</span><input name="${name}" type="${type}" value="${esc(value)}" ${type === 'number' ? `min="${opts.min ?? 0}" step="${opts.step || '0.01'}" max="${opts.max || 1000000}"` : 'maxlength="120"'} ${opts.placeholder ? `placeholder="${esc(opts.placeholder)}"` : ''} ${opts.optional ? '' : 'required'}></label>`;
}
const amountField = (label, name, value, opts = {}) => field(label, name, value, { type: 'number', ...opts });
function go(dest) {
  if (location.hash === '#' + dest) render(dest);
  else location.hash = dest;
}
function profileControls() {
  return `<div class="profile-input"><div class="radios" role="group" aria-label="经营阶段">${['筹备中', '单店', '多店或品牌'].map((s) => `<label><input type="radio" name="stage" value="${s}" ${db.profile.stage === s ? 'checked' : ''}><span>${s}</span></label>`).join('')}</div><select name="channel" aria-label="经营渠道"><option value="">选择渠道</option>${['线下门店', '线上经营'].map((s) => `<option ${db.profile.channel === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>`;
}
function home() {
  const p = current();
  return `<div class="steps" aria-label="定价流程"><span class="on"><b>1</b> 提出定价问题</span><i></i><span><b>2</b> 分析与比较</span><i></i><span><b>3</b> 记录试卖</span></div>
  <a class="article-entry" href="#report"><strong>贴一篇报道，帮我定个试卖价</strong><span>从报道报价开始 ›</span></a>
  <div class="hero"><div class="hero-left"><section class="profile-section">${db.profile.skipped ? `<div class="row"><h3>经营设置</h3>${button('settings', '补充设置', 'text')}</div>` : `<div class="row"><h3>这次为谁定价？</h3>${button('skip', '跳过设置', 'text subtle')}</div>${profileControls()}`}</section>
  <section class="describe"><span class="eyebrow">新品定价</span><h1>你想给什么商品定价？</h1><label class="sr" for="description">新品描述</label><textarea id="description" maxlength="500" placeholder="${PP.example}">${esc(draft)}</textarea>
  <div class="hero-actions">${button('example', '填入笔袋示例', 'secondary')}${button('manual-product', '手动填写', 'text')}${button('extract', '识别并确认', 'primary')}</div>
  ${p ? `<a class="resume" href="#compare">继续上次的商品 · ${esc(p.name)}</a>` : ''}</section></div>
  <figure><img src="/assets/pouch-portrait.jpg" alt="陶土色背景上的原色帆布笔袋"><figcaption>帆布笔袋 <span>·</span> 定价示例</figcaption></figure></div>`;
}
function editProduct(mode, result) {
  const p = current(),
    editing = mode === 'edit';
  let data = { name: '', cost: '', a: '', b: '' };
  if (editing)
    data = {
      name: p.name,
      cost: p.cost == null ? '' : cash(p.cost),
      a: compact(p.prices[0]),
      b: p.prices.length > 1 ? compact(p.prices[1]) : '',
    };
  if (mode === 'ai') data = result.fields;
  if (mode === 'extract') {
    if (!draft.trim()) {
      notify('请先描述商品，或填入笔袋示例。');
      $('#description').focus();
      return;
    }
    data = PP.extract(draft);
  }
  const hint =
    mode === 'ai'
      ? `字段由 ${esc(result.model)} 提取，请核对商品名称、成本和两个售价。`
      : mode === 'extract'
        ? '请核对本地规则识别出的商品和金额，补全空白后开始比较。'
        : editing
          ? '成本和售价用于当前试算。历史试卖按记录时的成本核算。'
          : '填写两个想试卖的售价和每件商品的变动成本。';
  dialog(
    editing ? '修改试算条件' : '确认商品与价格',
    `<p class="muted">${hint}</p><form id="product-form" data-edit="${editing}">
  ${field('商品名称', 'name', data.name)}${amountField('单件变动成本（元）', 'cost', data.cost)}
  <div class="pair">${amountField('方案 A 售价（元）', 'a', data.a, { min: 0.01 })}${amountField('方案 B 售价（元）', 'b', data.b, { min: 0.01 })}</div>${errLine}<button class="primary wide">确认并比较</button></form>`,
  );
  if (editing && (p.records.length || p.plans.length)) content.querySelector('[name=name]').readOnly = true;
}
function productStrip(p) {
  return `<div class="product-strip">${p.name.includes('帆布笔袋') ? '<img src="/assets/pouch-wide.jpg" alt="帆布笔袋示例">' : '<span class="product-icon" aria-hidden="true">品</span>'}<h2>${esc(p.name)}</h2><div class="strip-meta"><span>${esc(db.profile.channel || '渠道未设置')}</span>${button('edit', `单件变动成本 <strong>¥${cash(p.cost)}</strong>　✎`, 'secondary')}</div></div>`;
}
function resultHTML(p) {
  const c = PP.trial(p),
    i = p.base,
    j = 1 - i,
    price = p.prices.map(compact);
  const title =
    c.needed === null
      ? '另一方案无法达到当前贡献目标'
      : `${price[i]} 元卖 ${p.qty} 件，${price[j]} 元至少卖 ${c.needed} 件`;
  return `<div class="result"><div>等量客流下的试算</div><h2>${title}</h2><p>方案 ${'AB'[i]} 总贡献 <strong>${fullPrice(c.target)}</strong><span> / </span>${c.total === null ? '另一方案单件贡献小于或等于零' : `方案 ${'AB'[j]} 总贡献 <strong>${fullPrice(c.total)}</strong>`}</p></div>`;
}
function compare(p) {
  if (p.prices.length === 1 && p.report) return singlePricePage(p);
  return `${productStrip(p)}<h1 class="compare-title">卖 ${compact(p.prices[0])} 元，还是 ${compact(p.prices[1])} 元？</h1>
  <div class="cards">${p.prices.map((price, i) => `<section class="price-card ${i ? 'green' : 'sand'}"><h3>方案 ${'AB'[i]}</h3><div class="price-data"><strong><small>¥</small>${compact(price)}</strong><div><span>单件贡献</span><b>${fullPrice(price - p.cost)}</b></div></div></section>`).join('')}</div>
  <div id="result" aria-live="polite">${resultHTML(p)}</div>
  <div class="compare-actions"><div class="assume"><select aria-label="假设销量对应售价" name="base">${p.prices.map((v, i) => `<option value="${i}" ${p.base === i ? 'selected' : ''}>假设 ${compact(v)} 元卖出</option>`).join('')}</select><div class="stepper">${button('minus', '−')}<input id="qty" aria-label="假设销量" type="number" min="0" max="100000" step="1" value="${p.qty}"><span>件</span>${button('plus', '＋')}</div></div><div class="tools">${button('evidence', '查看依据', 'text')}${button('plan', '保存试卖价', 'primary')}</div></div>${errLine}`;
}
function evidence(p) {
  const c = PP.trial(p),
    i = p.base,
    j = 1 - i;
  dialog(
    '查看依据',
    `<dl class="basis"><dt>已确认的输入</dt><dd>${esc(p.name)} · 单件成本 ${fullPrice(p.cost)}，候选价 ${p.prices.map(fullPrice).join('、')}。</dd>
  <dt>试算假设</dt><dd>在相同客流和优惠条件下，${compact(p.prices[i])} 元售出 ${p.qty} 件。销量可编辑，实际售出件数由试卖记录提供。</dd>
  <dt>程序计算</dt><dd>${p.prices.map((v, k) => `${cash(v)} − ${cash(p.cost)} = ${cash(c.unit[k])} 元 / 件`).join('<br>')}<br>${cash(c.unit[i])} × ${p.qty} = ${cash(c.target)} 元。<br>${c.needed === null ? '目标为正，另一价位每件贡献不为正，无法达到目标。' : c.target <= 0 ? '目标贡献小于或等于零，售出 0 件即可达到目标。' : `${cash(c.target)} ÷ ${cash(c.unit[j])} 向上取整为 ${c.needed} 件。`} ${c.total === null ? '' : `对应总贡献 ${fullPrice(c.total)}。`}</dd>
  <dt>贡献口径</dt><dd>试算假设按候选价成交。贡献用于覆盖房租、固定工资等固定开支。</dd></dl>`,
  );
}
function choosePlan(p) {
  dialog(
    '保存试卖价',
    `<p class="muted">为${esc(p.name)}选择本次试卖的挂牌价，实际成交后再记账。</p><form id="plan-form"><div class="choices">${p.prices.map((v, i) => `<label><input name="plan" type="radio" value="${i}" required>方案 ${'AB'[i]}　<strong>¥${compact(v)}</strong></label>`).join('')}</div>${errLine}<button class="primary wide">保存并去记录</button></form>`,
  );
}
function empty(msg) {
  return `<div class="empty"><h2>${msg}</h2><a href="#home" class="primary link-btn">描述新品</a></div>`;
}
function products() {
  const trash = db.trash || [];
  const cards = db.products
    .map(
      (p) =>
        `<article><h2>${esc(p.name)}</h2><p>单件变动成本 ${fullPrice(p.cost)} · ${p.prices.map(fullPrice).join(' / ')}</p><button class="secondary" data-act="select-product" data-id="${esc(p.id)}">进入试算</button> <button class="text" data-act="delete-product" data-id="${esc(p.id)}">删除定价</button></article>`,
    )
    .join('');
  const bin = trash.length
    ? `<details class="plan-summary"><summary>已删除的定价（${trash.length}）</summary>${trash.map((p) => `<p>${esc(p.name)} · ${p.prices.map(fullPrice).join(' / ')} <button data-act="restore-product" data-id="${esc(p.id)}">恢复</button></p>`).join('')}</details>`
    : '';
  return `<div class="page-title"><h1>我的商品</h1><a href="#home" class="primary link-btn">描述新品</a></div>${cards ? `<div class="product-list">${cards}</div>` : '<p class="blank">暂无商品定价。</p>'}${bin}`;
}
function recordTable(rows, previewOnly = false) {
  if (!rows.length) return '<p class="blank">暂无记录。可手动记一笔，或导入收银汇总。</p>';
  const ordered = [...rows].sort((a, b) => b.date.localeCompare(a.date));
  const body = ordered
    .map((r) => {
      const amount = fullPrice(r.cost == null ? null : r.net - r.cost);
      const contribution = previewOnly
        ? amount
        : `<button class="row-detail" data-act="detail" data-id="${esc(r.id)}">${amount} <span>›</span></button>`;
      return `<tr><td><b>${esc(r.store)}</b><small>${esc(r.date)}</small></td><td>${r.units ? fullPrice(r.net / r.units) : '—'}</td><td>${r.units} 件</td><td>${contribution}</td></tr>`;
    })
    .join('');
  return `<div class="table-wrap"><table><thead><tr><th>日期 / 门店</th><th>实收均价</th><th>售出</th><th>贡献金额</th></tr></thead><tbody>${body}</tbody></table></div>`;
}
function review(p) {
  const demo = activeTab === 'demo',
    rows = p.records.filter((r) => r.demo === demo),
    stores = [...new Set(rows.map((r) => r.store))];
  if (!stores.includes(storeFilter)) storeFilter = '';
  const visible = rows.filter((r) => !storeFilter || r.store === storeFilter),
    units = visible.reduce((n, r) => n + r.units, 0);
  const last = p.plans[p.plans.length - 1];
  const guidance = visible.length
    ? new Set(visible.map((r) => r.store)).size > 1
      ? '这些记录来自不同门店。请在同一门店按可比时段分别试价，并记录客流和优惠。'
      : '继续记录两个价位在相近日期、客流和优惠条件下的成交，再比较同一时段的总贡献。'
    : '先记录营业日期、门店和实际售出的件数，试价时同步观察客流。';
  return `<div class="review-grid"><section><div class="page-title"><h1>试卖复盘</h1><select id="store-filter" aria-label="按门店筛选"><option value="">全部门店</option>${stores.map((s) => `<option ${s === storeFilter ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></div>
  <div class="panel ledger"><h2>${esc(p.name)} · 试卖记录</h2><div class="tabs"><button data-act="actual" aria-pressed="${!demo}">实际记录</button><button data-act="demo" aria-pressed="${demo}">演示数据</button></div>
  <div class="totals"><div><small>售出件数</small><b>${visible.length ? units : '—'} <em>件</em></b></div><div><small>总贡献</small><b>${visible.length ? fullPrice(visible.some((r) => r.cost == null) ? null : visible.reduce((n, r) => n + r.net - r.cost, 0)) : '—'}</b></div></div>
  ${recordTable(visible)}<p class="footnote">实收均价为净销售额 ÷ 售出件数。${p.report ? '本表贡献扣除已售成本，报损另计入时段对照。' : ''}点击贡献可看明细。</p>
  <div class="observation"><strong>建议继续观察</strong><p>${demo ? '此页为模拟收银记录。' : ''}${guidance}</p></div></div>
  <section class="plan-summary"><div class="row"><h3>试卖计划</h3><a href="#compare">返回价格试算</a></div>${
    last
      ? `<p>已选试卖价 <strong>¥${compact(last.price)}</strong> · 保存时单件成本 ${fullPrice(last.cost)}</p><details><summary>查看已保存的试算（${p.plans.length}）</summary>${[
          ...p.plans,
        ]
          .reverse()
          .map((s, reversedIndex) => {
            if (s.kind === 'report')
              return `<p>据报道试卖 ${fullPrice(s.price)} · 保存时单件成本 ${fullPrice(s.cost)} <button data-act="delete-plan" data-index="${p.plans.length - 1 - reversedIndex}">删除此试算</button></p>`;
            const c = PP.trial(s);
            return `<p>${esc(new Date(s.at).toLocaleDateString('zh-CN'))} · 试卖 ¥${compact(s.price)} · 假设 ¥${compact(s.prices[s.base])} 售 ${s.qty} 件，贡献 ${fullPrice(c.target)}；另一价位 ¥${compact(s.prices[1 - s.base])} ${c.needed === null ? '无法达到目标' : `至少 ${c.needed} 件，贡献 ${fullPrice(c.total)}`}。<button data-act="delete-plan" data-index="${p.plans.length - 1 - reversedIndex}">删除此试算</button></p>`;
          })
          .join('')}</details>`
      : '<p>在价格比较页选择本次试卖价。</p>'
  }${p.deletedPlans?.length ? `<details><summary>已删除的试算（${p.deletedPlans.length}）</summary>${p.deletedPlans.map((s, i) => `<p>${esc(new Date(s.at).toLocaleString('zh-CN'))} · 试卖 ${fullPrice(s.price)} <button data-act="restore-plan" data-index="${i}">恢复试算</button></p>`).join('')}</details>` : ''}${p.report ? reportReference(p) + button('article-cost', '补充或修改成本', 'secondary') + observedTrials(p) : ''}</section></section>
  <aside class="panel entry"><h2>记一笔试卖</h2>${p.name.includes('帆布笔袋') ? '<img src="/assets/pouch-wide.jpg" alt="帆布笔袋示例图">' : ''}<form id="sale-form">${field('门店', 'store', '', { placeholder: '输入门店或网店名称' })}${field('营业日期', 'date', today(), { type: 'date' })}${amountField('折后实际成交单价（元）', 'price', '', { optional: !!p.report, placeholder: '输入实际收取的单价' })}<div class="pair">${amountField('售出件数', 'units', '', { min: p.report ? 0 : 1, step: 1, max: 100000 })}${amountField('整笔优惠（元）', 'discount', '0', { max: 1e11 })}</div>${p.report ? trialPeriodInputs() : ''}<p class="footnote">${p.cost == null ? '成交价已含优惠。成本可稍后补充，贡献暂待核算。' : `成交价已含优惠。按当前成本 ${fullPrice(p.cost)} / 件记账。`}</p>${errLine}<button class="primary wide">保存实际记录</button></form>${button('import', '导入收银表', 'secondary wide')}</aside></div>`;
}
function importBox() {
  preview = null;
  dialog(
    '导入收银表',
    `<p class="muted">选择与当前商品同名的人民币日汇总。可直接体验仓库中的两天模拟收银记录。</p><div class="import-options"><label class="secondary file">选择 CSV 文件<input type="file" id="file" accept=".csv,text/csv"></label>${button('sample', '读取仓库样例', 'secondary')}</div><div id="preview"></div>${errLine}`,
  );
}
function loadCsv(txt) {
  const p = current();
  preview = null;
  $('#preview').innerHTML = '';
  const records = PP.salesCsv(txt, p.name);
  const demos = records.filter((r) => r.demo).length;
  preview = records;
  $('#preview').innerHTML =
    `<section class="import-preview"><h3>核对导入 · ${records.length} 行</h3><p>${esc(p.name)} · 模拟 ${demos} 行 · 实际 ${records.length - demos} 行</p><p>门店取 store_id，件数取 units_sold。净销售额和变动成本沿用收银表。</p>${recordTable(records, true)}<p>按门店、日期、商品编号、币种和标价替换同一汇总项。</p>${button('apply-import', '确认导入', 'primary wide')}</section>`;
  content.querySelector('.error').textContent = '';
}
function details(p, recordId) {
  const r = p.records.find((x) => x.id === recordId);
  if (!r) return;
  const items = [
    ['记录类型', r.demo ? '演示数据' : r.kind === 'manual' ? '实际记录 · 手动' : '实际记录 · 收银导入'],
    ['门店 / 日期', r.store + ' / ' + r.date],
    ['来源', r.source],
    ['售出件数', r.units + ' 件'],
    ['优惠总额', fullPrice(r.discount)],
    ['退款总额', fullPrice(r.refund)],
    ['净销售额', fullPrice(r.net)],
    ['变动成本总额', fullPrice(r.cost)],
    ['贡献金额', fullPrice(r.cost == null ? null : r.net - r.cost)],
  ];
  if (r.kind === 'csv')
    items.push(
      ['收银表标价', fullPrice(r.list)],
      ['源记录采集时间', r.collected],
      ['导入时间', new Date(r.at).toLocaleString('zh-CN')],
      ['历史修订', String(r.history?.length || 0) + ' 次'],
    );
  else
    items.push(
      ['折后成交单价', r.price == null ? '无成交' : fullPrice(r.price)],
      [r.costConfirmedAt ? '补录单件成本' : '记录时单件成本', fullPrice(r.unitCost)],
    );
  if (r.period)
    items.push(
      ['可比时段', r.period.label],
      ['时段挂牌价', fullPrice(r.period.trialPrice)],
      ['已确认报损', r.period.wasted + ' 件'],
      [
        '扣除报损后时段贡献',
        fullPrice(r.unitCost == null ? null : r.net - r.cost - r.unitCost * r.period.wasted),
      ],
    );
  dialog(
    '收银明细',
    `<dl class="record-details">${items.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`,
  );
}
function render(dest) {
  const p = current();
  page = dest || location.hash.slice(1) || (p ? 'compare' : 'home');
  const pages = ['home', 'products', 'compare', 'review', 'report'];
  if (!pages.includes(page)) page = 'home';
  const nav = { compare: 'home' }[page] || page;
  document.querySelectorAll('nav a').forEach((a) => a.toggleAttribute('aria-current', a.hash === '#' + nav));
  if (modal.open) modal.close();
  main.innerHTML =
    page === 'home'
      ? home()
      : page === 'report'
        ? articlePage()
        : page === 'products'
          ? products()
          : !p
            ? empty('先确认要试卖的商品')
            : page === 'compare'
              ? compare(p)
              : review(p);
  main.className = 'page-' + page;
}
function refreshResult(p) {
  $('#result').innerHTML = resultHTML(p);
  main.querySelector('.error').textContent = '';
}
async function act(action, el) {
  const p = current();
  if (page === 'compare' && ['plan', 'evidence'].includes(action)) PP.quantity($('#qty').value);
  switch (action) {
    case 'article-example':
      articleDraft = { ...changshaExample };
      analysis = null;
      render('report');
      break;
    case 'article-edit':
      analysis = null;
      render('report');
      break;
    case 'article-cost':
      dialog(
        '补充本店成本',
        `<form id="article-cost-form">${amountField('单件变动成本（元）', 'cost', p.cost == null ? '' : cash(p.cost))}${p.records.some((r) => r.kind === 'manual' && r.cost == null) ? '<label><input type="checkbox" name="backfill"> 同一成本也适用于已有的待补手记</label>' : ''}${errLine}<button class="primary wide">保存成本</button></form>`,
      );
      break;
    case 'model-settings':
      await modelSettings();
      break;
    case 'extract':
      await recognizeDescription();
      break;
    case 'example-extract':
      if (page === 'report') {
        modal.close();
        articleDraft = { ...changshaExample };
        analysis = null;
        render('report');
        break;
      }
      editProduct('ai', { model: '本地规则（笔袋示例）', fields: PP.extract(PP.example) });
      break;
    case 'rule-extract':
      editProduct('extract');
      break;
    case 'delete-product': {
      const item = db.products.find((x) => x.id === el.dataset.id);
      dialog(
        '删除这项定价？',
        `<p>“${esc(item.name)}”及其 ${item.plans.length} 份试算、${item.records.length} 条收银记录将移入「已删除的定价」，可一并恢复。</p><button class="primary" data-act="confirm-delete" data-id="${esc(item.id)}">确认删除</button> ${button('close', '取消', 'secondary')}`,
      );
      break;
    }
    case 'confirm-delete': {
      const index = db.products.findIndex((x) => x.id === el.dataset.id);
      if (index < 0) return;
      if (!db.trash) db.trash = [];
      db.trash.push(db.products.splice(index, 1)[0]);
      if (db.current === el.dataset.id) db.current = db.products[0]?.id || null;
      await persist();
      render('products');
      notify('定价已移入已删除列表');
      break;
    }
    case 'restore-product': {
      const index = db.trash.findIndex((x) => x.id === el.dataset.id);
      if (index < 0) return;
      const item = db.trash.splice(index, 1)[0];
      db.products.push(item);
      if (!db.current) db.current = item.id;
      await persist();
      render('products');
      notify('商品定价已恢复');
      break;
    }
    case 'delete-plan':
    case 'restore-plan': {
      const index = Number(el.dataset.index),
        deleting = action === 'delete-plan';
      if (!p.deletedPlans) p.deletedPlans = [];
      const removed = p.deletedPlans;
      const from = deleting ? p.plans : removed,
        to = deleting ? removed : p.plans;
      if (!Number.isInteger(index) || !from[index]) return;
      to.push(from.splice(index, 1)[0]);
      if (!deleting) to.sort((a, b) => a.at.localeCompare(b.at));
      await persist();
      render('review');
      notify(deleting ? '试算已移入已删除列表' : '试算已恢复');
      break;
    }
    case 'settings':
      dialog(
        '经营设置',
        `<p class="muted">按目前的经营情况选择，这些设置可随时修改。</p><form id="profile-form">${profileControls()}${errLine}<button class="primary wide">保存设置</button></form>`,
      );
      break;
    case 'close':
      modal.close();
      break;
    case 'skip':
      db.profile = { stage: '', channel: '', skipped: true };
      await persist();
      render();
      break;
    case 'example':
      draft = PP.example;
      $('#description').value = draft;
      $('#description').focus();
      break;
    case 'manual-product':
    case 'edit':
      editProduct(action);
      break;
    case 'evidence':
      evidence(p);
      break;
    case 'plan':
      choosePlan(p);
      break;
    case 'plus':
    case 'minus':
      p.qty = Math.min(100000, Math.max(0, p.qty + (action === 'plus' ? 1 : -1)));
      $('#qty').value = p.qty;
      refreshResult(p);
      await persist();
      break;
    case 'select-product':
      db.current = el.dataset.id;
      storeFilter = '';
      await persist();
      go('compare');
      break;
    case 'demo':
    case 'actual':
      activeTab = action;
      storeFilter = '';
      render();
      break;
    case 'detail':
      details(p, el.dataset.id);
      break;
    case 'import':
      importBox();
      break;
    case 'sample': {
      const res = await fetch('/samples/store_sales.csv');
      if (!res.ok) throw Error('无法读取仓库样例。');
      loadCsv(await res.text());
      break;
    }
    case 'apply-import': {
      if (!preview) return;
      const batch = preview,
        at = stamp(),
        batchId = id();
      preview = null;
      let added = 0,
        updated = 0,
        unchanged = 0;
      const items = new Map(p.records.map((r) => [r.id, r]));
      for (const r of batch) {
        const prev = items.get(r.id);
        if (prev && Object.keys(r).every((k) => r[k] === prev[k])) {
          unchanged++;
          continue;
        }
        const history = prev
          ? [
              ...(prev.history || []),
              Object.fromEntries(Object.entries(prev).filter(([k]) => k !== 'history')),
            ]
          : [];
        if (prev) updated++;
        else added++;
        items.set(r.id, { ...r, at, batchId, history });
      }
      p.records = [...items.values()];
      activeTab = batch.every((r) => r.demo) ? 'demo' : 'actual';
      storeFilter = '';
      await persist();
      render('review');
      notify(`新增 ${added} 行，更新 ${updated} 行，重复 ${unchanged} 行`);
      break;
    }
  }
}
document.addEventListener('click', (e) => {
  const el = e.target.closest('button');
  if (!el) return;
  const action = el.id === 'settings' ? 'settings' : el.dataset.act;
  if (action) act(action, el).catch(issue);
});
document.addEventListener('input', (e) => {
  if (e.target.closest('#article-use')) refreshArticleInputs(e.target.form);
  if (e.target.closest('#article-form')) {
    const form = e.target.form;
    if (
      e.target.name === 'text' &&
      articleDraft.text === changshaExample.text &&
      e.target.value !== changshaExample.text
    ) {
      if (form.source.value === changshaExample.source) form.source.value = '';
      if (form.url.value === changshaExample.url) form.url.value = '';
    }
    const v = Object.fromEntries(new FormData(form));
    articleDraft = { text: v.text, source: v.source, url: v.url };
  }
  if (e.target.id === 'description') draft = e.target.value;
  if (e.target.id === 'qty') {
    try {
      current().qty = PP.quantity(e.target.value);
      refreshResult(current());
      persist().catch(issue);
    } catch (err) {
      $('#result').innerHTML = '<div class="result">请输入有效的假设件数以继续试算。</div>';
      issue(err);
    }
  }
});
document.addEventListener('change', async (e) => {
  try {
    if (modal.open && e.target.id === 'file') {
      const f = e.target.files[0];
      if (f) {
        preview = null;
        $('#preview').innerHTML = '';
        if (f.size > 2 * 1024 * 1024) throw Error('请选择小于 2 MB 的 CSV 文件。');
        loadCsv(await f.text());
      }
      return;
    }
    if (modal.open) return;
    if (e.target.id === 'article-choice') {
      analysis.selection = '已按你选定的原文报价换算。';
      selectedQuote = e.target.value === '' ? null : Number(e.target.value);
      articleName = analysis.rows[selectedQuote]?.product || '';
      articleCost = '';
      articleGrams = '';
      render('report');
      return;
    }
    if (e.target.name === 'stage' || e.target.name === 'channel') {
      db.profile[e.target.name] = e.target.value;
      await persist();
    }
    if (e.target.name === 'base') {
      current().base = Number(e.target.value);
      $('#qty').value = current().qty;
      refreshResult(current());
      await persist();
    }
    if (e.target.id === 'store-filter') {
      storeFilter = e.target.value;
      render();
    }
  } catch (err) {
    issue(err);
  }
});
document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  if (form.dataset.busy) return;
  form.dataset.busy = '1';
  try {
    const v = Object.fromEntries(new FormData(form)),
      p = current();
    if (form.id === 'article-form') {
      await analyzeArticle(form, v);
      return;
    }
    if (form.id === 'article-use') {
      await useArticle(v);
      return;
    }
    if (form.id === 'article-cost-form') {
      p.cost = PP.money(v.cost);
      if (v.backfill)
        for (const r of p.records) {
          if (r.kind === 'manual' && r.cost == null) {
            r.unitCost = p.cost;
            r.costConfirmedAt = stamp();
            r.cost = p.cost * r.units;
          }
        }
      await persist();
      render();
      notify('本店成本已保存');
      return;
    }
    if (form.id === 'profile-form') {
      db.profile = { stage: v.stage || '', channel: v.channel, skipped: false };
      await persist();
      render();
      notify('经营设置已保存');
    }
    if (form.id === 'product-form') {
      const name = v.name.trim(),
        cost = PP.money(v.cost),
        prices = [PP.money(v.a), PP.money(v.b)];
      if (!name || prices[0] === prices[1] || prices.includes(0))
        throw Error('请填写商品名称和两个不同的正数售价。');
      const product =
        form.dataset.edit === 'true' ? p : { id: id(), base: 0, qty: 15, records: [], plans: [] };
      Object.assign(product, { name, cost, prices });
      if (form.dataset.edit !== 'true') db.products.push(product);
      db.current = product.id;
      await persist();
      draft = '';
      modal.close();
      go('compare');
    }
    if (form.id === 'plan-form') {
      const { cost, prices, base, qty } = p;
      p.plans.push({ price: prices[Number(v.plan)], cost, prices: [...prices], base, qty, at: stamp() });
      await persist();
      activeTab = 'actual';
      storeFilter = '';
      go('review');
      notify('试卖价已保存');
    }
    if (form.id === 'sale-form') {
      const store = v.store.trim();
      if (!store) throw Error('请输入门店名称。');
      const units = PP.quantity(v.units, !!(p.report && v.completePeriod)),
        price = units ? PP.money(v.price, '实际成交单价') : null,
        discount = PP.money(v.discount, '优惠', 1e11);
      if (!units && (v.price || discount)) throw Error('零销量时请留空实际成交价，优惠填 0。');
      const period = collectTrialPeriod(p, v, store);
      p.records.push({
        ...period,
        id: id(),
        kind: 'manual',
        demo: false,
        date: PP.dateCheck(v.date),
        store,
        price,
        units,
        discount,
        refund: 0,
        net: units ? price * units : 0,
        cost: p.cost == null ? null : p.cost * units,
        unitCost: p.cost,
        source: '店主手动记录',
        at: stamp(),
      });
      await persist();
      activeTab = 'actual';
      storeFilter = '';
      render();
      notify('实际记录已保存');
    }
  } catch (err) {
    issue(err);
  } finally {
    delete form.dataset.busy;
  }
});
window.addEventListener('hashchange', () => {
  if (db) {
    render();
    window.scrollTo(0, 0);
  }
});
(async () => {
  try {
    const res = await fetch('/api/workspace');
    const data = await res.json();
    if (!res.ok) throw Error(data.error);
    revision = data.rev;
    db = data.data || initial();
    render();
    aiCall('status')
      .then((state) => {
        if (
          (!state.model || (state.provider === 'openai' && !state.hasKey)) &&
          !modal.open &&
          !sessionStorage.getItem('model-guide')
        ) {
          sessionStorage.setItem('model-guide', '1');
          dialog(
            '配置商品识别模型',
            `<p class="muted">连接本机 Ollama 或 OpenAI，识别新品描述中的商品和价格。</p>${button('model-settings', '去配置', 'primary')} ${button('example-extract', '先体验示例', 'secondary')}${errLine}`,
          );
        }
      })
      .catch(issue);
  } catch (e) {
    main.textContent = '无法打开本机工作台。' + e.message;
  }
})();
