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
  storeFilter = '',
  preview = null;
let writeQueue = Promise.resolve(),
  writesInFlight = 0,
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
  writesInFlight++;
  const task = writeQueue.then(async () => {
    if (writeError) throw Error('保存已暂停。请刷新以读取磁盘上的版本。');
    const res = await workbenchFetch('/api/workspace', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: `{"rev":${revision},"data":${data}}`,
    });
    const result = await res.json();
    if (!res.ok) throw Error(result.error);
    revision = result.rev;
  });
  writeQueue = task.finally(()=>{writesInFlight--;}).catch((e) => {
    writeError = true;
    if (!$('#save-error'))
      document.body.insertAdjacentHTML(
        'afterbegin',
        `<div id="save-error" role="alert">更改未保存。${esc(e.message)} <button data-act="reload">重新载入</button></div>`,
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
  return `<label class="field"><span>${label}</span><input name="${name}" type="${type}" value="${esc(value)}" ${type === 'number' ? `min="${opts.min ?? 0}" step="${opts.step || '0.01'}" max="${opts.max || 1000000}"` : `maxlength="${opts.maxLength??120}"`} ${opts.placeholder ? `placeholder="${esc(opts.placeholder)}"` : ''} ${opts.optional ? '' : 'required'}></label>`;
}
const amountField = (label, name, value, opts = {}) => field(label, name, value, { type: 'number', ...opts });
function go(dest) {
  if (location.hash === '#' + dest) render(dest);
  else location.hash = dest;
}
function profileControls() {
  return `<div class="profile-input"><div class="radios" role="group" aria-label="经营阶段">${['筹备中', '单店', '多店或品牌'].map((s) => `<label><input type="radio" name="stage" value="${s}" ${db.profile.stage === s ? 'checked' : ''}><span>${s}</span></label>`).join('')}</div><select name="channel" aria-label="经营渠道"><option value="">选择渠道</option>${['线下门店', '线上经营'].map((s) => `<option ${db.profile.channel === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>`;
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
function compare(product) {
  if (product.garment) return garmentsPrices(product);
  const last = product.plans[product.plans.length - 1];
  const headline = product.report ? singlePricePage(product) : `<section class="article-sheet"><h1>${esc(product.name)}</h1>
    ${last ? `<p>上次保存的试卖价 <strong>${fullPrice(last.price)}</strong></p>` : ''}
    ${button('recommend-existing', '推荐一个试卖价', 'primary')} <a href="#review">查看试卖记录</a></section>`;
  const p = product.legacyTrial || product;
  if (p.prices.length !== 2) return headline;
  return `${headline}<details class="article-sheet article-evidence"><summary>查看旧版双价试算</summary>
  <div class="cards">${p.prices.map((price, i) => `<section class="price-card"><h3>方案 ${'AB'[i]}</h3><div class="price-data"><strong><small>¥</small>${compact(price)}</strong><div><span>单件贡献</span><b>${fullPrice(price - p.cost)}</b></div></div></section>`).join('')}</div>
  <div id="result" aria-live="polite">${resultHTML(p)}</div>
  <div class="compare-actions"><div class="assume"><select aria-label="假设销量对应售价" name="base">${p.prices.map((v, i) => `<option value="${i}" ${p.base === i ? 'selected' : ''}>假设 ${compact(v)} 元卖出</option>`).join('')}</select><div class="stepper">${button('minus', '−')}<input id="qty" aria-label="假设销量" type="number" min="0" max="100000" step="1" value="${p.qty}"><span>件</span>${button('plus', '＋')}</div></div><div class="tools">${button('evidence', '查看依据', 'text')}${product.legacyTrial ? '' : button('article-cost', '修改成本', 'secondary')}</div></div>${errLine}</details>`;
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
function empty(msg) {
  return `<div class="empty"><h2>${msg}</h2><a href="#home" class="primary link-btn">描述新品</a></div>`;
}
function products() {
  const trash = db.trash || [];
  const cards = db.products
    .map(
      (p) =>
        `<article><h2>${esc(p.name)}</h2><p>${p.garment ? '服装档案 · 进货 ' + (p.garment.quantity??'待补') + ' 件' : p.report ? '已采用 ' + fullPrice(p.report.price) + ' / ' + esc(p.report.unit) : '旧版试算'} · 单件成本 ${fullPrice(p.cost)}</p><button class="secondary" data-act="select-product" data-id="${esc(p.id)}">${p.garment || p.report ? '查看定价' : '获取推荐价'}</button> <button class="text" data-act="delete-product" data-id="${esc(p.id)}">删除定价</button></article>`,
    )
    .join('');
  const bin = trash.length
    ? `<details class="plan-summary"><summary>已删除的定价（${trash.length}）</summary>${trash.map((p) => `<p>${esc(p.name)} · ${p.prices.map(fullPrice).join(' / ')} <button data-act="restore-product" data-id="${esc(p.id)}">恢复</button></p>`).join('')}</details>`
    : '';
  return `<div class="page-title"><h1>我的商品</h1><div class="store-links">${window.pricePilotRequest ? '' : button('garment-new','服装进货定价','secondary')}<a href="#home" class="primary link-btn">描述新品</a></div></div>${cards ? `<div class="product-list">${cards}</div>` : '<p class="blank">暂无商品定价。</p>'}${bin}`;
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
  const rows = p.records.filter((r) => !r.demo),
    stores = [...new Set(rows.map((r) => r.store))];
  if (!stores.includes(storeFilter)) storeFilter = '';
  const visible = rows.filter((r) => !storeFilter || r.store === storeFilter),
    units = visible.reduce((n, r) => n + r.units, 0);
  const last = p.plans[p.plans.length - 1];
  return `<div class="review-grid"><section><div class="page-title"><h1>试卖复盘</h1><select id="store-filter" aria-label="按门店筛选"><option value="">全部门店</option>${stores.map((s) => `<option ${s === storeFilter ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></div>
  <div class="panel ledger"><h2>${esc(p.name)} · 试卖记录</h2>
  <div class="totals"><div><small>售出件数</small><b>${visible.length ? units : '—'} <em>件</em></b></div><div><small>总贡献</small><b>${visible.length ? fullPrice(visible.some((r) => r.cost == null) ? null : visible.reduce((n, r) => n + r.net - r.cost, 0)) : '—'}</b></div></div>
  ${recordTable(visible)}<p class="footnote">实收均价为净销售额 ÷ 售出件数。${p.report || p.garment ? '本表贡献扣除已售成本，报损另计入时段对照。' : ''}点击贡献可看明细。</p>
  ${productDemandPanel(p,storeFilter)}</div>
  <section class="plan-summary"><div class="row"><h3>试卖计划</h3><a href="#compare">查看商品定价</a></div>${
    last
      ? `<p>已选试卖价 <strong>¥${compact(last.price)}</strong> · 保存时单件成本 ${fullPrice(last.cost)}</p><details><summary>查看已保存的试算（${p.plans.length}）</summary>${[
          ...p.plans,
        ]
          .reverse()
          .map((s, reversedIndex) => {
            if (s.kind === 'garment') return `<p>${esc(s.basis)} · 试卖 ${fullPrice(s.price)} · 保存时单件贡献 ${fullPrice(s.contribution)} <button data-act="delete-plan" data-index="${p.plans.length - 1 - reversedIndex}">删除此试算</button></p>`;
            if (s.kind === 'report')
              return `<p>${s.demand?.price || s.advisor?.decision?.demand?.price ? '本店可比时段建议' : '参考价试卖'} ${fullPrice(s.price)} · 保存时单件成本 ${fullPrice(s.cost)} <button data-act="delete-plan" data-index="${p.plans.length - 1 - reversedIndex}">删除此试算</button></p>`;
            const c = PP.trial(s);
            return `<p>${esc(new Date(s.at).toLocaleDateString('zh-CN'))} · 试卖 ¥${compact(s.price)} · 假设 ¥${compact(s.prices[s.base])} 售 ${s.qty} 件，贡献 ${fullPrice(c.target)}；另一价位 ¥${compact(s.prices[1 - s.base])} ${c.needed === null ? '无法达到目标' : `至少 ${c.needed} 件，贡献 ${fullPrice(c.total)}`}。<button data-act="delete-plan" data-index="${p.plans.length - 1 - reversedIndex}">删除此试算</button></p>`;
          })
          .join('')}</details>`
      : '<p>当前没有已保存的试卖计划。</p>'
  }${p.deletedPlans?.length ? `<details><summary>已删除的试算（${p.deletedPlans.length}）</summary>${p.deletedPlans.map((s, i) => `<p>${esc(new Date(s.at).toLocaleString('zh-CN'))} · 试卖 ${fullPrice(s.price)} <button data-act="restore-plan" data-index="${i}">恢复试算</button></p>`).join('')}</details>` : ''}${p.garment ? '<a href="#garment-prices">查看服装成本与报价依据</a>' + observedTrials(p) : p.report ? reportReference(p) + button('article-cost', '补充或修改成本', 'secondary') + observedTrials(p) : ''}</section></section>
  <aside class="panel entry"><h2>记一笔试卖</h2><form id="sale-form">${field('门店', 'store', storeFilter, { placeholder: '输入门店或网店名称' })}${field('营业日期', 'date', today(), { type: 'date' })}${amountField('折后实际成交单价（元）', 'price', '', { optional: true, placeholder: '输入实际收取的单价' })}<div class="pair">${amountField('售出件数', 'units', '', { min: 0, step: 1, max: 100000 })}${amountField('整笔优惠（元）', 'discount', '0', { max: 1e11 })}</div>${trialPeriodInputs(last?.price)}<p class="footnote">${p.cost == null ? '成交价已含优惠。成本可稍后补充，贡献暂待核算。' : `成交价已含优惠。按当前成本 ${fullPrice(p.cost)} / 件记账。${p.garment ? (p.garment.feeBps == null ? '手续费率待补。' : '另按实收计 ' + compact(p.garment.feeBps) + '% 手续费。') : p.report?.advisor ? '另按试卖方案的 '+compact(p.report.advisor.decision.fee)+'% 计手续费。' : ''}`}</p>${errLine}<button class="primary wide">保存实际记录</button></form>${button('import', '导入收银表', 'secondary wide')}</aside></div>`;
}
function importBox() {
  preview = null;
  dialog(
    '导入收银表',
    `<p class="muted">选择本店与当前产品同名的人民币收银日汇总。</p><div class="import-options"><label class="secondary file">选择 CSV 文件<input type="file" id="file" accept=".csv,text/csv"></label></div><div id="preview"></div>${errLine}`,
  );
}
function loadCsv(txt) {
  const p = current();
  preview = null;
  $('#preview').innerHTML = '';
  const records = PP.salesCsv(txt, p.name);
  preview = records;
  $('#preview').innerHTML =
    `<section class="import-preview"><h3>核对导入 · ${records.length} 行</h3><p>${esc(p.name)} · 实际收银</p><p>门店取 store_id，件数取 units_sold。净销售额和变动成本沿用收银表。</p>${recordTable(records, true)}<p>按门店、日期、商品编号、币种和标价替换同一汇总项。</p><details><summary>将本批完整营业日用于需求学习</summary><label><input type="checkbox" name="csvComplete"> 已核对：这些营业日等长、客流和促销可比，全部全程有货、无报损</label>${field('营业日对照组','csvGroup','',{optional:true,placeholder:'如：工作日整天'})}<p class="footnote">文件内逐行标明的时段优先。也可导入后在收银明细里逐条核对。</p></details>${button('apply-import', '确认导入', 'primary wide')}</section>`;
  content.querySelector('.error').textContent = '';
}
function details(p, recordId) {
  const r = p.records.find((x) => x.id === recordId);
  if (!r || r.demo) return;
  const items = [
    ['记录类型', r.kind === 'manual' ? '实际记录 · 手动' : '实际记录 · 收银导入'],
    ['门店 / 日期', r.store + ' / ' + r.date],
    ['来源', r.source],
    ['售出件数', r.units + ' 件'],
    ['优惠总额', fullPrice(r.discount)],
    ['退款总额', fullPrice(r.refund)],
    ['净销售额', fullPrice(r.net)],
    ['变动成本总额', fullPrice(r.cost)],
    ['贡献金额', fullPrice(r.cost == null ? null : r.net - r.cost)],
  ];
  if (r.fee != null) items.push(['其中按实收计的手续费',fullPrice(r.fee)]);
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
        fullPrice(r.unitCost == null || r.cost == null ? null : r.net - r.cost - r.unitCost * r.period.wasted),
      ],
    );
  dialog(
    '收银明细',
    `<dl class="record-details">${items.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
    <form id="learning-period" data-id="${esc(r.id)}">${trialPeriodInputs(r.list??r.price,r.period)}${errLine}<button class="secondary">保存时段核对</button></form>`,
  );
}
function render(dest) {
  if (typeof stopPhotoCamera === 'function') stopPhotoCamera();
  const p = current();
  page = dest || location.hash.slice(1) || 'interview';
  const pages = [...garmentPages, 'workbook','interview','decisions','overview','price-compare','price-api','home', 'products', 'compare', 'review', 'report'];
  if (page === 'scenarios') history.replaceState(null, '', '#interview');
  if (!pages.includes(page)) page = 'interview';
  const nav = garmentPages.includes(page) ? 'products' : { workbook:'interview', report: 'price-compare', compare: 'products', 'price-api': 'price-compare' }[page] || page;
  document.querySelectorAll('nav a').forEach(a => {
    if (a.hash === '#' + nav) a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  });
  if (modal.open) modal.close();
  const overview = page === 'overview' ? storeOverviewData() : null;
  main.oninput=null;
  main.innerHTML = garmentPages.includes(page) ? garmentPage(page,p) :
    page === 'workbook' ? workbookPage() : page === 'interview' ? interviewPage() : page === 'decisions' ? decisionPage() : page === 'overview' ? storeOverview(overview) :
    ['price-compare','price-api'].includes(page) ? '<p role="status">正在读取比价接口设置…</p>' :
    page === 'home'
      ? advisorPanel()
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
  if(page==='workbook')workbookDraw();
  if(page==='interview')financeRefresh(interviewContext());
  if(page==='review')fillTrialEntry(p);
  if (window.pricePilotDesktop) window.pricePilotDesktop.showPage(page,nav,overview);
  if (page === 'price-compare' || page === 'price-api') loadComparisonPage(page);
  if(page==='home')checkAdvisorModel();
  if(page === 'garment-quotes' && pendingGarmentSearch && p?.id === pendingGarmentSearch) {
    pendingGarmentSearch=null;
    searchGarment(p,main.querySelector('[data-act="garment-search"]')).catch(issue);
  }
}
function refreshResult(p) {
  $('#result').innerHTML = resultHTML(p);
  main.querySelector('.error').textContent = '';
}
async function act(action, el) {
  if(action==='reload'){location.reload();return;}
  if(action.startsWith('peer-'))return peerAction(action,el);
  if(action==='trial-pick')return trialPickProduct(el);
  if(action==='trial-record'||action==='trial-zero'){
    db.current=el.dataset.id;storeFilter=el.dataset.store;
    trialEntry={id:db.current,store:storeFilter,month:interviewContext().month,zero:action==='trial-zero'};
    go('review');return;
  }
  if(action==='decision-save')return decisionSave(el);
  if(action==='decision-step'){
    interviewContext().entry.step=Number(el.dataset.step);
    go('interview');
    await persist();
    return;
  }
  if(action==='decision-target'){
    const field=$('#decision-sales');
    $('#decision-promo').value='0';
    field.value=el.dataset.value;
    field.dispatchEvent(new Event('input',{bubbles:true}));
    field.focus();
    return;
  }
  if(action==='wb-start')return go('workbook');
  if(action==='wb-discard'&&!workbookDraft?.busy){workbookDiscard();go('interview');return;}
  if(action==='wb-apply')return workbookApply();
  if(action.startsWith('fi-'))return financeAction(action,el);
  const p = current();
  if (action.startsWith('photo-')) return photoAction(action,el);
  if (action.startsWith('garment-')) return garmentAction(action,p,el);
  if (action === 'evidence') PP.quantity($('#qty').value);
  switch (action) {
    case 'overview-records':
      db.current = el.dataset.id;
      storeFilter = overviewStore;
      await persist();
      go('review');
      break;
    case 'advisor-resume': resumePricing(p);break;
    case 'advisor-from-report': resumePricing(null);break;
    case 'advisor-adopt': await adoptAdvisor(el);break;
    case 'adopt-demand': await adoptDemand(p);break;
    case 'advisor-clear': if(!advisorBusy){conversation=newConversation();advisorError='';chatDraft='';trialDraft=null;db.resumeLatestPricing=false;rememberConversation();repaintAdvisor();await persist();}break;
    case 'local-pricing':
      sessionStorage.setItem('local-pricing', '1');
      modal.close();
      $('#article-form')?.requestSubmit();
      break;
    case 'article-new':
    case 'article-edit':
      if (action === 'article-new') articleDraft = blankArticle();
      analysis = null;
      go('report');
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
    case 'delete-product': {
      const item = db.products.find((x) => x.id === el.dataset.id);
      dialog(
        '删除这项定价？',
        `<p>“${esc(item.name)}”及其 ${item.plans.length} 份试算、${item.records.filter((r) => !r.demo).length} 条实际收银记录将移入「已删除的定价」，可一并恢复。</p><button class="primary" data-act="confirm-delete" data-id="${esc(item.id)}">确认删除</button> ${button('close', '取消', 'secondary')}`,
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
    case 'evidence':
      evidence({ ...p, ...p.legacyTrial });
      break;
    case 'plus':
    case 'minus': {
      const trial = p.legacyTrial || p;
      trial.qty = Math.min(100000, Math.max(0, trial.qty + (action === 'plus' ? 1 : -1)));
      $('#qty').value = trial.qty;
      refreshResult(trial);
      await persist();
      break;
    }
    case 'select-product': {
      db.current = el.dataset.id;
      storeFilter = '';
      await persist();
      if (current().garment) { garmentDraft=null;go('garment-prices'); }
      else if (current().report) go('compare');
      else await startProductRecommendation(current());
      break;
    }
    case 'recommend-existing':
      await startProductRecommendation(p);
      break;
    case 'detail':
      details(p, el.dataset.id);
      break;
    case 'import':
      importBox();
      break;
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
      const declared=content.querySelector('[name=csvComplete]')?.checked;
      const label=content.querySelector('[name=csvGroup]')?.value.trim();
      if(declared && !label){preview=batch;throw Error('请填写本批收银完整营业日的对照组名称。');}
      for (const r of batch) {
        const prev = items.get(r.id);
        if(!r.period && declared)r.period={label,trialPrice:r.list,wasted:0,availability:'full'};
        if(!r.period && prev?.period)r.period=prev.period;
        if (prev && Object.keys(r).every((k) => k==='period'?JSON.stringify(r.period)===JSON.stringify(prev.period):r[k]===prev[k])) {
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
      refreshDemand(p);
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
  if(e.target.closest('#fi-answers')||e.target.id==='fi-speech')financeInput(e.target);
  if(e.target.form?.id==='advisor-chat')chatDraft=e.target.value;
  if (e.target.form?.id==='garment-trial') updateTrial(e.target.form);
  if (e.target.closest('#article-use')) refreshArticleInputs(e.target.form);
  if (e.target.closest('#article-form')) {
    Object.assign(articleDraft, Object.fromEntries(new FormData(e.target.form)));
    if (e.target.name === 'serving') $('#size-unit').hidden = !bareSize(e.target.value);
  }
  if (e.target.id === 'qty') {
    try {
      const trial = current().legacyTrial || current();
      trial.qty = PP.quantity(e.target.value);
      refreshResult(trial);
      persist().catch(issue);
    } catch (err) {
      $('#result').innerHTML = '<div class="result">请输入有效的假设件数以继续试算。</div>';
      issue(err);
    }
  }
});
document.addEventListener('change', async (e) => {
  try {
    if(e.target.id==='trial-store'&&trialPick){trialPick.store=e.target.value;$('#trial-board').outerHTML=trialBoard(interviewContext());return;}
    if(page==='workbook' && e.target.id==='wb-file'){await workbookLoad(e.target);return;}
    if(page==='workbook' && e.target.closest('.wb-preview')){workbookChange(e.target);return;}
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
    if(e.target.closest('#fi-answers')){await financeChange(e.target);return;}
    if (e.target.id === 'overview-store' || e.target.id === 'overview-period') {
      overviewStore = $('#overview-store').value;
      overviewPeriod = $('#overview-period').value;
      render('overview');
    }
    if (e.target.name === 'auth' && e.target.form?.id === 'price-api-form') updateAuthFields(e.target.form);
    if (e.target.name === 'base') {
      const trial = current().legacyTrial || current();
      trial.base = Number(e.target.value);
      $('#qty').value = trial.qty;
      refreshResult(trial);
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
      p = db&&current();
    if(form.id==='peer-join'){await writeQueue;await peerCall('join',{link:v.link});location.reload();return;}
    if (form.id === 'fi-scope'||form.id === 'fi-confirm'){await financeSubmit(form,v);return;}
    if (form.id === 'price-api-form') { await saveComparison(form, v, e.submitter?.value === 'test');return; }
    if (form.id === 'retail-api-form') { await saveRetail(form,v,e.submitter?.value || 'test');return; }
    if (form.id === 'haina-api-form') { await saveHainaForm(form,v,e.submitter?.value || 'test');return; }
    if (form.id === 'compare-search') { await runComparison(v.query,v.channel);return; }
    if(form.id==='advisor-chat'){await askAdvisor(v.message);return;}
    if(form.id==='advisor-trial'){await askAdvisor('',v,null,true);return;}
    if(form.id==='advisor-direct'){await askAdvisor('',v);return;}
    if(form.id==='learning-period'){
      const row=p.records.find(r=>r.id===form.dataset.id && !r.demo);
      if(!row)throw Error('请重新选择要核对的记录。');
      if(v.completePeriod && row.kind==='csv' && PP.money(v.trialPrice)!==row.list)throw Error('收银日汇总的试卖挂牌价须与该行标价一致。');
      const updated=collectTrialPeriod(p,{...v,date:row.date},row.store,row.id);
      if(updated.period)row.period=updated.period;else delete row.period;
      refreshDemand(p);await persist();modal.close();render('review');notify('已按核对后的时段更新建议');return;
    }
    if (form.id==='garment-intake') { if (!v.description.trim()) throw Error('请先描述进货。');startGarment(v.description);return; }
    if (form.id==='garment-profile-form') { await saveGarmentProfile(v);return; }
    if (form.id==='garment-quote-form') { await saveQuote(p,form,v);return; }
    if (form.id==='garment-trial') { await submitTrial(p,v,e.submitter?.value||'save');return; }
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
            r.cost = p.cost * r.units + (r.fee||0);
          }
        }
      refreshDemand(p,p.cost);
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
    if (form.id === 'sale-form') {
      const store = v.store.trim();
      if (!store) throw Error('请输入门店名称。');
      const units = PP.quantity(v.units, !!v.completePeriod),
        price = units ? PP.money(v.price, '实际成交单价') : null,
        discount = PP.money(v.discount, '优惠', 1e11);
      if (!units && (v.price || discount)) throw Error('零销量时请留空实际成交价，优惠填 0。');
      const period = collectTrialPeriod(p, v, store);
      const feeBps=p.garment?.feeBps??p.report?.advisor?.decision.fee??p.report?.feeBps;
      const fee=feeBps==null?null:Math.round((price||0)*units*feeBps/10000);
      const record={
        ...period,
        id: form.dataset.recordId ||= id(),
        kind: 'manual',
        demo: false,
        date: PP.dateCheck(v.date),
        store,
        price,
        units,
        discount,
        refund: 0,
        net: units ? price * units : 0,
        cost: p.cost == null || (p.garment && fee==null) ? null : p.cost * units + (fee||0),
        ...(p.garment || feeBps!=null ? {fee,feeBps} : {}),
        unitCost: p.cost,
        source: '店主手动记录',
        at: stamp(),
      };
      if(window.pricePilotPaired){
        await writeQueue;
        const state=await peerCall('sale',{productId:p.id,record});
        db=state.data;revision=state.rev;db.current=p.id;storeFilter=store;
        refreshDemand(current());render();notify('已写入电脑共享账本');return;
      }
      p.records.push(record);
      refreshDemand(p);
      await persist();
      storeFilter = '';
      render();
      notify('实际记录已保存');
    }
  } catch (err) {
    const feedback=form.isConnected && form.querySelector('.error');
    if(feedback)feedback.textContent=err.message;
    else issue(err);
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
    const res = await workbenchFetch('/api/workspace');
    const data = await res.json();
    if (!res.ok) throw Error(data.error);
    revision = data.rev;
    db = data.data || initial();
    const reviewPrevious=(snapshot,id)=>{
      const revised=Demand.reviewSaved(snapshot);
      if(revised===snapshot)return snapshot;
      const product=Demand.match(db.products,revised.facts,id);
      const updated=Demand.apply(revised,product,product?.cost);
      return {...updated,saved:snapshot.saved && updated.decision.price===snapshot.decision.price};
    };
    if(db.latestPricing)db.latestPricing=reviewPrevious(db.latestPricing,db.latestPricing.sourceId);
    if(conversation.result){
      const revised=reviewPrevious(conversation.result,conversation.sourceId);
      if(revised!==conversation.result){
        conversation.result=revised;conversation.facts=revised.facts;conversation.saved=!!revised.saved;
        conversation.messages.push({role:'assistant',text:'已按新版规则重新核对报价。'+decisionText(revised.decision,revised.facts)});
        rememberConversation();
      }
    }
    if(db.resumeLatestPricing && db.latestPricing && !sessionStorage.getItem('pricing-chat-v1')){
      const last=db.latestPricing;
      conversation.facts=last.facts;conversation.result=last;conversation.sourceId=last.sourceId||null;
      conversation.saved=!!last.saved;
      conversation.messages=[{role:'assistant',model:last.model,text:decisionText(last.decision,last.facts)}];
    }
    render();
  } catch (e) {
    main.innerHTML='<p>无法打开账本。'+esc(e.message)+'</p><button class="secondary" data-act="reload">重新连接</button> '+(window.pricePilotRequest?button('peer-dialog','双端账本','secondary'):'');
  }
})();
